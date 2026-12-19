"""The Connectors page's own checks (connectors.py, connector_tools.py), what a bot's run gets from them
(bot_mcp.py), and which Telegram bot the owner's phone uses (gateway.py)."""

import dataclasses
import datetime
import json
import socket
import sys
import time
import unittest
from unittest import mock

from fastapi import HTTPException
from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine

from app import bot_mcp, connector_tools, connectors, email_mcp, gateway, secrets_store, service_signin
from app.db import ChiefSettings, Connector, Project

TOKEN = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789"


@dataclasses.dataclass
class _Stage:
    mcp_config: str = ""
    allowed_tools: list = dataclasses.field(default_factory=list)


class Connectors(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(self.engine)
        self.patches = [mock.patch.object(m, "engine", self.engine)
                        for m in (connectors, connector_tools, service_signin, bot_mcp, gateway)]
        for p in self.patches:
            p.start()
        connector_tools._cache.clear()
        service_signin._asks.clear()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        connector_tools._cache.clear()
        service_signin._asks.clear()
        self.engine.dispose()

    def add(self, cid: str, **fields) -> Connector:
        with Session(self.engine) as s:
            s.add(Connector(id=cid, **fields))
            s.commit()
            return s.get(Connector, cid)

    # ---------- the page's checks ----------

    def test_a_token_typed_as_a_key_name_is_caught_and_never_shown_back(self):
        body = connectors.ConnectorBody(name="CRM", transport="http", url="https://crm.example.com/mcp", keys=[TOKEN])
        with self.assertRaises(HTTPException) as caught:
            connectors._check(body)
        self.assertIn("looks like a token", caught.exception.detail)
        self.assertNotIn("ABCDEFGHIJ", caught.exception.detail)

    def test_a_long_wrong_key_name_isnt_repeated_in_full(self):
        body = connectors.ConnectorBody(name="CRM", transport="http", url="https://crm.example.com/mcp",
                                        keys=["not a name but a whole sentence here"])
        with self.assertRaises(HTTPException) as caught:
            connectors._check(body)
        self.assertTrue(caught.exception.detail.startswith("That isn't a key name"))

    def test_set_token_turns_away_a_token_in_the_key_field(self):
        self.add("gh", name="GitHub", transport="http", url="https://api.githubcopilot.com/mcp/")
        with self.assertRaises(HTTPException) as caught:
            connectors.set_token("gh", connectors.TokenBody(key=TOKEN, value="x"))
        self.assertEqual(caught.exception.status_code, 400)

    def test_connecting_again_after_an_unfinished_google_sign_in_takes_the_new_name(self):
        self.add("old", name="TEST Gmail", brand="gmail", transport="http", url="https://gmailmcp.googleapis.com/mcp/v1")
        with mock.patch.object(service_signin, "check"):
            made = connectors.add_connector(connectors.ConnectorBody(
                name="Gmail", brand="gmail", transport="http", url="https://gmailmcp.googleapis.com/mcp/v1"))
        self.assertEqual((made["id"], made["reused"]), ("old", True))
        with Session(self.engine) as s:
            self.assertEqual(s.get(Connector, "old").name, "Gmail")

    def test_the_last_failed_check_shows_until_the_connector_changes(self):
        c = self.add("mail", name="Email", transport="stdio", command="stackee-email",
                     updated_at=datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(minutes=5))
        connector_tools._cache["mail"] = (time.time(), {"ok": False, "error": "The mail server didn't accept it."})
        self.assertEqual(connectors._last_problem(c), "The mail server didn't accept it.")
        c.updated_at = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(seconds=5)  # a new password
        self.assertEqual(connectors._last_problem(c), "")
        connector_tools._cache["mail"] = (time.time() + 10, {"ok": True, "error": None})
        self.assertEqual(connectors._last_problem(c), "")

    # ---------- checking a service the way a run would ----------

    def test_a_built_in_service_with_a_wrong_account_isnt_called_connected(self):
        # Telegram's tools list without a token; the check also asks who the bot is, which needs it.
        with mock.patch.dict("os.environ", {"TELEGRAM_BOT_TOKEN": ""}):
            with self.assertRaises(connector_tools.Trouble) as caught:
                connector_tools._local(f'"{sys.executable}" "{bot_mcp.BUILT_IN["stackee-telegram"]}"', {}, "bot_info")
        self.assertIn("token isn't set", str(caught.exception))

    def test_without_a_probe_a_built_in_service_lists_its_tools(self):
        server, tools = connector_tools._local(f'"{sys.executable}" "{bot_mcp.BUILT_IN["stackee-telegram"]}"', {})
        self.assertEqual(server["serverInfo"]["name"], "stackee-telegram")
        read_only = {t["name"] for t in tools if (t.get("annotations") or {}).get("readOnlyHint")}
        self.assertEqual(read_only, {"bot_info", "recent_messages"})  # send_message is never marked as reading only

    def test_kakaotalk_needs_its_sign_in_before_it_is_checked(self):
        self.add("kk", name="KakaoTalk", brand="kakao", transport="stdio", command="stackee-kakao")
        with mock.patch.object(connector_tools, "_local", side_effect=AssertionError("started")):
            out = connector_tools.look("kk", fresh=True)
        self.assertFalse(out["ok"])
        self.assertIn("Sign in first", out["error"])

    # ---------- what a bot's run gets ----------

    def test_a_service_that_needs_a_token_isnt_given_to_a_run_without_one(self):
        self.add("gh", name="GitHub", transport="http", url="https://api.githubcopilot.com/mcp/")
        self.add("wiki", name="Wiki", transport="http", url="https://mcp.example.com/mcp")
        service_signin._asks["https://api.githubcopilot.com/mcp/"] = ("token", time.time())
        service_signin._asks["https://mcp.example.com/mcp"] = ("open", time.time())
        project = Project(id="p1", name="TEST", team_config=json.dumps({"view": {"connectors": {"bot": ["gh", "wiki"]}}}))
        with mock.patch.object(bot_mcp, "_view", return_value={}), \
                mock.patch.object(bot_mcp.project_keys, "saved_values", return_value={}):
            stage, env, note = bot_mcp.direct(_Stage(), project, "p1", "bot")
        servers = json.loads(stage.mcp_config)["mcpServers"]
        self.assertEqual(list(servers), ["wiki"])
        self.assertIn("GitHub (needs a token)", note)
        self.assertIn("under Connections in Stackee", note)

    def test_two_services_with_the_same_key_names_keep_their_own_tokens(self):
        def held(values):
            return secrets_store.encrypt(json.dumps(values))

        for cid, token in (("t1", "111:shop"), ("t2", "222:owner")):
            self.add(cid, name=f"Telegram {cid}", brand="telegram", transport="stdio", command="stackee-telegram",
                     keys='["TELEGRAM_BOT_TOKEN"]', encrypted_values=held({"TELEGRAM_BOT_TOKEN": token}))
        for cid, token in (("g1", "tok-one"), ("g2", "tok-two")):
            self.add(cid, name=f"Repo {cid}", transport="http", url=f"https://{cid}.example.com/mcp",
                     keys='["REPO_TOKEN"]', encrypted_values=held({"REPO_TOKEN": token}))
        project = Project(id="p1", name="TEST", team_config=json.dumps({"view": {"connectors": {"bot": ["t1", "t2", "g1", "g2"]}}}))
        with mock.patch.object(bot_mcp, "_view", return_value={}), \
                mock.patch.object(bot_mcp.project_keys, "saved_values", return_value={}), \
                mock.patch.object(gateway, "state", return_value={}), \
                mock.patch.object(bot_mcp, "files_folder", return_value=("C:/x", "docs/bots/bot/files")):
            stage, env, _ = bot_mcp.direct(_Stage(), project, "p1", "bot")
        servers = json.loads(stage.mcp_config)["mcpServers"]

        def value(ref):
            return env[ref.strip("${}")]

        tokens = []
        for name in ("telegram-t1", "telegram-t2"):
            entry = servers[name]
            prefix = entry["args"][entry["args"].index("--env-prefix") + 1]
            tokens.append(value(entry["env"][prefix + "TELEGRAM_BOT_TOKEN"]))
        self.assertEqual(tokens, ["111:shop", "222:owner"])
        # The whole header in one variable (Codex reads a header only as a whole variable).
        self.assertEqual([value(servers[n]["headers"]["Authorization"]) for n in ("repo-g1", "repo-g2")],
                         ["Bearer tok-one", "Bearer tok-two"])
        self.assertNotIn("111:shop", json.dumps(servers))  # tokens travel in the environment only

    def test_telegram_reads_its_own_prefixed_settings(self):
        from app import telegram_mcp

        with mock.patch.object(telegram_mcp, "PREFIX", "STACKEE_3_"), \
                mock.patch.dict("os.environ", {"STACKEE_3_TELEGRAM_BOT_TOKEN": "333:x", "TELEGRAM_BOT_TOKEN": "other"}):
            self.assertEqual(telegram_mcp._token(), "333:x")

    def test_a_sign_in_that_ran_out_and_cant_be_renewed_isnt_called_signed_in(self):
        self.add("n", name="Notion", transport="http", url="https://mcp.notion.com/mcp")
        service_signin._save("n", {"access_token": "a", "expires_at": time.time() - 60})
        with Session(self.engine) as s:
            self.assertFalse(service_signin.status(s.get(Connector, "n"))["signed_in"])
        service_signin._save("n", {"access_token": "a", "refresh_token": "r", "expires_at": time.time() - 60})
        with Session(self.engine) as s:
            self.assertTrue(service_signin.status(s.get(Connector, "n"))["signed_in"])

    def test_a_passing_trouble_while_renewing_keeps_the_sign_in(self):
        self.add("n", name="Notion", transport="http", url="https://mcp.notion.com/mcp")
        saved = {"access_token": "a", "refresh_token": "r", "expires_at": time.time() + 30,
                 "client": {"id": "cid", "token_endpoint": "https://example.com/token"}}
        service_signin._save("n", saved)
        with mock.patch.object(service_signin, "_call", return_value=(503, {}, {})):
            with Session(self.engine) as s:
                self.assertEqual(service_signin.token(s.get(Connector, "n")), "a")  # not run out yet: still used
        with Session(self.engine) as s:
            self.assertEqual(service_signin._saved(s.get(Connector, "n")).get("refresh_token"), "r")
        with mock.patch.object(service_signin, "_call", return_value=(400, {}, {"error": "invalid_grant"})):
            with Session(self.engine) as s:
                self.assertIsNone(service_signin.token(s.get(Connector, "n")))
        with Session(self.engine) as s:
            self.assertNotIn("refresh_token", service_signin._saved(s.get(Connector, "n")))

    def test_an_old_check_isnt_shown_after_the_connector_changes(self):
        self.add("w", name="Wiki", transport="http", url="https://mcp.example.com/mcp",
                 updated_at=datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(seconds=30))
        connector_tools._cache["w"] = (time.time(), {"ok": False, "error": "old"})
        service_signin._asks["https://mcp.example.com/mcp"] = ("open", time.time())
        with mock.patch.object(connector_tools, "_http", return_value=({"serverInfo": {"name": "wiki"}}, [])):
            out = connector_tools.look("w")
        self.assertTrue(out["ok"])

    def test_only_the_owners_phone_bot_writes_to_the_owners_chat_by_default(self):
        held = lambda token: secrets_store.encrypt(json.dumps({"TELEGRAM_BOT_TOKEN": token}))  # noqa: E731
        for cid in ("phone", "shop"):
            self.add(cid, name=cid, brand="telegram", transport="stdio", command="stackee-telegram",
                     keys='["TELEGRAM_BOT_TOKEN"]', encrypted_values=held(f"{cid}:tok"))
        with Session(self.engine) as s:
            s.add(ChiefSettings(id=1, phone=json.dumps({"chat": "4242", "connector": "phone"})))
            s.commit()
        project = Project(id="p1", name="TEST", team_config=json.dumps({"view": {"connectors": {"bot": ["phone", "shop"]}}}))
        with mock.patch.object(bot_mcp, "_view", return_value={}), \
                mock.patch.object(bot_mcp.project_keys, "saved_values", return_value={}):
            stage, env, _ = bot_mcp.direct(_Stage(), project, "p1", "bot")
        servers = json.loads(stage.mcp_config)["mcpServers"]
        chats = {name: [env[v.strip("${}")] for k, v in entry["env"].items() if k.endswith("TELEGRAM_CHAT_ID")]
                 for name, entry in servers.items()}
        self.assertEqual(chats, {"phone": ["4242"], "shop": []})

    def test_two_programs_reading_the_same_setting_name_arent_mixed_up(self):
        held = lambda v: secrets_store.encrypt(json.dumps({"NOTES_TOKEN": v}))  # noqa: E731
        self.add("n1", name="Notes A", transport="stdio", command="npx notes-mcp", keys='["NOTES_TOKEN"]', encrypted_values=held("a"))
        self.add("n2", name="Notes B", transport="stdio", command="npx notes-mcp --b", keys='["NOTES_TOKEN"]', encrypted_values=held("b"))
        project = Project(id="p1", name="TEST", team_config=json.dumps({"view": {"connectors": {"bot": ["n1", "n2"]}}}))
        with mock.patch.object(bot_mcp, "_view", return_value={}), \
                mock.patch.object(bot_mcp.project_keys, "saved_values", return_value={}):
            stage, env, note = bot_mcp.direct(_Stage(), project, "p1", "bot")
        self.assertEqual(list(json.loads(stage.mcp_config)["mcpServers"]), ["notes-a"])
        self.assertEqual(env["NOTES_TOKEN"], "a")
        self.assertIn("Notes B (uses the same setting names", note)

    def test_a_sign_in_that_cant_be_renewed_is_used_while_it_lasts(self):
        self.add("n", name="Notion", transport="http", url="https://mcp.notion.com/mcp")
        service_signin._save("n", {"access_token": "a", "expires_at": time.time() + 60})  # under RENEW_BEFORE
        with Session(self.engine) as s:
            c = s.get(Connector, "n")
            self.assertTrue(service_signin.status(c)["signed_in"])
            self.assertEqual(service_signin.token(c), "a")

    def test_renewing_a_sign_in_isnt_a_change_that_hides_the_last_check(self):
        self.add("n", name="Notion", transport="http", url="https://mcp.notion.com/mcp")
        service_signin._save("n", {"access_token": "a", "refresh_token": "r", "expires_at": time.time() + 30,
                                   "client": {"id": "cid", "token_endpoint": "https://example.com/token"}})
        with Session(self.engine) as s:
            before = s.get(Connector, "n").updated_at
        with mock.patch.object(service_signin, "_call", return_value=(200, {}, {"access_token": "b", "expires_in": 3600})):
            with Session(self.engine) as s:
                self.assertEqual(service_signin.token(s.get(Connector, "n")), "b")
        with Session(self.engine) as s:
            self.assertEqual(s.get(Connector, "n").updated_at, before)

    # ---------- the owner's phone ----------

    def test_the_phone_keeps_the_telegram_bot_it_was_paired_with(self):
        def telegram(cid, token):
            self.add(cid, name=cid, brand="telegram", transport="stdio", command="stackee-telegram",
                     keys='["TELEGRAM_BOT_TOKEN"]',
                     encrypted_values=secrets_store.encrypt(json.dumps({"TELEGRAM_BOT_TOKEN": token})) if token else "")

        telegram("a-empty", "")
        telegram("b-team", "111:team")
        telegram("c-owner", "222:owner")
        with Session(self.engine) as s:
            s.add(ChiefSettings(id=1))
            s.commit()
        with Session(self.engine) as s:
            self.assertEqual(gateway._connector(s).id, "b-team")  # none paired yet: the first with a token
        gateway.change(lambda d: d.update(connector="c-owner"))
        with Session(self.engine) as s:
            self.assertEqual(gateway._connector(s).id, "c-owner")
        gateway.change(lambda d: d.update(connector="gone"))  # the paired bot was removed: no other bot steps in
        with Session(self.engine) as s:
            self.assertIsNone(gateway._connector(s))
            self.assertEqual(gateway._connector(s, pairing=True).id, "b-team")  # pairing again picks one

    # ---------- plain words ----------

    def test_an_unknown_mail_server_is_said_plainly(self):
        self.assertIn("no server by that name", email_mcp._unreachable(socket.gaierror(11001, "getaddrinfo failed")))
        self.assertNotIn("getaddrinfo", email_mcp._unreachable(socket.gaierror(11001, "getaddrinfo failed")))


if __name__ == "__main__":
    unittest.main()
