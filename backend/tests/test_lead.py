"""The lead's order of work and its questions to the owner, on a throwaway database.

Run from backend/:  .venv/Scripts/python -m unittest discover -s tests   (or .venv/bin/python on Linux)
"""

import json
import unittest
from unittest import mock

from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine, select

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

    def task(self, id: int, bot: str, status: str, request: str = "brief", note: str | None = None, position: int = 0,
             depends_on: str | None = None):
        with Session(self.engine) as s:
            s.add(LeadTask(id=id, project_id=P, request=request, title=f"task {id}", detail="", bot=bot,
                           status=status, note=note, position=position, depends_on=depends_on))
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

    def test_planned_task_waits_for_open_work_wired_before_it(self):
        """A task planned as a graph still waits for a bot wired before it that was handed work later."""
        self.team(CHAIN, {"01-scope": "approved", "02-database": "approved", "03-design": "locked"})
        self.task(21, "03-design", "todo", position=0, depends_on="")
        self.task(22, "02-database", "doing", request="handed on", position=1)
        start, waits = self.schedule(CHAIN)
        self.assertEqual(start, [])
        self.assertEqual(waits[21], "Waits for Data architect")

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

    def test_a_planned_order_against_the_wiring_doesnt_deadlock(self):
        """The plan puts a later bot first (the site, then the plan updated to match): the earlier bot's task
        waits for it, so it doesn't hold the later bot back."""
        self.team(CHAIN, {"01-scope": "approved", "02-database": "approved", "03-design": "approved"})
        self.task(98, "01-scope", "todo", position=0, depends_on="99")
        self.task(99, "02-database", "todo", position=1, depends_on="")
        start, waits = self.schedule(CHAIN)
        self.assertEqual(start, [99])
        self.assertEqual(waits[98], "Waits for Data architect")

    def test_carry_on_restarts_paused_work_without_planning_it_again(self):
        import asyncio

        self.team(CHAIN, {"01-scope": "approved"})
        self.task(1, "02-database", "todo", note=lead.RESTART_PAUSED)
        thought = []
        real, lead._brain = lead._brain, lambda *a, **k: thought.append(a) or "{}"
        try:
            asyncio.run(lead._intake(P, "Carry on", []))
        finally:
            lead._brain = real
        self.assertEqual(thought, [])  # nothing planned anew
        with Session(self.engine) as s:
            rows = s.exec(select(LeadTask).where(LeadTask.project_id == P)).all()
        self.assertEqual([(r.id, r.note) for r in rows], [(1, None)])

    def test_a_restart_says_what_stopped_and_carries_on_by_itself(self):
        self.team(CHAIN, {"01-scope": "approved"})
        self.task(1, "02-database", "todo", note=lead.RESTART_PAUSED)
        lead.save_state(P, status="working", bot="02-database", question=None, detail="Data architect is working")
        started = []
        with mock.patch.object(lead, "_run", started.append):
            lead.after_restart([(P, "02-database", "Make the tables")])
        with Session(self.engine) as s:
            note = s.exec(select(Message).where(Message.project_id == P).order_by(Message.id.desc())).first()
            self.assertEqual(lead.state(s.get(Project, P))["status"], "idle")
            self.assertIsNone(s.get(LeadTask, 1).note)  # no longer paused: the lead starts it again
        self.assertIn("Make the tables", note.content)
        self.assertIn("Carrying on", note.content)
        self.assertNotIn("options", note.steps)  # nothing for the owner to tap
        self.assertEqual(started, [P])

    def test_a_message_the_lead_hadnt_taken_in_survives_a_restart(self):
        import asyncio

        self.team(CHAIN, {"01-scope": "approved"})
        with mock.patch.object(lead, "_run"):
            lead.start(P, "Add a contact page", ["a.png"], '[{"file": "a.png", "name": "a.png", "kind": "image"}]')
        saved = lead._inbox[P][0][2]
        lead._inbox.clear()  # the restart: the inbox in memory is gone
        started = []
        with mock.patch.object(lead, "_run", started.append):
            self.assertEqual(lead.requeue(), [P])
            self.assertEqual(lead.requeue(), [P])  # asked twice: still queued once
        self.assertEqual(lead._inbox[P], [("Add a contact page", ["a.png"], saved)])
        self.assertEqual(started, [P, P])
        # Taken in: a later restart leaves it be.
        took = []

        async def intake(project_id, text, files):
            took.append(text)
            lead._inbox[P].clear()

        with mock.patch.object(lead, "_intake", intake), mock.patch.object(lead, "_schedule", return_value=([], {})), \
                mock.patch.object(lead, "_final_answer", mock.AsyncMock()), mock.patch.object(lead, "_sync_state"):
            lead._inbox[P] = [("Add a contact page", ["a.png"], saved)]
            asyncio.run(lead._loop(P))
        self.assertEqual(took, ["Add a contact page"])
        lead._inbox.clear()
        with mock.patch.object(lead, "_run"):
            self.assertEqual(lead.requeue(), [])

    def test_planned_tasks_resume_after_a_restart_but_cut_off_work_waits(self):
        started = []
        real, lead._run = lead._run, started.append
        try:
            self.team(CHAIN, {"01-scope": "approved"})
            self.task(1, "01-scope", "todo")
            lead.resume_planned()
            self.assertEqual(started, [P])
            started.clear()
            self.task(2, "02-database", "todo", note=lead.RESTART_PAUSED)  # cut off by the restart: the owner says when
            lead.resume_planned()
            self.assertEqual(started, [])
        finally:
            lead._run = real

    def test_a_new_plan_drops_tasks_blocked_by_a_failed_one(self):
        self.task(1, "03-design", "failed")
        self.task(2, "02-database", "todo", depends_on="1")  # blocked, but the new plan has no task for its bot
        self.task(3, "01-scope", "todo", depends_on="1")
        self.task(4, "04-build", "todo", depends_on="3")  # blocked through task 3
        self.task(5, "04-build", "todo")  # not blocked: stays
        self.task(6, "01-scope", "todo", depends_on="1")  # one of the new plan's own tasks: stays
        dropped = lead._drop_blocked(P, {"01-scope", "04-build"}, {6})
        self.assertEqual(sorted(dropped), [3, 4])
        with Session(self.engine) as s:
            self.assertEqual({t.id: t.status for t in s.query(LeadTask)},
                             {1: "failed", 2: "todo", 3: "cancelled", 4: "cancelled", 5: "todo", 6: "todo"})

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


