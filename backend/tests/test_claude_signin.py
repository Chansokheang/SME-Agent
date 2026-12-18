"""Signing in to Claude without a terminal (app/claude_signin.py), and the Chief's plain words when no AI is signed in."""

import unittest

from app import claude_accounts, claude_signin


class ReadsTheCli(unittest.TestCase):
    def test_the_link_comes_out_of_the_terminal_output(self):
        raw = (b"Browser didn't open? Use the URL below\r\n\x1b]8;id=1;https://claude.ai/oauth/authorize?abcDEF123-_x\x07"
               b"https://claude.ai/oauth/authorize?abcDEF123-_x\x1b]8;;\x07\r\n\x1b[2GPaste\x1b[8Gcode")
        text = claude_signin._plain(raw)
        self.assertEqual(claude_signin._URL.search(text).group(0), "https://claude.ai/oauth/authorize?abcDEF123-_x")

    def test_the_token_is_found_and_hidden_in_anything_shown(self):
        text = claude_signin._plain(b"\x1b[32mYour OAuth token: sk-ant-oat01-" + b"a" * 40 + b"\x1b[0m")
        self.assertTrue(claude_signin._TOKEN.search(text))
        self.assertNotIn("sk-ant-oat01-aaaa", claude_accounts.scrub(text))

    def test_an_unknown_sign_in_says_start_again(self):
        with self.assertRaises(LookupError):
            claude_signin.finish("nope", "code")


class SignedOut(unittest.TestCase):
    def test_not_logged_in_is_recognised(self):
        self.assertTrue(claude_accounts.signed_out("Not logged in · Please run /login"))
        self.assertTrue(claude_accounts.signed_out("OAuth token has expired"))
        self.assertFalse(claude_accounts.signed_out("Claude AI usage limit reached"))
        self.assertNotIn("/login", claude_accounts.SIGNED_OUT_REPLY)


if __name__ == "__main__":
    unittest.main()
