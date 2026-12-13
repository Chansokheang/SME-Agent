"""The website team's Design researcher and Image maker: where the Chief puts them, and how images are made."""

import tempfile
import unittest
from pathlib import Path
from unittest import mock

from app import chief, image_tool


def known() -> dict:
    return {b["id"]: b for b in chief._designable()}


class DesignHelpersOnTheCard(unittest.TestCase):
    def test_researcher_before_designer_and_imager_before_build(self):
        bots = [{"id": "bot:01-scope", "name": "Scope analyst"}, {"id": "bot:03-design", "name": "UI designer"},
                {"id": "bot:04-build", "name": "Build team"}]
        chief._with_design_helpers(bots, known())
        self.assertEqual([b["id"] for b in bots], ["bot:01-scope", chief.RESEARCHER, "bot:03-design",
                                                   chief.SITE_IMAGER, "bot:04-build"])

    def test_after_by_id_or_name_and_unknown_waits_for_the_one_before(self):
        from sqlalchemy.pool import StaticPool
        from sqlmodel import Session, SQLModel, create_engine

        engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(engine)
        action = {"type": "handover", "name": "LaTeX", "brief": "- an editor", "photos": False, "bots": [
            {"id": "bot:01-scope", "after": []},
            {"id": "bot:03-design", "after": ["bot:01-scope"]},
            {"id": "bot:04-build", "after": ["the designer"]}]}
        with Session(engine) as s, mock.patch("app.main.list_templates", return_value=[]):
            card = chief._handover_card(s, action)
        engine.dispose()
        after = {b["id"]: b.get("after") for b in card["bots"]}
        self.assertEqual(after["bot:01-scope"], [])
        self.assertEqual(after[chief.RESEARCHER], ["Scope analyst"])  # took over the designer's wait
        self.assertEqual(after["bot:03-design"], ["Design researcher"])
        self.assertEqual(after["bot:04-build"], ["UI designer"])  # unknown name: the bot before it

    def test_a_tool_with_no_photos_gets_no_image_maker(self):
        bots = [{"id": "bot:01-scope", "name": "Scope analyst"}, {"id": "bot:03-design", "name": "UI designer"},
                {"id": "bot:04-build", "name": "Build team"}]
        chief._with_design_helpers(bots, known(), photos=False)
        self.assertEqual([b["id"] for b in bots], ["bot:01-scope", chief.RESEARCHER, "bot:03-design", "bot:04-build"])

    def test_waiting_moves_with_them(self):
        bots = [{"id": "bot:03-design", "name": "UI designer", "after": []},
                {"id": "bot:04-build", "name": "Build team", "after": ["UI designer"]}]
        chief._with_design_helpers(bots, known())
        by = {b["id"]: b for b in bots}
        self.assertEqual(by[chief.RESEARCHER].get("after"), [])
        self.assertEqual(by["bot:03-design"]["after"], ["Design researcher"])
        self.assertEqual(by[chief.SITE_IMAGER]["after"], ["UI designer"])
        self.assertEqual(by["bot:04-build"]["after"], ["Image maker"])

    def test_not_twice_and_not_for_other_teams(self):
        bots = [{"id": "bot:03-design", "name": "UI designer"}, {"id": "bot:04-build", "name": "Build team"},
                {"id": "ready:image-studio:agent-imager", "name": "Image maker"}]
        chief._with_design_helpers(bots, known())
        self.assertEqual([b["id"] for b in bots].count(chief.RESEARCHER), 1)
        self.assertNotIn(chief.SITE_IMAGER, [b["id"] for b in bots])  # it has an image maker already
        quick = [{"id": "bot:01-scope", "name": "Scope analyst"}, {"id": "bot:04-build", "name": "Build team"}]
        chief._with_design_helpers(quick, known())  # a quick build (no UI designer) designs its own look
        self.assertEqual([b["id"] for b in quick], ["bot:01-scope", "bot:04-build"])
        other = [{"id": "ready:engineering-team:agent-engineer", "name": "Change engineer"}]
        chief._with_design_helpers(other, known())
        self.assertEqual(len(other), 1)