class FinalAnswer(LeadCase):
    def done(self, id: int, bot: str, status: str = "done", hours_ago: float = 0.1):
        from datetime import timedelta
        with Session(self.engine) as s:
            s.add(LeadTask(id=id, project_id=P, request="brief", title=f"task {id}", detail="", bot=bot,
                           status=status, finished_at=lead.utcnow() - timedelta(hours=hours_ago)))
            s.commit()

    def test_answered_once_everything_is_settled(self):
        self.say(lead.LEAD, "user", "Build my board")
        self.done(1, "01-scope")
        self.task(2, "04-build", "doing")
        self.assertEqual(lead._unanswered(P), [])  # still working
        with Session(self.engine) as s:
            row = s.get(LeadTask, 2)
            row.status, row.finished_at = "done", lead.utcnow()
            s.add(row)
            s.commit()
        self.assertEqual([r.id for r in lead._unanswered(P)], [1, 2])

    def test_a_status_question_and_a_follow_up_dont_cut_the_request_short(self):
        from datetime import timedelta
        now = lead.utcnow()
        with Session(self.engine) as s:
            s.add(Message(project_id=P, stage_key=lead.LEAD, role="user", content="Change our hours",
                          created_at=now - timedelta(minutes=30)))
            s.add(LeadTask(id=1, project_id=P, request="Change our hours", title="hours", detail="", bot="04-build",
                           status="done", created_at=now - timedelta(minutes=29), finished_at=now - timedelta(minutes=5)))
            s.add(Message(project_id=P, stage_key=lead.LEAD, role="user", content="How is it going?",
                          created_at=now - timedelta(minutes=20)))
            s.add(LeadTask(id=2, project_id=P, request=f"{lead.FOLLOW_UP}Build team's report", title="plan", detail="",
                           bot="01-scope", status="done", created_at=now - timedelta(minutes=4), finished_at=now))
            s.commit()
        self.assertEqual([r.id for r in lead._unanswered(P)], [1, 2])

    def test_not_answered_twice(self):
        self.done(1, "01-scope")
        self.done(2, "04-build")
        self.say(lead.LEAD, "assistant", "Ready.", [{"t": "lead", "kind": "done", "upto": 2}])
        self.assertEqual(lead._unanswered(P), [])
        self.done(3, "04-build")  # a later request
        self.assertEqual([r.id for r in lead._unanswered(P)], [3])

    def test_the_card_named_under_the_answer_matches_the_chat(self):
        # The chat draws a bot the owner made (an ERP bot, say) with only "Its chat": the answer must not tell
        # the owner to press a "See it" that isn't there. Stackee's own bots and image bots do have it.
        view = {"custom": [{"id": "agent-erp-bookkeeper"}, {"id": "agent-imager"}],
                "tools": {"agent-erp-bookkeeper": {"erp": True}, "agent-imager": {"images": True}}}
        project = Project(id=P, name="Test", team_config=json.dumps({"mode": "both", "bots": [], "view": view}))
        made = lead._work_shown(project, "agent-erp-bookkeeper", "Bookkeeper")
        self.assertNotIn("See it button", made)
        self.assertIn("Its chat", made)
        # An image bot's card has "See it" only once a reply of its shows pictures (as the chat decides).
        self.assertNotIn("See it button", lead._work_shown(project, "agent-imager", "Image maker"))
        self.say("agent-imager", "assistant", "Made 2 photos.", [{"t": "images", "bot": "agent-imager", "files": []}])
        self.assertIn("See it button", lead._work_shown(project, "agent-imager", "Image maker"))
        self.assertIn("See it", lead._work_shown(project, "01-scope", "Scope analyst"))
        self.assertIn("Start it", lead._work_shown(project, "04-build", "Build team"))

    def test_the_erp_sign_in_is_pointed_to_not_denied(self):
        # Stackee keeps a local ERP's sign-in, so the team never writes one down: the answer must point to the
        # panel's buttons instead of saying there's no login, and never carry the password itself.
        import app.erp as erp
        from app.db import ErpSystem

        real = erp.engine
        erp.engine = self.engine
        self.addCleanup(setattr, erp, "engine", real)
        self.assertEqual(lead._erp_sign_in(P), "")  # no ERP: nothing added
        with Session(self.engine) as s:
            s.add(ErpSystem(project_id=P, kind="local", url="http://127.0.0.1:18301", status="ready",
                            encrypted_admin_password="secret-blob"))
            s.commit()
        said = lead._sign_ins(P)
        self.assertIn("Show sign-in", said)
        self.assertIn("Open ERPNext", said)
        self.assertNotIn("secret-blob", said)
        with Session(self.engine) as s:  # stopped: those buttons aren't there, "Start again" is
            row = s.get(ErpSystem, P)
            row.status = "stopped"
            s.add(row)
            s.commit()
        said = lead._sign_ins(P)
        self.assertNotIn("Open ERPNext", said)
        self.assertIn("Start again", said)

    def test_an_approved_step_stops_waiting_while_the_lead_writes_up(self):
        # The owner approves the Build team's work from the Chief's card; for the seconds the lead writes its
        # final answer, the card must not say "waiting for you in the team chat".
        self.team([bot("04-build", 1, [])], {"04-build": "active"})
        self.say(lead.LEAD, "user", "Build my coffee site")
        with Session(self.engine) as s:
            first = s.exec(select(Message)).first().id
        self.task(1, "04-build", "waiting", note="Ready for your review")
        self.say(lead.LEAD, "assistant", "Build team finished. Approve it if it looks right.",
                 [{"t": "lead", "kind": "approve", "bot": "04-build"}])
        lead.save_state(P, status="waiting_owner", bot="04-build", question="approve")
        self.assertTrue(lead.work_since(P, first)["waiting"])
        with Session(self.engine) as s:
            row = s.get(LeadTask, 1)
            row.status, row.finished_at = "done", lead.utcnow()
            s.add(row)
            s.commit()
        lead.save_state(P, status="thinking", detail="Writing up what's ready")
        work = lead.work_since(P, first)
        self.assertFalse(work["waiting"])
        self.assertEqual(work["reviews"], [])

    def test_a_question_still_open_keeps_waiting(self):
        self.team([bot("01-scope", 1, [])], {"01-scope": "active"})
        self.say(lead.LEAD, "user", "Build my coffee site")
        with Session(self.engine) as s:
            first = s.exec(select(Message)).first().id
        self.task(1, "01-scope", "waiting", note="Needs your answer")
        self.say(lead.LEAD, "assistant", "Scope analyst asks: what are your hours?",
                 [{"t": "lead", "kind": "ask", "bot": "01-scope"}])
        lead.save_state(P, status="thinking")  # even while the lead is busy with something else
        self.assertTrue(lead.work_since(P, first)["waiting"])

    def test_old_or_failed_work_gets_no_answer(self):
        self.done(1, "04-build", hours_ago=30)  # finished long ago: not answered out of the blue
        self.assertEqual(lead._unanswered(P), [])
        self.say(lead.LEAD, "assistant", "Ready.", [{"t": "lead", "kind": "done", "upto": 1}])
        self.done(2, "04-build", status="failed")  # nothing was done: the failure line says it all
        self.assertEqual(lead._unanswered(P), [])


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

    def test_an_old_ask_doesnt_stand_in_for_a_new_tasks_question(self):
        """The card shows the question this task asked, not one the same bot asked (and got answered) before."""
        self.team(CHAIN, {"01-scope": "active", "02-database": "approved", "03-design": "active"})
        self.say(lead.LEAD, "assistant", f"UI designer is waiting.\n\n{lead.OWNER_ONLY}\n1. Which colours? A) warm, B) cool\n",
                 [{"t": "lead", "kind": "ask", "bot": "03-design"}])
        with Session(self.engine) as s:  # the old ask is from before this task began
            old = s.exec(select(Message)).all()[-1]
            old.created_at = old.created_at.replace(year=old.created_at.year - 1)
            s.add(old)
            s.commit()
        self.task(1, "03-design", "waiting", note="Needs your answer")
        self.say("03-design", "assistant", "I haven't changed anything yet.\n\n1. Can I add a dark mode? A) Yes, B) No\n")
        got = lead.asks(P)
        self.assertEqual(got[0]["questions"][0]["text"], "Can I add a dark mode?")


