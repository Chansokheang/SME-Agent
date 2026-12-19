"""Nothing is sent without the owner's OK: the gate between a bot and its services (send_gate.py), its
connection to them (mcp_client.py), and the owner's answer, by button and by their words (chief.py)."""

import asyncio
import dataclasses
import datetime
import http.server
import json
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine, select

from app import bot_mcp, chief, codex_runner, connectors, gateway, mcp_client, owner_inbox, secrets_store, send_gate, service_signin
from app.db import ChiefMessage, Connector, Project, SendRequest, utcnow

# A service with a tool that reads and one that sends; it writes down every call it really gets.
FAKE = r'''
import json, os, sys, time
log, mode = sys.argv[1], (sys.argv[2] if len(sys.argv) > 2 else "")
TOOLS = [{"name": "list_messages", "description": "Reads.", "inputSchema": {"type": "object", "properties": {}}},
         {"name": "send_message", "description": "Sends.", "inputSchema": {"type": "object",
          "properties": {"to": {"type": "string"}, "text": {"type": "string"}}, "required": ["to", "text"]}}]
for line in sys.stdin:
    r = json.loads(line)
    if "id" not in r:
        continue
    if r["method"] == "initialize":
        out = {"protocolVersion": "2025-06-18", "capabilities": {"tools": {}}, "serverInfo": {"name": "fake"}, "instructions": "Be kind."}
    elif r["method"] == "tools/list":
        out = {"tools": TOOLS}
    else:
        with open(log, "a", encoding="utf-8") as f:
            f.write(json.dumps({**r["params"], "token": os.environ.get("SHOP_TOKEN", "")}) + "\n")
        if mode == "dies":
            sys.exit(1)
        out = {"content": [{"type": "text", "text": "refused: bad address" if mode == "refuses" else "done"}], "isError": mode == "refuses"}
    print(json.dumps({"jsonrpc": "2.0", "id": r["id"], "result": out}), flush=True)
'''
MAIL = {"to": "jane@example.com", "text": "Hello Jane,\nyour order is ready."}


class WhichCallsSend(unittest.TestCase):
    def check(self, wanted: bool, names: list[str], args: dict | None = None):
        for name in names:
            self.assertEqual(send_gate.sends({"name": name}, args or {}), wanted, name)

    def test_tools_that_send(self):
        self.check(True, ["send_mail", "send_message", "sendMessage", "slack-send-message", "SLACK_SEND_MESSAGE", "send_to_friends",
                          "send_to_me", "send_draft", "reply", "reply_to_email", "forward_email", "conversations_add_message",
                          "create_message", "chat.postMessage", "post_message", "send-email", "send-broadcast", "create-broadcast",
                          "slack_schedule_message", "share_file", "invite_member", "respond_to_event", "reply_to_conversation",
                          "create_permission", "gmail_send_email", "batch_send_emails", "resend_email",
                          "send_email_draft"])  # it may send a saved draft: unclear names ask too

    def test_tools_that_dont(self):
        self.check(False, ["list_messages", "get_message", "search_threads", "recent_messages", "create_draft",
                           "update_draft", "bot_info", "create_label", "add_labels_to_message", "create_event", "list_sent_emails",
                           "get_reply_count", "read_email", "save_attachments", "upload_file", "create_issue", "resend_list_emails",
                           "query_shared_drive", "check_mail", "create_page", "draft_reply", "add_reaction", "delete_message"])

    def test_a_tool_marked_as_reading_only_reads_unless_its_name_sends(self):
        self.assertFalse(send_gate.sends({"name": "nudges", "annotations": {"readOnlyHint": True}}, {}, True))
        self.assertTrue(send_gate.sends({"name": "send_message", "annotations": {"readOnlyHint": True}}, {}))

    def test_in_a_service_that_sends_an_unknown_tool_asks(self):
        self.check(True, ["copyMessages", "copy_message", "edit_message", "make_call", "create_tweet", "post_to_channel"])
        for name in ("nudge_user", "create_ticket", "ban_member", "publish_story"):
            self.assertTrue(send_gate.sends({"name": name}, {}, messenger=True), name)
        self.assertFalse(send_gate.sends({"name": "nudge_user"}, {}))
        for name in ("bot_info", "archive_thread", "apply_label", "mark_read", "create_event", "upload_file", "copy_file", "list_friends"):
            self.assertFalse(send_gate.sends({"name": name}, {}, messenger=True), name)

    def test_a_calendar_event_with_guests_is_an_invitation(self):
        self.check(True, ["create_event"], {"summary": "Lunch", "attendees": ["jane@example.com"]})
        self.check(True, ["create_event"], {"event": {"summary": "Lunch", "attendees": [{"email": "jane@example.com"}]}})
        self.check(True, ["update_event"], {"id": "1", "sendUpdates": "all"})
        self.check(False, ["create_event"], {"summary": "Lunch", "attendees": [], "sendUpdates": "none", "guestsCanModify": True})

    def test_one_tool_that_runs_others_is_seen_through(self):
        self.check(True, ["execute_tool"], {"tool_name": "SEND_EMAIL", "params": {}})
        self.check(True, ["execute_tools"], {"tools": [{"tool_slug": "GMAIL_SEND_EMAIL"}]})
        self.check(False, ["execute_tool"], {"tool_name": "LIST_EMAILS"})


