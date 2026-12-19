"""Routines on a clock (automations.py): when each runs next in the owner's time zone, what happens after
Stackee was off, a busy bot, pausing one whose bot left, and how each run ended. A fake clock: no waiting."""

import asyncio
import json
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

from fastapi import HTTPException
from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine

from app import automations, chief_automations, triggers
from app.db import Automation, Connector, LeadTask, Project

SEOUL = "Asia/Seoul"


def kst(text: str) -> datetime:
    """A Seoul wall-clock time ("2026-12-19 14:44"), in UTC."""
    return datetime.fromisoformat(text).replace(tzinfo=timezone(timedelta(hours=9))).astimezone(timezone.utc)


def routine(**fields) -> Automation:
    base = dict(project_id="p1", bot="b1", name="TEST", instruction="Write a note.", tz=SEOUL)
    return Automation(**{**base, **fields})


class NextTime(unittest.TestCase):
    """2026-12-19 is a Saturday."""

    def test_daily_later_today_and_tomorrow(self):
        a = routine(repeat="daily", at_time="15:30")
        self.assertEqual(automations.next_time(a, kst("2026-12-19 14:44")), kst("2026-12-19 15:30"))
        self.assertEqual(automations.next_time(a, kst("2026-12-19 15:30")), kst("2026-12-20 15:30"))

    def test_weekdays_skip_the_weekend(self):
        a = routine(repeat="weekdays", at_time="08:00")
        self.assertEqual(automations.next_time(a, kst("2026-12-19 14:44")), kst("2026-12-21 08:00"))

    def test_weekly_on_the_picked_days(self):
        a = routine(repeat="weekly", at_time="16:00", days=json.dumps([5]))
        self.assertEqual(automations.next_time(a, kst("2026-12-19 14:44")), kst("2026-12-19 16:00"))
        self.assertEqual(automations.next_time(a, kst("2026-12-19 16:01")), kst("2026-12-26 16:00"))

    def test_every_few_hours_lined_up_on_the_start_time(self):
        a = routine(repeat="hours", at_time="09:00", every_hours=6)
        self.assertEqual(automations.next_time(a, kst("2026-12-19 14:44")), kst("2026-12-19 15:00"))
        self.assertEqual(automations.next_time(a, kst("2026-12-19 22:00")), kst("2026-12-20 03:00"))

    def test_monthly_and_once(self):
        a = routine(repeat="monthly", at_time="10:00", month_day=3)
        self.assertEqual(automations.next_time(a, kst("2026-12-19 14:44")), kst("2027-01-03 10:00"))
        once = routine(repeat="once", at_time="10:00", on_date="2026-12-19")
        self.assertIsNone(automations.next_time(once, kst("2026-12-19 14:44")))
        self.assertEqual(automations.next_time(once, kst("2026-12-19 09:00")), kst("2026-12-19 10:00"))

    def test_kept_in_seoul_time_not_utc(self):
        # 08:00 in Seoul is 23:00 UTC the day before.
        a = routine(repeat="daily", at_time="08:00")
        self.assertEqual(automations.next_time(a, kst("2026-12-19 14:44")).isoformat(), "2026-12-19T23:00:00+00:00")


