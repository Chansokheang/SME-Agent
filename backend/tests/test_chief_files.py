"""Files the owner attaches in the Chief's chat: what the Chief is told, and what a handover carries."""

import tempfile
import unittest
from pathlib import Path
from unittest import mock

from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine

from app import chat_files, chief
from app.db import ChiefMessage


class ChiefFiles(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        root = Path(self.dir.name)
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(self.engine)
        self.patches = [
            mock.patch.object(chief, "FILES", root / "chief-files"),
            mock.patch.object(chief, "engine", self.engine),
            mock.patch.object(chat_files, "folder", lambda project_id: (root / project_id).mkdir(exist_ok=True) or root / project_id),
        ]
        for p in self.patches:
            p.start()
        self.receipt = chat_files.save_in(chief.files_folder(), "receipt.jpg", b"jpeg bytes")
        self.menu = chat_files.save_in(chief.files_folder(), "menu.pdf", b"pdf bytes")

    def tearDown(self):
        for p in self.patches:
            p.stop()
        self.engine.dispose()
        self.dir.cleanup()

    def test_the_chief_is_told_where_to_read_them(self):
        told = chief._attached([self.receipt])
        self.assertIn(f"files/{self.receipt['file']}", told)
        self.assertIn('named "receipt.jpg"', told)
        self.assertEqual(chief._attached([]), "")

    def test_a_handover_carries_the_named_files_or_the_latest_ones(self):
        chief.say("Here's a receipt", role="user", files=[self.receipt])
        chief.say("And the menu", role="user", files=[self.menu])
        with Session(self.engine) as s:
            named = chief._picked_files(s, {"files": [f"files/{self.receipt['file']}", "../secret.txt"]}, 16)
            unnamed = chief._picked_files(s, {}, 16)
            latest = chief._picked_files(s, {}, 1)
        self.assertEqual([f["file"] for f in named], [self.receipt["file"]])
        self.assertEqual([f["file"] for f in unnamed], [self.receipt["file"], self.menu["file"]])
        self.assertEqual([f["file"] for f in latest], [self.menu["file"]])

    def test_carry_copies_them_into_the_project(self):
        sent = chief._carry("p1", [self.receipt, {"file": "missing-x.jpg"}])
        self.assertEqual([f["file"] for f in sent], [self.receipt["file"]])
        self.assertEqual((chat_files.folder("p1") / self.receipt["file"]).read_bytes(), b"jpeg bytes")

    def test_messages_keep_their_files(self):
        row = chief.say("Look", role="user", files=[self.receipt])
        with Session(self.engine) as s:
            self.assertEqual(chief.out(s.get(ChiefMessage, row.id))["files"][0]["name"], "receipt.jpg")


class ExcelSpreadsheets(unittest.TestCase):
    """The ERP importer asks owners to share their spreadsheet in the chat: Excel files must attach."""

    def test_excel_files_are_allowed(self):
        self.assertTrue(chat_files.allowed("prices.xlsx"))
        self.assertTrue(chat_files.allowed("old.XLS"))
        self.assertEqual(chat_files.KINDS[".xlsx"], "spreadsheet")
        self.assertNotIn(".xlsx", chat_files.TEXT_KINDS)

    def test_an_xlsx_skips_the_text_secret_scan(self):
        import asyncio
        import io

        from fastapi import HTTPException
        from starlette.datastructures import UploadFile

        from app import main

        upload = lambda name: UploadFile(io.BytesIO(b"PK\x03\x04 zipped sheet"), filename=name)  # noqa: E731
        with mock.patch.object(main.project_keys, "looks_secret", return_value=True):
            self.assertEqual(asyncio.run(main._chat_upload(upload("prices.xlsx"))), b"PK\x03\x04 zipped sheet")
            with self.assertRaises(HTTPException):
                asyncio.run(main._chat_upload(upload("prices.csv")))

    def test_the_chief_passes_a_spreadsheet_on_instead_of_reading_it(self):
        told = chief._attached([{"file": "abc123-prices.xlsx", "name": "prices.xlsx", "kind": "spreadsheet"}])
        self.assertIn("files/abc123-prices.xlsx (an Excel spreadsheet: don't open it", told)
        self.assertIn("tell_lead", told)


class BuildChoicesStayWithTheOwner(unittest.TestCase):
    """The lead may settle a bot's small questions, never how the system is built (Meal Split, Dec 2026:
    it answered "will other programs reach it?" itself)."""

    def test_api_question_goes_back_to_the_owner(self):
        from app import lead

        opened = ("1. Which currency are your receipts in? A) USD, B) KRW\n"
                  "3. Will any other program need to reach Meal Split by itself, like a phone app? A) no, B) yes")
        answer, owner = lead.owners_calls(opened, "3. A) No, just the website.", "1. Which currency? A) USD, B) KRW")
        self.assertEqual(answer, "")
        self.assertIn("3. Will any other program", owner)
        self.assertIn("1. Which currency", owner)

    def test_small_choices_stay_settled(self):
        from app import lead

        answer, owner = lead.owners_calls("2. How many friends per meal at most? A) 8, B) 20", "2. 20, changeable later.", "")
        self.assertEqual(answer, "2. 20, changeable later.")
        self.assertEqual(owner, "")


if __name__ == "__main__":
    unittest.main()