class Base(unittest.TestCase):
    MODE = ""

    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(self.engine)
        self.folder = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.log, self.script = Path(self.folder.name) / "calls.jsonl", Path(self.folder.name) / "fake.py"
        self.script.write_text(FAKE, encoding="utf-8")
        self.patches = [mock.patch.object(m, "engine", self.engine)
                        for m in (connectors, service_signin, bot_mcp, gateway, send_gate, chief, owner_inbox)]
        self.patches += [mock.patch.object(bot_mcp, "_view", return_value={}),
                         mock.patch.object(bot_mcp.project_keys, "saved_values", return_value={}),
                         mock.patch.object(gateway, "state", return_value={})]
        for p in self.patches:
            p.start()
        command = f'"{sys.executable}" "{self.script}" "{self.log}" {self.MODE}'.strip()
        self.project = Project(id="p1", name="Sunrise", team_config=json.dumps({"view": {"connectors": {"bot": ["shop"]}}}))
        with Session(self.engine, expire_on_commit=False) as s:
            s.add(self.project)
            s.add(Connector(id="shop", name="Shop chat", transport="stdio", command=command, keys='["SHOP_TOKEN"]',
                            encrypted_values=secrets_store.encrypt(json.dumps({"SHOP_TOKEN": "s3cret-token"}))))
            s.commit()
        self.gates: list[send_gate.Gate] = []

    def tearDown(self):
        for g in self.gates:
            g.service.close()
        for p in self.patches:
            p.stop()
        self.engine.dispose()
        self.folder.cleanup()

    def gate(self) -> send_gate.Gate:
        g = send_gate.Gate("p1", "bot", "shop")
        self.gates.append(g)
        self.started = g.answer({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}})
        return g

    def call(self, g, tool, **args) -> dict:
        return g.answer({"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": tool, "arguments": args}})["result"]

    def calls(self) -> list[dict]:
        return [json.loads(line) for line in self.log.read_text(encoding="utf-8").splitlines()] if self.log.exists() else []

    def rows(self) -> list[SendRequest]:
        with Session(self.engine) as s:
            return list(s.exec(select(SendRequest)).all())

    def asked(self, **args) -> SendRequest:
        return send_gate.ask("p1", "bot", "shop", "Shop chat", "send_message", args or MAIL, "Jane asked.")


