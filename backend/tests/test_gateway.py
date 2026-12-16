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
        chief._answered_upto = 0  # each test has a fresh database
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
        self.assertEqual(what, "other")  # only the owner's routines watching for it may start, as data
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
        self.assertTrue(what.startswith("reply:Send the code shown in Stackee"))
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

    def test_writing_from_the_phone_at_night_lets_alerts_through(self):
        self.pair()
        with Session(self.engine) as s:
            s.add(InboxEvent(source="telegram", sender="111", sender_name="Sam", text="done yet?",
                             created_at=NIGHT - timedelta(minutes=5)))
            s.commit()
        gateway.alert("Needs you now:\n- Docs team: Rewrite the README clearly", NIGHT)
        self.assertEqual(len(self.sent), 1)
        gateway.alert("Barber: Build team stopped", NIGHT + timedelta(minutes=40))  # gone quiet again
        self.assertEqual(len(self.sent), 1)

    def test_a_held_need_that_no_longer_waits_is_dropped(self):
        self.pair()
        gateway.change(lambda d: d.update(held=["Needs you now:\n- Docs team: Please link your repository",
                                               "Needs you now:\n- Docs team: Rewrite the README clearly"]))
        still = {"kind": "review", "project_name": "Docs team", "text": "Rewrite the README clearly"}
        with mock.patch.object(owner_inbox, "waiting", lambda session: [still]):
            gateway.flush(DAY)
        self.assertEqual(len(self.sent), 1)
        self.assertIn("Rewrite the README clearly", self.sent[0][1])
        self.assertNotIn("link your repository", self.sent[0][1])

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


