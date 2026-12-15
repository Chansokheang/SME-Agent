"""The two file steps of an automation like "save Anthropic's receipt PDFs to Drive": the email service saves
an email's attachments to the bot's own folder, and the Drive bridge uploads a file from there. No real
mailbox or Drive: the mail server and Google's API are stand-ins."""

import io
import json
import shutil
import tempfile
import unittest
import urllib.parse
from email.message import EmailMessage
from pathlib import Path
from unittest import mock

from app import drive_files_mcp, email_mcp

PDF = b"%PDF-1.4 receipt for December"


def receipt(name="Receipt-2026-12.pdf", data=PDF) -> bytes:
    m = EmailMessage()
    m["From"] = "Anthropic <invoice@mail.anthropic.com>"
    m["Subject"] = "Your receipt from Anthropic"
    m.set_content("Thanks for your payment.")
    m.add_attachment(data, maintype="application", subtype="pdf", filename=name)
    m.add_attachment(b"not wanted", maintype="text", subtype="plain", filename="notes.txt")
    return m.as_bytes()


class SaveAttachments(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.mkdtemp()
        self.patches = [mock.patch.object(email_mcp, "FILES", self.folder),
                        mock.patch.object(email_mcp, "SHOWN", "docs/bots/agent-solo/files"),
                        mock.patch.object(email_mcp, "_imap", return_value=object()),
                        mock.patch.object(email_mcp, "_open"), mock.patch.object(email_mcp, "_close")]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        shutil.rmtree(self.folder, ignore_errors=True)

    def save(self, raw, **args):
        with mock.patch.object(email_mcp, "_fetch", return_value=raw):
            return email_mcp.save_attachments({"id": "42", **args})

    def test_saves_once_and_filters(self):
        first = self.save(receipt(), only=".pdf")
        self.assertEqual(first, [{"file": "docs/bots/agent-solo/files/Receipt-2026-12.pdf", "bytes": len(PDF), "already_saved": False}])
        self.assertEqual((Path(self.folder) / "Receipt-2026-12.pdf").read_bytes(), PDF)
        again = self.save(receipt(), only=".pdf")
        self.assertTrue(again[0]["already_saved"])  # the same file twice: not saved again
        self.assertEqual(len(self.save(receipt())), 2)  # without "only", every attachment

    def test_same_name_other_file_gets_a_number(self):
        self.save(receipt(), only="pdf")
        other = self.save(receipt(data=b"%PDF another month"), only="pdf")
        self.assertEqual(other[0]["file"], "docs/bots/agent-solo/files/Receipt-2026-12 (2).pdf")

    def test_names_cant_leave_the_folder(self):
        out = self.save(receipt(name="../../evil.pdf"), only="pdf")
        self.assertEqual(out[0]["file"].rsplit("/", 1)[0], "docs/bots/agent-solo/files")
        self.assertEqual(list(Path(self.folder).parent.glob("evil.pdf")), [])
        self.assertEqual(len(list(Path(self.folder).iterdir())), 1)

    def test_needs_a_folder(self):
        with mock.patch.object(email_mcp, "FILES", ""):
            with self.assertRaises(email_mcp.Trouble):
                email_mcp.save_attachments({"id": "1"})


class FakeDrive:
    """Google Drive's files API, in memory."""

    def __init__(self):
        self.items = [{"id": "root", "name": "My Drive", "mimeType": drive_files_mcp.FOLDER, "parents": []}]
        self.uploads = 0

    def __call__(self, request, timeout=None):
        url = urllib.parse.urlparse(request.full_url)
        assert request.get_header("Authorization") == "Bearer drive-token"
        if request.get_method() == "GET":
            q = urllib.parse.parse_qs(url.query)["q"][0]
            found = [i for i in self.items if f"name = '{i['name']}'" in q and f"'{(i['parents'] or [''])[0]}' in parents" in q
                     and ((i["mimeType"] == drive_files_mcp.FOLDER) == (f"mimeType = '{drive_files_mcp.FOLDER}'" in q))]
            return io.BytesIO(json.dumps({"files": found}).encode())
        if "uploadType=multipart" in url.query:
            body = request.data
            meta = json.loads(body.split(b"\r\n\r\n", 1)[1].split(b"\r\n--", 1)[0])
            data = body.split(b"\r\n\r\n", 2)[2].rsplit(b"\r\n--", 1)[0]
            import hashlib
            item = {"id": f"f{len(self.items)}", "name": meta["name"], "mimeType": "application/pdf", "parents": meta["parents"],
                    "md5Checksum": hashlib.md5(data).hexdigest(), "webViewLink": f"https://drive.google.com/file/d/f{len(self.items)}"}
            self.items.append(item)
            self.uploads += 1
            return io.BytesIO(json.dumps({"id": item["id"], "webViewLink": item["webViewLink"]}).encode())
        meta = json.loads(request.data)
        item = {"id": f"d{len(self.items)}", **meta}
        self.items.append(item)
        return io.BytesIO(json.dumps({"id": item["id"]}).encode())


class DriveBridge(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.mkdtemp()
        (Path(self.folder) / "Receipt.pdf").write_bytes(PDF)
        self.drive = FakeDrive()
        self.patches = [mock.patch.object(drive_files_mcp, "FILES", self.folder),
                        mock.patch.object(drive_files_mcp, "SHOWN", "docs/bots/agent-solo/files"),
                        mock.patch.object(drive_files_mcp, "PREFIX", "STACKEE_DRIVE_"),
                        mock.patch.dict("os.environ", {"STACKEE_DRIVE_GOOGLE_DRIVE_TOKEN": "drive-token"}),
                        mock.patch.object(drive_files_mcp.urllib.request, "urlopen", self.drive)]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        shutil.rmtree(self.folder, ignore_errors=True)

    def call(self, args):
        reply = drive_files_mcp._answer({"jsonrpc": "2.0", "id": 1, "method": "tools/call",
                                         "params": {"name": "upload_file", "arguments": args}})
        return reply["result"]

    def test_uploads_into_new_folders_once(self):
        out = self.call({"file": "docs/bots/agent-solo/files/Receipt.pdf", "folder": "Receipts/Anthropic/2026-12"})
        self.assertFalse(out["isError"], out)
        answer = json.loads(out["content"][0]["text"])
        self.assertTrue(answer["uploaded"])
        self.assertIn("drive.google.com", answer["link"])
        names = [i["name"] for i in self.drive.items if i["mimeType"] == drive_files_mcp.FOLDER]
        self.assertEqual(names, ["My Drive", "Receipts", "Anthropic", "2026-12"])
        again = json.loads(self.call({"file": "Receipt.pdf", "folder": "Receipts/Anthropic/2026-12"})["content"][0]["text"])
        self.assertTrue(again["already_there"])
        self.assertEqual(self.drive.uploads, 1)
        self.assertEqual(len([i for i in self.drive.items if i["mimeType"] == drive_files_mcp.FOLDER]), 4)

    def test_only_files_in_the_bots_folder(self):
        outside = Path(self.folder).parent / "secret-outside.txt"
        for path in ("../secret-outside.txt", str(outside), "C:/Windows/win.ini", "missing.pdf"):
            with self.subTest(path=path):
                out = self.call({"file": path})
                self.assertTrue(out["isError"])
        self.assertEqual(self.drive.uploads, 0)

    def test_not_signed_in(self):
        with mock.patch.dict("os.environ", {"STACKEE_DRIVE_GOOGLE_DRIVE_TOKEN": ""}):
            out = self.call({"file": "Receipt.pdf"})
        self.assertTrue(out["isError"])
        self.assertIn("signs in", out["content"][0]["text"])

    def test_lists_its_tool(self):
        reply = drive_files_mcp._answer({"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
        self.assertEqual([t["name"] for t in reply["result"]["tools"]], ["upload_file"])


if __name__ == "__main__":
    unittest.main()
