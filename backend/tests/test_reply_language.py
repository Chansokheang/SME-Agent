import unittest
from pathlib import Path

from app import bot_skills, chief, owner_lang, stages

PIPELINE = Path(__file__).resolve().parents[2] / "pipeline" / "stages"


class ReplyLanguage(unittest.TestCase):
    def test_english_with_a_korean_name_is_english(self):
        self.assertFalse(owner_lang.korean("In project latex, when I open the error panel, the preview shakes"))
        self.assertFalse(owner_lang.korean("Update the menu for 카페 on the home page"))
        self.assertTrue(owner_lang.korean("오류 패널을 열면 미리보기가 흔들려요"))
        self.assertTrue(owner_lang.korean("LaTeX 편집기에서 오류 패널을 열면 흔들려요"))

    def test_the_chief_is_told_the_owners_language_last(self):
        self.assertIn("Reply in English", chief._reply_language("In project latex, the preview is shaking"))
        self.assertIn("Reply in Korean", chief._reply_language("미리보기가 흔들려요"))


class BugSkill(unittest.TestCase):
    def test_the_build_team_has_the_bug_skill(self):
        build = stages.STAGES_BY_KEY["04-build"]
        self.assertIn("skills/fix-reported-bugs.md", build.prompt_files)
        self.assertTrue((PIPELINE / "04-build" / "skills" / "fix-reported-bugs.md").is_file())
        self.assertEqual(bot_skills.BUILT_IN["04-build"]["fix-reported-bugs"], ["skills/fix-reported-bugs.md"])


if __name__ == "__main__":
    unittest.main()
