"""What reaches the owner and when (owner_inbox.py), and the lead saying a thing once (lead._fold)."""

import json
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine, select

from app import bot_browser, chief, custom_bots, gateway, lead, owner_inbox, owner_rules, server_bot
from app.db import ChiefMessage, Deployment, LeadTask, Message, Project, Run

TEAM = {"bots": [{"key": "01-scope", "name": "Scope analyst", "connected": True, "wave": 1},
                 {"key": "05-deploy", "name": "Ship Bot", "connected": True, "wave": 6}]}
NOW = datetime(2026, 12, 11, 10, 0, tzinfo=timezone.utc)


class Base(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(self.engine)
        self.dir = tempfile.TemporaryDirectory()
        self.patches = [mock.patch.object(m, "engine", self.engine) for m in (lead, chief, custom_bots, owner_inbox, gateway, server_bot)]
        self.patches.append(mock.patch.object(bot_browser, "ROOT", Path(self.dir.name) / "browsers"))
        for p in self.patches:
            p.start()
        with Session(self.engine) as s:
            s.add(Project(id="meal", name="Meal Split", team_config=json.dumps(TEAM)))
            s.commit()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        self.engine.dispose()
        self.dir.cleanup()

    def add(self, *rows):
        with Session(self.engine) as s:
            for r in rows:
                s.add(r)
            s.commit()

    def chief_cards(self) -> list[dict]:
        with Session(self.engine) as s:
            rows = s.exec(select(ChiefMessage).order_by(ChiefMessage.id)).all()
        return [json.loads(r.cards)[0] for r in rows]

    def ask_scope(self):
        self.add(LeadTask(id=1, project_id="meal", request="r", title="Write the plan", detail="d", bot="01-scope",
                          status="waiting"),
                 Message(project_id="meal", stage_key=lead.LEAD, role="assistant",
                         content="Scope analyst needs you.\n\nOnly you can answer these:\n1. Should other programs "
                                 "reach it? A) No, website only B) Yes, read only",
                         steps=json.dumps([{"t": "lead", "kind": "ask", "bot": "01-scope"}])))

    def brief_off(self):
        with Session(self.engine) as s:
            row = owner_inbox._row(s)
            row.brief = json.dumps({"on": False})
            s.add(row)
            s.commit()


class Waiting(Base):
    def test_a_bots_question_is_listed_with_its_first_question(self):
        self.ask_scope()
        with Session(self.engine) as s:
            items = owner_inbox.waiting(s)
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["kind"], "question")
        self.assertEqual(items[0]["bot_name"], "Scope analyst")
        self.assertIn("other programs", items[0]["text"])

    def test_a_browser_handed_over_is_listed(self):
        folder = bot_browser.ROOT / "meal" / "05-deploy"
        folder.mkdir(parents=True)
        (folder / "ask.json").write_text(json.dumps({"id": "a1", "kind": "take_over", "message": "Sign in to Vercel",
                                                     "asked_at": datetime.now(timezone.utc).isoformat()}))
        with Session(self.engine) as s:
            s.add(Run(project_id="meal", stage_key="05-deploy"))  # the bot's run, waiting for the browser back
            s.commit()
            items = owner_inbox.waiting(s)
        self.assertEqual([(i["kind"], i["bot_name"], i["text"]) for i in items],
                         [("browser", "Ship Bot", "Sign in to Vercel")])

    def test_a_browser_whose_bot_stopped_is_not(self):
        # A restart ends the run and closes its browser: nobody would take it back.
        folder = bot_browser.ROOT / "meal" / "05-deploy"
        folder.mkdir(parents=True)
        (folder / "ask.json").write_text(json.dumps({"id": "a1", "kind": "take_over", "message": "Sign in to Vercel",
                                                     "asked_at": datetime.now(timezone.utc).isoformat()}))
        with Session(self.engine) as s:
            self.assertEqual(owner_inbox.waiting(s), [])

    def test_a_browser_the_bot_gave_up_on_is_not(self):
        folder = bot_browser.ROOT / "meal" / "05-deploy"
        folder.mkdir(parents=True)
        old = datetime.now(timezone.utc) - timedelta(seconds=bot_browser.ASK_WAIT + 60)
        (folder / "ask.json").write_text(json.dumps({"id": "a1", "kind": "take_over", "message": "x",
                                                     "asked_at": old.isoformat()}))
        with Session(self.engine) as s:
            self.assertEqual(owner_inbox.waiting(s), [])