class LeadDecides(LeadCase):
    """The owner leaving the decisions to the lead: the whole team approves automatically, and its bots
    don't ask the owner to press Approve."""

    def test_brief_words(self):
        from app.chief import LEAD_DECIDES

        for said in ["The owner wants the lead to decide everything on its own.", "let the lead decide everything",
                     "they don't want to approve each step", "Go ahead without my approval"]:
            self.assertTrue(LEAD_DECIDES.search(said), said)
        for said in ["The team decides the colours", "I want to approve the design", "The bot decides which answer fits"]:
            self.assertFalse(LEAD_DECIDES.search(said), said)

    def test_set_all_auto(self):
        self.team(CHAIN, {})
        lead.set_all_auto(P)
        with Session(self.engine) as s:
            data = json.loads(s.get(Project, P).team_config)
        self.assertEqual({b["approval"] for b in data["bots"]}, {"auto"})
        self.assertEqual(data["view"]["approval"], {b["key"]: "auto" for b in CHAIN})

    def test_brief_on_auto_drops_the_approve_step(self):
        task = LeadTask(id=1, project_id=P, request="r", title="Design", detail="Draw the pages.", bot="03-design", status="todo")
        self.assertIn("don't ask the owner to review it or press Approve", lead._brief(task, auto=True))
        self.assertNotIn("press Approve", lead._brief(task))

    def test_build_team_computer_switch(self):
        self.team(CHAIN, {})
        with Session(self.engine) as s:
            project = s.get(Project, P)
        self.assertTrue(lead.computer_on(project, "04-build"))
        self.assertFalse(lead.computer_on(project, "03-design"))
        project.team_config = json.dumps({"bots": CHAIN, "view": {"tools": {"04-build": {"checks": False}}}})
        self.assertFalse(lead.computer_on(project, "04-build"))