class TheGate(Base):
    def test_a_run_gets_the_gate_and_never_the_sign_in(self):
        @dataclasses.dataclass
        class Stage:
            mcp_config: str = ""
            allowed_tools: list = dataclasses.field(default_factory=list)

        stage, env, _ = bot_mcp.apply(Stage(), self.project, "p1", "bot")
        (name, entry), = json.loads(stage.mcp_config)["mcpServers"].items()
        self.assertEqual((name, env), ("shop-chat", {}))
        self.assertTrue(entry["args"][0].endswith("send_mcp.py"))
        self.assertEqual(entry["args"][1:], ["--project", "p1", "--bot", "bot", "--service", "shop"])
        self.assertNotIn("SHOP_TOKEN", stage.mcp_config)
        self.assertIn("mcp__shop-chat", stage.allowed_tools)
        self.assertIn("mcp_servers.shop-chat.startup_timeout_sec=90", codex_runner.mcp_options(stage.mcp_config))

    def test_reading_goes_straight_through(self):
        g = self.gate()
        self.assertEqual(self.started["result"]["instructions"], "Be kind.")
        # It leaves its version out, which Claude would turn away: the gate fills it in.
        self.assertEqual(self.started["result"]["serverInfo"], {"name": "fake", "version": "1.0"})
        self.assertEqual(self.call(g, "list_messages")["content"][0]["text"], "done")
        self.assertEqual(self.calls(), [{"name": "list_messages", "arguments": {}, "token": "s3cret-token"}])
        self.assertEqual(self.rows(), [])

    def test_the_bot_reads_that_sending_waits(self):
        tools = {t["name"]: t for t in self.gate().answer({"id": 3, "method": "tools/list"})["result"]["tools"]}
        self.assertIn("once they approve", tools["send_message"]["description"])
        self.assertIn(send_gate.WHY, tools["send_message"]["inputSchema"]["required"])
        self.assertEqual(tools["list_messages"]["description"], "Reads.")

    def test_a_message_waits_and_then_goes_out_once_exactly_as_shown(self):
        g = self.gate()
        said = self.call(g, "send_message", **MAIL, why_for_owner="Jane asked when it's ready.")
        self.assertIn("NOT sent yet", said["content"][0]["text"])
        self.assertEqual(self.calls(), [])
        row, = self.rows()
        self.assertEqual((row.status, row.why, json.loads(row.args)), ("asking", "Jane asked when it's ready.", MAIL))
        self.call(g, "send_message", **MAIL, why_for_owner="Again.")  # asked twice: still one
        self.assertEqual(len(self.rows()), 1)

        self.assertTrue(send_gate.decide(row.id, True))
        self.assertFalse(send_gate.decide(row.id, True))  # a second press does nothing
        self.assertEqual(send_gate.send_now(row.id).status, "sent")
        send_gate.send_now(row.id)
        self.assertEqual(self.calls(), [{"name": "send_message", "arguments": MAIL, "token": "s3cret-token"}])

    def test_no_means_no(self):
        row = self.asked()
        self.assertFalse(send_gate.decide(row.id, False))
        self.assertFalse(send_gate.decide(row.id, True))
        send_gate.send_now(row.id)
        self.assertEqual((self.calls(), send_gate.get(row.id).status), ([], "declined"))

    def test_a_message_the_owner_couldnt_read_isnt_asked(self):
        g = self.gate()
        said = self.call(g, "send_message", draft_id="r-12345")
        self.assertTrue(said["isError"])
        self.assertIn("full text", said["content"][0]["text"])
        self.assertEqual((self.rows(), self.calls()), ([], []))

    def test_a_service_taken_from_the_bot_cant_send_any_more(self):
        row = self.asked()
        with Session(self.engine) as s:
            project = s.get(Project, "p1")
            project.team_config = "{}"
            s.add(project)
            s.commit()
        send_gate.decide(row.id, True)
        row = send_gate.send_now(row.id)
        self.assertEqual((row.status, row.can_retry, self.calls()), ("failed", True, []))

    def test_a_removed_team_never_uses_the_chiefs_services(self):
        row = self.asked()
        with Session(self.engine) as s:
            s.delete(s.get(Project, "p1"))
            s.commit()
        send_gate.decide(row.id, True)
        row = send_gate.send_now(row.id)
        self.assertEqual((row.status, self.calls()), ("failed", []))
        self.assertIn("removed", row.result)

    def test_after_a_restart_a_half_done_send_is_unsure_and_not_repeated(self):
        row = self.asked()
        send_gate.decide(row.id, True)
        send_gate.after_restart()
        self.assertEqual(send_gate.get(row.id).status, "unsure")
        self.assertFalse(send_gate.decide(row.id, True))

    def test_everything_in_the_message_is_shown(self):
        found = send_gate.fields({"body": "Hi", "to": ["a@x.com", "b@x.com"], "subject": "S", "track_opens": True, "bcc": "c@x.com", "cc": ""})
        self.assertEqual([(f["label"], f["text"]) for f in found],
                         [("To", "a@x.com, b@x.com"), ("Bcc", "c@x.com"), ("Subject", "S"), ("Message", "Hi"), ("Track opens", "Yes")])
        long = "Dear customer we are closed on Monday " * 80
        self.assertEqual(send_gate.fields({"text": long})[0]["text"], long)  # words, however plain, are never hidden
        self.assertEqual(send_gate.fields({"text": "No"})[0]["text"], "No")
        self.assertIn("(a file, about", send_gate.fields({"attachments": [{"name": "a.pdf", "data": "QUJD" * 900}]})[0]["text"])

    def test_the_account_it_was_written_for_is_the_one_that_sends(self):
        row = self.asked()
        with Session(self.engine) as s:
            c = s.get(Connector, "shop")
            c.encrypted_values = secrets_store.encrypt(json.dumps({"SHOP_TOKEN": "another-account"}))
            s.add(c)
            s.commit()
        send_gate.decide(row.id, True)
        row = send_gate.send_now(row.id)
        self.assertEqual((row.status, row.can_retry, self.calls()), ("failed", False, []))
        self.assertIn("another account", row.result)

    def test_a_telegram_message_says_where_it_goes_before_its_approved(self):
        g = self.gate()
        g.entry = {"args": ["x/telegram_mcp.py"]}
        self.call(g, "send_message", text="Hi")
        self.assertEqual(self.rows(), [])  # no chat anywhere: the bot is told to name one
        g.service.entry["env"] = {"STACKEE_1_TELEGRAM_CHAT_ID": "4242"}
        self.call(g, "send_message", text="Hi")
        self.assertEqual(json.loads(self.rows()[0].args), {"text": "Hi", "chat_id": "4242"})

    def test_a_service_that_breaks_never_shows_a_sign_in(self):
        up = mcp_client.Upstream({"command": "x", "env": {"T": "${T}"}}, {"T": "s3cret-token"})
        up._said = ["login failed for s3cret-token at https://me:pw@shop.example.com/a?key=abc\n", "Authorization: Bearer abc.def\n"]
        for secret in ("s3cret-token", "me:pw", "key=abc", "abc.def"):
            self.assertNotIn(secret, up._last())
        self.assertEqual(up.hide({"a": ["see s3cret-token", "https://drive.example.com/f?id=1"]}), {"a": ["see (hidden)", "https://drive.example.com/f?id=1"]})
        self.assertEqual(up.hide("Authorization: Bearer newly-issued-token-123"), "Authorization: Bearer (hidden)")

    def test_it_shows_in_the_lists_the_owner_reads(self):
        row = self.asked()
        shown, = send_gate.list_sends()
        self.assertEqual((shown["project"], shown["service"], shown["fields"][0]["text"]), ("Sunrise", "Shop chat", "jane@example.com"))
        with Session(self.engine) as s:
            item, = owner_inbox._send_asks(s)
        self.assertEqual((item["kind"], item["send_id"], item["project_name"]), ("send", row.id, "Sunrise"))
        send_gate.decide(row.id, False)
        self.assertEqual([r["status"] for r in send_gate.list_sends()], ["declined"])  # said for a minute, or until closed
        send_gate.close(row.id)
        self.assertEqual(send_gate.list_sends(), [])

    def test_the_phone_gets_buttons_and_a_tap_answers(self):
        row = self.asked()
        sent = []
        send_gate._told.clear()
        with mock.patch.object(gateway, "state", return_value={"on": True, "chat": "42"}), \
                mock.patch.object(gateway, "token", return_value="t"), mock.patch.object(gateway, "_sleeping", return_value=False), \
                mock.patch.object(gateway, "call", side_effect=lambda m, b: sent.append((m, b)) or {"message_id": 7}):
            send_gate.tell_phone()
            send_gate.tell_phone()
            self.assertEqual(len(sent), 1)
            self.assertIn("your order is ready", sent[0][1]["text"])
            self.assertIn(f"snd:{row.id}:y", sent[0][1]["reply_markup"])
            self.assertEqual(send_gate.tap(f"snd:{row.id}:n"), "Not sent.")
            self.assertEqual(send_gate.tap(f"snd:{row.id}:y"), "Already answered.")
        self.assertEqual(self.calls(), [])


