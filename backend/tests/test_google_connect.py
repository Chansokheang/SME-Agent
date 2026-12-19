"""Connecting Google in one click: each sign-in learns its account, so several Gmail mailboxes read apart
("Gmail (a@gmail.com)"), and each signed-in Gmail brings Stackee's attachment bridge (Google's Gmail
service can't hand over a file). No real Google: its API is a stand-in."""

import base64
import json
import shutil
import tempfile
import unittest
from dataclasses import dataclass, field
from pathlib import Path
from unittest import mock

from app import bot_mcp, chief_automations, gmail_files_mcp, service_signin
from app.db import Connector, Project

PDF = b"%PDF-1.4 receipt for December"


def b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def id_token(claims: dict) -> str:
    return "e30." + b64(json.dumps(claims).encode()) + ".sig"


class Account(unittest.TestCase):
    def test_reads_the_email_from_the_id_token(self):
        self.assertEqual(service_signin.account_of({"id_token": id_token({"email": "a@gmail.com"})}), "a@gmail.com")

    def test_no_id_token_or_no_email(self):
        self.assertEqual(service_signin.account_of({}), "")
        self.assertEqual(service_signin.account_of({"id_token": "not-a-jwt"}), "")
        self.assertEqual(service_signin.account_of({"id_token": id_token({"sub": "1"})}), "")

    def test_named_for_the_account(self):
        self.assertEqual(service_signin.named_for("Gmail", "a@gmail.com"), "Gmail (a@gmail.com)")
        # signed in again as someone else: the old account is replaced, not stacked
        self.assertEqual(service_signin.named_for("Gmail (a@gmail.com)", "b@gmail.com"), "Gmail (b@gmail.com)")
        self.assertEqual(service_signin.named_for("Gmail", ""), "Gmail")


class GoogleSignIn(unittest.TestCase):
    def test_asks_for_the_account_too(self):
        c = Connector(id="g1", name="Gmail", transport="http", url="https://gmailmcp.googleapis.com/mcp/v1", keys="[]")
        request = mock.Mock(headers={}, url=mock.Mock(scheme="http", netloc="localhost:8001"))
        with mock.patch.object(service_signin.google_app, "get", return_value={"id": "1-a.apps.googleusercontent.com", "secret": "s"}), \
                mock.patch.object(service_signin, "_saved", return_value={}), mock.patch.object(service_signin, "_save"):
            url = service_signin._start_google(c, request)
        scope = dict(p.split("=", 1) for p in url.split("?", 1)[1].split("&"))["scope"]
        self.assertIn("openid", scope)
        self.assertIn("email", scope)
        self.assertIn("gmail.readonly", scope)


class StackeesGoogleApp(unittest.TestCase):
    """With Stackee's own Google app in .env, owners sign in with no setup; their own app still wins."""

    GMAIL = Connector(id="g2", name="Gmail", transport="http", url="https://gmailmcp.googleapis.com/mcp/v1", keys="[]")

    def start(self, host: str, own=None, builtin=("9-stackee.apps.googleusercontent.com", "x")) -> str:
        request = mock.Mock(headers={}, url=mock.Mock(scheme="http", netloc=host))
        settings = service_signin.google_app.settings
        with mock.patch.object(service_signin.google_app, "get", return_value=own), \
                mock.patch.object(settings, "stackee_google_client_id", builtin[0]), \
                mock.patch.object(settings, "stackee_google_client_secret", builtin[1]), \
                mock.patch.object(service_signin, "_saved", return_value={}), mock.patch.object(service_signin, "_save"):
            return service_signin._start_google(self.GMAIL, request)

    def test_signs_in_with_stackees_app(self):
        self.assertIn("client_id=9-stackee.apps.googleusercontent.com", self.start("localhost:8001"))

    def test_the_owners_own_app_wins(self):
        url = self.start("localhost:8001", own={"id": "1-mine.apps.googleusercontent.com", "secret": "s"})
        self.assertIn("client_id=1-mine.apps.googleusercontent.com", url)

    def test_stackees_app_only_on_this_computer(self):
        with self.assertRaises(service_signin.SignInError):
            self.start("stackee.example.com")

    def test_nothing_set(self):
        with self.assertRaises(service_signin.SignInError):
            self.start("localhost:8001", builtin=("", ""))

    def test_not_a_google_client_id(self):
        settings = service_signin.google_app.settings
        with mock.patch.object(settings, "stackee_google_client_id", "hello"), \
                mock.patch.object(settings, "stackee_google_client_secret", "x"):
            self.assertIsNone(service_signin.google_app.builtin())


class FakeGmail:
    """messages/{id} and its attachments; one thread holding two messages."""

    def __init__(self):
        self.messages = {
            "m1": {"id": "m1", "payload": {"parts": [
                {"filename": "", "body": {"size": 10}},
                {"filename": "Receipt-2026-12.pdf", "body": {"attachmentId": "a1", "size": len(PDF)}},
                {"filename": "Invoice.pdf", "body": {"data": b64(b"%PDF invoice"), "size": 12}},
            ]}},
            "m2": {"id": "m2", "payload": {"parts": [{"filename": "logo.png", "body": {"attachmentId": "a2", "size": 3}}]}},
        }

    def get(self, path: str) -> dict:
        if path.startswith("messages/") and "/attachments/" in path:
            return {"data": b64(PDF if path.endswith("a1") else b"png")}
        if path.startswith("messages/"):
            mid = path.split("/")[1].split("?")[0]
            if mid not in self.messages:
                raise gmail_files_mcp._Missing
            return self.messages[mid]
        if path.startswith("threads/t1"):
            return {"messages": list(self.messages.values())}
        raise gmail_files_mcp._Missing


