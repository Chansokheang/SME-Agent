"""The sidebar's Activity and Files (hub.py): what they list, from files and history already stored."""

import json
import tempfile
import unittest
from datetime import timedelta
from pathlib import Path
from unittest import mock

from sqlmodel import Session, SQLModel, create_engine

from app import hub
from app.db import Automation, ChiefMessage, LeadTask, Project, Run, utcnow


class Hub(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://")
        SQLModel.metadata.create_all(self.engine)
        self.session = Session(self.engine)
        self.session.add(Project(id="p1", name="Cafe", stage_key="01-scope"))
        self.session.commit()

    def tearDown(self):
        self.session.close()

    def test_activity_lists_tasks_routines_and_failed_runs_latest_first(self):
        now = utcnow()
        self.session.add(LeadTask(project_id="p1", request="r", title="Fix the menu", detail="d", bot="b", status="done",
                                  finished_at=now - timedelta(hours=3)))
        self.session.add(LeadTask(project_id="p1", request="r", title="Old one", detail="d", bot="b", status="done",
                                  finished_at=now - timedelta(days=30)))
        self.session.add(Automation(project_id="p1", bot="b", name="Price watch", instruction="i",
                                    history=json.dumps([{"at": (now - timedelta(hours=1)).isoformat(), "status": "sent", "note": ""}])))
        self.session.add(Run(project_id="p1", stage_key="04-build", status="failed", error="claude exited with code 1",
                             finished_at=now - timedelta(hours=2)))
        self.session.add(Run(project_id="p1", stage_key="04-build", status="failed", error="Server restarted during the run",
                             finished_at=now - timedelta(hours=2)))
        self.session.commit()
        items = hub.activity(self.session)
        self.assertEqual([i["kind"] for i in items], ["routine", "run_failed", "task_done"])
        self.assertEqual(items[0]["project"], "Cafe")

    def test_teams_and_the_assistant_apart(self):
        now = utcnow()
        self.session.add(Project(id="b1", name="Price watcher", stage_key="agent-solo", solo_bot="lib-1"))
        self.session.add(LeadTask(project_id="p1", request="r", title="Fix the menu", detail="d", bot="b", status="done",
                                  finished_at=now - timedelta(hours=3)))
        self.session.add(Automation(project_id="b1", bot="agent-solo", name="Check prices", instruction="i",
                                    history=json.dumps([{"at": (now - timedelta(hours=1)).isoformat(), "status": "sent"}])))
        self.session.add(ChiefMessage(role="chief", content="Here it is", created_at=now - timedelta(hours=2),
                                      files=json.dumps([{"name": "Report.pdf", "file": "x-Report.pdf"}])))
        self.session.add(ChiefMessage(role="update", content="", created_at=now - timedelta(hours=4),
                                      cards=json.dumps([{"type": "brief", "mode": "daily", "items": []}])))
        self.session.add(ChiefMessage(role="chief", content="Just an answer", created_at=now - timedelta(hours=5)))
        self.session.commit()
        items = hub.activity(self.session)
        self.assertEqual([(i["side"], i["title"]) for i in items], [
            ("assistant", "Check prices"), ("assistant", "Made Report.pdf"), ("team", "Fix the menu"),
            ("assistant", "Sent your daily brief")])

    def test_files_skip_text_copies_and_list_latest_first(self):
        with tempfile.TemporaryDirectory() as folder:
            chief_files, team = Path(folder) / "chief", Path(folder) / "team"
            (team / "docs" / "chat-files").mkdir(parents=True)
            chief_files.mkdir()
            (chief_files / "abc123-plan.pdf").write_bytes(b"%PDF")
            (team / "docs" / "chat-files" / "def456-menu.docx").write_bytes(b"x")
            (team / "docs" / "chat-files" / "def456-menu.docx.text.md").write_text("words")
            with mock.patch("app.chief.FILES", chief_files), mock.patch("app.workspace.workspace_path", return_value=team):
                found = hub.files(self.session)
        names = sorted(f["name"] for f in found)
        self.assertEqual(names, ["menu.docx", "plan.pdf"])
        self.assertEqual({f["source"] for f in found}, {"chief", "team"})


if __name__ == "__main__":
    unittest.main()