class PhoneCards(Base):
    """Approve and Not now under the Chief's cards on the phone."""

    def setUp(self):
        super().setUp()
        self.calls = []
        real = self.fake_call

        def call(method, params=None, wait=0):
            self.calls.append((method, params or {}))
            return real(method, params, wait)

        self.more = mock.patch.object(gateway, "call", call)
        self.more.start()

    def tearDown(self):
        self.more.stop()
        super().tearDown()

    def card(self, **card):
        return chief.say("Here it is.", [{"status": "waiting", "label": "Rename Cafe to Cafe Two", **card}])

    def tap(self, data, chat=111):
        query = {"id": "q1", "data": data, "from": {"id": chat, "first_name": "Sam"},
                 "message": {"message_id": 9, "chat": {"id": chat}, "text": "Waiting for your OK: Rename"}}
        asyncio.run(gateway.card_tap(query))
        return next(p["text"] for m, p in reversed(self.calls) if m == "answerCallbackQuery")

    def done(self, message_id, index, go, choice=None, project=None):
        with Session(self.engine) as s:
            row = s.get(ChiefMessage, message_id)
            cards = json.loads(row.cards)
            cards[index].update(status="done" if go else "dismissed", result="Renamed.")
            row.cards = json.dumps(cards)
            s.add(row)
            s.commit()

    def test_a_waiting_card_comes_with_approve_and_not_now(self):
        self.pair()
        row = self.card(type="rename_project")
        gateway.answer_back(row.id - 1)
        buttons = json.loads(self.params[-1]["reply_markup"])["inline_keyboard"][0]
        self.assertEqual([b["text"] for b in buttons], ["Approve", "Not now"])
        self.assertEqual(buttons[0]["callback_data"], f"card:{row.id}:0:y")
        self.assertNotIn("in Stackee", self.sent[-2][1])

    def test_approve_on_the_paired_phone_presses_the_card(self):
        self.pair()
        row = self.card(type="rename_project")
        act = mock.AsyncMock(side_effect=self.done)
        with mock.patch.object(chief, "act", act):
            said = self.tap(f"card:{row.id}:0:y")
        act.assert_awaited_once_with(row.id, 0, True, choice=None)
        self.assertEqual(said, "Approved. Renamed.")
        with mock.patch.object(chief, "act", act):
            self.assertEqual(self.tap(f"card:{row.id}:0:y"), "Already handled in Stackee.")

    def test_a_stranger_or_a_team_removal_cannot_be_approved_from_the_phone(self):
        self.pair()
        row = self.card(type="rename_project")
        gone = self.card(type="remove_project", label="Remove Old Cafe")
        act = mock.AsyncMock(side_effect=self.done)
        with mock.patch.object(chief, "act", act):
            self.assertEqual(self.tap(f"card:{row.id}:0:y", chat=999), "")
            self.assertEqual(self.tap(f"card:{gone.id}:0:y"), "This one can only be done in Stackee.")
        act.assert_not_awaited()
        self.assertFalse(gateway.phone_ok({"type": "handover", "status": "waiting", "choice": "designed"}))
        self.assertTrue(gateway.phone_ok({"type": "handover", "status": "waiting", "team": "pull-requests"}))

    def test_once_one_copy_is_done_the_others_are_set_aside(self):
        first = self.card(type="handover", label="Hand README over")
        second = self.card(type="handover", label="Hand README over")
        with Session(self.engine) as s:
            chief._set_aside_copies(s, second.id, {"type": "handover", "label": "Hand README over", "status": "done"})
            s.commit()
            self.assertEqual(json.loads(s.get(ChiefMessage, first.id).cards)[0]["status"], "dismissed")

    def test_a_typed_ok_approves_the_one_card_waiting(self):
        self.pair()
        self.assertTrue(gateway.is_yes("OK!") and gateway.is_yes("네") and gateway.is_yes("go ahead"))
        self.assertFalse(gateway.is_yes("ok but change the name first"))
        first = self.card(type="handover", label="Hand README over", team="pull-requests", team_name="Pull requests")
        again = self.card(type="handover", label="Hand README over", team="pull-requests", team_name="Pull requests")
        with Session(self.engine) as s:
            event = InboxEvent(source="telegram", sender="111", sender_name="Sam", text="ok")
            s.add(event)
            s.commit()
            s.refresh(event)
        act = mock.AsyncMock(side_effect=self.done)
        with mock.patch.object(chief, "act", act):
            self.assertTrue(asyncio.run(gateway.yes_to_card(event)))
        act.assert_awaited_once_with(again.id, 0, True, choice="ready")  # the latest copy
        self.assertIn("Approved. Renamed. (Hand README over (the Pull requests team))", self.sent[-1][1])

    def test_a_typed_ok_goes_to_the_chief_when_two_different_cards_wait(self):
        self.pair()
        self.card(type="rename_project")
        self.card(type="tell_lead", label="Tell the Barber lead")
        with Session(self.engine) as s:
            event = InboxEvent(source="telegram", sender="111", sender_name="Sam", text="ok")
            s.add(event)
            s.commit()
            s.refresh(event)
        act = mock.AsyncMock()
        with mock.patch.object(chief, "act", act):
            self.assertFalse(asyncio.run(gateway.yes_to_card(event)))
        act.assert_not_awaited()


