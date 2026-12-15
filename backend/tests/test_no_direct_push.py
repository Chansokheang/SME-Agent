"""Approved work always goes back as a pull request: the lead and the bots are told never to promise a push
straight to the branch, and Stackee has no such save mode."""

import unittest

from app import lead, source_repo
from app.db import SourceRepo


class NoDirectPush(unittest.TestCase):
    def test_saves_are_always_pull_requests(self):
        for mode in (None, "pr", "push", "clone"):
            row = SourceRepo(project_id="p", repo="o/r", url="u", branch="main", encrypted_token="x", save_mode=mode)
            self.assertEqual(source_repo.save_mode(row), "pr")

    def test_the_lead_is_told_not_to_promise_a_direct_push(self):
        rules = " ".join(lead.CARDS_RULES.split())
        self.assertIn("never pushed straight to the repository's branch", rules)
        self.assertIn("don't agree or promise it", rules)

    def test_the_bots_are_told_the_same(self):
        with open(source_repo.__file__, encoding="utf-8") as f:
            text = " ".join(f.read().split())
        self.assertIn("Nothing is ever pushed straight to the branch", text)


if __name__ == "__main__":
    unittest.main()
