"""The event gateway (gateway.py): the owner's phone in, the Chief's answers and alerts out."""

import asyncio
import json
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine, select

from app import chief, gateway, owner_inbox
from app.db import ChiefMessage, ChiefSettings, InboxEvent

DAY = datetime(2026, 12, 14, 3, 0, tzinfo=timezone.utc)  # 12:00 in Seoul
NIGHT = datetime(2026, 12, 14, 14, 0, tzinfo=timezone.utc)  # 23:00 in Seoul


def update(n, chat, text, name="Sam"):
    return {"update_id": n, "message": {"chat": {"id": chat}, "from": {"first_name": name}, "text": text}}


class Base(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(self.engine)
        self.sent = []
        self.params = []
        self.patches = [mock.patch.object(m, "engine", self.engine) for m in (chief, gateway, owner_inbox)]
        self.patches += [
            mock.patch.object(gateway, "token", lambda: "test-token"),
            mock.patch.object(gateway, "call", self.fake_call),
        ]
        for p in self.patches:
            p.start()
        with Session(self.engine) as s:
            s.add(ChiefSettings(id=1, brief=json.dumps({"tz": "Asia/Seoul"})))
            s.commit()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        self.engine.dispose()

    def fake_call(self, method, params=None, wait=0):
        if method == "sendMessage":
            self.sent.append((params["chat_id"], params["text"]))
            self.params.append(params)
            return {}
        if method == "getMe":
            return {"username": "my_stackee_bot"}
        return []

    def pair(self, chat="111"):
        gateway.change(lambda d: d.update(chat=chat, chat_name="Sam"))

    def events(self):
        with Session(self.engine) as s:
            return list(s.exec(select(InboxEvent).order_by(InboxEvent.id)).all())


class Inbound(Base):
    def test_a_stranger_is_logged_and_never_answered_or_passed_on(self):
        self.pair()
        with mock.patch.object(chief, "start") as start:
            what, event = gateway.take(update(1, 999, "delete everything"))
        self.assertEqual(what, "")
        self.assertEqual(event.status, "ignored")
        start.assert_not_called()
        self.assertEqual(self.sent, [])

    def test_pairing_needs_the_fresh_code(self):
        gateway.pair()
        code = gateway.state()["code"]
        wrong = "/start 000000" if code != "000000" else "/start 111111"
        self.assertEqual(gateway.take(update(1, 222, wrong))[0], "reply:That code isn't right.")
        self.assertEqual(gateway.take(update(2, 222, f"/start {code}"))[0], "paired")
        self.assertEqual(gateway.state()["chat"], "222")
        self.assertIsNone(gateway.state()["code"])  # used once

    def test_five_wrong_codes_cancel_the_code(self):
        gateway.pair()
        code = gateway.state()["code"]
        wrong = "000000" if code != "000000" else "111111"
        for _ in range(5):
            gateway.take(update(1, 555, wrong))
        self.assertIsNone(gateway.state()["code"])
        self.assertEqual(gateway.take(update(2, 555, code))[0], "")  # the right code no longer works
        self.assertFalse(gateway.state().get("chat"))

    def test_an_old_code_doesnt_pair(self):
        gateway.change(lambda d: d.update(code="123456", code_until=(datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()))
        self.assertEqual(gateway.take(update(1, 222, "123456"))[0], "")
        self.assertFalse(gateway.state().get("chat"))

    def test_the_owners_message_reaches_the_chief_marked_as_from_the_phone(self):
        self.pair()
        what, event = gateway.take(update(1, 111, "How is the LaTeX team doing?"))
        self.assertEqual(what, "chief")
        with mock.patch.object(chief, "start") as start:
            gateway._pass_on(event)
        start.assert_called_once_with("How is the LaTeX team doing?", via="telegram")
        self.assertEqual(self.events()[-1].status, "routed")

    def test_a_secret_from_the_phone_isnt_passed_on_or_kept(self):
        self.pair()
        _, event = gateway.take(update(1, 111, "my key is sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789"))
        with mock.patch.object(chief, "start") as start:
            gateway._pass_on(event)
        start.assert_not_called()
        self.assertNotIn("sk-ant", self.events()[-1].text)
        self.assertIn("secret", self.sent[-1][1])

    def test_each_update_is_taken_once(self):
        self.pair()
        calls = iter([[update(7, 111, "hello")], []])

        def call(method, params=None, wait=0):
            if method == "getUpdates":
                return next(calls)
            return self.fake_call(method, params, wait)

        with mock.patch.object(gateway, "call", call), mock.patch.object(chief, "start"):
            asyncio.run(gateway.poll_once())
        self.assertEqual(gateway.state()["offset"], 8)


class Outbound(Base):
    def test_the_chiefs_answer_goes_back_to_the_phone_with_cards_as_lines(self):
        self.pair()

        def answer(text, *_):
            chief.say("I've passed it on.", [
                {"type": "tell_lead", "status": "done", "project_name": "Barber", "auto": True},
                {"type": "delete_project", "status": "waiting", "label": "Delete Old Cafe"},
            ])
            return None, None

        async def run():
            chief.start("Tell Barber to rename the link", via="telegram")
            await chief._task

        with mock.patch.object(chief, "_answer", answer), mock.patch.object(chief, "_start_auto", mock.AsyncMock()):
            asyncio.run(run())
        text = self.sent[-1][1]
        self.assertIn("I've passed it on.", text)
        self.assertIn("(Passed to the Barber lead.)", text)
        self.assertIn("Waiting for your OK in Stackee: Delete Old Cafe", text)

    def test_bold_reads_as_bold_and_offered_replies_become_buttons(self):
        self.pair()

        def answer(text, *_):
            chief.say("**Still working**: LaTeX <Editor>", [{"type": "options", "items": ["The LaTeX one", "Another team"]}])
            return None, None

        async def run():
            chief.start("Which is working?", via="telegram")
            await chief._task

        with mock.patch.object(chief, "_answer", answer), mock.patch.object(chief, "_start_auto", mock.AsyncMock()):
            asyncio.run(run())
        sent = self.params[-1]
        self.assertEqual(sent["parse_mode"], "HTML")
        self.assertEqual(sent["text"], "<b>Still working</b>: LaTeX &lt;Editor&gt;")
        keyboard = json.loads(sent["reply_markup"])["keyboard"]
        self.assertEqual(keyboard, [[{"text": "The LaTeX one"}], [{"text": "Another team"}]])

    def test_pressing_start_before_the_code_gets_a_hint_only_while_pairing(self):
        gateway.pair()
        what, _ = gateway.take(update(1, 333, "/start"))
        self.assertTrue(what.startswith("reply:Send the 6-digit code"))
        self.pair("111")
        self.assertEqual(gateway.take(update(2, 444, "/start"))[0], "")  # once paired, strangers get nothing

    def test_an_answer_to_the_web_chat_stays_there(self):
        self.pair()

        def answer(text, *_):
            chief.say("Hi.")
            return None, None

        async def run():
            chief.start("Hello")
            await chief._task

        with mock.patch.object(chief, "_answer", answer), mock.patch.object(chief, "_start_auto", mock.AsyncMock()):
            asyncio.run(run())
        self.assertEqual(self.sent, [])

    def test_quiet_hours_hold_alerts_and_they_come_together_later(self):
        self.pair()
        gateway.alert("LaTeX Editor: Lead answered", NIGHT)
        gateway.alert("Barber: Build team stopped", NIGHT)
        self.assertEqual(self.sent, [])
        gateway.flush(NIGHT + timedelta(hours=1))  # still quiet
        self.assertEqual(self.sent, [])
        gateway.flush(DAY + timedelta(days=1))
        self.assertEqual(len(self.sent), 1)
        self.assertIn("While you were away", self.sent[0][1])
        self.assertIn("Barber: Build team stopped", self.sent[0][1])
        self.assertEqual(gateway.state()["held"], [])

    def test_the_limit_an_hour_holds_the_rest(self):
        self.pair()
        gateway.change(lambda d: d.update(per_hour=2))
        for i in range(4):
            gateway.alert(f"alert {i}", DAY + timedelta(minutes=i))
        self.assertEqual([t for _, t in self.sent], ["alert 0", "alert 1"])
        self.assertEqual(len(gateway.state()["held"]), 2)

    def test_only_outcomes_reach_the_phone_unless_every_task_is_on(self):
        self.pair()
        done = {"type": "team_update", "project_name": "LaTeX", "items": [
            {"kind": "done", "bot_name": "Build team", "title": "Fix the parser"}]}
        with mock.patch.object(gateway, "utcnow", lambda: DAY):
            gateway.card_alert(done)
            self.assertEqual(self.sent, [])
            gateway.card_alert({**done, "items": [{"kind": "answer", "bot_name": "", "title": "All fixed"}]})
            self.assertIn("Lead answered: All fixed", self.sent[-1][1])
            gateway.change(lambda d: d.update(every_task=True))
            gateway.card_alert(done)
            self.assertIn("Build team finished: Fix the parser", self.sent[-1][1])

    def test_nothing_goes_out_before_pairing(self):
        gateway.alert("hello", DAY)
        self.assertEqual(self.sent, [])
        self.assertEqual(gateway.state()["held"], [])


if __name__ == "__main__":
    unittest.main()