class Clock(unittest.TestCase):
    """The scheduler's tick with a fake clock and a stand-in for handing work to the bot."""

    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(self.engine)
        with Session(self.engine) as s:
            s.add(Project(id="p1", name="TEST team"))
            s.commit()
        self.now = kst("2026-12-19 14:44")
        self.busy = False
        self.runs: list[str] = []
        self.patches = [mock.patch.object(automations, "engine", self.engine),
                        mock.patch.object(automations, "utcnow", side_effect=lambda: self.now),
                        mock.patch.object(automations, "_run", side_effect=self.fake_run)]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in self.patches:
            p.stop()

    def fake_run(self, session, a, happened=""):
        if self.busy:
            return "skipped", "TEST bot was still on earlier work"
        self.runs.append(a.id)
        return "sent", "Asked TEST bot"

    def add(self, **fields) -> str:
        a = routine(**fields)
        a.next_at = automations._utc(automations.next_time(a, self.now))
        with Session(self.engine) as s:
            s.add(a)
            s.commit()
            return a.id

    def get(self, aid: str) -> Automation:
        with Session(self.engine) as s:
            return s.get(Automation, aid)

    def test_runs_when_due_and_plans_the_next(self):
        aid = self.add(repeat="daily", at_time="15:00")
        automations._tick()
        self.assertEqual(self.runs, [])  # not yet
        self.now = kst("2026-12-19 15:00:10")
        automations._tick()
        self.assertEqual(self.runs, [aid])
        a = self.get(aid)
        self.assertEqual(automations._aware(a.next_at), kst("2026-12-20 15:00"))
        self.assertEqual(json.loads(a.history)[0]["status"], "sent")

    def test_a_little_late_after_a_restart_still_runs(self):
        aid = self.add(repeat="daily", at_time="15:00")
        self.now = kst("2026-12-19 15:40")  # Stackee came back 40 minutes late: within the hour
        automations._tick()
        self.assertEqual(self.runs, [aid])

    def test_off_for_days_skips_once_and_moves_on(self):
        aid = self.add(repeat="daily", at_time="15:00")
        self.now = kst("2026-12-22 10:00")  # off for three days
        automations._tick()
        self.assertEqual(self.runs, [])
        a = self.get(aid)
        history = json.loads(a.history)
        self.assertEqual(len(history), 1)
        self.assertEqual(history[0]["status"], "missed")
        self.assertEqual(history[0]["note"], "Stackee was off at Dec 19, 15:00")
        self.assertTrue(a.enabled)
        self.assertEqual(automations._aware(a.next_at), kst("2026-12-22 15:00"))
        automations._tick()  # nothing more to catch up on
        self.assertEqual(len(json.loads(self.get(aid).history)), 1)

    def test_a_missed_one_time_job_turns_off(self):
        aid = self.add(repeat="once", at_time="15:00", on_date="2026-12-19")
        self.now = kst("2026-12-20 09:00")
        automations._tick()
        a = self.get(aid)
        self.assertFalse(a.enabled)
        self.assertEqual(json.loads(a.history)[0]["status"], "missed")

    def test_a_paused_routine_doesnt_run(self):
        aid = self.add(repeat="daily", at_time="15:00", enabled=False)
        self.now = kst("2026-12-19 15:00:10")
        automations._tick()
        self.assertEqual(self.runs, [])
        self.assertEqual(self.get(aid).history, "[]")

    def test_a_busy_bot_skips_a_repeating_time(self):
        aid = self.add(repeat="daily", at_time="15:00")
        self.busy = True
        self.now = kst("2026-12-19 15:00:10")
        automations._tick()
        a = self.get(aid)
        self.assertEqual(json.loads(a.history)[0]["status"], "skipped")
        self.assertEqual(automations._aware(a.next_at), kst("2026-12-20 15:00"))

    def test_a_one_time_job_waits_for_a_busy_bot(self):
        aid = self.add(repeat="once", at_time="15:00", on_date="2026-12-19")
        self.busy = True
        self.now = kst("2026-12-19 15:00:10")
        automations._tick()
        a = self.get(aid)
        self.assertTrue(a.enabled)
        self.assertEqual(automations._aware(a.next_at), self.now + automations.RETRY)
        self.assertIn("trying again every 5 minutes", json.loads(a.history)[0]["note"])
        self.now += automations.RETRY
        automations._tick()  # still busy: tries again, noted only once
        self.assertEqual(len(json.loads(self.get(aid).history)), 1)
        self.busy = False
        self.now += automations.RETRY
        automations._tick()
        a = self.get(aid)
        self.assertEqual(self.runs, [aid])
        self.assertFalse(a.enabled)  # done: a one-time job
        self.assertEqual(json.loads(a.history)[0]["status"], "sent")

    def test_a_one_time_job_gives_up_after_an_hour_of_busy(self):
        aid = self.add(repeat="once", at_time="15:00", on_date="2026-12-19")
        self.busy = True
        self.now = kst("2026-12-19 15:00:10")
        for _ in range(20):
            automations._tick()
            self.now += automations.RETRY
        a = self.get(aid)
        self.assertFalse(a.enabled)
        self.assertEqual(self.runs, [])
        last = json.loads(a.history)[0]
        self.assertEqual(last["status"], "skipped")
        self.assertIn("for an hour, so it didn't run", last["note"])

    def test_a_restart_during_retries_keeps_to_the_hour(self):
        aid = self.add(repeat="once", at_time="15:00", on_date="2026-12-19")
        self.busy = True
        self.now = kst("2026-12-19 15:00:10")
        for _ in range(11):  # retries until about 15:55
            automations._tick()
            self.now += automations.RETRY
        self.busy = False
        self.now = kst("2026-12-19 16:30")  # Stackee was off a while; the bot is free now
        automations._tick()
        a = self.get(aid)
        self.assertEqual(self.runs, [])  # 90 minutes late: not run
        self.assertFalse(a.enabled)
        self.assertEqual(json.loads(a.history)[0]["note"], "Stackee was off at Dec 19, 15:00")

    def test_a_removed_team_takes_its_routines_with_it(self):
        aid = self.add(repeat="daily", at_time="15:00")
        with Session(self.engine) as s:
            s.delete(s.get(Project, "p1"))
            s.commit()
        self.now = kst("2026-12-19 15:00:10")
        automations._tick()
        self.assertIsNone(self.get(aid))


