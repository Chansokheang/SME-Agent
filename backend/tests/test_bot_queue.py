"""A bot's own chat: messages the owner sends while the bot works wait, and go to it together when it
finishes, each kept as its own bubble (main._queue_message, main.send_queued)."""

import asyncio
import json
import unittest
from unittest import mock

from fastapi import HTTPException
from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine, select

from app import chat_files, lead, main
from app.db import Message, Project, Run

BOT = "agent-writer"


class Base(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(self.engine)
        self.patches = [mock.patch.object(main, "engine", self.engine), mock.patch.object(lead, "engine", self.engine),
                        mock.patch.object(chat_files, "describe", side_effect=lambda _p, names: [
                            {"file": n, "name": n, "kind": "file"} for n in names])]
        for p in self.patches:
            p.start()
        self.sent: list[main.SendMessage] = []
        with Session(self.engine) as s:
            s.add(Project(id="p1", name="Test"))
            s.commit()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        self.engine.dispose()

    def queue(self, text: str, files: list[str] | None = None) -> dict:
        with Session(self.engine) as s:
            return main._queue_message(s, "p1", BOT, main.SendMessage(content=text, attachments=files or [],
                                                                       queue=True))

    def rows(self, role: str | None = None) -> list[Message]:
        with Session(self.engine) as s:
            query = select(Message).where(Message.stage_key == BOT)
            if role:
                query = query.where(Message.role == role)
            return list(s.exec(query.order_by(Message.id)).all())

    async def fake_send(self, project_id, stage_key, body, session):
        """What send_message does that matters here: a run, and the message it got as the owner's."""
        self.sent.append(body)
        run = Run(project_id=project_id, stage_key=stage_key)
        session.add(run)
        session.add(Message(project_id=project_id, stage_key=stage_key, role="user", content=body.content,
                            run_id=run.id))
        session.commit()
        return {"run_id": run.id}


class Queue(Base):
    def test_waiting_messages_are_kept_apart(self):
        out = self.queue("Use the blue logo")
        self.assertTrue(out["queued"])
        self.assertIsNone(out["run_id"])
        self.queue("", ["shot.png"])
        waiting = self.rows("queued")
        self.assertEqual([m.content for m in waiting], ["Use the blue logo", "Please look at the attached file."])
        self.assertEqual(json.loads(waiting[1].attachments)[0]["file"], "shot.png")

    def test_no_more_than_the_limit_wait(self):
        for i in range(main.MAX_QUEUED):
            self.queue(f"note {i}")
        with self.assertRaises(HTTPException) as caught:
            self.queue("one too many")
        self.assertEqual(caught.exception.status_code, 409)

    def test_sent_together_when_the_bot_is_free(self):
        self.queue("Use the blue logo")
        self.queue("And a bigger title", ["shot.png"])
        with mock.patch.object(main, "send_message", self.fake_send):
            run_id = asyncio.run(main.send_queued("p1", BOT))
        self.assertIsNotNone(run_id)
        self.assertEqual(len(self.sent), 1)
        self.assertIn("1. Use the blue logo", self.sent[0].content)
        self.assertIn("2. And a bigger title", self.sent[0].content)
        self.assertEqual(self.sent[0].attachments, ["shot.png"])
        # The chat shows the two messages as written, both part of the new run; nothing waits any more.
        users = self.rows("user")
        self.assertEqual([m.content for m in users], ["Use the blue logo", "And a bigger title"])
        self.assertTrue(all(m.run_id == run_id for m in users))
        self.assertEqual(self.rows("queued"), [])

    def test_one_message_goes_as_written(self):
        self.queue("Only this")
        with mock.patch.object(main, "send_message", self.fake_send):
            asyncio.run(main.send_queued("p1", BOT))
        self.assertEqual(self.sent[0].content, "Only this")

    def test_nothing_sent_while_the_bot_still_works(self):
        self.queue("Later please")
        with Session(self.engine) as s:
            s.add(Run(project_id="p1", stage_key=BOT, status="running"))
            s.commit()
        with mock.patch.object(main, "send_message", self.fake_send):
            self.assertIsNone(asyncio.run(main.send_queued("p1", BOT)))
        self.assertEqual(self.sent, [])
        self.assertEqual(len(self.rows("queued")), 1)

    def test_a_message_the_bot_cant_take_is_kept_with_the_reason(self):
        self.queue("Change the menu")

        async def refuse(*_args):
            raise HTTPException(409, "This stage is approved. Reopen it to make changes.")

        with mock.patch.object(main, "send_message", refuse):
            self.assertIsNone(asyncio.run(main.send_queued("p1", BOT)))
        self.assertEqual([m.content for m in self.rows("user")], ["Change the menu"])
        self.assertIn("approved", self.rows("error")[0].content)
        self.assertEqual(self.rows("queued"), [])

    def test_owner_can_take_a_waiting_message_back(self):
        out = self.queue("Never mind this")
        with Session(self.engine) as s:
            main.unqueue_message("p1", BOT, out["message_id"], s)
        self.assertEqual(self.rows(), [])
        with Session(self.engine) as s, self.assertRaises(HTTPException):
            main.unqueue_message("p1", BOT, out["message_id"], s)


class LeadWaitsItsTurn(Base):
    def test_lead_task_waits_while_the_owners_message_runs(self):
        calls = []

        async def busy_once(project_id, stage_key, body, session):
            calls.append(body.content)
            if len(calls) == 1:
                raise HTTPException(409, main.BOT_BUSY)
            run = Run(project_id=project_id, stage_key=stage_key, status="succeeded")
            session.add(run)
            session.add(Message(project_id=project_id, stage_key=stage_key, role="assistant", content="Done.",
                                run_id=run.id))
            session.commit()
            return {"run_id": run.id}

        async def no_wait(_seconds):
            return None

        with mock.patch.object(main, "send_message", busy_once), mock.patch.object(lead.asyncio, "sleep", no_wait), \
                mock.patch.object(lead, "_told_notes", return_value=True):
            text, failed, _ = asyncio.run(lead._run_bot("p1", {"key": BOT, "name": "Writer"}, "Write it"))
        self.assertEqual(len(calls), 2)
        self.assertFalse(failed)
        self.assertEqual(text, "Done.")


if __name__ == "__main__":
    unittest.main()
