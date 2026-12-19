"""Stackee's own email service (app/email_mcp.py): finding the servers, reading mail, writing it."""

import os
import unittest
from email.message import EmailMessage
from unittest import mock

from app import email_mcp


def _env(**values):
    base = {"EMAIL_ADDRESS": "owner@naver.com", "EMAIL_PASSWORD": "app-pass-123"}
    base.update(values)
    return mock.patch.dict(os.environ, base, clear=False)


def _raw(subject="Hello", body="Plain words", html=None, attach=False, sender="Kim <kim@example.com>"):
    m = EmailMessage()
    m["From"] = sender
    m["To"] = "owner@naver.com"
    m["Subject"] = subject
    m["Date"] = "Mon, 14 Dec 2026 09:00:00 +0900"
    m["Message-ID"] = "<abc@example.com>"
    if body is not None:
        m.set_content(body)
    if html:
        if body is None:
            m.set_content(html, subtype="html")
        else:
            m.add_alternative(html, subtype="html")
    if attach:
        m.add_attachment(b"%PDF", maintype="application", subtype="pdf", filename="menu.pdf")
    return m.as_bytes()


class Servers(unittest.TestCase):
    def test_known_service(self):
        with _env():
            os.environ.pop("EMAIL_IMAP_HOST", None)
            os.environ.pop("EMAIL_SMTP_HOST", None)
            self.assertEqual(email_mcp.servers("me@gmail.com"), (("imap.gmail.com", 993), ("smtp.gmail.com", 465)))
            self.assertEqual(email_mcp.servers("me@hanmail.net"), (("imap.daum.net", 993), ("smtp.daum.net", 465)))

    def test_unknown_domain_guesses(self):
        with _env():
            os.environ.pop("EMAIL_IMAP_HOST", None)
            os.environ.pop("EMAIL_SMTP_HOST", None)
            self.assertEqual(email_mcp.servers("a@shop.co.kr"), (("imap.shop.co.kr", 993), ("smtp.shop.co.kr", 465)))

    def test_owner_settings_win(self):
        with _env(EMAIL_IMAP_HOST="mail.shop.kr:143", EMAIL_SMTP_HOST="out.shop.kr:587"):
            self.assertEqual(email_mcp.servers("a@shop.kr"), (("mail.shop.kr", 143), ("out.shop.kr", 587)))


class Reading(unittest.TestCase):
    def test_summary(self):
        s = email_mcp.summary(_raw(subject="=?UTF-8?B?7JWI64WV?="), "42", "(FLAGS (\\Seen))")
        self.assertEqual(s["id"], "42")
        self.assertEqual(s["subject"], "안녕")
        self.assertFalse(s["unread"])
        self.assertTrue(email_mcp.summary(_raw(), "1", "(FLAGS ())")["unread"])

    def test_full_prefers_plain_text(self):
        got = email_mcp.full(_raw(body="Plain words", html="<p>Rich</p>", attach=True), "7")
        self.assertEqual(got["text"], "Plain words")
        self.assertEqual(got["attachments"], ["menu.pdf"])
        self.assertIn("kim@example.com", got["from"])

    def test_html_only_loses_its_tags(self):
        got = email_mcp.full(_raw(body=None, html="<style>p{}</style><p>Order <b>12</b></p><br>Thanks"), "7")
        self.assertIn("Order 12", got["text"])
        self.assertIn("Thanks", got["text"])
        self.assertNotIn("<", got["text"])
        self.assertNotIn("p{}", got["text"])

    def test_long_text_is_cut(self):
        got = email_mcp.full(_raw(body="x" * (email_mcp.BODY_LIMIT + 50)), "7")
        self.assertTrue(got["text"].endswith("[... the rest is cut]"))

    def test_search_words(self):
        words, literal = email_mcp._criteria({"unread_only": True, "since": "2026-12-01", "sender": "kim", "text": "예약"})
        self.assertEqual(words, ["UNSEEN", "SINCE", "01-Dec-2026", "FROM", '"kim"', "TEXT"])
        self.assertEqual(literal, "예약".encode())
        self.assertEqual(email_mcp._criteria({}), (["ALL"], None))
        with self.assertRaises(email_mcp.Trouble):
            email_mcp._criteria({"since": "yesterday"})


