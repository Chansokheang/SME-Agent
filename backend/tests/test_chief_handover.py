"""A team the Chief makes from a ready-made template: its card follows the new lead's work live."""

import asyncio
import json
import unittest
from types import SimpleNamespace
from unittest import mock

from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine

from app import chief, lead, main
from app.db import ChiefMessage, Project


class ReadyMadeTeam(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(self.engine)
        self.patches = [mock.patch.object(chief, "engine", self.engine), mock.patch.object(lead, "engine", self.engine)]
        for p in self.patches:
            p.start()
        card = {"type": "handover", "status": "waiting", "name": "Bakery ERP", "brief": "Set up the ERP",
                "team": "erp", "team_name": "ERP team"}
        with Session(self.engine) as s:
            s.add(ChiefMessage(id=5, role="chief", content="Here's the plan.", cards=json.dumps([card])))
            s.commit()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        self.engine.dispose()

    def test_the_card_keeps_where_the_leads_thread_starts(self):
        made = SimpleNamespace(id="p1", name="Bakery ERP", team_config='{"bots": []}')

        def create(body, session):
            session.add(Project(id="p1", name="Bakery ERP", team_config='{"bots": []}'))
            session.commit()
            return made

        with mock.patch.object(main, "create_project", side_effect=create), \
                mock.patch.object(chief, "_carry", return_value=[]), \
                mock.patch.object(lead, "start") as start, \
                mock.patch.object(lead, "last_owner_message", return_value=42):
            asyncio.run(chief.act(5, 0, True, choice="ready"))
        start.assert_called_once()
        with Session(self.engine) as s:
            card = json.loads(s.get(ChiefMessage, 5).cards)[0]
        self.assertEqual(card["handover"], "sent")
        self.assertEqual(card["thread"], 42)
        self.assertTrue(chief.follows(card))


if __name__ == "__main__":
    unittest.main()
