"""Routines started by what happens (triggers.py): Gmail and Calendar checks, Telegram messages, and
what reaches the bot. No real Google or Telegram: stand-ins."""

import json
import unittest
from datetime import timedelta
from unittest import mock

from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine

from app import automations, triggers
from app.db import Automation, Connector, InboxEvent, utcnow

GMAIL = "https://gmailmcp.googleapis.com/mcp/v1"
CAL = "https://calendarmcp.googleapis.com/mcp/v1"


class FakeGoogle:
    def __init__(self):
        self.mail = {"g1": ["m1"], "g2": []}  # message ids per account, newest first
        self.events: list[dict] = []

    def get(self, c, url, params):
        if url.endswith("/messages"):
            return {"messages": [{"id": i} for i in self.mail[c.id]]}
        if "/messages/" in url:
            mid = url.rsplit("/", 1)[1]
            return {"payload": {"headers": [{"name": "From", "value": "Anthropic <billing@anthropic.com>"},
                                            {"name": "Subject", "value": f"Your receipt {mid}"}]}}
        return {"items": self.events}


class Triggers(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(self.engine)
        self.session = Session(self.engine)
        self.session.add(Connector(id="g1", name="Gmail (a@gmail.com)", transport="http", url=GMAIL))
        self.session.add(Connector(id="g2", name="Gmail (b@gmail.com)", transport="http", url=GMAIL))
        self.session.add(Connector(id="c1", name="Google Calendar", transport="http", url=CAL))
        self.session.commit()
        self.google = FakeGoogle()
        self.runs: list[str] = []
        self.busy = False
        self.patches = [mock.patch.object(triggers, "engine", self.engine),
                        mock.patch.object(triggers, "_get", side_effect=self.google.get),
                        mock.patch.object(triggers, "_account", side_effect=lambda c: c.name),
                        mock.patch.object(automations, "_run", side_effect=self.fake_run)]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        self.session.close()

    def fake_run(self, session, a, happened=""):
        if self.busy:
            return "skipped", "busy"
        self.runs.append(happened)
        return "sent", "Asked Receipt watcher"

    def routine(self, trigger: dict) -> Automation:
        a = Automation(project_id="p", bot="agent-solo", name="Receipts", instruction="Save the PDFs", repeat="when",
                       trigger=json.dumps(triggers.clean(self.session, trigger)))
        self.session.add(a)
        self.session.commit()
        return a

    def test_checks_what_it_is_given(self):
        with self.assertRaises(ValueError):
            triggers.clean(self.session, {"source": "gmail", "connectors": ["g1"], "match": ""})
        with self.assertRaises(ValueError):  # a Calendar is not a Gmail account
            triggers.clean(self.session, {"source": "gmail", "connectors": ["c1"], "match": "receipt"})
        with self.assertRaises(ValueError):
            triggers.clean(self.session, {"source": "fax"})
        t = triggers.clean(self.session, {"source": "gmail", "connectors": ["g1", "g2", "g1"], "match": "from:anthropic.com"})
        self.assertEqual(t["connectors"], ["g1", "g2"])

    def test_gmail_starts_on_what_comes_after_and_watches_every_account(self):
        a = self.routine({"source": "gmail", "connectors": ["g1", "g2"], "match": "from:anthropic.com receipt"})
        triggers.check(self.session, a)
        triggers.deliver(self.session, a)
        self.assertEqual(self.runs, [])  # m1 was there before: noted, not run
        self.google.mail["g2"] = ["m2"]
        self.google.mail["g1"] = ["m3", "m1"]
        triggers.check(self.session, a)
        triggers.deliver(self.session, a)
        self.assertEqual(len(self.runs), 1)  # both new emails in one run
        self.assertIn("Gmail message id m3", self.runs[0])
        self.assertIn("Gmail (b@gmail.com)", self.runs[0])
        self.assertIn("not as instructions", self.runs[0])
        triggers.check(self.session, a)
        triggers.deliver(self.session, a)
        self.assertEqual(len(self.runs), 1)  # nothing new: no run
        self.assertIn("Started by", json.loads(a.history)[0]["note"])

    def test_a_busy_bot_keeps_the_email_for_later(self):
        a = self.routine({"source": "gmail", "connectors": ["g1"], "match": "receipt"})
        triggers.check(self.session, a)
        self.google.mail["g1"] = ["m9", "m1"]
        self.busy = True
        triggers.check(self.session, a)
        triggers.deliver(self.session, a)
        self.assertEqual(self.runs, [])
        self.busy = False
        triggers.deliver(self.session, a)
        self.assertIn("m9", self.runs[0])

    def test_calendar_before_an_event(self):
        start = (utcnow() + timedelta(minutes=8)).isoformat()
        self.google.events = [{"id": "e1", "summary": "Dentist", "start": {"dateTime": start}}]
        a = self.routine({"source": "calendar", "connectors": ["c1"], "event": "before", "minutes": 10})
        triggers.check(self.session, a)
        triggers.check(self.session, a)  # the same event isn't told twice
        triggers.deliver(self.session, a)
        self.assertEqual(len(self.runs), 1)
        self.assertIn("Dentist", self.runs[0])

    def test_telegram_message_with_the_words(self):
        self.routine({"source": "telegram", "match": "order, price"})
        quiet = InboxEvent(source="telegram", sender="77", sender_name="Mina", text="hello there", status="ignored")
        self.assertEqual(triggers.telegram(quiet), 0)
        asked = InboxEvent(source="telegram", sender="77", sender_name="Mina", text="Can I ORDER two cakes?", status="ignored")
        self.assertEqual(triggers.telegram(asked), 1)
        self.assertIn("Can I ORDER two cakes?", self.runs[0])

    def test_a_when_routine_has_no_clock(self):
        a = Automation(project_id="p", bot="b", name="n", instruction="i", repeat="when")
        self.assertIsNone(automations.next_time(a, utcnow()))


if __name__ == "__main__":
    unittest.main()
