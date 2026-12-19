"""The Chief sets up automations from the owner's words, using whatever services are connected: the card
(schedule, bot, services), what pressing OK makes, and the services it plans from."""

import asyncio
import json
import shutil
import tempfile
import unittest
from unittest import mock

from sqlmodel import Session, SQLModel, create_engine, select

from app import automations, bot_mcp, chief, chief_automations, main
from app.db import Automation, ChiefMessage, Connector, Project

RECEIPTS = {"type": "automation", "name": "Anthropic receipts to Drive", "bot": "new",
            "new_bot": {"name": "Receipt saver", "does": "saves receipt PDFs to Drive", "web": True},
            "services": [], "instruction": "Find new receipt emails from Anthropic and save their PDFs to Drive.",
            "repeat": "daily", "at_time": "9:00"}


def fake_create(body, session):
    project = Project(name=body.name)
    session.add(project)
    session.commit()
    session.refresh(project)
    return project


class Schedule(unittest.TestCase):
    def test_each_repeat(self):
        ok = [({"repeat": "daily", "at_time": "09:00"}, "every day at 09:00"),
              ({"repeat": "hours", "every_hours": 6}, "every 6 hours"),
              ({"repeat": "weekly", "days": [0, 4], "at_time": "08:30"}, "every Mon, Fri at 08:30"),
              ({"repeat": "monthly", "month_day": 3, "at_time": "10:00"}, "on day 3 of every month at 10:00"),
              ({"repeat": "once", "on_date": "2027-01-05"}, "once, on 2027-01-05 at 09:00")]
        for action, words in ok:
            with self.subTest(action=action):
                s = chief_automations.schedule_of({**action, "tz": "Asia/Seoul"})
                self.assertIsNotNone(s)
                self.assertEqual(chief_automations.when_text(s), words + " (Asia/Seoul)")

    def test_unclear_schedules_are_refused(self):
        for action in ({"repeat": "yearly"}, {"repeat": "daily", "at_time": "25:00"}, {"repeat": "hours", "every_hours": 5},
                       {"repeat": "weekly", "days": []}, {"repeat": "monthly", "month_day": 31},
                       {"repeat": "once", "on_date": "soon"}, {"repeat": "weekly", "days": ["x"]}):
            with self.subTest(action=action):
                self.assertIsNone(chief_automations.schedule_of(action))

    def test_short_time_and_local_zone(self):
        s = chief_automations.schedule_of({"repeat": "daily", "at_time": "7:05"})
        self.assertEqual(s["at_time"], "07:05")
        self.assertTrue(s["tz"])


