"""The Chief passes the owner's request to a team's lead by itself (no OK), and its card follows the lead's work."""

import asyncio
import json
import unittest
from datetime import timedelta
from unittest import mock

from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine

from app import chief, lead, main
from app.db import ChiefMessage, LeadTask, Message, Project, utcnow

TEAM = [{"key": "bot:04-build", "name": "Build team"}, {"key": "bot:05-review", "name": "Code reviewer"}]


class TellsLead(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(self.engine)
        self.patches = [mock.patch.object(chief, "engine", self.engine), mock.patch.object(lead, "engine", self.engine),
                        mock.patch.object(lead, "_run"), mock.patch.object(lead, "_team", return_value=TEAM)]
        for p in self.patches:
            p.start()
        with Session(self.engine) as s:
            s.add(Project(id="latex", name="LaTeX Editor", team_config='{"bots": []}'))
            s.commit()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        self.engine.dispose()

    def post(self, action) -> int:
        with Session(self.engine) as s:
            card = chief._card(s, action)
            row = ChiefMessage(role="chief", content="Passing it to the lead.", cards=json.dumps([card]))
            s.add(row)
            s.commit()
            return row.id

    def test_the_request_goes_to_the_lead_at_once(self):
        mid = self.post({"type": "tell_lead", "project": "latex", "message": "Fix the remaining bugs."})
        with Session(self.engine) as s:
            self.assertTrue(json.loads(s.get(ChiefMessage, mid).cards)[0]["auto"])
        with mock.patch.object(main, "get_project", side_effect=lambda s, pid: s.get(Project, pid)):
            asyncio.run(chief._start_auto())
        with Session(self.engine) as s:
            card = json.loads(s.get(ChiefMessage, mid).cards)[0]
            said = s.get(Message, card["thread"])
        self.assertEqual(card["status"], "done")
        self.assertEqual((said.role, said.content, said.stage_key), ("user", "Fix the remaining bugs.", lead.LEAD))
        lead._run.assert_called_once_with("latex")

    def test_the_card_follows_the_leads_work(self):
        with Session(self.engine) as s:
            start = utcnow() - timedelta(minutes=5)
            asked = Message(project_id="latex", stage_key=lead.LEAD, role="user", content="Fix the remaining bugs.",
                            created_at=start)
            s.add(asked)
            s.commit()
            first = asked.id
            for kind, bot, text, brief in [
                ("plan", None, "Two tasks: fix and review.", None),
                ("to_bot", "bot:04-build", "Fix the compile bug in full detail ...", "Fix the compile bug"),
                ("from_bot", "bot:04-build", "Fixed it. Long report ...", "Fixed the compile bug."),
                ("done", None, "Both bugs are fixed.", None),
            ]:
                step = {"t": "lead", "kind": kind, "bot": bot, **({"brief": brief} if brief else {})}
                s.add(Message(project_id="latex", stage_key=lead.LEAD, role="assistant", content=text,
                              steps=json.dumps([step])))
            s.add(LeadTask(project_id="latex", request="x", title="Fix the compile bug", detail="", bot="bot:04-build",
                           status="done", created_at=start + timedelta(seconds=5)))
            s.add(LeadTask(project_id="latex", request="x", title="Review it", detail="", bot="bot:05-review",
                           status="done", created_at=start + timedelta(seconds=6)))
            # The owner's next request (and what came of it) is another card's.
            s.add(Message(project_id="latex", stage_key=lead.LEAD, role="user", content="Something else."))
            s.add(Message(project_id="latex", stage_key=lead.LEAD, role="assistant", content="On it.",
                          steps=json.dumps([{"t": "lead", "kind": "note"}])))
            s.commit()
        work = lead.work_since("latex", first)
        self.assertEqual([(x["who"], x["kind"]) for x in work["lines"]],
                         [("chief", "request"), ("lead", "plan"), ("lead", "to_bot"), ("bot", "from_bot"), ("lead", "done")])
        self.assertEqual(work["lines"][2]["bot_name"], "Build team")
        self.assertEqual(work["lines"][3]["brief"], "Fixed the compile bug.")
        self.assertEqual([(t["bot_name"], t["status"]) for t in work["tasks"]],
                         [("Build team", "done"), ("Code reviewer", "done")])
        self.assertTrue(work["finished"])
        self.assertFalse(work["waiting"])

    def test_work_in_progress_and_waiting(self):
        with Session(self.engine) as s:
            asked = Message(project_id="latex", stage_key=lead.LEAD, role="user", content="Add dark mode.",
                            created_at=utcnow() - timedelta(minutes=1))
            s.add(asked)
            s.commit()
            first = asked.id
            s.add(LeadTask(project_id="latex", request="x", title="Dark mode", detail="", bot="bot:04-build", status="doing"))
            s.commit()
        work = lead.work_since("latex", first)
        self.assertFalse(work["finished"])
        self.assertFalse(work["waiting"])
        with Session(self.engine) as s:
            s.add(Message(project_id="latex", stage_key=lead.LEAD, role="assistant", content="Which colour?",
                          steps=json.dumps([{"t": "lead", "kind": "ask"}])))
            s.commit()
        self.assertTrue(lead.work_since("latex", first)["waiting"])

    def test_an_answer_to_the_lead_stays_in_the_thread(self):
        with Session(self.engine) as s:
            asked = Message(project_id="latex", stage_key=lead.LEAD, role="user", content="Fix the bugs.")
            s.add(asked)
            s.commit()
            first = asked.id
            s.add(Message(project_id="latex", stage_key=lead.LEAD, role="assistant", content="Restarted. Tap Carry on.",
                          steps=json.dumps([{"t": "lead", "kind": "offer", "options": ["Carry on"]}])))
            s.add(Message(project_id="latex", stage_key=lead.LEAD, role="user", content="Carry on"))
            s.add(Message(project_id="latex", stage_key=lead.LEAD, role="assistant", content="All fixed.",
                          steps=json.dumps([{"t": "lead", "kind": "done"}])))
            s.add(Message(project_id="latex", stage_key=lead.LEAD, role="user", content="New request."))
            s.commit()
        work = lead.work_since("latex", first)
        self.assertEqual([(x["who"], x["text"]) for x in work["lines"]],
                         [("chief", "Fix the bugs."), ("lead", "Restarted. Tap Carry on."), ("owner", "Carry on"),
                          ("lead", "All fixed.")])
        self.assertTrue(work["finished"])

    def test_a_card_without_a_thread_shows_nothing(self):
        mid = self.post({"type": "tell_lead", "project": "latex", "message": "Hi"})
        self.assertEqual(chief.lead_work(mid, 0), {})
        self.assertEqual(chief.lead_work(mid, 5), {})


class TaskOpening(unittest.TestCase):
    def test_a_brief_that_already_opens_as_a_task_is_not_opened_twice(self):
        text = "Your task from the Stackee lead: Your task from the Stackee lead: Fix the items left open."
        while lead.TASK_OPENING.match(text):
            text = lead.TASK_OPENING.sub("", text, count=1)
        self.assertEqual(text, "Fix the items left open.")



class StopSignal(unittest.TestCase):
    def test_the_stop_signal_is_noticed_then_passed_on(self):
        import signal

        before = signal.getsignal(signal.SIGINT)
        got = []
        try:
            signal.signal(signal.SIGINT, lambda signum, frame: got.append(signum))  # the server's own handler
            lead.STOPPING = False
            lead.watch_shutdown()
            signal.getsignal(signal.SIGINT)(signal.SIGINT, None)
            self.assertTrue(lead.STOPPING)
            self.assertEqual(got, [signal.SIGINT])
        finally:
            lead.STOPPING = False
            signal.signal(signal.SIGINT, before)
            for name in ("SIGTERM", "SIGBREAK"):
                if hasattr(signal, name):
                    signal.signal(getattr(signal, name), signal.SIG_DFL)


if __name__ == "__main__":
    unittest.main()
