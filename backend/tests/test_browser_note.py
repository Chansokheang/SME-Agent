import unittest

from app import bot_browser


class SignInDetailsStayOutOfNotes(unittest.TestCase):
    def test_password_like_notes_are_caught(self):
        for note in ("try username: someone and password of x", "pw: abc", "my PASSWORD is", "비밀번호는 1234",
                     "비번 알려줄게", "인증번호 552211", "the otp is 1234", "passcode 9"):
            self.assertTrue(bot_browser.SECRET.search(note), note)

    def test_ordinary_notes_pass(self):
        for note in ("", "I signed in, the second account", "Use the English page", "pick the cheaper plan",
                     "skip the survey popup", "username is fine now"):
            self.assertFalse(bot_browser.SECRET.search(note), note)


if __name__ == "__main__":
    unittest.main()