class ImagesOnThePlan(unittest.TestCase):
    def test_at_most_five_at_once(self):
        with tempfile.TemporaryDirectory() as root, self.assertRaises(image_tool.ImageError):
            image_tool.make(Path(root), "agent-site-imager", "plan:openai:codex", ["a flower"] * 6)

    def test_every_image_needs_a_prompt(self):
        with tempfile.TemporaryDirectory() as root, self.assertRaises(image_tool.ImageError):
            image_tool.make(Path(root), "agent-site-imager", "plan:openai:codex", ["a flower", " "])

    def test_parallel_and_listed_in_order(self):
        def fake(account, prompt, size, folder):
            path = Path(folder) / "made.png"
            path.write_bytes(b"\x89PNG fake " + prompt.encode())
            return path

        with tempfile.TemporaryDirectory() as root, mock.patch.object(image_tool, "_codex_image", fake):
            saved, failed = image_tool.make(Path(root), "agent-site-imager", "plan:openai:codex",
                                            ["hero photo", "gallery one", "gallery two"], "1536x1024")
            self.assertEqual(failed, [])
            self.assertEqual([s["prompt"] for s in saved], ["hero photo", "gallery one", "gallery two"])
            listed = image_tool.listed(Path(root), "agent-site-imager")
            self.assertEqual(len(listed), 3)

    def test_one_failure_keeps_the_others(self):
        def fake(account, prompt, size, folder):
            if "bad" in prompt:
                raise image_tool.ImageError("refused")
            path = Path(folder) / "made.png"
            path.write_bytes(b"\x89PNG " + prompt.encode())
            return path

        with tempfile.TemporaryDirectory() as root, mock.patch.object(image_tool, "_codex_image", fake):
            saved, failed = image_tool.make(Path(root), "k", "plan:openai:codex", ["good", "bad one"])
            self.assertEqual(len(saved), 1)
            self.assertIn("refused", failed[0])

    def test_claude_bot_prefers_the_chatgpt_plan(self):
        with mock.patch.object(image_tool, "_plan_account", return_value={"id": "plan:openai:codex", "name": "x", "hint": ""}):
            account, problem = image_tool.choose({}, "agent-site-imager", None)
        self.assertEqual(account["id"], "plan:openai:codex")
        self.assertIsNone(problem)


class RecentHeroes(unittest.TestCase):
    """The hero layouts of the owner's last websites are off limits for the next one."""

    def test_newest_two_are_taken(self):
        import json, os, time

        from sqlalchemy.pool import StaticPool
        from sqlmodel import Session, SQLModel, create_engine

        from app import db, patterns

        engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(engine)
        with tempfile.TemporaryDirectory() as root, mock.patch.object(db, "engine", engine),                 mock.patch.object(patterns.workspace, "workspace_path", lambda pid: Path(root) / pid):
            with Session(engine) as s:
                for i, (pid, hero) in enumerate((("old", "split"), ("mid", "full-bleed photo"), ("new", "photos in the headline"),
                                                  ("none", ""))):
                    s.add(db.Project(id=pid, name=pid.title()))
                    folder = Path(root) / pid / "docs" / "03-design"
                    folder.mkdir(parents=True)
                    (folder / "directions.json").write_text(json.dumps([{"id": 1, **({"hero": hero} if hero else {})}]))
                    (folder / "design.json").write_text(json.dumps({"chosen_direction": 1}))
                    os.utime(folder / "design.json", (time.time() + i, time.time() + i))
                s.add(db.Project(id="this", name="This"))
                s.commit()
            recent = patterns.recent_heroes("this")
            self.assertEqual([r["project"] for r in recent], ["New", "Mid", "Old"])
            note = patterns._recent_heroes_note(recent)
            self.assertIn("`photos in the headline`, `full-bleed photo`.", note)
            self.assertNotIn("Taken (the last 2 websites used them; no style of this website may): `photos in the headline`, `full-bleed photo`, `split`", note)
        engine.dispose()


if __name__ == "__main__":
    unittest.main()