class GmailBridge(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.mkdtemp()
        self.gmail = FakeGmail()
        self.patches = [mock.patch.object(gmail_files_mcp, "FILES", self.folder),
                        mock.patch.object(gmail_files_mcp, "SHOWN", "docs/bots/agent-solo/files"),
                        mock.patch.object(gmail_files_mcp, "_get", side_effect=self.gmail.get)]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        shutil.rmtree(self.folder, ignore_errors=True)

    def test_saves_a_messages_pdfs_once(self):
        first = gmail_files_mcp.save_attachments({"id": "m1", "only": ".pdf"})
        self.assertEqual([f["file"] for f in first], ["docs/bots/agent-solo/files/Receipt-2026-12.pdf",
                                                      "docs/bots/agent-solo/files/Invoice.pdf"])
        self.assertEqual((Path(self.folder) / "Receipt-2026-12.pdf").read_bytes(), PDF)
        again = gmail_files_mcp.save_attachments({"id": "m1", "only": ".pdf"})
        self.assertTrue(all(f["already_saved"] for f in again))

    def test_a_thread_id_saves_every_message(self):
        found = gmail_files_mcp.save_attachments({"id": "t1"})
        self.assertEqual(sorted(f["message"] for f in found), ["m1", "m1", "m2"])

    def test_unknown_message(self):
        with self.assertRaises(gmail_files_mcp.Trouble):
            gmail_files_mcp.save_attachments({"id": "nope"})

    def test_names_cant_leave_the_folder(self):
        self.gmail.messages["m1"]["payload"]["parts"][2]["filename"] = "../../evil.pdf"
        found = gmail_files_mcp.save_attachments({"id": "m1", "only": "evil"})
        self.assertEqual(found[0]["file"], "docs/bots/agent-solo/files/_.._evil.pdf")
        self.assertTrue((Path(self.folder) / "_.._evil.pdf").exists())

    def test_not_signed_in(self):
        with mock.patch.dict("os.environ", {}, clear=True), mock.patch.object(gmail_files_mcp, "PREFIX", "X_"):
            with self.assertRaises(gmail_files_mcp.Trouble):
                gmail_files_mcp._token()

    def test_lists_its_tool(self):
        reply = gmail_files_mcp._answer({"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
        self.assertEqual([t["name"] for t in reply["result"]["tools"]], ["save_attachments"])


class TwoGmailAccounts(unittest.TestCase):
    """Two signed-in Gmail accounts on one bot: each gets its own bridge and token."""

    def test_each_mailbox_its_own_bridge(self):
        @dataclass
        class Stage:
            mcp_config: str = ""
            allowed_tools: list = field(default_factory=list)

        url = "https://gmailmcp.googleapis.com/mcp/v1"
        rows = [Connector(id="g1", name="Gmail (a@gmail.com)", transport="http", url=url, keys="[]"),
                Connector(id="g2", name="Gmail (b@gmail.com)", transport="http", url=url, keys="[]")]
        servers = [{"name": c.name, "transport": "http", "url": url, "command": "", "keys": [], "all_keys": [],
                    "connector": c.id} for c in rows]

        class FakeSession:
            def __init__(self, *_a, **_k):
                pass

            def __enter__(self):
                return self

            def __exit__(self, *_a):
                return False

            def get(self, _model, cid):
                return next(c for c in rows if c.id == cid)

        with mock.patch.object(bot_mcp, "servers", return_value=servers), \
                mock.patch.object(bot_mcp.connectors, "for_bot", return_value=rows), \
                mock.patch.object(bot_mcp.connectors, "values_of", return_value={}), \
                mock.patch.object(bot_mcp.project_keys, "saved_values", return_value={}), \
                mock.patch.object(bot_mcp, "Session", FakeSession), \
                mock.patch.object(bot_mcp.service_signin, "can_sign_in", return_value=True), \
                mock.patch.object(bot_mcp.service_signin, "token", side_effect=lambda c: f"token-{c.id}"):
            stage, env, _ = bot_mcp.direct(Stage(), Project(id="p1", name="x"), "p1", "agent-solo")
        config = json.loads(stage.mcp_config)["mcpServers"]
        bridges = {k: v for k, v in config.items() if v.get("command") and v["args"][0].endswith("gmail_files_mcp.py")}
        self.assertEqual(len(bridges), 2)
        tokens = set()
        for name, entry in bridges.items():
            (var,) = entry["env"]
            tokens.add(env[var])
            self.assertIn(f"mcp__{name}", stage.allowed_tools)
            self.assertIn(entry["args"][entry["args"].index("--account") + 1], {"Gmail (a@gmail.com)", "Gmail (b@gmail.com)"})
        self.assertEqual(tokens, {"token-g1", "token-g2"})
        self.assertNotIn("token-g1", json.dumps(config))  # tokens travel in the environment only


class ChiefSeesTheBridge(unittest.TestCase):
    def test_gmail_lists_save_attachments_even_before_its_tools_are_listed(self):
        c = Connector(id="g9", name="Gmail (a@gmail.com)", transport="http", url="https://gmailmcp.googleapis.com/mcp/v1")
        with mock.patch.object(chief_automations, "_look_later"), \
                mock.patch.object(chief_automations, "TOOLS_FILE", Path(tempfile.gettempdir()) / "no-such-tools.json"):
            names = chief_automations.known_tools(c, ready=True)
        self.assertTrue(any(n.startswith("save_attachments") for n in names))


if __name__ == "__main__":
    unittest.main()