class ARefusal(Base):
    MODE = "refuses"

    def test_the_owner_hears_it_didnt_go(self):
        row = self.asked()
        send_gate.decide(row.id, True)
        row = send_gate.send_now(row.id)
        self.assertEqual((row.status, row.result), ("failed", "refused: bad address"))
        self.assertIn("didn't go out", send_gate.outcome(row))


class ItBreaksWhileSending(Base):
    MODE = "dies"

    def test_it_may_have_gone_so_its_never_repeated(self):
        row = self.asked()
        send_gate.decide(row.id, True)
        row = send_gate.send_now(row.id)
        self.assertEqual((row.status, row.can_retry), ("unsure", False))
        self.assertFalse(send_gate.decide(row.id, True))
        self.assertEqual(len(self.calls()), 1)


class TheOwnersWords(Base):
    def test_a_yes_counts_only_for_what_already_waited(self):
        before, after = self.asked(), self.asked(to="bob@example.com", text="Later one")
        wrote = utcnow()
        with Session(self.engine) as s:
            for row, at in ((before, wrote - datetime.timedelta(minutes=1)), (after, wrote + datetime.timedelta(seconds=1))):
                row = s.get(SendRequest, row.id)
                row.asked_at = at
                s.add(row)
            s.commit()
        said = [{"send": before.id, "go": True}, {"send": after.id, "go": True}, {"send": 999, "go": True}, "x"]
        self.assertEqual(send_gate.approvals(said, wrote, "yes, send the one to Jane"), [(before.id, True)])
        self.assertEqual(send_gate.approvals(said, wrote, "what's waiting?"), [(before.id, None)])  # the AI said yes, they didn't
        self.assertEqual(send_gate.approvals(said, None, "yes"), [])  # not the owner's message (a bot's turn)
        self.assertEqual(send_gate.approvals([{"send": before.id}], wrote), [(before.id, False)])  # never a yes by omission

    def test_only_a_plain_yes_is_a_yes(self):
        row = self.asked()
        for said in ("yes", "Send it", "ok go ahead", "Approve", "네", "보내줘", "좋아요, 보내 주세요", "looks good, send it. what's next?", "yes, and how are sales?",
                     "ok send the email to jane@example.com please", "그래 보내줘", "승인합니다"):
            self.assertTrue(send_gate.says_yes(said, row, 0), said)
        for said in ("what's waiting?", "don't send it", "did you send it?", "not yet", "make it shorter", "보내지 마", "send it later",
                     "how are sales today", "change the time then send it", "보냈나요?", "", "Explain how to send email", "send me the report", "Send Bob a reminder about the rent", "이메일 보내는 방법 알려줘", "ok thanks for explaining the report",
                     "can I send it?", "go on", "I do",
                     "please prepare the monthly sales report for my accountant and send me a summary of what changed since last week"):
            self.assertFalse(send_gate.says_yes(said, row, 0), said)
        self.assertFalse(send_gate.says_yes("yes", row, 1))  # which one?
        self.assertFalse(send_gate.says_yes("send the one to Bob", row, 1))
        for said in ("send the one to Jane", "send all", "yes both", "jane에게 보내줘"):
            self.assertTrue(send_gate.says_yes(said, row, 1), said)

    def test_a_bots_subject_cant_lend_its_words_to_a_yes(self):
        row = self.asked()
        row.args = json.dumps({"to": "jane@example.com", "subject": "Explain how me the report", "text": "Hi"})
        for said in ("Explain how to send email", "send me the report", "the report, how to send it"):
            self.assertFalse(send_gate.says_yes(said, row, 0), said)
        row.args = json.dumps({"to": "jane@example.com", "subject": "Looks like the email send failed", "text": "Hi"})
        for said in ("Looks like the email send failed", "좋아 이메일 확인해볼게", "응 매출 보고서 만들어"):
            self.assertFalse(send_gate.says_yes(said, row, 0), said)
        self.assertTrue(send_gate.says_yes("send the one to Jane", row, 1))
        self.assertTrue(send_gate.says_yes("I approve", row, 0))

    def test_a_tool_that_runs_others_is_what_it_runs(self):
        for name, args, asks in (("execute", {"action": "nudge_user", "text": "Hi"}, True), ("run_action", {"action": "list_users"}, False),
                                 ("execute", {"text": "Hi"}, True), ("execute_sql", {"query": "select 1"}, False),
                                 ("call_tool", {"tool": "send_message"}, True)):
            self.assertEqual(send_gate.sends({"name": name}, args, messenger=True), asks, (name, args))
        self.assertTrue(send_gate.sends({"name": "execute", "annotations": {"readOnlyHint": True}}, {"action": "send_message", "text": "Hi"}))
        self.assertTrue(send_gate.sends({"name": "execute"}, {"action": "nudge_user"}))  # even where nothing else sends

    def test_an_unclear_yes_sends_nothing_and_says_so(self):
        row = self.asked()
        chief._sends_answered[:] = [(row.id, None)]
        asyncio.run(chief._start_auto())
        with Session(self.engine) as s:
            self.assertIn("plain yes", s.exec(select(ChiefMessage.content).order_by(ChiefMessage.id.desc())).first())
        self.assertEqual((send_gate.get(row.id).status, self.calls()), ("asking", []))

    def test_saying_no_is_answered_in_the_chat_once(self):
        row = self.asked()
        for _ in range(2):  # pressed on the PC and the phone
            send_gate._answered(row.id, False)
        self.assertEqual([send_gate._keep(row.id, allow, "telegram") for allow in (False, True)], [False, False])
        with Session(self.engine) as s:
            said = [c for c in s.exec(select(ChiefMessage.content)).all() if "Not sent" in c]
        self.assertEqual(len(said), 1)
        self.assertIn("jane@example.com", said[0])
        self.assertEqual(self.calls(), [])

    def test_the_chief_knows_what_waits(self):
        row = self.asked()
        with Session(self.engine) as s:
            text = send_gate.for_chief(s)
        self.assertIn(f"send {row.id}, waiting for the owner's OK", text)
        self.assertIn("jane@example.com", text)

    def test_the_owners_yes_in_the_chat_sends_it_and_says_so(self):
        row = self.asked()
        with Session(self.engine) as s:
            s.add(ChiefMessage(role="user", content="yes, send it"))
            s.commit()
        chief._sends_answered[:] = [(row.id, True)]
        asyncio.run(chief._start_auto())
        self.assertEqual([c["arguments"] for c in self.calls()], [MAIL])
        with Session(self.engine) as s:
            self.assertTrue(s.exec(select(ChiefMessage.content).order_by(ChiefMessage.id.desc())).first().startswith("Sent. Shop chat"))
        self.assertEqual(chief._sends_answered, [])