class ReviewsOnThePhone(Base):
    """A bot's finished work, approved with a button on the phone; hand-offs that stay quiet."""

    def setUp(self):
        super().setUp()
        from app.db import LeadTask, Message, Project

        self.calls = []
        real = self.fake_call

        def call(method, params=None, wait=0):
            self.calls.append((method, params or {}))
            return real(method, params, wait)

        self.more = [mock.patch.object(gateway, "call", call)]
        for m in self.more:
            m.start()
        with Session(self.engine) as s:
            s.add(Project(id="docs", name="Docs team"))
            s.add(LeadTask(id=7, project_id="docs", request="r", title="Rewrite the README", detail="",
                           bot="agent-fixer", status="waiting", note="Ready for your review"))
            s.add(Message(project_id="docs", stage_key="agent-fixer", role="assistant",
                          content="I rewrote the README. Tests, lint and build pass."))
            s.commit()
        self.item = {"id": "task:7:review", "kind": "review", "project": "docs", "project_name": "Docs team",
                     "bot": "agent-fixer", "bot_name": "Bug fixer", "text": "Rewrite the README"}

    def tearDown(self):
        for m in self.more:
            m.stop()
        super().tearDown()

    def told(self):
        return mock.patch.object(owner_inbox, "_load", lambda row: {"pinged": ["task:7:review"]})

    def test_a_review_the_owner_was_told_about_comes_once_with_approve(self):
        self.pair()
        with self.told(), mock.patch.object(owner_inbox, "waiting", lambda session: [self.item]):
            gateway.review_buttons(DAY)
            gateway.review_buttons(DAY)
        sent = [p for m, p in self.calls if m == "sendMessage"]
        self.assertEqual(len(sent), 1)
        self.assertIn("Bug fixer is done", sent[0]["text"])
        self.assertIn("Tests, lint and build pass.", sent[0]["text"])
        buttons = json.loads(sent[0]["reply_markup"])["inline_keyboard"][0]
        self.assertEqual(buttons[0]["callback_data"], "rev:docs:7:y")

    def test_approve_on_the_phone_approves_the_bots_work(self):
        self.pair()
        from app import lead, main

        query = {"id": "q", "data": "rev:docs:7:y", "from": {"id": 111}, "message": {"message_id": 3, "chat": {"id": 111}, "text": "x"}}
        with mock.patch.object(main, "approve_stage", mock.Mock(return_value={"ok": True})) as approve, \
                mock.patch.object(lead, "after_owner_approved") as after:
            gateway.review_tap(query)
            gateway.review_tap({**query, "from": {"id": 999}, "message": {**query["message"], "chat": {"id": 999}}})
        self.assertEqual(approve.call_count, 1)
        self.assertEqual(approve.call_args[0][:2], ("docs", "agent-fixer"))
        after.assert_called_once_with("docs", "agent-fixer")
        said = [p["text"] for m, p in self.calls if m == "answerCallbackQuery"]
        self.assertEqual(said[0], "Approved. The team goes on.")

    def test_a_plain_hand_off_stays_off_the_phone(self):
        passed = chief.say("Passing this to the Docs lead.", [{"type": "tell_lead", "status": "done", "auto": True}])
        asks = chief.say("Passing it on. Should it also update the docs folder?",
                         [{"type": "tell_lead", "status": "done", "auto": True}])
        waits = chief.say("Here it is.", [{"type": "tell_lead", "status": "waiting", "label": "Tell the lead"}])
        self.assertTrue(gateway.handoff_only(passed))
        self.assertFalse(gateway.handoff_only(asks))
        self.assertFalse(gateway.handoff_only(waits))


class Queue(Base):
    """Several messages while the Chief is answering: queued, then answered together, none skipped."""

    def test_messages_written_while_busy_are_all_answered(self):
        asked = []

        def answer(text, *_):
            asked.append(text)
            if len(asked) == 1:  # the owner writes twice more while the first answer is being written
                chief.say("Also rename the Barber link", role="user")
                chief.say("And check the cafe menu", role="user")
            chief.say(f"Answer {len(asked)}")
            return None, None

        async def run():
            chief.start("How is the LaTeX team?")
            await chief._task

        with mock.patch.object(chief, "_answer", answer), mock.patch.object(chief, "_start_auto", mock.AsyncMock()):
            asyncio.run(run())
        self.assertEqual(len(asked), 2)
        self.assertEqual(asked[0], "How is the LaTeX team?")
        self.assertIn("(1) Also rename the Barber link", asked[1])
        self.assertIn("(2) And check the cafe menu", asked[1])
        self.assertEqual(chief.unanswered(), [])


class QueuedShows(Base):
    """The chat shows which of the owner's messages wait for the Chief's current answer to finish."""

    def test_messages_sent_while_answering_are_marked_queued(self):
        seen = {}

        def answer(text, *_):
            if not seen:
                chief.say("Second question", role="user")
                seen["during"] = chief.chat()["queued"]
                seen["stamp"] = chief.stamp()["stamp"]
            chief.say("Done")
            return None, None

        async def run():
            chief.start("First question")
            await chief._task

        with mock.patch.object(chief, "_answer", answer), mock.patch.object(chief, "_start_auto", mock.AsyncMock()):
            asyncio.run(run())
        with Session(self.engine) as s:
            second = s.exec(select(ChiefMessage).where(ChiefMessage.content == "Second question")).one()
        self.assertEqual(seen["during"], [second.id])
        self.assertTrue(seen["stamp"].endswith(":1"))
        self.assertEqual(chief.chat()["queued"], [])