class AtOnce(Base):
    def setUp(self):
        super().setUp()
        self.brief_off()

    def test_a_question_is_told_once_after_it_has_waited(self):
        self.ask_scope()
        owner_inbox.tick(NOW)
        self.assertEqual(self.chief_cards(), [])  # just appeared: the owner may be on it
        owner_inbox.tick(NOW + owner_inbox.PING_AFTER)
        cards = self.chief_cards()
        self.assertEqual(len(cards), 1)
        self.assertEqual(cards[0]["mode"], "now")
        self.assertEqual(cards[0]["items"][0]["project"], "meal")
        owner_inbox.tick(NOW + owner_inbox.PING_AFTER * 3)
        self.assertEqual(len(self.chief_cards()), 1)  # told once

    def test_no_ping_while_the_owner_is_on_that_project(self):
        self.ask_scope()
        owner_inbox.tick(NOW)
        self.add(Message(project_id="meal", stage_key=lead.LEAD, role="user", content="hi",
                         created_at=NOW + owner_inbox.PING_AFTER - timedelta(seconds=5)))
        owner_inbox.tick(NOW + owner_inbox.PING_AFTER)
        self.assertEqual(self.chief_cards(), [])


class DailyBrief(Base):
    def test_the_brief_comes_once_a_day_at_its_time(self):
        with Session(self.engine) as s:
            row = owner_inbox._row(s)
            row.brief = json.dumps({"on": True, "now": False, "at": "09:00", "tz": "UTC", "feed": False})
            s.add(row)
            s.commit()
        self.ask_scope()
        self.add(LeadTask(id=2, project_id="meal", request="r", title="Put it online", detail="d", bot="05-deploy",
                          status="failed", note="The build was blocked", finished_at=NOW - timedelta(hours=1)),
                 Deployment(project_id="meal", status="idle"))
        owner_inbox.tick(NOW.replace(hour=8, minute=59))
        self.assertEqual(self.chief_cards(), [])  # not yet
        owner_inbox.tick(NOW)
        cards = self.chief_cards()
        self.assertEqual(len(cards), 1)
        self.assertEqual(cards[0]["mode"], "daily")
        self.assertEqual([i["kind"] for i in cards[0]["items"]], ["question", "failed"])
        owner_inbox.tick(NOW + timedelta(hours=2))
        self.assertEqual(len(self.chief_cards()), 1)  # once a day

    def test_nothing_to_say_means_no_brief(self):
        with Session(self.engine) as s:
            row = owner_inbox._row(s)
            row.brief = json.dumps({"on": True, "at": "09:00", "tz": "UTC"})
            s.add(row)
            s.commit()
        owner_inbox.tick(NOW)
        self.assertEqual(self.chief_cards(), [])

    def test_a_failed_task_done_again_later_is_not_broken(self):
        self.add(LeadTask(id=2, project_id="meal", request="r", title="Check", detail="d", bot="05-deploy",
                          status="failed", finished_at=NOW - timedelta(hours=2)),
                 LeadTask(id=3, project_id="meal", request="r", title="Check", detail="d", bot="05-deploy",
                          status="done", finished_at=NOW - timedelta(hours=1)))
        with Session(self.engine) as s:
            self.assertEqual(owner_inbox.broken(s, NOW - timedelta(days=1)), [])
            done = owner_inbox.finished(s, NOW - timedelta(days=1))
        self.assertEqual([(d["kind"], d["count"]) for d in done], [("done", 1)])


