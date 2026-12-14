"""The stage hook's checks for the plan's won't-do list (01-scope) and the build's small pieces (04-build)."""

import contextlib
import importlib.util
import io
import json
import tempfile
import unittest
from pathlib import Path

from app.scope import validate_scope

HOOKS = Path(__file__).resolve().parents[2] / "pipeline" / "templates" / "workspace" / ".claude" / "hooks"
spec = importlib.util.spec_from_file_location("check_stage_under_test", HOOKS / "check_stage.py")
check_stage = importlib.util.module_from_spec(spec)
spec.loader.exec_module(check_stage)


def ready_scope(**changes) -> dict:
    """A plan that passes every "ready" check."""
    scope = {
        "version": 1, "status": "ready",
        "business": {"name": "Cafe Sol"},
        "brief": {
            "main_action": {"label": "Request a table", "why": "Most guests book"},
            "goals": [{"goal": "Online bookings", "measure": "20 a month"}],
            "economics": {"expected_return": "About 300,000 won a month"},
            "discovery": [{"channel": "Naver Place", "action": "Link the site"}],
            "launch": {"timeline": [{"step": "Launch", "when": "Week 2", "who": "Stackee"}]},
        },
        "pages": [{"name": "Home", "path": "/"}, {"name": "Book", "path": "/book"}],
        "features": [
            {"id": "F1", "name": "Menu", "priority": "must", "done_when": ["I see the menu"]},
            {"id": "F2", "name": "Bookings", "priority": "must", "done_when": ["I get an email for each request"]},
            {"id": "F3", "name": "Gift cards", "priority": "could"},
        ],
        "flows": [{"id": "FL1", "name": "Book a table", "role": "Visitor", "features": ["F1", "F2"], "steps": [],
                   "problems": []}],
        "permissions": [{"action": "Request a table", "roles": ["Visitor"]}],
        "content_checklist": [{"item": "Logo", "status": "needed"}],
        "program_access": {"needed": False},
        "not_doing": ["No online payment: guests pay at the cafe"],
        "open_questions": [],
    }
    scope.update(changes)
    return scope


class Workspace(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.root = Path(self.dir.name)
        (self.root / "docs").mkdir()
        self.old_root = check_stage.ROOT
        check_stage.ROOT = self.root

    def tearDown(self):
        check_stage.ROOT = self.old_root
        self.dir.cleanup()

    def write(self, name: str, data) -> None:
        path = self.root / "docs" / name
        path.write_text(data if isinstance(data, str) else json.dumps(data), encoding="utf-8")

    def blocked(self, check) -> str:
        """The message the hook sends back, or "" when it lets the bot finish."""
        err = io.StringIO()
        with contextlib.redirect_stderr(err):
            try:
                check()
            except SystemExit as stop:
                self.assertEqual(stop.code, 2)
                return err.getvalue()
        return ""


class WontDo(Workspace):
    def setUp(self):
        super().setUp()
        self.write("01-scope.md", "Summary")

    def test_a_ready_plan_needs_a_wont_do_list(self):
        self.write("01-scope.json", ready_scope(not_doing=[]))
        message = self.blocked(check_stage.check_scope)
        self.assertIn("not_doing is empty", message)

    def test_a_ready_plan_with_one_passes(self):
        self.write("01-scope.json", ready_scope())
        self.assertEqual(self.blocked(check_stage.check_scope), "")

    def test_a_draft_may_leave_it_empty(self):
        self.write("01-scope.json", ready_scope(status="draft", not_doing=[]))
        self.assertEqual(self.blocked(check_stage.check_scope), "")

    def test_items_are_plain_sentences(self):
        self.write("01-scope.json", ready_scope(status="draft", not_doing=[{"item": "No payments"}]))
        self.assertIn("not_doing must be a list of plain sentences", self.blocked(check_stage.check_scope))

    def test_plans_written_before_it_still_load(self):
        old = ready_scope()
        del old["not_doing"]
        scope, errors = validate_scope(old)
        self.assertEqual(errors, [])
        self.assertEqual(scope.not_doing, [])
        self.assertEqual(validate_scope(ready_scope())[0].not_doing, ["No online payment: guests pay at the cafe"])


def piece(pid: str, feature: str = "", pages=(), checks=None, passes=False) -> dict:
    pages = list(pages)
    if checks is None:
        checks = ["site:typecheck passes"] + ([f"site:check passes for {', '.join(pages)}"] if pages else [])
    return {"id": pid, "feature": feature, "title": f"Piece {pid}", "pages": pages, "checks": checks, "passes": passes}


class Pieces(Workspace):
    PAGES = [{"path": "/", "status": "done"}, {"path": "/book", "status": "todo"}]

    def problems(self, pieces) -> list[str]:
        return check_stage.piece_problems({"pieces": pieces}, self.PAGES, ready_scope())

    def good(self) -> list[dict]:
        return [piece("P1", passes=True), piece("P2", "F1", ["/"], passes=True), piece("P3", "F2"),
                piece("P4", "F2", ["/book"])]

    def test_a_well_split_build_passes(self):
        self.assertEqual(self.problems(self.good()), [])

    def test_no_pieces_is_blocked(self):
        self.assertIn('needs a "pieces" list', self.problems([])[0])
        self.assertIn('needs a "pieces" list', check_stage.piece_problems({}, self.PAGES, ready_scope())[0])

    def test_every_must_feature_needs_a_piece(self):
        found = self.problems([p for p in self.good() if p["feature"] != "F2"])
        self.assertEqual(found, ["these must-have features have no piece: F2 (Bookings)"])

    def test_a_piece_cannot_pass_before_its_page_is_done(self):
        pieces = self.good()
        pieces[3]["passes"] = True
        self.assertTrue(any("P4 is marked passed but its pages aren't done: /book" in p for p in self.problems(pieces)))

    def test_checks_must_include_typecheck_and_the_browser_check(self):
        pieces = self.good()
        pieces[2]["checks"] = ["it works"]
        pieces[3]["checks"] = ["site:typecheck passes"]
        found = " ".join(self.problems(pieces))
        self.assertIn('P3: its checks must include "site:typecheck passes"', found)
        self.assertIn('P4 changes pages, so its checks must include "site:check passes for /book"', found)

    def test_unknown_features_pages_and_ids(self):
        pieces = self.good() + [piece("P5", "F9", ["/nowhere"]), piece("P5"), {"id": "step-6"}]
        found = " ".join(self.problems(pieces))
        self.assertIn("P5 names feature F9", found)
        self.assertIn("P5 names pages that docs/04-build.json does not list: /nowhere", found)
        self.assertIn("P5 is used twice", found)
        self.assertIn("found step-6", found)


class BuildHook(Workspace):
    def setUp(self):
        super().setUp()
        self.write("01-scope.json", ready_scope())
        self.write("04-build.json", {"status": "building", "pages": [{"path": "/", "status": "todo"},
                                                                    {"path": "/book", "status": "todo"}]})

    def test_the_build_stops_until_it_has_pieces(self):
        self.assertIn("The build's pieces need fixing", self.blocked(check_stage.check_build))

    def test_a_landing_page_has_no_pieces(self):
        self.write("04-setup.json", {"setup": "landing"})
        message = self.blocked(check_stage.check_build)
        self.assertNotIn("pieces", message)
        self.assertIn("site/package.json is missing", message)  # it went on to the next check


if __name__ == "__main__":
    unittest.main()
