"""The Chief suggests a skill with a job for one of the owner's bots when the bot has none for it: the
owner reads it on the card, and on yes the bot keeps it."""

import asyncio
import json
import shutil
import tempfile
import unittest
from unittest import mock

from sqlmodel import Session, SQLModel, create_engine

from app import bot_skills, chief, main, skill_library
from app.db import ChiefMessage, Project

PDF = {"name": "pdf-invoices", "description": "Make PDF invoices", "body": "---\nname: pdf-invoices\n---\n# PDF", "source": "https://github.com/a/b/blob/main/pdf/SKILL.md"}
HAVE = {"name": "have-it", "description": "Already there", "body": "---\nname: have-it\n---\n# Have", "source": "https://github.com/a/b/blob/main/have/SKILL.md"}


def fetch(link: str) -> dict:
    for skill in (PDF, HAVE):
        if link == skill["source"]:
            return dict(skill)
    raise ValueError("That page isn't a SKILL.md.")


class TaskSkills(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.mkdtemp()
        self.engine = create_engine(f"sqlite:///{self.folder}/test.db", connect_args={"check_same_thread": False})
        SQLModel.metadata.create_all(self.engine)
        self.patches = [mock.patch.object(chief, "engine", self.engine), mock.patch.object(skill_library, "fetch", fetch)]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        self.engine.dispose()
        shutil.rmtree(self.folder, ignore_errors=True)

    def bot(self, server: bool = False) -> Project:
        config = {"bots": [{"key": "agent-solo", "skills": [{"name": "have-it", "body": HAVE["body"]}]}],
                  "view": {"custom": [{"id": "agent-solo", "name": "Server bot" if server else "Site bot"}],
                           "tools": {"agent-solo": {"server": server}},
                           "skills": {"agent-solo": [{"id": "s1", "name": "have-it", "body": HAVE["body"], "enabled": True}]}}}
        with Session(self.engine) as s:
            project = Project(name="Site bot", solo_bot=f"lib-{server}", team_config=json.dumps(config))
            s.add(project)
            s.commit()
            s.refresh(project)
            return project

    def test_a_job_with_a_new_skill_waits_and_shows_it(self):
        project = self.bot()
        with Session(self.engine) as s:
            card = chief._ask_card(s, {"bot": project.solo_bot, "task": "Make a PDF invoice",
                                       "skills": [PDF["source"], HAVE["source"], "https://example.com/x"]})
        self.assertEqual([x["name"] for x in card["skills"]], ["pdf-invoices"])  # not the one it has
        self.assertEqual(len(card["skill_problems"]), 1)
        self.assertFalse(card.get("auto"))

    def test_a_server_bot_job_with_a_skill_still_waits(self):
        project = self.bot(server=True)
        with Session(self.engine) as s:
            self.assertFalse(chief._ask_card(s, {"bot": project.solo_bot, "task": "x", "skills": [PDF["source"]]}).get("auto"))
            self.assertTrue(chief._ask_card(s, {"bot": project.solo_bot, "task": "x"}).get("auto"))

    def test_a_question_never_brings_skills(self):
        project = self.bot()
        with Session(self.engine) as s:
            card = chief._ask_card(s, {"bot": project.solo_bot, "task": "How is it going?", "only_asking": True,
                                       "skills": [PDF["source"]]})
        self.assertTrue(card["auto"])
        self.assertNotIn("skills", card)

    def test_add_own_keeps_the_settings_list_and_the_runs_in_step(self):
        project = self.bot()
        self.assertEqual(bot_skills.add_own(project, "agent-solo", [PDF, HAVE, PDF]), ["pdf-invoices"])
        config = json.loads(project.team_config)
        self.assertEqual([x["name"] for x in config["view"]["skills"]["agent-solo"]], ["have-it", "pdf-invoices"])
        self.assertEqual([x["name"] for x in config["bots"][0]["skills"]], ["have-it", "pdf-invoices"])
        self.assertEqual(bot_skills.names(project, "agent-solo"), ["have-it", "pdf-invoices"])

    def test_yes_adds_the_skill_then_sends_the_job(self):
        project = self.bot()
        with Session(self.engine) as s:
            card = chief._ask_card(s, {"bot": project.solo_bot, "task": "Make a PDF invoice", "skills": [PDF["source"]]})
            row = ChiefMessage(role="chief", content="Asking the Site bot.", cards=json.dumps([card]))
            s.add(row)
            s.commit()
            s.refresh(row)
            message_id = row.id
        seen = {}

        async def send(project_id, key, body, session):
            seen["skills"] = bot_skills.names(session.get(Project, project_id), key)  # already there when it runs
            return {"run_id": "run-1"}

        with mock.patch.object(main, "send_message", send), mock.patch.object(chief, "_watch_soon", lambda: None):
            asyncio.run(chief.act(message_id, 0, True))
        self.assertEqual(seen["skills"], ["have-it", "pdf-invoices"])
        with Session(self.engine) as s:
            done = json.loads(s.get(ChiefMessage, message_id).cards)[0]
        self.assertEqual(done["status"], "done")
        self.assertIn("Added pdf-invoices to its skills.", done["result"])


if __name__ == "__main__":
    unittest.main()