class SayItOnce(Base):
    def lead_rows(self) -> list[Message]:
        with Session(self.engine) as s:
            return s.exec(select(Message).where(Message.stage_key == lead.LEAD).order_by(Message.id)).all()

    def test_the_answer_to_the_request_takes_the_place_of_the_note_above_it(self):
        lead.say("meal", "The final check is blocked by a file lock, so the site is still getting ready.",
                 cards=[{"type": "site"}])
        with Session(self.engine) as s:
            folded = lead._fold(s, "meal", "Meal Split is built. It isn't online yet.",
                                {"t": "lead", "kind": "done", "bot": "05-deploy", "cards": [{"type": "work"}]})
        self.assertTrue(folded)
        rows = self.lead_rows()
        self.assertEqual(len(rows), 1)
        step = json.loads(rows[0].steps)[0]
        self.assertEqual((step["kind"], step["folded"]), ("done", 1))
        self.assertEqual([c["type"] for c in step["cards"]], ["work", "site"])

    def test_a_note_saying_the_same_again_folds_in(self):
        lead.say("meal", "The same file lock blocked the build again, so the site stays at getting ready.")
        lead.say("meal", "The build was blocked by the same file lock again: the site stays at getting ready for now.")
        self.assertEqual(len(self.lead_rows()), 1)

    def test_a_note_about_something_else_stands_on_its_own(self):
        lead.say("meal", "Scope analyst finished the plan with eleven pages.")
        lead.say("meal", "Data architect designed twelve saved lists for your meals and friends.")
        self.assertEqual(len(self.lead_rows()), 2)

    def test_nothing_folds_across_the_owner_or_a_bot(self):
        lead.say("meal", "The same file lock blocked the build again.")
        lead.say("meal", "ok", role="user")
        lead.say("meal", "The same file lock blocked the build again.")
        lead.say("meal", "The same file lock blocked the build again.", kind="from_bot", bot="05-deploy")
        lead.say("meal", "The same file lock blocked the build again.")
        self.assertEqual(len(self.lead_rows()), 5)


class Rules(unittest.TestCase):
    def test_every_rule_says_how_it_is_kept(self):
        groups = owner_rules.rules()
        self.assertEqual(set(groups), {"own", "ask", "never"})
        for rules in groups.values():
            self.assertTrue(rules)
            for r in rules:
                self.assertIn(r["enforced"], ("code", "instructions"))
                self.assertTrue(r["text"] and r["detail"])

    def test_the_rules_it_calls_code_are_in_the_code(self):
        from app import custom_bots, pull_requests

        self.assertIn("browser_evaluate", bot_browser.BLOCKED)  # no code run in pages
        self.assertIn("browser_file_upload", bot_browser.BLOCKED)  # no files sent to websites
        self.assertIn("05-deploy", lead.NEEDS_OK)  # going online waits for the owner
        self.assertTrue(lead.HOW_BUILT.search("Will any other program need to reach it through an API?"))
        self.assertTrue(lead.OWNERS_CALL.search("Can I install the new version of next?"))
        self.assertIn("no bot ever merges", pull_requests.__doc__)
        self.assertFalse(custom_bots.TOOL_DEFAULTS["code"])  # Change code starts off


if __name__ == "__main__":
    unittest.main()