class Api(unittest.TestCase):
    """The Routines page's calls: checks on what's saved, Run now, and each run's outcome."""

    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(self.engine)
        self.session = Session(self.engine)
        self.session.add(Project(id="p1", name="TEST team"))
        self.session.commit()
        self.team = [{"key": "b1", "name": "TEST bot", "connected": True}]
        self.patch = mock.patch.object(automations, "_team", side_effect=lambda project: self.team)
        self.patch.start()

    def tearDown(self):
        self.patch.stop()
        self.session.close()

    def body(self, **fields) -> automations.AutomationBody:
        base = dict(project_id="p1", bot="b1", name="TEST note", instruction="Write a note.", repeat="daily",
                    at_time="09:00", tz=SEOUL)
        return automations.AutomationBody(**{**base, **fields})

    def made(self) -> str:
        return automations.add_automation(self.body(), self.session)["automations"][0]["id"]

    def test_blank_name_or_instruction_is_refused(self):
        for fields, said in (({"name": "   "}, "Give it a name"), ({"instruction": " \n "}, "Say what the bot should do")):
            with self.subTest(fields=fields), self.assertRaises(HTTPException) as caught:
                automations.add_automation(self.body(**fields), self.session)
            self.assertEqual(caught.exception.detail, said)

    def test_a_routine_whose_bot_left_can_still_be_paused(self):
        aid = self.made()
        self.team = []  # the bot was taken off the team
        out = automations.change_automation(aid, self.body(enabled=False), self.session)
        self.assertFalse(out["automations"][0]["enabled"])
        with self.assertRaises(HTTPException):  # but not turned on again
            automations.change_automation(aid, self.body(enabled=True), self.session)

    def test_a_when_routine_whose_account_was_removed_can_be_paused(self):
        trigger = {"source": "gmail", "connectors": ["g1"], "match": "receipt"}
        self.session.add(Connector(id="g1", name="Gmail", transport="http", url="https://gmailmcp.googleapis.com/mcp/v1"))
        self.session.commit()
        aid = automations.add_automation(self.body(repeat="when", trigger=trigger), self.session)["automations"][0]["id"]
        self.session.delete(self.session.get(Connector, "g1"))
        self.session.commit()
        out = automations.change_automation(aid, self.body(repeat="when", trigger=trigger, enabled=False), self.session)
        self.assertFalse(out["automations"][0]["enabled"])
        with self.assertRaises(HTTPException):
            automations.change_automation(aid, self.body(repeat="when", trigger=trigger, enabled=True), self.session)

    def test_run_now_with_a_busy_bot_leaves_the_last_result(self):
        aid = self.made()
        with mock.patch.object(automations, "_run", return_value=("skipped", "TEST bot was still on earlier work")):
            out = asyncio.run(automations.run_automation(aid, self.session))
        self.assertEqual(out["status"], "skipped")
        self.assertEqual(out["automations"][0]["history"], [])

    def test_waiting_on_the_owner_says_so(self):
        aid = self.made()
        self.session.add(LeadTask(project_id="p1", request="r", title="t", detail="d", bot="b1", status="waiting"))
        self.session.commit()
        status, note = automations._run(self.session, self.session.get(Automation, aid))
        self.assertEqual((status, note), ("skipped", "TEST bot was waiting for your answer on earlier work"))

    def test_each_run_shows_how_it_ended(self):
        aid = self.made()
        a = self.session.get(Automation, aid)
        t0 = datetime(2026, 12, 19, 5, 0, tzinfo=timezone.utc)
        a.history = json.dumps([
            {"at": (t0 + timedelta(hours=2)).isoformat(), "status": "sent", "note": "Asked TEST bot"},
            {"at": (t0 + timedelta(hours=1)).isoformat(), "status": "skipped", "note": "busy"},
            {"at": t0.isoformat(), "status": "sent", "note": "Asked TEST bot"},
        ])
        self.session.add(a)
        self.session.add(LeadTask(project_id="p1", request="r", title="t", detail="d", bot="b1", status="failed",
                                  note="Its account reached its limit", created_at=t0 + timedelta(seconds=1)))
        self.session.add(LeadTask(project_id="p1", request="r", title="t", detail="d", bot="b1", status="doing",
                                  created_at=t0 + timedelta(hours=2, seconds=2)))
        self.session.add(LeadTask(project_id="p1", request="r", title="t", detail="d", bot="other", status="done",
                                  created_at=t0 + timedelta(hours=2, seconds=1)))
        self.session.commit()
        history = automations.list_automations(None, self.session)["automations"][0]["history"]
        self.assertEqual(history[0]["result"], {"state": "working", "note": ""})
        self.assertNotIn("result", history[1])
        self.assertEqual(history[2]["result"], {"state": "failed", "note": "Its account reached its limit"})

    def test_a_routine_moved_to_another_bot_keeps_its_old_outcomes(self):
        aid = self.made()
        a = self.session.get(Automation, aid)
        t0 = datetime(2026, 12, 19, 5, 0, tzinfo=timezone.utc)
        a.history = json.dumps([{"at": t0.isoformat(), "status": "sent", "note": "Asked TEST bot", "asked": "Write a note.",
                                 "project_id": "p1", "bot": "b1"}])
        a.bot = "b2"  # moved since
        self.session.add(a)
        self.session.add(LeadTask(project_id="p1", request="@TEST bot Write a note.", title="t", detail="d", bot="b1",
                                  status="done", created_at=t0 + timedelta(seconds=2)))
        self.session.add(LeadTask(project_id="p1", request="@Other Write a note.", title="t", detail="d", bot="b2",
                                  status="failed", note="x", created_at=t0 + timedelta(seconds=1)))
        self.session.commit()
        self.team = [*self.team, {"key": "b2", "name": "Other", "connected": True}]
        history = automations.list_automations(None, self.session)["automations"][0]["history"]
        self.assertEqual(history[0]["result"]["state"], "done")

    def test_the_routines_own_task_beats_other_work_given_in_between(self):
        aid = self.made()
        a = self.session.get(Automation, aid)
        t0 = datetime(2026, 12, 19, 5, 0, tzinfo=timezone.utc)
        a.history = json.dumps([{"at": t0.isoformat(), "status": "sent", "note": "Asked TEST bot", "asked": "Write a note."}])
        self.session.add(a)
        self.session.add(LeadTask(project_id="p1", request="@TEST bot fix the menu", title="t", detail="d", bot="b1",
                                  status="done", created_at=t0 + timedelta(seconds=1)))
        self.session.add(LeadTask(project_id="p1", request="@TEST bot Write a note.", title="t", detail="d", bot="b1",
                                  status="doing", created_at=t0 + timedelta(seconds=3)))
        self.session.commit()
        history = automations.list_automations(None, self.session)["automations"][0]["history"]
        self.assertEqual(history[0]["result"]["state"], "working")
        automations._note(a, "sent", "Asked TEST bot")  # each run keeps the words it asked with
        self.assertEqual(json.loads(a.history)[0]["asked"], "Write a note.")


