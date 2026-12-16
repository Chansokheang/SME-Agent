"""The Chief's view of its chat: long pauses show, so a short follow-up reads as being about the latest
topic and not about something from yesterday; a request passed to a lead shows how the lead took it."""

import json
import unittest
from datetime import timedelta
from unittest import mock

from app import chief
from app.db import ChiefMessage, utcnow


class Gap(unittest.TestCase):
    def test_words(self):
        self.assertEqual(chief._gap(20 * 60), "")
        self.assertEqual(chief._gap(3600), "1 hour later")
        self.assertEqual(chief._gap(12 * 3600), "12 hours later")
        self.assertEqual(chief._gap(3 * 86400), "3 days later")


class History(unittest.TestCase):
    def history(self, rows):
        query = mock.Mock()
        query.all.return_value = list(reversed(rows))
        session = mock.Mock()
        session.exec.return_value = query
        with mock.patch.object(chief, "_settings_row", return_value=mock.Mock(summary_upto=0)), \
                mock.patch.object(chief, "_batch", set()):
            return chief._history(session)

    def test_a_long_pause_shows_once_before_the_next_words(self):
        now = utcnow()
        rows = [ChiefMessage(id=1, role="user", content="Make the Hacker News card", created_at=now - timedelta(hours=13)),
                ChiefMessage(id=2, role="update", content="", cards="[]", created_at=now - timedelta(hours=5)),
                ChiefMessage(id=3, role="update", content="", cards="[]", created_at=now - timedelta(hours=2)),
                ChiefMessage(id=4, role="user", content="There's an error in the LaTeX editor", created_at=now - timedelta(minutes=12))]
        text = self.history(rows)
        self.assertEqual(text.count("---"), 2)  # one gap line, not one per empty update
        self.assertLess(text.index("13 hours later"), text.index("LaTeX"))
        self.assertNotIn("new message", text)  # 12 minutes: the same conversation

    def test_a_request_to_a_lead_shows_the_leads_reply(self):
        card = {"type": "tell_lead", "status": "done", "project": "p1", "project_name": "LaTeX Editor", "thread": 7,
                "label": 'Send to the lead of "LaTeX Editor"'}
        rows = [ChiefMessage(id=1, role="chief", content="Passing it to the lead.", cards=json.dumps([card]), created_at=utcnow())]
        work = {"project_name": "LaTeX Editor", "finished": False, "waiting": False,
                "tasks": [{"status": "done"}, {"status": "doing"}],
                "lines": [{"who": "chief", "text": "the request"},
                          {"who": "lead", "text": "Build team will find the error and fix it."}]}
        with mock.patch("app.lead.work_since", return_value=work):
            text = self.history(rows)
        self.assertIn("The LaTeX Editor lead: Build team will find the error", text)
        self.assertIn("(LaTeX Editor: still working, 1 of 2 tasks done)", text)


if __name__ == "__main__":
    unittest.main()


class ApprovedByReply(unittest.TestCase):
    """The owner's "yes, do it" presses a card still waiting, as its button would."""

    def setUp(self):
        from sqlalchemy.pool import StaticPool
        from sqlmodel import Session, SQLModel, create_engine

        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(self.engine)
        cards = [{"type": "automation", "status": "waiting", "bot": "new", "label": "Find Vorn Naro's email address"},
                 {"type": "automation", "status": "waiting", "bot": "b1", "label": "Saved bot, workspace not open"},
                 {"type": "email", "status": "done", "label": "Email: sent"}]
        with Session(self.engine) as s:
            s.add(ChiefMessage(id=41, role="chief", content="Here's the routine.", cards=json.dumps(cards), created_at=utcnow()))
            s.add(ChiefMessage(id=42, role="user", content="Approve", cards="[]", created_at=utcnow()))
            s.commit()
        self.patch = mock.patch.object(chief, "engine", self.engine)
        self.patch.start()

    def tearDown(self):
        self.patch.stop()

    def test_only_waiting_cards_it_can_press(self):
        got = chief._approvals([{"card": "41.0", "go": True, "choice": "now"}, {"card": "41.1", "go": True},
                                {"card": "41.2", "go": True}])
        self.assertEqual(got, [(41, 0, True, "now")])  # not a saved bot's (its page opens it), not a done card
        self.assertEqual(chief._approvals([{"card": "42.0"}, {"card": "nonsense"}, {"card": "41.0", "go": False, "choice": "delete everything"}]),
                         [(41, 0, False, None)])  # an owner's message isn't a card; an unknown choice is dropped

    def test_the_press_happens_after_the_answer(self):
        pressed = []

        async def act(mid, idx, go, choice=None, *a, **k):
            pressed.append((mid, idx, go, choice))

        import asyncio

        with mock.patch.object(chief, "act", side_effect=act), mock.patch.object(chief, "_approved", [(41, 0, True, "now")]):
            asyncio.run(chief._start_auto())
        self.assertEqual(pressed, [(41, 0, True, "now")])

    def test_history_shows_each_waiting_card_by_its_id(self):
        with Session_of(self.engine) as s:
            lines = []
            chief._history_lines(s.get(ChiefMessage, 41), lines)
        self.assertIn("(card 41.0, waiting for the owner's OK: Find Vorn Naro's email address)", "\n".join(lines))
        self.assertNotIn("41.2", "\n".join(lines))


def Session_of(engine):
    from sqlmodel import Session

    return Session(engine)
