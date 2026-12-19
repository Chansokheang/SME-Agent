"""The owner approves a team bot's waiting work by saying so in the Chief's chat, the same as its button."""

import asyncio
import unittest
from unittest import mock

from fastapi import HTTPException
from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine

from app import chief, lead, main
from app.db import LeadTask, Project

TEAM = [{"key": "bot:03-design", "name": "Designer"}, {"key": "bot:04-build", "name": "Build team"}]


class _Team(unittest.TestCase):
    """A team with one bot's work waiting for review and another bot's question."""

    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(self.engine)
        self.patches = [mock.patch.object(chief, "engine", self.engine), mock.patch.object(lead, "engine", self.engine),
                        mock.patch.object(lead, "_team", return_value=TEAM)]
        for p in self.patches:
            p.start()
        chief._work_approved.clear()
        with Session(self.engine) as s:
            s.add(Project(id="latex", name="LaTeX Editor", team_config='{"bots": []}'))
            s.add(LeadTask(project_id="latex", request="x", title="Design the editor", detail="", bot="bot:03-design",
                           status="waiting", note="Ready for your review"))
            s.add(LeadTask(project_id="latex", request="x", title="Build it", detail="", bot="bot:04-build",
                           status="waiting", note="Which font?"))  # a question, not work to review
            s.commit()

    def tearDown(self):
        chief._work_approved.clear()
        for p in self.patches:
            p.stop()
        self.engine.dispose()

class ApprovesWork(_Team):
    def test_the_history_lists_work_waiting_for_review(self):
        work = {"project_name": "LaTeX Editor", "waiting": True, "finished": False, "lines": [], "tasks": [],
                "questions": [], "reviews": [{"bot": "bot:03-design", "bot_name": "Designer",
                                              "title": "Design the editor"}]}
        with mock.patch.object(lead, "work_since", return_value=work):
            out = chief._lead_thread({"type": "tell_lead", "thread": 7, "project": "latex"})
        text = "\n".join(out)
        self.assertIn("Work waiting for the owner's review in LaTeX Editor", text)
        self.assertIn("approve_work", text)
        self.assertIn("- Designer (bot bot:03-design, project latex): Design the editor", text)
        # Finished work has nothing left to approve.
        with mock.patch.object(lead, "work_since", return_value={**work, "finished": True}):
            self.assertNotIn("approve_work", "\n".join(chief._lead_thread({"thread": 7, "project": "latex"})))

    def test_only_work_really_waiting_for_review_is_kept(self):
        found = chief._work_approvals([
            {"project": "latex", "bot": "bot:03-design"},   # waits for review: kept
            {"project": "latex", "bot": "bot:03-design"},   # the same again: once
            {"project": "latex", "bot": "bot:04-build"},    # waits on a question, not a review
            {"project": "latex", "bot": "bot:05-review"},   # nothing waiting
            {"project": "nope", "bot": "bot:03-design"},    # no such team
            {"project": "latex"}, "approve", None,
        ])
        self.assertEqual(found, [("latex", "bot:03-design")])
        self.assertEqual(chief._work_approvals("approve everything"), [])

    def test_approved_work_is_approved_as_by_its_button(self):
        chief._work_approved.extend(chief._work_approvals([{"project": "latex", "bot": "bot:03-design"}]))
        route = mock.AsyncMock(return_value={"ok": True})
        with mock.patch.object(main, "approve_stage_route", route):
            asyncio.run(chief._start_auto())
        route.assert_awaited_once()
        self.assertEqual(route.await_args.args[:2], ("latex", "bot:03-design"))
        self.assertEqual(chief._work_approved, [])

    def test_work_not_ready_after_all_says_why_in_the_teams_chat(self):
        route = mock.AsyncMock(side_effect=HTTPException(409, "Wait for this bot to finish first"))
        with mock.patch.object(main, "approve_stage_route", route), mock.patch.object(lead, "say") as say:
            self.assertFalse(asyncio.run(chief._approve_work("latex", "bot:03-design")))
        say.assert_called_once_with("latex", "I couldn't approve Designer's work: Wait for this bot to finish first",
                                    kind="note", bot="bot:03-design")


class WhatWaitsShowsPlainly(_Team):
    """What the owner sees and what the Chief knows about work waiting on them."""

    def test_the_chief_always_knows_what_waits_even_without_its_card_in_the_history(self):
        with Session(self.engine) as s:
            text = chief._team_waits(s)
        self.assertIn("Waiting on the owner in their teams right now", text)
        self.assertIn("Designer (bot bot:03-design, project latex, team LaTeX Editor): finished work waiting", text)

    def test_a_review_says_what_the_bot_finished_not_only_its_first_tasks_title(self):
        lead.say("latex", "Report", kind="from_bot", bot="bot:03-design", brief="Your editor's look is ready.")
        review = next(a for a in lead.asks("latex") if a["review"])
        self.assertEqual(review["done"], "Your editor's look is ready.")
        self.assertEqual(review["title"], "Design the editor")


class ApproveRouteOnce(unittest.TestCase):
    def test_the_button_and_the_owners_words_approve_once(self):
        lead._approving.add(("p1", "bot:x"))
        try:
            with mock.patch.object(main, "approve_stage") as approve:
                got = asyncio.run(main.approve_stage_route("p1", "bot:x", None))
            approve.assert_not_called()
            self.assertTrue(got["already"])
        finally:
            lead._approving.discard(("p1", "bot:x"))
        with mock.patch.object(main, "approve_stage", return_value={"ok": True}) as approve, \
                mock.patch.object(lead, "after_owner_approved") as after:
            asyncio.run(main.approve_stage_route("p1", "bot:x", None))
        approve.assert_called_once()
        after.assert_called_once_with("p1", "bot:x")
        self.assertNotIn(("p1", "bot:x"), lead._approving)


if __name__ == "__main__":
    unittest.main()