class PreviewForBrowser(unittest.TestCase):
    def test_build_team_gets_the_running_preview(self):
        from app import site_runner

        previews = site_runner.previews.previews
        saved = previews.get(P)
        try:
            previews[P] = site_runner.Preview(project_id=P, port=3123, status="running")
            self.assertEqual(lead._preview_port(P, "04-build"), 3123)
            self.assertEqual(lead._preview_port(P, "03-design"), 0)  # only the Build team builds the site
            previews[P].status = "stopped"
            self.assertEqual(lead._preview_port(P, "04-build"), 0)
        finally:
            previews.pop(P, None)
            if saved:
                previews[P] = saved


class FrontPage(unittest.TestCase):
    """A one-page site is built as a landing page, without the product-screen skill, and its storyboard
    is approved by the lead when the owner left the decisions to it."""

    def setUp(self):
        import tempfile
        from pathlib import Path

        from app import workspace

        self._dir = tempfile.TemporaryDirectory()
        self.root = Path(self._dir.name)
        workspace._folders[P] = self.root
        (self.root / "docs").mkdir()

    def tearDown(self):
        from app import workspace

        workspace._folders.pop(P, None)
        self._dir.cleanup()

    def scope(self, pages: int, database: bool):
        (self.root / "docs" / "01-scope.json").write_text(json.dumps({
            "pages": [{"name": f"Page {i}"} for i in range(pages)],
            "data_storage": {"needs_database": database}}), encoding="utf-8")

    def test_one_page_without_database_is_a_front_page(self):
        from app import bot_skills

        self.scope(1, False)
        self.assertTrue(bot_skills.front_page(P))
        self.scope(19, True)
        self.assertFalse(bot_skills.front_page(P))
        self.scope(1, True)  # one page that keeps data (a booking tool) stays a product
        self.assertFalse(bot_skills.front_page(P))

    def test_product_screen_skill_only_for_software(self):
        from app import bot_skills
        from app.stages import STAGES_BY_KEY

        project = Project(id=P, name="Test", team_config="{}")

        def product_skill(key: str = "04-build") -> bool:
            return any("enterprise-product-ui" in f for f in bot_skills.apply(STAGES_BY_KEY[key], project).prompt_files)

        self.scope(1, False)  # a one-page site
        for key in ("03-design", "04-build"):
            self.assertFalse(product_skill(key), key)
            self.assertTrue(any("gpt-taste" in f for f in bot_skills.apply(STAGES_BY_KEY[key], project).prompt_files))
        shop = {"site_category": "shop", "data_storage": {"needs_database": True},
                "pages": [{"type": t} for t in ("landing", "listing", "detail", "form")]}
        (self.root / "docs" / "01-scope.json").write_text(json.dumps(shop), encoding="utf-8")
        self.assertFalse(product_skill())  # a shop with several pages is still not a product
        shop["pages"].append({"type": "dashboard"})
        (self.root / "docs" / "01-scope.json").write_text(json.dumps(shop), encoding="utf-8")
        self.assertTrue(product_skill())  # screens people work in: the product skill applies
        (self.root / "docs" / "01-scope.json").write_text(json.dumps(
            {"site_category": "saas-tool", "pages": [{"type": "landing"}, {"type": "chat"}]}), encoding="utf-8")
        self.assertTrue(product_skill())

    def test_one_page_site_is_set_up_as_a_landing_page_once(self):
        self.scope(1, False)
        self.assertTrue(lead._landing_for_one_page(P))
        setup = json.loads((self.root / "docs" / "04-setup.json").read_text(encoding="utf-8"))
        self.assertEqual(setup["setup"], "landing")
        self.assertFalse(lead._landing_for_one_page(P))  # the owner's or an earlier setup is kept

    def test_a_started_or_bigger_build_is_left_alone(self):
        self.scope(19, True)
        self.assertFalse(lead._landing_for_one_page(P))
        self.scope(1, False)
        (self.root / "docs" / "04-build.json").write_text("{}", encoding="utf-8")
        self.assertFalse(lead._landing_for_one_page(P))
        self.assertFalse((self.root / "docs" / "04-setup.json").exists())

    def test_storyboard_waits_then_is_approved(self):
        board = self.root / "docs" / "04-storyboard.json"
        self.assertFalse(lead._storyboard_waiting(P, "04-build"))
        board.write_text(json.dumps({"status": "draft", "sections": [{"id": "hero"}]}), encoding="utf-8")
        self.assertTrue(lead._storyboard_waiting(P, "04-build"))
        self.assertFalse(lead._storyboard_waiting(P, "03-design"))
        lead._approve_storyboard(P)
        self.assertEqual(json.loads(board.read_text(encoding="utf-8"))["status"], "approved")
        self.assertFalse(lead._storyboard_waiting(P, "04-build"))

    def test_motion_director_looks_wait_for_a_pick(self):
        looks = self.root / "docs" / "04-directions.json"
        looks.write_text(json.dumps({"status": "choose", "directions": [
            {"id": "A", "name": "Morning market"}, {"id": "B", "name": "Blush field"}]}), encoding="utf-8")
        question = lead._owner_pick(P, "04-build")
        self.assertIn("Look A", question)
        self.assertIn("Blush field", question)
        looks.write_text(json.dumps({"status": "chosen", "chosen": "B", "directions": []}), encoding="utf-8")
        self.assertEqual(lead._owner_pick(P, "04-build"), "")


class LiveView(unittest.TestCase):
    def test_stackee_notes_are_not_shown(self):
        from app import work_view

        for path in ["docs/memory.md", "docs/team/CLAUDE.md", "docs/pipeline.json", "site/CLAUDE.md"]:
            self.assertIsNone(work_view.for_tool("Read", {"file_path": path}, ""), path)
        self.assertEqual(work_view.for_tool("Read", {"file_path": "site/src/app/page.tsx"}, "")["kind"], "code")


if __name__ == "__main__":
    unittest.main()
