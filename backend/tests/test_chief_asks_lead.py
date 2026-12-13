"""The Chief asks a team's lead by itself (no OK from the owner) and shows the exchange in its card."""

import json
import time
import unittest
from unittest import mock

from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine, select

from app import chief, lead
from app.db import ChiefMessage, Project


class AsksLead(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(self.engine)
        self.patches = [mock.patch.object(chief, "engine", self.engine), mock.patch.object(lead, "engine", self.engine)]
        for p in self.patches:
            p.start()
        with Session(self.engine) as s:
            s.add(Project(id="meal", name="Meal Split"))
            s.add(Project(id="solo", name="Bot", solo_bot="bot-1"))
            s.commit()
        chief._lead_jobs.clear()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        self.engine.dispose()

    def card(self, action):
        with Session(self.engine) as s:
            return chief._card(s, action)

    def test_card_starts_working_without_buttons(self):
        card = self.card({"type": "ask_lead", "project": "meal", "question": "How is it going?"})
        self.assertEqual((card["status"], card["asked"]), ("done", "working"))
        self.assertEqual(card["turns"], [{"who": "chief", "text": "How is it going?"}])
        self.assertEqual(card["bot_name"], "Meal Split lead")

    def test_unclear_asks_make_no_card(self):
        self.assertIsNone(self.card({"type": "ask_lead", "project": "meal", "question": " "}))
        self.assertIsNone(self.card({"type": "ask_lead", "project": "nope", "question": "x"}))
        self.assertIsNone(self.card({"type": "ask_lead", "project": "solo", "question": "x"}))

    def test_the_answer_comes_back_into_the_card(self):
        card = self.card({"type": "ask_lead", "project": "meal", "question": "How is it going?"})
        with Session(self.engine) as s:
            row = ChiefMessage(role="chief", content="Asking the lead.", cards=json.dumps([card]))
            s.add(row)
            s.commit()
            mid = row.id
        with mock.patch.object(lead, "answer_chief", return_value="Built; waiting for your OK to go online.") as asked:
            self.assertTrue(chief._collect())  # asked now: still working
            for _ in range(50):
                if chief._lead_jobs[(mid, 0)].done():
                    break
                time.sleep(0.02)
            self.assertFalse(chief._collect())
        asked.assert_called_once_with("meal", "How is it going?")
        with Session(self.engine) as s:
            got = json.loads(s.get(ChiefMessage, mid).cards)[0]
        self.assertEqual(got["asked"], "answered")
        self.assertEqual(got["turns"][-1], {"who": "bot", "text": "Built; waiting for your OK to go online.", "failed": False})
        taken = chief._next_answered()
        self.assertEqual((taken["message"], taken["index"]), (mid, 0))

    def test_ask_bot_question_is_marked_auto_and_job_is_not(self):
        bot = {"id": "bot-1", "name": "Helper", "does": "", "color": "", "character": "", "project": "solo"}
        with mock.patch.object(chief, "_askable", return_value=[bot]):
            asked = self.card({"type": "ask_bot", "bot": "bot-1", "task": "What did you find?", "only_asking": True})
            job = self.card({"type": "ask_bot", "bot": "bot-1", "task": "Fix the bug"})
        self.assertTrue(asked.get("auto"))
        self.assertNotIn("auto", job)


class LeadAnswersReadOnly(unittest.TestCase):
    def test_answer_uses_the_board_and_changes_nothing(self):
        engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(engine)
        team = [{"key": "04-build", "name": "Build team", "status": "active"}]
        with mock.patch.object(lead, "engine", engine), mock.patch.object(lead, "_team", return_value=team), \
                mock.patch.object(lead, "save_roster", return_value=""), \
                mock.patch.object(lead, "_brain", return_value="All good.") as brain:
            with Session(engine) as s:
                s.add(Project(id="meal", name="Meal Split"))
                s.commit()
            self.assertEqual(lead.answer_chief("meal", "How is it going?"), "All good.")
            prompt = brain.call_args.args[1]
            self.assertIn("change nothing", prompt)
            self.assertIn("How is it going?", prompt)
            with Session(engine) as s:
                self.assertEqual(s.exec(select(lead.LeadTask)).all(), [])
        engine.dispose()


if __name__ == "__main__":
    unittest.main()