class Writing(unittest.TestCase):
    def test_compose(self):
        m = email_mcp.compose({"to": "a@x.com, B <b@y.org>", "cc": "c@z.net", "subject": "Hi\nthere", "body": "Body"},
                              "owner@naver.com")
        self.assertEqual(m["To"], "a@x.com, b@y.org")
        self.assertEqual(m["Cc"], "c@z.net")
        self.assertEqual(m["Subject"], "Hi there")
        self.assertEqual(m["From"], "owner@naver.com")

    def test_reply_joins_the_conversation(self):
        m = email_mcp.compose({"to": "kim@example.com", "subject": "", "body": "Yes"}, "owner@naver.com",
                              _raw(subject="Booking"))
        self.assertEqual(m["In-Reply-To"], "<abc@example.com>")
        self.assertEqual(m["Subject"], "Re: Booking")

    def test_bad_input(self):
        for args in ({"to": "", "subject": "s", "body": "b"}, {"to": "not-an-address", "subject": "s", "body": "b"},
                     {"to": "a@x.com", "subject": "s", "body": "  "},
                     {"to": ", ".join(f"p{i}@x.com" for i in range(21)), "subject": "s", "body": "b"}):
            with self.assertRaises(email_mcp.Trouble):
                email_mcp.compose(args, "owner@naver.com")

    def test_send(self):
        server = mock.MagicMock()
        server.__enter__.return_value = server
        server.send_message.return_value = {}
        with _env(), mock.patch.object(email_mcp.smtplib, "SMTP_SSL", return_value=server) as smtp:
            said = email_mcp.send({"to": "kim@example.com", "subject": "Hi", "body": "Hello"})
        smtp.assert_called_once()
        self.assertEqual(smtp.call_args.args[:2], ("smtp.naver.com", 465))
        server.login.assert_called_once_with("owner@naver.com", "app-pass-123")
        self.assertEqual(said, "Sent to kim@example.com.")

    def test_wrong_password_says_so_without_the_password(self):
        server = mock.MagicMock()
        server.__enter__.return_value = server
        server.login.side_effect = email_mcp.smtplib.SMTPAuthenticationError(535, b"bad app-pass-123")
        with _env(), mock.patch.object(email_mcp.smtplib, "SMTP_SSL", return_value=server):
            with self.assertRaises(email_mcp.Trouble) as caught:
                email_mcp.send({"to": "kim@example.com", "subject": "Hi", "body": "Hello"})
        self.assertNotIn("app-pass-123", str(caught.exception))


class Protocol(unittest.TestCase):
    def test_tools(self):
        reply = email_mcp._answer({"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
        names = [t["name"] for t in reply["result"]["tools"]]
        self.assertEqual(names, ["search_mail", "read_mail", "send_mail", "draft_mail", "save_attachments", "list_folders"])

    def test_missing_settings_is_a_tool_error(self):
        with mock.patch.dict(os.environ, {"EMAIL_ADDRESS": "", "EMAIL_PASSWORD": ""}):
            reply = email_mcp._answer({"jsonrpc": "2.0", "id": 2, "method": "tools/call",
                                       "params": {"name": "search_mail", "arguments": {}}})
        self.assertTrue(reply["result"]["isError"])
        self.assertIn("address isn't set", reply["result"]["content"][0]["text"])

    def test_search_through_a_mailbox(self):
        conn = mock.MagicMock()
        conn.select.return_value = ("OK", [b"2"])
        conn.uid.side_effect = lambda *a: (
            ("OK", [b"5 9"]) if a[0] == "SEARCH" else
            ("OK", [(b"9 (UID 9 FLAGS () BODY[HEADER.FIELDS (FROM SUBJECT DATE)] {80}", _raw(subject="Newest")), b")"])
            if a[1] == b"9" else
            ("OK", [(b"5 (UID 5 FLAGS (\\Seen) BODY[HEADER.FIELDS (FROM SUBJECT DATE)] {80}", _raw(subject="Older")), b")"]))
        with _env(), mock.patch.object(email_mcp.imaplib, "IMAP4_SSL", return_value=conn):
            found = email_mcp.search({"limit": 5})
        self.assertEqual([f["subject"] for f in found], ["Newest", "Older"])
        self.assertEqual([f["unread"] for f in found], [True, False])
        conn.select.assert_called_once_with('"INBOX"', readonly=True)
        conn.logout.assert_called_once()

    def test_built_in_command(self):
        from app import bot_mcp

        parts = bot_mcp._split("stackee-email")
        self.assertTrue(parts[1].endswith("email_mcp.py"))


if __name__ == "__main__":
    unittest.main()
