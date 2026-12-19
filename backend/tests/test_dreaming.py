"""The nightly memory tidy-up (dreaming.py)."""

import json
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine, select

from app import chief, dreaming, memory, owner_inbox
from app.db import ChiefMessage, ChiefNote, ChiefSettings, MemoryNote, Message, Project

NOW = datetime(2026, 12, 13, 18, 30, tzinfo=timezone.utc)  # 03:30 in Seoul
OLD = NOW - timedelta(days=30)


class Dreaming(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(self.engine)
        self.patches = [mock.patch.object(m, "engine", self.engine) for m in (chief, dreaming, memory, owner_inbox)]
        self.patches.append(mock.patch.object(memory, "write_file", lambda project_id: None))
        for p in self.patches:
            p.start()
        with Session(self.engine) as s:
            s.add(ChiefSettings(id=1, brief=json.dumps({"tz": "Asia/Seoul"})))
            s.add(Project(id="cafe", name="Cafe"))
            s.add(Project(id="quiet", name="Quiet"))
            s.add(MemoryNote(id=1, project_id="cafe", kind="fact", text="Open 9 to 6", source="Owner", updated_at=OLD))
            s.add(MemoryNote(id=2, project_id="cafe", kind="fact", text="Opens at 9, closes at 6", source="Owner", updated_at=OLD))
            s.add(MemoryNote(id=3, project_id="cafe", kind="preference", text="No photos of people", source="Owner", updated_at=OLD))
            s.add(MemoryNote(id=4, project_id="quiet", kind="fact", text="Sells tea",
                             updated_at=OLD))
            s.add(Message(project_id="cafe", stage_key="00-lead", role="user", content="We now close at 8 on Fridays.",
                          created_at=(NOW - timedelta(hours=5))))
            s.commit()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        self.engine.dispose()

    def brain(self, answers):
        prompts = []

        def answer(prompt, on=None):
            prompts.append(prompt)
            return json.dumps(answers.pop(0)) if answers else "{}"

        return prompts, mock.patch.object(chief, "_brain", answer)

    def test_it_runs_once_a_day_after_three_in_the_owners_time(self):
        self.assertFalse(dreaming.due(NOW - timedelta(hours=1)))  # 02:30 in Seoul
        self.assertTrue(dreaming.due(NOW))
        prompts, brain = self.brain([])
        with brain:
            dreaming.dream(NOW)
        self.assertFalse(dreaming.due(NOW + timedelta(hours=2)))
        self.assertTrue(dreaming.due(NOW + timedelta(days=1)))

    def test_repeats_merge_and_newer_words_win(self):
        prompts, brain = self.brain([
            {"remember": [{"op": "update", "id": 1, "text": "Open 9 to 6, and to 8 on Fridays"},
                          {"op": "remove", "id": 2}]},
            {"notes": []},
        ])
        with brain:
            result = dreaming.dream(NOW)
        self.assertEqual(result["changed"], {"cafe": 2})
        with Session(self.engine) as s:
            texts = {n.id: n.text for n in s.exec(select(MemoryNote)).all()}
            log = json.loads(s.get(ChiefSettings, 1).dreamt)["log"]
        self.assertEqual(texts[1], "Open 9 to 6, and to 8 on Fridays")
        self.assertNotIn(2, texts)
        self.assertEqual(texts[3], "No photos of people")
        self.assertIn("We now close at 8 on Fridays.", prompts[0])
        # What it removed can be put back by hand.
        self.assertIn({"project": "cafe", "op": "remove", "before": "Opens at 9, closes at 6", "at": NOW.isoformat()}, log)

    def test_a_project_with_nothing_new_isnt_read(self):
        prompts, brain = self.brain([{"remember": []}, {"notes": []}])
        with brain:
            dreaming.dream(NOW)
        self.assertEqual(len(prompts), 2)  # Cafe and the Chief, never Quiet
        self.assertNotIn("Sells tea", "".join(prompts))

    def test_the_chief_keeps_lasting_preferences_but_never_secrets(self):
        with Session(self.engine) as s:
            s.add(ChiefMessage(role="user", content="Always answer me in Korean.",
                               created_at=(NOW - timedelta(hours=2))))
            s.add(ChiefNote(id=7, text="Owner likes short answers"))
            s.commit()
        prompts, brain = self.brain([
            {"remember": []},
            {"notes": [{"op": "add", "text": "Answer the owner in Korean"},
                       {"op": "add", "text": "Their key is sk-ant-abcdefghijklmnopqrstu"},
                       {"op": "update", "id": 7, "text": "Owner likes short, plain answers"}]},
        ])
        with brain:
            result = dreaming.dream(NOW)
        with Session(self.engine) as s:
            notes = sorted(n.text for n in s.exec(select(ChiefNote)).all())
        self.assertEqual(notes, ["Answer the owner in Korean", "Owner likes short, plain answers"])
        self.assertEqual(result["changed"]["chief"], 2)
        self.assertIn("(in Cafe) We now close at 8 on Fridays.", prompts[1])

    def test_a_project_kept_out_is_never_read_or_changed(self):
        with Session(self.engine) as s:
            s.get(ChiefSettings, 1).dreamt = json.dumps({"skip": ["cafe"]})
            s.commit()
        prompts, brain = self.brain([{"notes": []}])
        with brain:
            dreaming.dream(NOW)
        self.assertNotIn("Open 9 to 6", "".join(p for p in prompts if "Project: Cafe" in p))
        self.assertFalse(any("Project: Cafe" in p for p in prompts))
        with Session(self.engine) as s:
            self.assertEqual(json.loads(s.get(ChiefSettings, 1).dreamt)["skip"], ["cafe"])

    def test_the_next_pass_reads_only_what_came_after(self):
        prompts, brain = self.brain([{"remember": []}, {"notes": []}])
        with brain:
            dreaming.dream(NOW)
        prompts, brain = self.brain([])
        with brain:
            dreaming.dream(NOW + timedelta(days=1))
        self.assertEqual(prompts, [])  # nothing new anywhere: no model call at all

    def test_a_failed_night_is_read_again_the_next_night(self):
        def broken(project, since, log):
            raise RuntimeError("no account")

        with mock.patch.object(dreaming, "tidy_project", side_effect=broken), \
                mock.patch.object(dreaming, "tidy_chief", return_value=0):
            dreaming.dream(NOW)
        seen = []
        with mock.patch.object(dreaming, "tidy_project", side_effect=lambda p, since, log: seen.append((p.id, since)) or 0), \
                mock.patch.object(dreaming, "tidy_chief", return_value=0):
            dreaming.dream(NOW + timedelta(days=1))
        # Both projects read back from before the failed night, not only from it.
        self.assertTrue(seen)
        self.assertTrue(all(since <= NOW - dreaming.FIRST_SINCE + timedelta(seconds=1) for _, since in seen))


if __name__ == "__main__":
    unittest.main()
