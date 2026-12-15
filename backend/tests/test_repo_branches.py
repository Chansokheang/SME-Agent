"""The branch chip's data (repo_branches.py): the team's branch first, bots' pull-request branches named,
recent saves tied to the bot whose pull request they came from, and GitHub failing without breaking it."""

import unittest
from datetime import datetime, timezone
from unittest import mock

from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine

from app import github, repo_branches, secrets_store
from app.db import Project, PullRequest, SourceRepo

BRANCHES = [{"name": "main"}, {"name": "dev"}, {"name": "stackee/fix-login-1214-101010"}, {"name": "Alpha"},
            {"name": "stackee/other-team-1201-090000"}]
COMMITS = [
    {"sha": "a" * 40, "html_url": "https://github.com/o/r/commit/aaa",
     "commit": {"message": "Fix the login page (#7)\n\nLonger text", "author": {"name": "Owner", "date": "2026-12-14T01:00:00Z"}},
     "author": {"login": "owner"}},
    {"sha": "b" * 40, "html_url": "https://github.com/o/r/commit/bbb",
     "commit": {"message": "Merge pull request #8 from o/stackee/x\n\nAdd tests", "author": {"name": "Owner", "date": "2026-12-13T01:00:00Z"}},
     "author": None},
    {"sha": "c" * 40, "html_url": "https://github.com/o/r/commit/ccc",
     "commit": {"message": "Hand edit", "author": {"name": "Someone", "date": "2026-12-12T01:00:00Z"}}, "author": None},
    {"sha": "d" * 40, "html_url": "https://github.com/o/r/commit/ddd",
     "commit": {"message": "Update the menu", "author": {"name": "Stackee", "email": github.AUTHOR[1], "date": "2026-12-11T01:00:00Z"}},
     "author": None},
    {"sha": "e" * 40, "html_url": "https://github.com/o/r/commit/eee",  # PR #8's own commit, under its merge
     "commit": {"message": "Add tests", "author": {"name": "Stackee", "email": github.AUTHOR[1], "date": "2026-12-10T01:00:00Z"}},
     "author": None},
]


def prs():
    return [
        PullRequest(id=1, project_id="p", source="repo", bot="agent-fixer", repo="o/r", number=7, url="https://github.com/o/r/pull/7",
                    base="main", head="stackee/old", title="Fix", state="merged"),
        PullRequest(id=2, project_id="p", source="repo", bot="agent-github", repo="o/r", number=8, url="https://github.com/o/r/pull/8",
                    base="main", head="stackee/x", title="Tests", state="merged", head_sha="e" * 40),
        PullRequest(id=3, project_id="p", source="repo", bot="agent-fixer", repo="o/r", number=9, url="https://github.com/o/r/pull/9",
                    base="main", head="stackee/fix-login-1214-101010", title="Login", state="open"),
    ]


ROW = SourceRepo(project_id="p", repo="o/r", url="https://github.com/o/r", branch="main", encrypted_token="x")


class Build(unittest.TestCase):
    def test_other_teams_bot_branches_are_hidden(self):
        names = [b["name"] for b in repo_branches.build(ROW, prs(), BRANCHES, COMMITS)["branches"]]
        self.assertNotIn("stackee/other-team-1201-090000", names)

    def test_team_branch_first_then_bot_branches_then_by_name(self):
        out = repo_branches.build(ROW, prs(), BRANCHES, COMMITS)
        names = [b["name"] for b in out["branches"]]
        self.assertEqual(names, ["main", "stackee/fix-login-1214-101010", "Alpha", "dev"])
        self.assertTrue(out["branches"][0]["current"])
        self.assertEqual(out["branches"][1]["bot"], "agent-fixer")
        self.assertEqual(out["branches"][1]["pr_url"], "https://github.com/o/r/pull/9")
        self.assertIsNone(out["branches"][2]["bot"])

    def test_recent_saves_are_only_the_teams_one_line_per_pull_request(self):
        recent = repo_branches.build(ROW, prs(), BRANCHES, COMMITS)["recent"]
        # The hand edit isn't the team's; PR #8's own commit is folded into its merge.
        self.assertEqual([r["short"] for r in recent], ["aaaaaaa", "bbbbbbb", "ddddddd"])
        self.assertEqual([r["bot"] for r in recent], ["agent-fixer", "agent-github", None])
        self.assertEqual(recent[0]["message"], "Fix")  # the pull request's title
        self.assertEqual(recent[2]["message"], "Update the menu")
        self.assertEqual({r["author"] for r in recent}, {"Stackee"})

    def test_team_branch_listed_even_when_github_lists_nothing(self):
        out = repo_branches.build(ROW, [], [], [])
        self.assertEqual(out["branches"], [{"name": "main", "current": True, "bot": None, "pr_url": None}])


class Route(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(self.engine)
        repo_branches._cache.clear()

    def tearDown(self):
        self.engine.dispose()

    def call(self, fresh=False):
        with Session(self.engine) as s:
            return repo_branches.repo_branches("p", fresh=fresh, session=s)

    def add_repo(self):
        with Session(self.engine) as s:
            s.add(Project(id="p", name="P"))
            s.add(SourceRepo(project_id="p", repo="o/r", url="https://github.com/o/r", branch="main",
                             encrypted_token=secrets_store.encrypt("ghp_test")))
            s.commit()

    def test_no_repository(self):
        with Session(self.engine) as s:
            s.add(Project(id="p", name="P"))
            s.commit()
        self.assertFalse(self.call()["connected"])

    def test_reads_github_once_then_uses_the_cache(self):
        self.add_repo()
        with mock.patch.object(repo_branches, "_fetch", return_value=(BRANCHES, COMMITS)) as fetch:
            first = self.call()
            second = self.call()
            self.assertEqual(fetch.call_count, 1)
            self.call(fresh=True)
            self.assertEqual(fetch.call_count, 2)
        self.assertEqual(first, second)
        self.assertEqual(first["branch"], "main")
        self.assertNotIn("ghp_test", str(first))

    def test_github_failing_still_shows_the_team_branch(self):
        self.add_repo()
        with mock.patch.object(repo_branches, "_fetch", side_effect=github.GitHubError("GitHub couldn't be reached.")):
            out = self.call()
        self.assertEqual(out["error"], "GitHub couldn't be reached.")
        self.assertEqual(out["branches"][0]["name"], "main")
        self.assertEqual(out["recent"], [])
        self.assertEqual(repo_branches._cache, {})  # a failure isn't kept

    def test_fetch_asks_github_for_branches_and_commits_with_the_token(self):
        row = SourceRepo(project_id="p", repo="o/r", url="u", branch="feature/a b", encrypted_token=secrets_store.encrypt("ghp_test"),
                         connected_at=datetime(2026, 12, 13, 13, 57, tzinfo=timezone.utc))
        with mock.patch.object(github, "_call", side_effect=[BRANCHES, COMMITS]) as call:
            branches, commits = repo_branches._fetch(row)
        self.assertEqual((branches, commits), (BRANCHES, COMMITS))
        self.assertIn("/repos/o/r/branches", call.call_args_list[0].args[1])
        self.assertIn("sha=feature%2Fa%20b", call.call_args_list[1].args[1])
        self.assertIn("since=2026-12-13T13:57:00Z", call.call_args_list[1].args[1])
        self.assertEqual(call.call_args_list[0].args[2], "ghp_test")


if __name__ == "__main__":
    unittest.main()
