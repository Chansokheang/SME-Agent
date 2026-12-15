"""Only what the owner asked for: no review or full test they didn't ask for, a lead task proven by its
own test, and restarts that wait for work in progress (GET /api/busy)."""

import unittest
from pathlib import Path
from unittest import mock

from app import chief, lead, main

ROOT = Path(__file__).resolve().parents[2]


class OnlyAsked(unittest.TestCase):
    def test_the_lead_adds_no_check_task_by_itself(self):
        source = (ROOT / "backend" / "app" / "lead.py").read_text(encoding="utf-8")
        self.assertIn("Do what the owner asked, nothing more", source)
        self.assertNotIn("end the code tasks with a check task", source)
        self.assertIn("never start a review, a check or a test run they didn't ask for", source)

    def test_a_lead_task_skips_the_full_end_of_turn_test(self):
        hook = (ROOT / "pipeline" / "templates" / "workspace" / ".claude" / "hooks" / "check_stage.py").read_text(encoding="utf-8")
        self.assertIn('if done and os.environ.get("GAGESITE_LEAD_TASK") != "1":', hook)
        self.assertTrue(lead.TASK_OPENING.match(lead.TASK_OPENS + " Fix moving a figure"))

    def test_the_bug_fix_runs_only_its_own_test(self):
        skill = (ROOT / "pipeline" / "stages" / "04-build" / "skills" / "fix-reported-bugs.md").read_text(encoding="utf-8")
        self.assertIn("the one test that covers this bug", skill)
        self.assertNotIn("Run `site:typecheck` and `site:check` and quote", skill)


class Busy(unittest.TestCase):
    def test_says_who_is_working(self):
        with mock.patch.object(chief, "busy", return_value=True), mock.patch.object(lead, "busy", return_value=False):
            got = main.busy_now()
        self.assertFalse(got["idle"])
        self.assertIn("The Chief is answering", got["busy"])


if __name__ == "__main__":
    unittest.main()
