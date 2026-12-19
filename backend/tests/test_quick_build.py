"""The quick build (docs/plans/fast-path.md), and the two questions only the owner answers."""

import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from fastapi import HTTPException

from app import chief, lead, main, site_runner, stages, workspace


class Folder(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.root = Path(self.dir.name)
        self.patch = mock.patch.object(workspace, "workspace_path", lambda pid: self.root / pid)
        self.patch.start()

    def tearDown(self):
        self.patch.stop()
        self.dir.cleanup()

    def write(self, pid: str, relative: str, text: str):
        path = self.root / pid / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")


class QuickStage(unittest.TestCase):
    def test_build_drops_the_design_guides_and_adds_quick(self):
        quick = stages.quick_stage(stages.STAGES_BY_KEY["04-build"])
        self.assertEqual(quick.variant, "quick")
        self.assertEqual(quick.prompt_files[-1], "quick.md")
        self.assertFalse(set(stages.DESIGN_GUIDES) & set(quick.prompt_files))
        self.assertIn("system.md", quick.prompt_files)
        self.assertIn("skills/secure-by-default.md", quick.prompt_files)
        self.assertLessEqual(quick.max_turns, 160)

    def test_developer_keeps_its_role_file_last(self):
        dev = stages.quick_stage(stages.BUILD_ROLES["dev"])
        self.assertEqual(dev.prompt_files[-2:], ["quick.md", "roles/dev.md"])

    def test_qa_and_twice_are_unchanged(self):
        qa = stages.BUILD_ROLES["qa"]
        self.assertIs(stages.quick_stage(qa), qa)
        once = stages.quick_stage(stages.STAGES_BY_KEY["04-build"])
        self.assertIs(stages.quick_stage(once), once)

    def test_quick_instructions_exist(self):
        text = (Path(stages.__file__).resolve().parents[2] / "pipeline/stages/04-build/quick.md").read_text(encoding="utf-8")
        self.assertIn("## Not done yet", text)


class IsQuick(Folder):
    def test_no_ui_design_is_quick(self):
        self.assertTrue(site_runner.is_quick("p"))

    def test_a_chosen_design_is_a_full_build(self):
        self.write("p", site_runner.DESIGN_TOKENS, "{}")
        self.assertFalse(site_runner.is_quick("p"))

    def test_a_landing_page_is_not_quick(self):
        self.write("p", site_runner.SETUP_JSON, json.dumps({"setup": "landing"}))
        self.assertFalse(site_runner.is_quick("p"))


class Teams(unittest.TestCase):
    def test_quick_template_is_plan_build_ship_in_a_row(self):
        team = json.loads(main.quick_template().team_config)
        self.assertEqual([(b["key"], b["needs"]) for b in team["bots"]],
                         [("01-scope", []), ("04-build", ["01-scope"]), ("05-deploy", ["04-build"])])
        self.assertIn(main.QUICK_TEMPLATE, main.BUILT_IN_TEMPLATES)

    def test_full_template_unchanged(self):
        team = json.loads(main.built_in_template().team_config)
        self.assertEqual([b["key"] for b in team["bots"]], ["01-scope", "02-database", "03-design", "04-build", "05-deploy"])

    def known(self):
        return {i: {"name": n, "does": ""} for i, n in (
            ("bot:01-scope", "Scope analyst"), ("bot:03-design", "UI designer"), ("bot:04-build", "Build team"),
            ("bot:05-deploy", "Ship Bot"), (chief.RESEARCHER, "Design researcher"), (chief.SITE_IMAGER, "Image maker"))}

    def test_quick_team_gets_no_design_helpers(self):
        bots = [{"id": "bot:01-scope", "name": "Scope analyst"}, {"id": "bot:04-build", "name": "Build team"},
                {"id": "bot:05-deploy", "name": "Ship Bot"}]
        chief._with_design_helpers(bots, self.known())
        self.assertEqual([b["id"] for b in bots], ["bot:01-scope", "bot:04-build", "bot:05-deploy"])

    def test_full_team_still_gets_them(self):
        bots = [{"id": "bot:01-scope", "name": "Scope analyst"}, {"id": "bot:03-design", "name": "UI designer"},
                {"id": "bot:04-build", "name": "Build team"}]
        chief._with_design_helpers(bots, self.known())
        ids = [b["id"] for b in bots]
        self.assertIn(chief.RESEARCHER, ids)
        self.assertIn(chief.SITE_IMAGER, ids)


class OwnersAnswers(Folder):
    PLAN = {"status": "ready", "business": {"name": "Meal Split"},
            "pages": [{"name": "Home", "path": "/", "purpose": "p"}],
            "features": [{"id": "F1", "name": "Split", "description": "d"}]}

    def plan(self, **parts):
        self.write("p", main.SCOPE_JSON, json.dumps({**self.PLAN, **parts}))
        return main.scope_artifact("p")

    def test_not_approvable_until_the_owner_answers_both(self):
        art = self.plan()
        self.assertFalse(art["approvable"])
        self.assertEqual({r["key"]: r["done"] for r in art["required"]}, {"pages": True, "features": True,
                                                                          "database": False, "api": False})

    def test_a_bot_setting_the_flag_alone_isnt_enough(self):
        art = self.plan(data_storage={"needs_database": True, "why": "keeps meals"},
                        program_access={"needed": False, "why": "website only"})
        self.assertFalse(art["approvable"])

    def test_approvable_with_both_answers(self):
        art = self.plan(data_storage={"needs_database": True, "owner_said": "Yes, keep my meals"},
                        program_access={"needed": False, "owner_said": "No, just the website"})
        self.assertTrue(art["approvable"])

    def test_a_landing_page_needs_neither(self):
        art = self.plan(site_category="landing")
        self.assertTrue(art["approvable"])

    def test_approval_says_it_waits_for_the_owner(self):
        self.plan(data_storage={"needs_database": True, "owner_said": "yes"})
        with mock.patch.object(main, "get_project"), mock.patch.object(main, "implemented_stage"), \
                mock.patch.object(main, "get_stage_state", return_value=mock.Mock(status="active")), \
                mock.patch.object(main, "active_run", return_value=None), \
                mock.patch.object(main, "require_earlier_approved"):
            with self.assertRaises(HTTPException) as caught:
                main.approve_stage("p", "01-scope", mock.Mock())
        self.assertIn("Waiting for the owner's answer", caught.exception.detail)
        self.assertIn("an API", caught.exception.detail)
        self.assertNotIn("a database", caught.exception.detail)

    def test_lead_asks_the_owner_when_only_their_answers_are_missing(self):
        self.plan(data_storage={"needs_database": True, "owner_said": "yes"})
        asked = lead._owners_answers_missing("p")
        self.assertEqual(len(asked), 1)
        self.assertIn("another program", asked[0])
        self.plan(data_storage={"needs_database": True, "owner_said": "yes"},
                  program_access={"needed": False, "owner_said": "no"})
        self.assertEqual(lead._owners_answers_missing("p"), [])
        self.write("p", main.SCOPE_JSON, json.dumps({"status": "draft"}))  # no pages: not only the owner's call
        self.assertEqual(lead._owners_answers_missing("p"), [])

    def test_lead_hands_database_questions_back(self):
        self.assertTrue(lead.HOW_BUILT.search("Should the site keep your meals in a database?"))
        self.assertTrue(lead.HOW_BUILT.search("Should it store the data so you can see it later?"))
        self.assertFalse(lead.HOW_BUILT.search("Which accent colour do you like?"))


class NotDone(Folder):
    def test_reads_the_section(self):
        self.write("p", "docs/04-build.md", "# Built\nAll pages.\n\n## Not done yet\n- Add your AI key in Settings.\n"
                                            "- Create your own owner account.\n\n## Test accounts\nowner@x.test\n")
        left = lead.not_done("p")
        self.assertIn("Add your AI key", left)
        self.assertNotIn("Test accounts", left)

    def test_nothing_is_empty(self):
        self.write("p", "docs/04-build.md", "# Built\n\n## Not done yet\nNothing.\n")
        self.assertEqual(lead.not_done("p"), "")

    def test_no_report_is_empty(self):
        self.assertEqual(lead.not_done("p"), "")


if __name__ == "__main__":
    unittest.main()


class SettledSetup(Folder):
    """When nobody picked how the website is built, the owner hears the pick in plain words (no "API")."""

    def settle(self, scope: dict) -> tuple[str | None, str]:
        self.write("p1", main.SCOPE_JSON, json.dumps(scope))
        said: list[str] = []
        with mock.patch.object(lead, "say", lambda pid, text, **k: said.append(text)), \
                mock.patch.object(main, "read_start", lambda pid: {}):
            pick = main.settle_setup(mock.MagicMock(), "p1")
        return pick, " ".join(said)

    def test_a_plain_website_is_said_plainly(self):
        pick, said = self.settle({"program_access": {"needed": False}})
        self.assertEqual(pick, "all_in_one")
        self.assertNotIn("API", said)
        self.assertNotIn("Nobody picked", said)
        self.assertIn("one website", said)

    def test_a_downgraded_pick_says_why(self):
        with mock.patch.object(main, "get_stage_state", lambda s, pid, key: mock.MagicMock(status="pending")):
            pick, said = self.settle({"program_access": {"needed": True}})
        self.assertEqual(pick, "all_in_one")
        self.assertNotIn("API", said)
        self.assertIn("other programs", said)
