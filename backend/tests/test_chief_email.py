"""The Chief's email card (chief_email.py): the draft, the owner's edits, and saving to Gmail or a mailbox.
No real mail: stand-ins."""

import base64
import email
import json
import unittest
from unittest import mock

from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine

from app import chief_email, email_mcp, secrets_store, service_signin
from app.db import Connector

GMAIL = "https://gmailmcp.googleapis.com/mcp/v1"


class Answer:
    def __init__(self, body: dict):
        self.body = json.dumps(body).encode()

    def read(self):
        return self.body

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class EmailCard(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(self.engine)
        self.session = Session(self.engine)
        self.session.add(Connector(id="g1", name="Gmail (me@gmail.com)", transport="http", url=GMAIL))
        self.session.add(Connector(id="n1", name="Email", transport="stdio", command="stackee-email",
                                   keys=json.dumps(["EMAIL_ADDRESS", "EMAIL_PASSWORD"]),
                                   encrypted_values=secrets_store.encrypt(json.dumps({"EMAIL_ADDRESS": "me@naver.com", "EMAIL_PASSWORD": "pw"}))))
        self.session.commit()
        self.patches = [mock.patch.object(service_signin, "status", side_effect=lambda c: {
            "signed_in": c.id == "g1", "since": None, "account": "me@gmail.com" if c.id == "g1" else ""})]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        self.session.close()

    def draft(self, **extra):
        return chief_email.card(self.session, {"type": "email", "to": "visa@so.mofa.go.jp", "subject": "Visa question",
                                               "body": "Dear Sir or Madam,\n\nCan I apply?\n\n[Your name]", **extra})

    def test_a_card_with_the_owners_mailboxes(self):
        card = self.draft()
        self.assertEqual(card["status"], "waiting")
        self.assertEqual({m["id"] for m in card["accounts"]}, {"g1", "n1"})
        self.assertIn(card["account"], ("g1", "n1"))
        self.assertIsNone(chief_email.card(self.session, {"type": "email", "body": "  "}))

    def test_saves_the_owners_edits_to_gmail_drafts_and_sends_nothing(self):
        card = self.draft(account="g1")
        sent = []

        def urlopen(request, timeout=0):
            sent.append(request)
            return Answer({"id": "d1"})

        with mock.patch.object(service_signin, "token", return_value="at"), mock.patch("urllib.request.urlopen", side_effect=urlopen):
            said = chief_email.save(self.session, card, {"body": "Dear Sir or Madam,\n\nCan I apply?\n\nSok", "subject": "Visa  question "})
        self.assertIn("Saved to Drafts in Gmail (me@gmail.com)", said)
        self.assertEqual(len(sent), 1)
        self.assertTrue(sent[0].full_url.endswith("/drafts"))  # drafts only: never messages/send
        raw = json.loads(sent[0].data)["message"]["raw"]
        message = email.message_from_bytes(base64.urlsafe_b64decode(raw))
        self.assertEqual(message["To"], "visa@so.mofa.go.jp")
        self.assertEqual(message["Subject"], "Visa question")
        self.assertIn("Sok", message.get_payload(decode=True).decode())
        self.assertEqual(card["subject"], "Visa question")

    def test_a_mailbox_on_stackees_email_service(self):
        card = self.draft(account="n1")
        seen = {}

        def draft(fields):
            seen.update(fields, address=email_mcp._env("EMAIL_ADDRESS"))
            return "Saved in Drafts, not sent. The owner can open it there and send it."

        with mock.patch.object(email_mcp, "draft", side_effect=draft):
            said = chief_email.save(self.session, card, None)
        self.assertEqual(seen["address"], "me@naver.com")
        self.assertEqual(email_mcp._env("EMAIL_ADDRESS"), "")  # put back after
        self.assertIn("Open it there to send it", said)

    def test_no_address_or_no_mailbox_says_what_to_do(self):
        card = self.draft(account="g1")
        with self.assertRaises(chief_email.NotSaved):
            chief_email.save(self.session, card, {"to": ""})
        card = self.draft()
        with self.assertRaises(chief_email.NotSaved):
            chief_email.save(self.session, card, {"account": "gone"})


if __name__ == "__main__":
    unittest.main()


class SendingIt(EmailCard):
    """Send: only from the owner's press or their own message, never with a placeholder left in."""

    def test_send_goes_out_from_gmail(self):
        card = self.draft(account="g1")
        sent = []

        def urlopen(request, timeout=0):
            sent.append(request)
            return Answer({"id": "m1"})

        with mock.patch.object(service_signin, "token", return_value="at"), mock.patch("urllib.request.urlopen", side_effect=urlopen):
            said = chief_email.save(self.session, card, {"body": "Dear Sir or Madam,\n\nCan I apply?\n\nSok"}, sending=True)
        self.assertEqual(said, "Sent from Gmail (me@gmail.com) to visa@so.mofa.go.jp.")
        self.assertTrue(sent[0].full_url.endswith("/messages/send"))
        message = email.message_from_bytes(base64.urlsafe_b64decode(json.loads(sent[0].data)["raw"]))
        self.assertIn("Sok", message.get_payload(decode=True).decode())

    def test_a_placeholder_left_stops_the_send(self):
        card = self.draft(account="g1")
        with mock.patch("urllib.request.urlopen") as urlopen, self.assertRaises(chief_email.NotSaved) as said:
            chief_email.save(self.session, card, None, sending=True)
        self.assertIn("[Your name]", str(said.exception))
        urlopen.assert_not_called()

    def test_edits_are_kept_on_the_card(self):
        card = self.draft()
        chief_email.keep(card, {"to": "a@b.com", "subject": "New  one"})
        self.assertEqual((card["to"], card["subject"], card["label"]), ("a@b.com", "New one", "Email: New one"))


class OnTheOwnersWord(unittest.TestCase):
    def test_only_some_cards_go_on_the_owners_word(self):
        from app import chief

        self.assertTrue(chief._now({"type": "email"}, {"now": True}).get("now"))
        self.assertTrue(chief._now({"type": "automation"}, {"now": True}).get("now"))
        self.assertIsNone(chief._now({"type": "remove_project"}, {"now": True}).get("now"))
        self.assertIsNone(chief._now({"type": "email"}, {"now": "yes"}).get("now"))


class EmailDraftWording(unittest.TestCase):
    def test_the_chief_fills_in_the_business_it_knows(self):
        # A draft to a supplier came back with "[Your shop name]" while the chat and the teams named the bakery.
        from app import chief

        rule = chief.PROMPT[chief.PROMPT.index("- email when the owner asks"):]
        rule = rule[:rule.index("\n- create_project")]
        self.assertIn("their projects", rule)
        self.assertIn("their business and its name", rule)
        # The card can send (Send, or "now" on the owner's own words): the rule mustn't say it never does.
        self.assertNotIn("nothing is sent from the", rule)
        self.assertIn("nothing is sent until\n  they press Send", rule)
