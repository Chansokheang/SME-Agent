"""What a restart cuts off is picked up at start: the Chief's unanswered message, the lead's undecided
follow-ups and a finished request's answer (the always-on agent's inbox as its source of truth)."""

import asyncio
import json
import unittest
from datetime import timedelta
from unittest import mock

from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine

from app import chief, lead
from app.db import ChiefMessage, LeadTask, Message, Project, utcnow


class Base(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(self.engine)
        self.patches = [mock.patch.object(chief, "engine", self.engine), mock.patch.object(lead, "engine", self.engine)]
        for p in self.patches:
            p.start()
        lead._inbox.clear()
        lead._next_up.clear()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        lead._inbox.clear()
        lead._next_up.clear()
        chief._busy = False
        self.engine.dispose()


class ChiefResumes(Base):
    def resume(self) -> bool:
        async def go():
            with mock.patch.object(chief, "_answer_soon", mock.AsyncMock()) as answer:
                started = chief.resume()
                await asyncio.sleep(0)
                return started, answer.await_count

        started, awaited = asyncio.run(go())
        chief._busy = False
        return started and awaited == 1

    def add(self, role, at=None):
        with Session(self.engine) as s:
            s.add(ChiefMessage(role=role, content="x", created_at=at or utcnow()))
            s.commit()

    def test_an_unanswered_message_is_answered_after_a_restart(self):
        self.add("chief")
        self.add("user")
        self.add(chief.UPDATE)  # a team's update came after it: still the owner's turn to be answered
        self.assertTrue(self.resume())

    def test_nothing_to_answer(self):
        self.assertFalse(self.resume())  # an empty chat
        self.add("user")
        self.add("chief")
        self.assertFalse(self.resume())

    def test_an_old_message_isnt_answered_out_of_the_blue(self):
        self.add("user", at=utcnow() - timedelta(days=2))
        self.assertFalse(self.resume())


class LeadResumes(Base):
    def setUp(self):
        super().setUp()
        with Session(self.engine) as s:
            s.add(Project(id="p", name="Shop", team_config='{"bots": []}'))
            s.commit()

    def test_save_state_keeps_what_it_doesnt_show(self):
        lead.save_state("p", next_up=["05-review"])
        lead.save_state("p", status="working")
        with Session(self.engine) as s:
            kept = json.loads(s.get(Project, "p").lead_state)
        self.assertEqual((kept["next_up"], kept["status"]), (["05-review"], "working"))

    def test_undecided_reports_come_back_after_a_restart(self):
        lead.save_state("p", next_up=["05-review"])
        started = []
        with mock.patch.object(lead, "_run", started.append):
            self.assertEqual(lead.requeue(), ["p"])
        self.assertEqual(lead._next_up["p"], ["05-review"])
        self.assertEqual(started, ["p"])

    def test_a_finished_request_without_its_answer_gets_one(self):
        with Session(self.engine) as s:
            s.add(Message(project_id="p", stage_key=lead.LEAD, role="user", content="Add a page",
                          created_at=utcnow() - timedelta(minutes=10)))
            s.add(LeadTask(project_id="p", request="Add a page", title="Add it", detail="", bot="04-build",
                           status="done", created_at=utcnow() - timedelta(minutes=9),
                           finished_at=utcnow() - timedelta(minutes=1)))
            s.commit()
        started = []
        with mock.patch.object(lead, "_run", started.append):
            self.assertEqual(lead.requeue(), ["p"])
        self.assertEqual(started, ["p"])

    def test_a_report_is_read_back_from_the_chat(self):
        with Session(self.engine) as s:
            s.add(Message(project_id="p", stage_key=lead.LEAD, role="assistant", content="3 findings left.",
                          steps=json.dumps([{"t": "lead", "kind": "from_bot", "bot": "05-review"}])))
            s.add(LeadTask(project_id="p", request="r", title="Re-check", detail="", bot="05-review", status="done"))
            s.commit()
        self.assertEqual(lead._last_report("p", "05-review"), ("Re-check", "3 findings left."))
        self.assertEqual(lead._last_report("p", "04-build"), ("", ""))


if __name__ == "__main__":
    unittest.main()
