"""Feature tests (pipeline/templates/workspace/.claude/hooks/feature_tests.py) and their report in the app."""

import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from app import site_runner, stages, workspace

HOOK = Path(__file__).resolve().parents[2] / "pipeline/templates/workspace/.claude/hooks/feature_tests.py"


def load_hook(root: Path):
    spec = importlib.util.spec_from_file_location("feature_tests_under_test", HOOK)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    module.ROOT, module.DOCS = root, root / "docs"
    module.TESTS, module.REPORT, module.SHOTS = root / "tests/features", root / "docs/04-features.json", root / "docs/04-screens"
    return module


PLAN = {"features": [{"id": "F1", "name": "Sign in", "priority": "must", "done_when": ["I can sign in"]},
                     {"id": "F2", "name": "Split", "priority": "must", "done_when": ["3 people share 100"]},
                     {"id": "F3", "name": "Export", "priority": "could"}]}


class Hook(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.root = Path(self.dir.name)
        (self.root / "docs").mkdir()
        (self.root / "docs/01-scope.json").write_text(json.dumps(PLAN), encoding="utf-8")
        self.hook = load_hook(self.root)

    def tearDown(self):
        self.dir.cleanup()

    def test_only_must_features_need_a_test(self):
        self.assertEqual([f["id"] for f in self.hook.must_features()], ["F1", "F2"])

    def test_a_landing_page_needs_none(self):
        (self.root / "docs/04-setup.json").write_text(json.dumps({"setup": "landing"}), encoding="utf-8")
        self.assertEqual(self.hook.must_features(), [])

    def test_missing_tests_are_problems(self):
        found = self.hook.run_all(browser=None, base="http://x", accounts=[], login_path="/login")
        self.assertEqual([m["feature"] for m in found["missing"]], ["F1", "F2"])
        self.assertEqual(len(found["problems"]), 2)
        self.assertIn("has no feature test", found["problems"][0]["problem"])
        report = json.loads((self.root / "docs/04-features.json").read_text(encoding="utf-8"))
        self.assertEqual(len(report["missing"]), 2)

    def test_skipped_counts_as_covered_and_a_broken_file_fails(self):
        tests = self.root / "tests/features"
        tests.mkdir(parents=True)
        (tests / "F1.py").write_text('FEATURE = "F1"\nSKIP = "Needs the owner\'s own key"\n', encoding="utf-8")
        (tests / "F2.py").write_text('FEATURE = "F2"\nthis is not python\n', encoding="utf-8")
        found = self.hook.run_all(browser=None, base="http://x", accounts=[], login_path="/login")
        by = {r["file"]: r for r in found["results"]}
        self.assertEqual(by["F1.py"]["status"], "skipped")
        self.assertEqual(by["F2.py"]["status"], "failed")
        self.assertEqual([m["feature"] for m in found["missing"]], ["F2"])  # its file didn't load


class Report(unittest.TestCase):
    def test_read_features_names_each_feature(self):
        with tempfile.TemporaryDirectory() as root, mock.patch.object(workspace, "workspace_path", lambda pid: Path(root)):
            (Path(root) / "docs").mkdir()
            (Path(root) / "docs/01-scope.json").write_text(json.dumps(PLAN), encoding="utf-8")
            (Path(root) / "docs/04-features.json").write_text(json.dumps({
                "checked_at": 1, "results": [{"file": "F1.py", "feature": "F1", "status": "passed", "proves": ["I can sign in"]},
                                             {"file": "F2.py", "feature": "F2", "status": "failed", "problem": "Shows 33,333"}],
                "missing": []}), encoding="utf-8")
            got = site_runner.read_features("p")
        self.assertEqual((got["passed"], got["failed"]), (1, 1))
        self.assertEqual([r["name"] for r in got["results"]], ["Sign in", "Split"])

    def test_builders_may_run_them(self):
        self.assertIn("Bash(npm run site:features)", stages.STAGES_BY_KEY["04-build"].allowed_tools)
        self.assertIn("Bash(npm run site:features)", stages.BUILD_ROLES["dev"].allowed_tools)
        self.assertIn("Bash(npm run site:features)", stages.BUILD_ROLES["qa"].allowed_tools)


if __name__ == "__main__":
    unittest.main()
