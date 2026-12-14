"""Each GitHub bot works in its own copy (a git worktree of repo/): real git, on a local "GitHub"."""

import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine

from app import custom_bots, github, source_repo, workspace
from app.db import LeadTask, Project

GIT = shutil.which("git") or "git"


def git(cwd: Path, *args: str) -> str:
    return subprocess.run([GIT, "-c", "user.name=t", "-c", "user.email=t@t", *args], cwd=cwd, check=True,
                          capture_output=True, text=True).stdout.strip()


@unittest.skipUnless(shutil.which("git"), "git is needed")
class Worktrees(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        origin = self.tmp / "origin.git"
        git(self.tmp, "init", "-q", "--bare", "-b", "main", str(origin))
        seed = self.tmp / "seed"
        git(self.tmp, "clone", "-q", str(origin), str(seed))
        (seed / "README.md").write_text("old\n", encoding="utf-8")
        (seed / "app.py").write_text("print(1)\n", encoding="utf-8")
        git(seed, "add", "-A")
        git(seed, "commit", "-q", "-m", "first")
        git(seed, "push", "-q", "origin", "HEAD:main")
        self.origin, self.seed = origin, seed
        self.ws = self.tmp / "ws"
        self.ws.mkdir()
        git(self.ws, "clone", "-q", "--branch", "main", str(origin), "repo")
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(self.engine)
        with Session(self.engine) as s:
            s.add(Project(id="p", name="Team"))
            s.commit()
        self.patches = [
            mock.patch.object(workspace, "workspace_path", lambda project_id: self.ws),
            mock.patch.object(source_repo, "engine", self.engine),
            mock.patch.object(custom_bots, "tools", lambda project, key: {"github": True, "code": True}),
        ]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        self.engine.dispose()
        github.remove_tree(self.tmp)

    def test_two_bots_change_the_code_at_once_without_mixing(self):
        fixer = source_repo.work_copy("p", "agent-fixer", make=True)
        docs = source_repo.work_copy("p", "agent-docs", make=True)
        self.assertEqual(fixer, self.ws / "repo-work" / "agent-fixer")
        (fixer / "app.py").write_text("print(2)\n", encoding="utf-8")
        (docs / "README.md").write_text("new\n", encoding="utf-8")
        self.assertEqual(github.changed_paths(fixer), {"app.py"})
        self.assertEqual(github.changed_paths(docs), {"README.md"})
        self.assertEqual(github.changes(self.ws / "repo"), [])
        self.assertTrue(source_repo.waiting_anywhere("p"))

    def test_saving_from_a_bots_copy_pushes_only_its_changes(self):
        fixer = source_repo.work_copy("p", "agent-fixer", make=True)
        docs = source_repo.work_copy("p", "agent-docs", make=True)
        (fixer / "app.py").write_text("print(2)\n", encoding="utf-8")
        (docs / "README.md").write_text("new\n", encoding="utf-8")
        github.commit_push(fixer, "main", "Fix the app", "")
        git(self.seed, "pull", "-q", "origin", "main")
        self.assertEqual((self.seed / "app.py").read_text(encoding="utf-8"), "print(2)\n")
        self.assertEqual((self.seed / "README.md").read_text(encoding="utf-8"), "old\n")
        self.assertEqual(github.changed_paths(docs), {"README.md"})  # still waiting in the other copy

    def test_a_bots_copy_catches_up_with_github_while_repo_has_main_checked_out(self):
        fixer = source_repo.work_copy("p", "agent-fixer", make=True)
        (self.seed / "app.py").write_text("print(3)\n", encoding="utf-8")
        git(self.seed, "commit", "-q", "-am", "newer")
        git(self.seed, "push", "-q", "origin", "HEAD:main")
        github.back_to(fixer, "main", "")
        self.assertEqual((fixer / "app.py").read_text(encoding="utf-8"), "print(3)\n")
        self.assertEqual(git(self.ws / "repo", "branch", "--show-current"), "main")

    def test_changes_left_in_the_shared_copy_move_to_the_bot_they_belong_to(self):
        with Session(self.engine) as s:
            s.add(LeadTask(project_id="p", request="r", title="Fix the slip", detail="", bot="agent-fixer",
                           status="waiting", note="Needs your answer"))
            s.commit()
        (self.ws / "repo" / "README.md").write_text("fixed\n", encoding="utf-8")
        self.assertFalse(github.is_copy(source_repo.work_copy("p", "agent-other")))  # not its changes
        fixer = source_repo.work_copy("p", "agent-fixer")
        self.assertEqual(github.changed_paths(fixer), {"README.md"})
        self.assertEqual((fixer / "README.md").read_text(encoding="utf-8"), "fixed\n")
        self.assertEqual(github.changes(self.ws / "repo"), [])

    def test_paths_in_the_bots_copy_count_as_repository_paths(self):
        self.assertEqual(source_repo._repo_path("repo-work/agent-fixer/src/app.py"), "src/app.py")
        self.assertEqual(source_repo._repo_path("repo/src/app.py"), "src/app.py")
        self.assertEqual(source_repo._repo_path("src/app.py"), "src/app.py")


if __name__ == "__main__":
    unittest.main()
