"""A repository the owner links in the team chat, connected with their GitHub connector's token (lead.py)."""

import tempfile
import unittest
from pathlib import Path
from unittest import mock

from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine, select

from app import custom_bots, github, lead, main, source_repo, workspace
from app.db import Message, Project, SourceRepo

P = "proj-repo"
TEAM = [{"key": "agent-github", "name": "GitHub bot"}]
FOUND = {"repo": "Owner/qasql-studio", "url": "https://github.com/Owner/qasql-studio", "branch": "main",
         "can_push": True}


class RepoFromConnector(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(self.engine)
        self._dir = tempfile.TemporaryDirectory()
        workspace._folders[P] = Path(self._dir.name)
        lead._repo_tried.clear()
        self.token = "token-from-connector"
        self.patches = [mock.patch.object(lead, "engine", self.engine),
                        mock.patch.object(source_repo, "engine", self.engine),
                        mock.patch.object(main, "account_token", lambda session: (self.token, None)),
                        mock.patch.object(custom_bots, "tools", lambda project, key: {"github": True}),
                        mock.patch.object(github, "check_source", mock.Mock(return_value=FOUND)),
                        mock.patch.object(github, "clone", mock.Mock(return_value="abc123")),
                        mock.patch.object(github, "changes", lambda path: [])]
        for p in self.patches:
            p.start()
        with Session(self.engine) as s:
            s.add(Project(id=P, name="qasql-studio README"))
            s.add(Message(project_id=P, stage_key=lead.LEAD, role="user",
                          content="- Repository: https://github.com/Owner/qasql-studio.git\n- Rewrite the README"))
            s.commit()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        workspace._folders.pop(P, None)
        self._dir.cleanup()
        self.engine.dispose()

    def run_it(self):
        with Session(self.engine) as s:
            lead._connect_named_repo(P, s.get(Project, P), TEAM)

    def notes(self):
        with Session(self.engine) as s:
            return [m.content for m in s.exec(select(Message).where(Message.role == "assistant")).all()]

    def test_the_linked_repository_is_connected_without_asking_for_a_token(self):
        self.run_it()
        github.check_source.assert_called_once_with("Owner/qasql-studio", "token-from-connector")
        with Session(self.engine) as s:
            row = s.get(SourceRepo, P)
            self.assertEqual((row.repo, row.branch, row.can_push), ("Owner/qasql-studio", "main", True))
            self.assertNotIn("token-from-connector", row.encrypted_token)
        self.assertIn("with the token in your GitHub connector", self.notes()[-1])
        self.run_it()  # connected: nothing again
        github.check_source.assert_called_once()

    def test_without_a_token_the_card_still_asks(self):
        self.token = ""
        self.run_it()
        with Session(self.engine) as s:
            self.assertIsNone(s.get(SourceRepo, P))
        self.assertEqual(self.notes(), [])

    def test_a_refusal_is_said_once(self):
        github.check_source.side_effect = github.GitHubError("GitHub can't find Owner/qasql-studio with this token.")
        self.run_it()
        self.run_it()
        self.assertEqual(len(self.notes()), 1)
        self.assertIn("it didn't work: GitHub can't find", self.notes()[0])

    def test_the_link_reader(self):
        self.assertEqual(source_repo.named_repo("git@github.com:me/repo.git now"), "me/repo")
        self.assertEqual(source_repo.named_repo("(https://github.com/x/y/tree/main)"), "x/y")
        self.assertIsNone(source_repo.named_repo("no link here"))


if __name__ == "__main__":
    unittest.main()