class Readiness(unittest.TestCase):
    def test_kakao_not_signed_in_isnt_ready(self):
        kakao = Connector(id="k1", name="KakaoTalk", transport="stdio", command="stackee-kakao")
        with mock.patch("app.service_signin.status", return_value={"signed_in": False}), \
                mock.patch("app.service_signin.can_sign_in", return_value=True), \
                mock.patch("app.service_signin.needs_token", return_value=False):
            self.assertEqual(chief_automations.readiness(kakao), "not signed in yet (Connections page)")
        with mock.patch("app.service_signin.status", return_value={"signed_in": True}), \
                mock.patch("app.service_signin.can_sign_in", return_value=True), \
                mock.patch("app.service_signin.needs_token", return_value=False):
            self.assertEqual(chief_automations.readiness(kakao), "ready")

    def test_missing_keys_in_plain_words(self):
        mail = Connector(id="m1", name="Mail", transport="stdio", command="stackee-email",
                         keys='["EMAIL_ADDRESS","EMAIL_PASSWORD"]')
        tg = Connector(id="t1", name="Telegram", transport="stdio", command="stackee-telegram", keys='["TELEGRAM_BOT_TOKEN"]')
        self.assertEqual(chief_automations.readiness(mail), "needs its email address and its app password on the Connections page")
        self.assertEqual(chief_automations.readiness(tg), "needs its bot token on the Connections page")


