"""The lead's order of work and its questions to the owner, on a throwaway database.

Run from backend/:  .venv/Scripts/python -m unittest discover -s tests   (or .venv/bin/python on Linux)
"""

import json
import unittest

from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine

import app.lead as lead
from app.db import LeadTask, Message, Project, StageState

P = "test-project"
NAMES = {"01-scope": "Scope analyst", "02-database": "Data architect", "03-design": "UI designer", "04-build": "Build team"}


def bot(key: str, wave: int, needs: list[str]) -> dict:
    return {"key": key, "name": NAMES[key], "does": "", "wave": wave, "connected": True, "needs": needs, "approval": "ask"}


CHAIN = [bot("01-scope", 1, []), bot("02-database", 2, ["01-scope"]), bot("03-design", 3, ["02-database"])]
STAR = [bot("01-scope", 1, []), bot("02-database", 1, []), bot("03-design", 1, [])]


class LeadCase(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(self.engine)
        self._real = lead.engine
        lead.engine = self.engine

    def tearDown(self):
        lead.engine = self._real
        self.engine.dispose()

    def team(self, bots: list[dict], stages: dict[str, str]):
        with Session(self.engine) as s:
            s.add(Project(id=P, name="Test", team_config=json.dumps({"mode": "both", "bots": bots})))
            for key, status in stages.items():
                s.add(StageState(project_id=P, stage_key=key, status=status))
            s.commit()

    def task(self, id: int, bot: str, status: str, request: str = "brief", note: str | None = None, position: int = 0):
        with Session(self.engine) as s:
            s.add(LeadTask(id=id, project_id=P, request=request, title=f"task {id}", detail="", bot=bot,
                           status=status, note=note, position=position))
            s.commit()

    def say(self, stage: str, role: str, text: str, steps: list | None = None):
        with Session(self.engine) as s:
            s.add(Message(project_id=P, stage_key=stage, role=role, content=text, steps=json.dumps(steps) if steps else None))
            s.commit()

    def schedule(self, bots: list[dict]):
        start, waits = lead._schedule(P, bots, set())
        return [t.id for t in start], waits


class Order(LeadCase):
    def test_chain_waits_for_approval(self):
        """In a chain, the next bot waits until the one before is approved, not only finished."""
        self.team(CHAIN, {"01-scope": "active", "02-database": "locked", "03-design": "locked"})
        self.task(1, "02-database", "todo", request="other")
        start, waits = self.schedule(CHAIN)
        self.assertEqual(start, [])
        self.assertEqual(waits[1], "Waits for Scope analyst's work to be approved")

    def test_closed_early_holds_the_next_bot(self):
        """A plan closed without review (a newer task took over) still holds the rest of its request."""
        self.team(STAR, {"01-scope": "active", "02-database": "locked", "03-design": "locked"})
        self.task(11, "01-scope", "done", note=lead.SUPERSEDED, position=0)
        self.task(12, "02-database", "todo", position=1)
        self.task(13, "03-design", "todo", position=2)
        self.task(15, "01-scope", "waiting", request="newer", note="Needs your answer", position=3)
        start, waits = self.schedule(STAR)
        self.assertEqual(start, [])
        self.assertEqual(waits[12], "Waits for your answer to Scope analyst")
        self.assertEqual(waits[13], "Waits for Data architect")

    def test_closed_early_then_approved_starts(self):
        self.team(STAR, {"01-scope": "approved", "02-database": "locked", "03-design": "locked"})
        self.task(11, "01-scope", "done", note=lead.SUPERSEDED, position=0)
        self.task(12, "02-database", "todo", position=1)
        start, _ = self.schedule(STAR)
        self.assertEqual(start, [12])

    def test_star_team_runs_side_by_side_across_requests(self):
        """Without lines, separate requests don't wait for each other (the order rule is per request)."""
        self.team(STAR, {"01-scope": "active", "02-database": "locked", "03-design": "locked"})
        self.task(1, "01-scope", "doing", request="a")
        self.task(2, "03-design", "todo", request="b")
        start, _ = self.schedule(STAR)
        self.assertEqual(start, [2])

    def test_upstream_follows_the_lines(self):
        with Session(self.engine) as s:
            s.add(Project(id=P, name="Test", team_config=json.dumps({"mode": "both", "bots": CHAIN})))
            s.commit()
            project = s.get(Project, P)
            self.assertEqual(lead.upstream(project, "03-design"), {"01-scope", "02-database"})
            self.assertEqual(lead.upstream(project, "01-scope"), set())


class Questions(LeadCase):
    def test_choices_from_letters(self):
        text, options, _ = lead._choices(
            "Do you take a break during the day? For example: A) no break, B) lunch 13:00-14:00.")
        self.assertEqual(text, "Do you take a break during the day?")
        self.assertEqual(options, ["No break", "Lunch 13:00-14:00"])

    def test_choices_keep_brackets(self):
        _, options, _ = lead._choices("Confirmed at once? A) confirmed straight away (simplest), B) I approve each one.")
        self.assertEqual(options, ["Confirmed straight away (simplest)", "I approve each one"])

    def test_choices_from_styles(self):
        text, options, more = lead._choices(
            "Which style do you want: Style 1 “Calm”, Style 2 “Bold” or Style 3 “Soft”? "
            "These are style samples.")
        self.assertEqual(text, "Which style do you want?")
        self.assertEqual(options, ["Style 1: Calm", "Style 2: Bold", "Style 3: Soft"])
        self.assertEqual(more, "These are style samples.")

    def test_choices_from_an_example(self):
        _, options, _ = lead._choices('How do customers cancel? For example: "please call 24 hours before."')
        self.assertEqual(options, ["Please call 24 hours before"])

    def test_a_fact_gets_no_choices(self):
        _, options, _ = lead._choices("What is your salon's phone number?")
        self.assertEqual(options, [])

    def test_parse_ask_with_settled(self):
        questions, settled = lead._parse_ask(
            "Scope analyst updated the plan.\n\n" + lead.OWNER_ONLY + "\n1. Do you close for lunch?\n"
            "2. How do customers cancel?\n\n" + lead.SETTLED + " (tell me if you'd rather differently):\n"
            "- Confirmed straight away.\n\nAnswer here and I'll pass it on to Scope analyst.")
        self.assertEqual(questions, ["Do you close for lunch?", "How do customers cancel?"])
        self.assertEqual(settled, ["Confirmed straight away."])

    def test_asks_in_team_order(self):
        """The Needs you list: the earlier step first, whatever order the bots asked in."""
        self.team(CHAIN, {"01-scope": "active", "02-database": "approved", "03-design": "active"})
        self.task(1, "03-design", "waiting", note="Needs your answer")
        self.task(2, "01-scope", "waiting", note="Ready for your review")
        self.say(lead.LEAD, "assistant", f"UI designer is waiting.\n\n{lead.OWNER_ONLY}\n1. Which colours? A) warm, B) cool\n",
                 [{"t": "lead", "kind": "ask", "bot": "03-design"}])
        got = lead.asks(P)
        self.assertEqual([a["bot"] for a in got], ["01-scope", "03-design"])
        self.assertTrue(got[0]["review"])
        self.assertEqual(got[1]["questions"][0]["options"], ["Warm", "Cool"])


if __name__ == "__main__":
    unittest.main()