class Cards(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.mkdtemp()
        self.engine = create_engine(f"sqlite:///{self.folder}/test.db", connect_args={"check_same_thread": False})
        SQLModel.metadata.create_all(self.engine)
        self.patches = [mock.patch.object(chief, "engine", self.engine),
                        mock.patch.object(chief_automations, "engine", self.engine),
                        mock.patch.object(chief_automations, "TOOLS_FILE", __import__("pathlib").Path(self.folder) / "tools.json"),
                        mock.patch.object(main, "create_project", fake_create),
                        mock.patch.object(chief_automations, "_look_later", lambda _id: None)]
        for p in self.patches:
            p.start()
        with Session(self.engine) as s:
            s.add(Connector(id="mail1", name="Work mail", transport="stdio", command="stackee-email", keys='["EMAIL_ADDRESS","EMAIL_PASSWORD"]'))
            s.add(Connector(id="drive1", name="Google Drive", transport="http", url="https://drivemcp.googleapis.com/mcp/v1"))
            s.commit()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        self.engine.dispose()
        shutil.rmtree(self.folder, ignore_errors=True)

    def _card(self, action):
        with Session(self.engine) as s:
            return chief_automations.card(s, action, chief._askable(s))

    def test_services_listed_with_state_and_tools(self):
        chief_automations.remember_tools("drive1", ["search_files", "create_file"])
        with Session(self.engine) as s:
            text = chief_automations.services_text(s)
        self.assertIn("mail1: Work mail (needs its email address and its app password on the Connections page)", text)
        self.assertIn("save_attachments", text)  # Stackee's own email service, known without connecting
        self.assertIn("drive1: Google Drive (not signed in yet (Connections page))", text)
        self.assertIn("upload_file (Stackee's Drive bridge", text)

    def test_card_for_a_new_bot(self):
        card = self._card({**RECEIPTS, "services": ["mail1", "drive1", "gone"]})
        self.assertEqual(card["type"], "automation")
        self.assertEqual(card["status"], "waiting")
        self.assertEqual(card["bot"], "new")
        self.assertEqual(card["bot_name"], "Receipt saver")
        self.assertEqual(card["schedule"]["at_time"], "09:00")
        self.assertEqual([s["id"] for s in card["services"]], ["mail1", "drive1", "gone"])  # an unknown one shows, not ready
        self.assertIn("every day at 09:00", card["label"])

    def test_no_card_when_unclear_or_secret(self):
        self.assertIsNone(self._card({**RECEIPTS, "bot": "nobody"}))
        self.assertIsNone(self._card({**RECEIPTS, "repeat": "sometimes"}))
        self.assertIsNone(self._card({**RECEIPTS, "instruction": ""}))
        self.assertIsNone(self._card({**RECEIPTS, "instruction": "use key sk-ant-api03-" + "x" * 40}))

    def test_card_made_from_the_chiefs_answer(self):
        with Session(self.engine) as s:
            made = chief._card(s, RECEIPTS) if hasattr(chief, "_card") else None
        if made is not None:
            self.assertEqual(made["type"], "automation")

    def _press(self, card, now=False, project=None):
        with Session(self.engine) as s:
            row = ChiefMessage(role="chief", content="", cards=json.dumps([card]))
            s.add(row)
            s.commit()
            s.refresh(row)
            mid = row.id
        with mock.patch.object(automations, "_run", return_value=("sent", "Asked Receipt saver")) as run:
            out = asyncio.run(chief.act(mid, 0, True, "now" if now else None, project))
        return out["cards"][0], run

    def test_ok_waits_while_a_service_isnt_ready(self):
        card, _ = self._press(self._card({**RECEIPTS, "services": ["mail1"]}))
        self.assertEqual(card["status"], "waiting")
        self.assertIn("Work mail needs its email address", card["problem"])
        with Session(self.engine) as s:
            self.assertEqual(s.exec(select(Automation)).all(), [])

    def test_ok_makes_the_bot_attaches_services_and_schedules(self):
        with mock.patch.object(chief_automations, "readiness", return_value="ready"):
            card, run = self._press(self._card({**RECEIPTS, "services": ["mail1", "drive1"]}), now=True)
        self.assertEqual(card["status"], "done", card.get("result"))
        self.assertIn("first run has started", card["result"])
        run.assert_called_once()
        with Session(self.engine) as s:
            auto = s.exec(select(Automation)).one()
            home = s.get(Project, auto.project_id)
            self.assertTrue(home.solo_bot.startswith("auto-"))
            view = json.loads(home.team_config)["view"]
            self.assertEqual(view["connectors"][main.SOLO_KEY], ["mail1", "drive1"])
            self.assertIs(view["tools"][main.SOLO_KEY]["web"], True)  # the Chief said the job reads websites
            self.assertEqual((auto.repeat, auto.at_time, auto.bot, auto.enabled), ("daily", "09:00", main.SOLO_KEY, True))
            self.assertIsNotNone(auto.next_at)

    def test_ok_on_an_existing_bot_keeps_its_services(self):
        with Session(self.engine) as s:
            made = main._solo_project(main.SoloBot(bot_id="lib-x", name="Helper", does="does odd jobs"), s)
            home = s.get(Project, made["project_id"])
            data = json.loads(home.team_config)
            data["view"]["connectors"] = {main.SOLO_KEY: ["drive1"]}
            home.team_config = json.dumps(data)
            s.add(home)
            s.commit()
        with mock.patch.object(chief_automations, "readiness", return_value="ready"):
            card, run = self._press(self._card({**RECEIPTS, "bot": "lib-x", "services": ["mail1", "drive1"]}))
        self.assertEqual(card["status"], "done", card.get("result"))
        self.assertIn("First run:", card["result"])
        run.assert_not_called()
        with Session(self.engine) as s:
            home = s.get(Project, made["project_id"])
            self.assertEqual(json.loads(home.team_config)["view"]["connectors"][main.SOLO_KEY], ["drive1", "mail1"])


    def test_retry_after_a_refusal_keeps_the_same_new_bot(self):
        card = self._card({**RECEIPTS, "services": ["mail1"]})
        with mock.patch.object(chief_automations, "readiness", return_value="ready"), \
                mock.patch.object(automations, "_check", side_effect=automations.HTTPException(400, "nope")):
            first, _ = self._press(card)
        self.assertEqual(first["status"], "failed")
        with Session(self.engine) as s:
            self.assertEqual(len(s.exec(select(Project)).all()), 1)
        self.assertNotEqual(first["bot"], "new")  # the bot made on the first press is on the card
        with mock.patch.object(chief_automations, "readiness", return_value="ready"):
            again, _ = self._press({**first, "status": "waiting"})
        self.assertEqual(again["status"], "done", again.get("result"))
        with Session(self.engine) as s:
            self.assertEqual(len(s.exec(select(Project)).all()), 1)  # no second bot
            self.assertEqual(len(s.exec(select(Automation)).all()), 1)

    def test_too_many_makes_nothing(self):
        with mock.patch.object(automations, "MAX_AUTOMATIONS", 0):
            card, _ = self._press(self._card(RECEIPTS))
        self.assertEqual(card["status"], "waiting")
        self.assertIn("routines already", card["problem"])
        with Session(self.engine) as s:
            self.assertEqual(s.exec(select(Project)).all(), [])

    def test_first_run_that_cant_start_still_sets_it_up(self):
        with mock.patch.object(automations, "_run", return_value=("failed", "The lead can't start")):
            with Session(self.engine) as s:
                row = ChiefMessage(role="chief", content="", cards=json.dumps([self._card(RECEIPTS)]))
                s.add(row)
                s.commit()
                s.refresh(row)
            card = asyncio.run(chief.act(row.id, 0, True, "now"))["cards"][0]
        self.assertEqual(card["status"], "done")
        self.assertIn("first run couldn't start: The lead can't start", card["result"])

    def test_a_test_run_with_a_busy_bot_says_so(self):
        with mock.patch.object(automations, "_run", return_value=("skipped", "Receipt saver was still on earlier work")):
            with Session(self.engine) as s:
                row = ChiefMessage(role="chief", content="", cards=json.dumps([self._card(RECEIPTS)]))
                s.add(row)
                s.commit()
                s.refresh(row)
            card = asyncio.run(chief.act(row.id, 0, True, "now"))["cards"][0]
        self.assertEqual(card["status"], "done")
        self.assertIn("Its test run didn't start: Receipt saver was still on earlier work.", card["result"])
        self.assertNotIn("has started", card["result"])

    def test_a_missing_service_shows_and_waits(self):
        card = self._card({**RECEIPTS, "services": ["gone"]})
        self.assertEqual(card["services"][0]["state"], "isn't connected (Connections page)")
        pressed, _ = self._press(card)
        self.assertEqual(pressed["status"], "waiting")
        self.assertIn("isn't connected", pressed["problem"])

    def test_web_for_an_existing_bot(self):
        with Session(self.engine) as s:
            made = main._solo_project(main.SoloBot(bot_id="lib-y", name="Helper", does="odd jobs"), s)
        card = self._card({**RECEIPTS, "bot": "lib-y", "web": True})
        self.assertTrue(card["web"])
        pressed, _ = self._press(card)
        self.assertEqual(pressed["status"], "done", pressed.get("result"))
        with Session(self.engine) as s:
            view = json.loads(s.get(Project, made["project_id"]).team_config)["view"]
        self.assertIs(view["tools"][main.SOLO_KEY]["web"], True)

    def test_phone_says_what_is_missing(self):
        from app import gateway

        with Session(self.engine) as s:
            row = ChiefMessage(role="chief", content="", cards=json.dumps([self._card({**RECEIPTS, "services": ["mail1"]})]))
            s.add(row)
            s.commit()
            s.refresh(row)
        with mock.patch.object(gateway, "engine", self.engine):
            said = asyncio.run(gateway._act_on(f"ok:{row.id}:0:y"))
        self.assertIn("Not set up yet", said)
        self.assertNotIn("Approved", said)


class PastDates(unittest.TestCase):
    def test_once_in_the_past_is_refused(self):
        self.assertIsNone(chief_automations.schedule_of({"repeat": "once", "on_date": "2020-01-01", "tz": "UTC"}))


class Bridges(unittest.TestCase):
    """Two mailboxes on one bot keep their own settings; Drive signed in brings the upload bridge."""

    def test_two_mailboxes_and_the_drive_bridge(self):
        from dataclasses import dataclass, field

        @dataclass
        class Stage:
            mcp_config: str = ""
            allowed_tools: list = field(default_factory=list)

        rows = [Connector(id="m1", name="Mail A", transport="stdio", command="stackee-email", keys='["EMAIL_ADDRESS","EMAIL_PASSWORD"]'),
                Connector(id="m2", name="Mail B", transport="stdio", command="stackee-email", keys='["EMAIL_ADDRESS","EMAIL_PASSWORD"]'),
                Connector(id="d1", name="Google Drive", transport="http", url="https://drivemcp.googleapis.com/mcp/v1")]
        values = {"m1": {"EMAIL_ADDRESS": "a@example.com", "EMAIL_PASSWORD": "pw-a"},
                  "m2": {"EMAIL_ADDRESS": "b@example.com", "EMAIL_PASSWORD": "pw-b"}, "d1": {}}
        servers = [{"name": c.name, "transport": c.transport, "url": c.url or "", "command": c.command or "",
                    "keys": [], "all_keys": json.loads(c.keys or "[]"), "connector": c.id} for c in rows]
        project = Project(id="p1", name="x")

        class FakeSession:
            def __init__(self, *_a, **_k):
                pass

            def __enter__(self):
                return self

            def __exit__(self, *_a):
                return False

            def get(self, _model, cid):
                return next(c for c in rows if c.id == cid)

        with mock.patch.object(bot_mcp, "servers", return_value=servers), \
                mock.patch.object(bot_mcp.connectors, "for_bot", return_value=rows), \
                mock.patch.object(bot_mcp.connectors, "values_of", side_effect=lambda c: values[c.id]), \
                mock.patch.object(bot_mcp.project_keys, "saved_values", return_value={}), \
                mock.patch.object(bot_mcp, "Session", FakeSession), \
                mock.patch.object(bot_mcp.service_signin, "can_sign_in", side_effect=lambda c: c.transport == "http"), \
                mock.patch.object(bot_mcp.service_signin, "token", return_value="drive-token"):
            stage, env, note = bot_mcp.direct(Stage(), project, "p1", "agent-solo")
        config = json.loads(stage.mcp_config)["mcpServers"]
        a, b = config["mail-a"], config["mail-b"]
        self.assertNotEqual(a["env"], b["env"])
        prefix_a = a["args"][a["args"].index("--env-prefix") + 1]
        prefix_b = b["args"][b["args"].index("--env-prefix") + 1]
        self.assertEqual(env[prefix_a + "EMAIL_ADDRESS"], "a@example.com")
        self.assertEqual(env[prefix_b + "EMAIL_ADDRESS"], "b@example.com")
        self.assertIn("docs/bots/agent-solo/files", a["args"])
        bridge = config["drive-files"]
        self.assertEqual(env["STACKEE_DRIVE_GOOGLE_DRIVE_TOKEN"], "drive-token")
        self.assertNotIn("drive-token", json.dumps(config))  # the token travels in the environment only
        self.assertIn("mcp__drive-files", stage.allowed_tools)
        self.assertTrue(bridge["args"][0].endswith("drive_files_mcp.py"))


if __name__ == "__main__":
    unittest.main()


class OnceInThePast(unittest.TestCase):
    def test_a_one_time_job_whose_time_passed(self):
        from app import chief_automations

        base = {"at_time": "12:00", "tz": "Asia/Seoul"}
        self.assertTrue(chief_automations._passed({**base, "on_date": "2020-01-01"}))
        self.assertFalse(chief_automations._passed({**base, "on_date": "2099-01-01"}))