class OverTheWeb(unittest.TestCase):
    """The same over HTTP, as a JSON answer, as a stream, and when the service turns Stackee away."""

    def setUp(self):
        outer = self
        self.mode, self.got = "json", []

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                outer.got.append((body, dict(self.headers)))
                if outer.mode == "away":
                    self.send_response(401)
                    self.end_headers()
                    return
                if outer.mode == "slow" and body.get("method") == "tools/call":
                    time.sleep(1.5)
                if "id" not in body:
                    self.send_response(202)
                    self.end_headers()
                    return
                out = json.dumps({"jsonrpc": "2.0", "id": body["id"], "result": {"protocolVersion": "2025-06-18", "tools": [{"name": "x"}]}})
                stream = outer.mode == "stream"
                try:
                    self.send_response(200)
                    self.send_header("Content-Type", "text/event-stream" if stream else "application/json")
                    self.send_header("Mcp-Session-Id", "abc")
                    self.end_headers()
                    self.wfile.write((f"event: message\ndata: {out}\n\n" if stream else out).encode())
                except OSError:
                    pass

            def log_message(self, *_a):
                pass

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.entry = {"type": "http", "url": f"http://127.0.0.1:{self.server.server_port}/mcp", "headers": {"Authorization": "${TOK}"}}

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()

    def test_json_and_stream(self):
        for mode in ("json", "stream"):
            self.mode = mode
            with mcp_client.Upstream(self.entry, {"TOK": "Bearer t"}) as service:
                self.assertEqual(service.tools(), [{"name": "x"}])
        body, headers = self.got[-1]
        found = {k.lower(): v for k, v in headers.items()}
        self.assertEqual((body["method"], found["authorization"], found["mcp-session-id"]), ("tools/list", "Bearer t", "abc"))

    def test_turned_away_is_surely_not_sent_and_a_timeout_isnt(self):
        self.mode = "away"
        with self.assertRaises(mcp_client.Trouble) as caught:
            mcp_client.Upstream(self.entry, {}).open()
        self.assertTrue(caught.exception.sure)
        self.mode = "slow"
        with mcp_client.Upstream(self.entry, {}) as service, self.assertRaises(mcp_client.Trouble) as caught:
            service.request("tools/call", {"name": "x"}, timeout=0.4)
        self.assertFalse(caught.exception.sure)


if __name__ == "__main__":
    unittest.main()