class FirstLookPerAccount(unittest.TestCase):
    """A Gmail account that wasn't signed in at first starts fresh once it is: its older emails aren't new."""

    def test_signed_in_later_only_counts_what_comes_after(self):
        engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(engine)
        with Session(engine) as s:
            s.add(Connector(id="g1", name="Gmail", transport="http", url="https://gmailmcp.googleapis.com/mcp/v1"))
            a = Automation(project_id="p1", bot="b1", name="TEST", instruction="x", repeat="when",
                           trigger=json.dumps({"source": "gmail", "connectors": ["g1"], "match": "receipt"}))
            s.add(a)
            s.commit()
            signed_in = {"yes": False}

            def get(c, url, params):
                if not signed_in["yes"]:
                    raise triggers.Problem("Gmail isn't signed in (Connections)")
                if url.endswith("/messages"):
                    return {"messages": [{"id": "old1"}, {"id": "old2"}] + ([{"id": "new1"}] if signed_in.get("more") else [])}
                return {"payload": {"headers": []}}

            with mock.patch.object(triggers, "_get", side_effect=get), \
                    mock.patch.object(triggers, "_account", side_effect=lambda c: c.name):
                triggers.check(s, a)  # not signed in: a problem, nothing seen
                self.assertIn("isn't signed in", triggers.state(a)["problem"])
                signed_in["yes"] = True
                triggers.check(s, a)  # first real look: notes the two older emails only
                self.assertEqual(triggers.state(a)["pending"], [])
                signed_in["more"] = True
                triggers.check(s, a)
                pending = triggers.state(a)["pending"]
                self.assertEqual(len(pending), 1)
                self.assertIn("new1", pending[0])


