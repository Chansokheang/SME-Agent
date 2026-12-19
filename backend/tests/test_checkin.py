"""The Chief's check-in (checkin.py): when it runs, what it finds, that each thing is told once, and that
a quiet check-in says nothing."""

import json
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine, select

from app import bot_browser, checkin, chief, gateway, lead, owner_inbox, server_bot
from app.db import ChiefMessage, ChiefSettings, Deployment, LeadTask, Message, Project, Run

TEAM = {"bots": [{"key": "01-scope", "name": "Scope analyst", "connected": True, "wave": 1},
                 {"key": "04-build", "name": "Build team", "connected": True, "wave": 4}]}
NOW = datetime(2026, 12, 11, 3, 0, tzinfo=timezone.utc)  # 12:00 in Seoul


class Base(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(self.engine)
        self.dir = tempfile.TemporaryDirectory()
        self.patches = [mock.patch.object(m, "engine", self.engine)
                        for m in (lead, chief, owner_inbox, gateway, server_bot, checkin)]
        self.patches.append(mock.patch.object(bot_browser, "ROOT", Path(self.dir.name) / "browsers"))
        self.patches.append(mock.patch.object(checkin, "_answers", return_value=True))
        for p in self.patches:
            p.start()
        with Session(self.engine) as s:
            s.add(Project(id="meal", name="Meal Split", team_config=json.dumps(TEAM)))
            row = ChiefSettings(id=1, brief=json.dumps({"tz": "Asia/Seoul"}))
            s.add(row)
            s.commit()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        self.engine.dispose()
        self.dir.cleanup()

    def add(self, *rows):
        with Session(self.engine) as s:
            for r in rows:
                s.add(r)
            s.commit()

    def settings(self, **values):
        with Session(self.engine) as s:
            row = s.get(ChiefSettings, 1)
            data = checkin._load(row)
            data.update(values)
            checkin._store(s, row, data)

    def cards(self) -> list[dict]:
        with Session(self.engine) as s:
            rows = s.exec(select(ChiefMessage).order_by(ChiefMessage.id)).all()
        return [json.loads(r.cards)[0] for r in rows]

    def stall(self, at: datetime = NOW - timedelta(hours=3), note: str | None = None):
        self.add(LeadTask(id=7, project_id="meal", request="r", title="Add a pricing page", detail="d", bot="04-build",
                          status="todo", note=note, created_at=at),
                 Message(project_id="meal", stage_key=lead.LEAD, role="assistant", content="On it.", created_at=at))


class When(Base):
    def test_it_runs_in_the_owners_hours_and_not_at_night(self):
        with Session(self.engine) as s:
            data = checkin._load(s.get(ChiefSettings, 1))
            tz = checkin._tz(s)
        self.assertTrue(checkin.due(data, NOW, tz))  # 12:00 in Seoul
        self.assertFalse(checkin.due(data, NOW + timedelta(hours=12), tz))  # midnight

    def test_hours_across_midnight(self):
        with Session(self.engine) as s:
            data = {**checkin._load(s.get(ChiefSettings, 1)), "from": "22:00", "to": "06:00"}
            tz = checkin._tz(s)
        self.assertTrue(checkin.due(data, NOW + timedelta(hours=12), tz))  # 00:00
        self.assertFalse(checkin.due(data, NOW, tz))  # 12:00

    def test_it_waits_its_interval(self):
        self.settings(last_at=(NOW - timedelta(minutes=30)).isoformat(), every=60)
        with Session(self.engine) as s:
            data = checkin._load(s.get(ChiefSettings, 1))
            tz = checkin._tz(s)
        self.assertFalse(checkin.due(data, NOW, tz))
        self.assertTrue(checkin.due(data, NOW + timedelta(minutes=30), tz))

    def test_off_means_never(self):
        self.settings(on=False)
        with Session(self.engine) as s:
            data = checkin._load(s.get(ChiefSettings, 1))
        self.assertFalse(checkin.due(data, NOW, timezone.utc))


class Finds(Base):
    def test_a_quiet_check_in_says_nothing(self):
        self.assertIsNone(checkin.beat(NOW))
        self.assertEqual(self.cards(), [])

    def test_asked_for_it_answers_all_quiet(self):
        card = checkin.beat(NOW, asked=True)
        self.assertEqual(card["mode"], "checkin")
        self.assertTrue(card["quiet"])
        self.assertEqual(len(self.cards()), 1)

    def test_a_team_that_stopped_moving_is_told_once(self):
        self.stall()
        card = checkin.beat(NOW)
        self.assertEqual([(i["kind"], i["text"]) for i in card["items"]], [("stalled", "Add a pricing page")])
        self.assertEqual(card["items"][0]["minutes"], 180)
        self.assertIsNone(checkin.beat(NOW + timedelta(hours=1)))  # already told
        self.assertEqual(len(self.cards()), 1)

    def test_recent_news_is_not_a_stall(self):
        self.stall(at=NOW - timedelta(minutes=20))
        self.assertIsNone(checkin.beat(NOW))

    def test_work_waiting_on_the_owner_is_not_a_stall(self):
        self.stall()
        self.add(LeadTask(id=8, project_id="meal", request="r", title="Plan", detail="d", bot="01-scope",
                          status="waiting", created_at=NOW - timedelta(hours=3)))
        card = checkin.beat(NOW)
        self.assertNotIn("stalled", [i["kind"] for i in (card or {}).get("items", [])])

    def test_a_running_bot_is_not_a_stall_but_a_long_run_is_told(self):
        self.stall()
        self.add(Run(id="r1", project_id="meal", stage_key="04-build", status="running",
                     started_at=NOW - timedelta(hours=2)))
        card = checkin.beat(NOW)
        self.assertEqual([(i["kind"], i["bot_name"]) for i in card["items"]], [("slow", "Build team")])

    def test_paused_work_says_so(self):
        self.stall(note="Paused: Stackee restarted")
        card = checkin.beat(NOW)
        self.assertTrue(card["items"][0]["paused"])

    def test_a_website_down_twice_in_a_row_is_told_and_again_after_it_came_back(self):
        self.add(Deployment(project_id="meal", url="https://meal.example", status="live"))
        with mock.patch.object(checkin, "_answers", return_value=False):
            self.assertIsNone(checkin.beat(NOW))  # one miss: could be a blip
            card = checkin.beat(NOW + timedelta(hours=1))
            self.assertEqual([i["kind"] for i in card["items"]], ["down"])
            self.assertIsNone(checkin.beat(NOW + timedelta(hours=2)))  # told already
        self.assertIsNone(checkin.beat(NOW + timedelta(hours=3)))  # back up: forgotten
        with mock.patch.object(checkin, "_answers", return_value=False):
            checkin.beat(NOW + timedelta(hours=4))
            card = checkin.beat(NOW + timedelta(hours=5))
        self.assertEqual([i["kind"] for i in card["items"]], ["down"])

    def test_a_site_taken_offline_by_the_owner_is_not_checked(self):
        self.add(Deployment(project_id="meal", url="https://meal.example", status="live", offline_at=NOW))
        with mock.patch.object(checkin, "_answers", return_value=False) as answers:
            checkin.beat(NOW)
            checkin.beat(NOW + timedelta(hours=1))
        answers.assert_not_called()

    def test_a_question_unanswered_for_a_day_is_reminded_once_a_day(self):
        self.add(LeadTask(id=1, project_id="meal", request="r", title="Write the plan", detail="d", bot="01-scope",
                          status="waiting"))
        with Session(self.engine) as s:
            row = owner_inbox._row(s)
            data = owner_inbox._load(row)
            data["seen"]["task:1:ask"] = (NOW - timedelta(hours=25)).isoformat()
            owner_inbox._store(s, row, data)
        card = checkin.beat(NOW)
        self.assertEqual([i["id"] for i in card["items"]], ["remind:task:1:ask:1"])
        self.assertIsNone(checkin.beat(NOW + timedelta(hours=2)))
        card = checkin.beat(NOW + timedelta(hours=24))
        self.assertEqual([i["id"] for i in card["items"]], ["remind:task:1:ask:2"])


class Checklist(Base):
    def test_no_checklist_no_model(self):
        self.stall()
        with mock.patch.object(chief, "_brain") as brain:
            checkin.beat(NOW)
        brain.assert_not_called()

    def test_the_checklist_asks_the_model_and_its_words_lead_the_card(self):
        self.settings(notes="Tell me if the Meal Split site isn't online yet")
        with mock.patch.object(chief, "_brain", return_value='{"say": "Meal Split is still not online."}') as brain:
            card = checkin.beat(NOW)
        self.assertIn("Meal Split", brain.call_args[0][0])
        self.assertEqual(card["text"], "Meal Split is still not online.")
        self.assertNotIn("quiet", card)

    def test_the_model_saying_nothing_is_a_quiet_check_in(self):
        self.settings(notes="Anything odd")
        with mock.patch.object(chief, "_brain", return_value='{"say": ""}'):
            self.assertIsNone(checkin.beat(NOW))

    def test_a_model_failure_still_tells_what_was_found(self):
        self.stall()
        self.settings(notes="Anything odd")
        with mock.patch.object(chief, "_brain", side_effect=RuntimeError("no account")):
            card = checkin.beat(NOW)
        self.assertEqual([i["kind"] for i in card["items"]], ["stalled"])

    def test_asked_and_the_checklist_failed_says_so(self):
        self.settings(notes="Anything odd")
        with mock.patch.object(chief, "_brain", side_effect=RuntimeError("no account")):
            card = checkin.beat(NOW, asked=True)
        self.assertEqual(card["text"], checkin.CHECKLIST_FAILED)
        with Session(self.engine) as s:
            self.assertEqual(checkin._load(s.get(ChiefSettings, 1))["said"], [])  # not kept as something it said


class Phone(Base):
    def test_the_phone_gets_the_check_in_in_words(self):
        card = checkin._card([{"id": "slow:r1", "kind": "slow", "project_name": "Meal Split", "bot_name": "Build team",
                               "since": "2 hours", "text": ""}], "One thing.")
        lines = gateway._card_lines(card)
        self.assertEqual(lines, ["Check-in:", "One thing.", "- Meal Split: Build team has been working for 2 hours"])

    def test_all_quiet_is_not_sent_to_the_phone(self):
        with mock.patch.object(gateway, "state", return_value={"urgent": True, "daily": True}), \
                mock.patch.object(gateway, "alert") as alert:
            gateway._card_alert(checkin._card([], quiet=True))
            alert.assert_not_called()
            gateway._card_alert(checkin._card([{"id": "down:meal", "kind": "down", "project_name": "Meal Split",
                                                "text": "https://meal.example"}]))
            alert.assert_called_once()


if __name__ == "__main__":
    unittest.main()