class TeamProgress(Base):
    """Each team's results reach the Chief's chat as they happen, on a card per project."""

    def setUp(self):
        super().setUp()
        self.brief_off()
        with Session(self.engine) as s:
            s.add(Project(id="latex", name="LaTeX Editor", team_config=json.dumps(TEAM)))
            s.commit()
        owner_inbox.tick(NOW)  # the first look starts the feed from now

    def finish(self, task_id, project, bot, title, report, status="done", at=NOW + timedelta(minutes=1)):
        self.add(LeadTask(id=task_id, project_id=project, request="r", title=title, detail="d", bot=bot,
                          status=status, started_at=at - timedelta(minutes=5), finished_at=at,
                          note=None if status == "done" else report),
                 Message(project_id=project, stage_key=lead.LEAD, role="assistant", content=report + "\n\n## Details\nmore",
                         steps=json.dumps([{"t": "lead", "kind": "from_bot", "bot": bot, "brief": report}]),
                         created_at=at - timedelta(seconds=2)))

    def updates(self) -> list[dict]:
        with Session(self.engine) as s:
            rows = s.exec(select(ChiefMessage).order_by(ChiefMessage.id)).all()
        return [(r.role, json.loads(r.cards)[0]) for r in rows]

    def test_a_finished_task_reaches_the_chief_with_its_team_and_the_bots_words(self):
        self.finish(1, "meal", "01-scope", "Write the plan", "The plan is ready: 6 features.")
        owner_inbox.tick(NOW + timedelta(minutes=2))
        [(role, card)] = self.updates()
        self.assertEqual(role, chief.UPDATE)
        self.assertEqual((card["type"], card["project"], card["project_name"]), ("team_update", "meal", "Meal Split"))
        [item] = card["items"]
        self.assertEqual((item["kind"], item["bot_name"], item["title"]), ("done", "Scope analyst", "Write the plan"))
        self.assertEqual(item["text"], "The plan is ready: 6 features.")
        self.assertIn("## Details", item["full"])
        owner_inbox.tick(NOW + timedelta(minutes=3))
        self.assertEqual(len(self.updates()), 1)  # told once

    def test_each_project_gets_its_own_card_and_later_news_joins_it(self):
        self.finish(1, "meal", "01-scope", "Write the plan", "Plan ready.")
        self.finish(2, "latex", "05-deploy", "Put it online", "Blocked by the host.", status="failed")
        owner_inbox.tick(NOW + timedelta(minutes=2))
        cards = [c for _, c in self.updates()]
        self.assertEqual([(c["project"], [i["kind"] for i in c["items"]]) for c in cards],
                         [("meal", ["done"]), ("latex", ["failed"])])
        self.add(Message(project_id="latex", stage_key=lead.LEAD, role="assistant", content="Your editor is ready.",
                         steps=json.dumps([{"t": "lead", "kind": "done"}]), created_at=NOW + timedelta(minutes=3)))
        owner_inbox.tick(NOW + timedelta(minutes=4))
        cards = [c for _, c in self.updates()]
        self.assertEqual(len(cards), 2)  # the latex card was the last message: the answer joined it
        self.assertEqual([i["kind"] for i in cards[1]["items"]], ["failed", "answer"])

    def test_a_request_the_chief_passed_on_shows_only_its_outcome(self):
        # The Chief passed "Fix the bugs" to the latex lead: its card follows the tasks live.
        asked = Message(project_id="latex", stage_key=lead.LEAD, role="user", content="Fix the bugs.",
                        created_at=NOW - timedelta(minutes=10))
        self.add(asked)
        with Session(self.engine) as s:
            first = s.exec(select(Message).where(Message.content == "Fix the bugs.")).one().id
        chief.say("Passing it on.", [{"type": "tell_lead", "status": "done", "project": "latex", "thread": first,
                                      "message": "Fix the bugs.", "label": "x"}], role="chief")
        self.add(LeadTask(id=1, project_id="latex", request="r", title="Fix them", detail="d", bot="04-build",
                          status="done", created_at=NOW - timedelta(minutes=9), started_at=NOW - timedelta(minutes=9),
                          finished_at=NOW + timedelta(minutes=1)))
        self.finish(2, "meal", "01-scope", "Write the plan", "Plan ready.")  # another team's work still comes
        owner_inbox.tick(NOW + timedelta(minutes=2))
        cards = [c for role, c in self.updates() if role == chief.UPDATE]
        self.assertEqual([c["project"] for c in cards], ["meal"])  # no latex task card while it runs
        self.add(Message(project_id="latex", stage_key=lead.LEAD, role="assistant", content="All bugs are fixed.",
                         steps=json.dumps([{"t": "lead", "kind": "done"}]), created_at=NOW + timedelta(minutes=3)))
        owner_inbox.tick(NOW + timedelta(minutes=4))
        cards = [c for role, c in self.updates() if role == chief.UPDATE]
        self.assertEqual([(c["project"], [i["kind"] for i in c["items"]]) for c in cards],
                         [("meal", ["done"]), ("latex", ["answer"])])  # the outcome, once it's done

    def test_turned_off_nothing_is_posted(self):
        with Session(self.engine) as s:
            row = owner_inbox._row(s)
            row.brief = json.dumps({"on": False, "feed": False})
            s.add(row)
            s.commit()
        self.finish(1, "meal", "01-scope", "Write the plan", "Plan ready.")
        owner_inbox.tick(NOW + timedelta(minutes=2))
        self.assertEqual(self.updates(), [])

    def test_an_update_does_not_take_the_chiefs_turn(self):
        chief.say("What's new?", role="user")
        self.finish(1, "meal", "01-scope", "Write the plan", "Plan ready.")
        owner_inbox.tick(NOW + timedelta(minutes=2))
        with Session(self.engine) as s:
            last = s.exec(select(ChiefMessage).where(ChiefMessage.role != chief.UPDATE)
                          .order_by(ChiefMessage.id.desc())).first()
            self.assertEqual(last.role, "user")
            self.assertIn('Scope analyst finished "Write the plan"', chief._history(s))