class FailedLooksLoseNothing(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(self.engine)
        self.session = Session(self.engine)

    def tearDown(self):
        self.session.close()

    def test_an_email_whose_details_couldnt_be_read_comes_next_time(self):
        self.session.add(Connector(id="g1", name="Gmail", transport="http", url="https://gmailmcp.googleapis.com/mcp/v1"))
        a = Automation(project_id="p1", bot="b1", name="TEST", instruction="x", repeat="when",
                       trigger=json.dumps({"source": "gmail", "connectors": ["g1"], "match": "receipt"}),
                       trigger_state=json.dumps({"primed": True, "primed_ids": ["g1"], "seen": []}))
        self.session.add(a)
        self.session.commit()
        broken = {"m2": True}

        def get(c, url, params):
            if url.endswith("/messages"):
                return {"messages": [{"id": "m2"}, {"id": "m1"}]}  # newest first
            if broken.get(url.rsplit("/", 1)[1]):
                raise triggers.Problem("Couldn't reach Google for Gmail")
            return {"payload": {"headers": []}}

        with mock.patch.object(triggers, "_get", side_effect=get), \
                mock.patch.object(triggers, "_account", side_effect=lambda c: c.name):
            triggers.check(self.session, a)
            pending = triggers.state(a)["pending"]
            self.assertEqual(len(pending), 1)  # m1 went; m2 failed
            self.assertIn("m1", pending[0])
            broken.clear()
            triggers.check(self.session, a)
            pending = triggers.state(a)["pending"]
            self.assertEqual(len(pending), 2)
            self.assertIn("m2", pending[1])

    def test_more_than_it_can_hold_waits_for_a_later_look(self):
        self.session.add(Connector(id="g1", name="Gmail", transport="http", url="https://gmailmcp.googleapis.com/mcp/v1"))
        a = Automation(project_id="p1", bot="b1", name="TEST", instruction="x", repeat="when",
                       trigger=json.dumps({"source": "gmail", "connectors": ["g1"], "match": "receipt"}),
                       trigger_state=json.dumps({"primed": True, "primed_ids": ["g1"], "seen": []}))
        self.session.add(a)
        self.session.commit()
        ids = [f"m{i:02d}" for i in range(25, 0, -1)]  # 25 new emails, newest first

        def get(c, url, params):
            if url.endswith("/messages"):
                return {"messages": [{"id": i} for i in ids]}
            return {"payload": {"headers": []}}

        with mock.patch.object(triggers, "_get", side_effect=get), \
                mock.patch.object(triggers, "_account", side_effect=lambda c: c.name):
            triggers.check(self.session, a)
            st = triggers.state(a)
            self.assertEqual(len(st["pending"]), triggers.MAX_PENDING)
            st["pending"] = []  # the bot took them
            a.trigger_state = json.dumps(st)
            triggers.check(self.session, a)
            rest = triggers.state(a)["pending"]
        self.assertEqual(len(rest), 25 - triggers.MAX_PENDING)  # none lost
        self.assertIn("m21", rest[0])

    def test_calendar_looks_again_from_the_last_good_look(self):
        self.session.add(Connector(id="c1", name="Calendar", transport="http", url="https://calendarmcp.googleapis.com/mcp/v1"))
        a = Automation(project_id="p1", bot="b1", name="TEST", instruction="x", repeat="when",
                       trigger=json.dumps({"source": "calendar", "connectors": ["c1"], "match": "", "event": "new"}))
        self.session.add(a)
        self.session.commit()
        asked = []
        down = {"yes": False}

        def get(c, url, params):
            if down["yes"]:
                raise triggers.Problem("Couldn't reach Google for Calendar")
            asked.append(params["updatedMin"])
            return {"items": []}

        t0 = datetime(2026, 12, 19, 6, 0, tzinfo=timezone.utc)
        with mock.patch.object(triggers, "_get", side_effect=get), \
                mock.patch.object(triggers, "_account", side_effect=lambda c: c.name):
            triggers.check(self.session, a, t0)  # first look: checks the account answers
            self.assertEqual(len(asked), 1)
            down["yes"] = True
            triggers.check(self.session, a, t0 + timedelta(minutes=1))
            down["yes"] = False
            triggers.check(self.session, a, t0 + timedelta(minutes=2))
        self.assertEqual(asked[-1], (t0 - timedelta(seconds=5)).isoformat())  # not from the failed look


if __name__ == "__main__":
    unittest.main()
