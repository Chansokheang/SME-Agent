"""Telegram on the hub (telegram.py): one shared bot, each chat paired with one user, messages kept while
their PC is off, and a user's Stackee only ever reaching its own chats. Telegram itself is a stand-in."""

import asyncio
import hashlib
import json
import time
import unittest
from unittest import mock
from urllib.parse import parse_qs

import httpx
from fastapi.testclient import TestClient
from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine, select

from app import main, telegram
from app.config import settings
from app.db import InstanceKey, TelegramChat, TelegramUpdate, User


def message(chat, text, n=1):
    return {"update_id": n, "message": {"message_id": n, "chat": {"id": chat}, "from": {"id": chat}, "text": text}}


class Hub(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(self.engine)
        self.calls: list[tuple[str, dict]] = []

        async def telegram_api(request: httpx.Request) -> httpx.Response:
            method = request.url.path.rsplit("/", 1)[-1]
            params = {k: v[0] for k, v in parse_qs((await request.aread()).decode()).items()}
            self.calls.append((method, params))
            if method == "getMe":
                return httpx.Response(200, json={"ok": True, "result": {"username": "stackee_bot"}})
            return httpx.Response(200, json={"ok": True, "result": {"message_id": 9}})

        self.patches = [mock.patch.object(telegram, "engine", self.engine),
                        mock.patch.object(telegram, "client",
                                          lambda: httpx.AsyncClient(transport=httpx.MockTransport(telegram_api))),
                        mock.patch.object(settings, "telegram_token", "BOT-TOKEN")]
        for p in self.patches:
            p.start()
        for store in (telegram._wake, telegram._asked, telegram._told, telegram._taps, telegram._tries):
            store.clear()
        telegram._me = None
        with Session(self.engine) as s:
            for name in ("amy", "ben"):
                s.add(User(id=name, email=f"{name}@example.com"))
                s.add(InstanceKey(id=hashlib.sha256(f"key-{name}".encode()).hexdigest(), user_id=name))
            s.commit()
        self.api = TestClient(main.app, base_url="http://hub.test")

    def tearDown(self):
        for p in self.patches:
            p.stop()
        self.engine.dispose()

    def bot(self, method, who="amy", **params):
        return self.api.post(f"/hub/telegram/bot/{method}", data=params, headers={"authorization": f"Bearer key-{who}"})

    def said(self, chat):
        return [p["text"] for m, p in self.calls if m == "sendMessage" and p.get("chat_id") == str(chat)]

    async def pair(self, who="amy", chat=500):
        code = self.bot("stackeePairCode", who).json()["result"]["code"]
        await telegram.route(message(chat, f"/start {code}"))
        return code

    # ---------- tests ----------

    def test_only_a_stackee_with_its_key_gets_in_and_only_for_what_it_may_do(self):
        self.assertEqual(self.api.post("/hub/telegram/bot/getMe").status_code, 401)
        self.assertEqual(self.api.post("/hub/telegram/bot/getMe", headers={"authorization": "Bearer nope"})
                         .status_code, 401)
        self.assertEqual(self.bot("getMe").json()["result"]["username"], "stackee_bot")
        for method in ("setWebhook", "deleteWebhook", "getChat", "close"):
            self.assertEqual(self.bot(method).status_code, 403, method)
        self.assertNotIn("BOT-TOKEN", self.bot("getMe").text)

    async def test_a_code_pairs_the_chat_and_its_messages_go_only_to_that_user(self):
        code = await self.pair()
        self.assertEqual(len(code), 8)
        with Session(self.engine) as s:
            self.assertEqual(s.get(TelegramChat, "500").user_id, "amy")
        await telegram.route(message(500, "hello", 2))
        amy = self.bot("getUpdates", timeout="0").json()["result"]
        self.assertEqual([u["message"]["text"] for u in amy], [f"/start {code}", "hello"])
        self.assertEqual(self.bot("getUpdates", "ben", timeout="0").json()["result"], [])
        # Taking them (the next offset) clears them from the queue.
        rest = self.bot("getUpdates", offset=str(amy[-1]["update_id"] + 1), timeout="0").json()["result"]
        self.assertEqual(rest, [])
        with Session(self.engine) as s:
            self.assertEqual(s.exec(select(TelegramUpdate)).all(), [])
        # The code is used up: the same code from another chat pairs nothing.
        await telegram.route(message(600, f"/start {code}"))
        with Session(self.engine) as s:
            self.assertIsNone(s.get(TelegramChat, "600"))

    async def test_strangers_get_a_hint_and_wrong_codes_run_out(self):
        await telegram.route(message(700, "hi there"))
        self.assertIn("send me the code", self.said(700)[0])
        for n in range(telegram.TRIES):
            await telegram.route(message(701, "12345678", n))
        await telegram.route(message(701, "87654321", 9))
        self.assertIn("Too many wrong codes", self.said(701)[-1])
        with Session(self.engine) as s:
            self.assertEqual(s.exec(select(TelegramUpdate)).all(), [])

    async def test_while_the_pc_is_off_messages_wait_and_the_bot_says_so_once(self):
        await self.pair()
        self.assertIn("Your PC is offline", self.said(500)[-1])
        await telegram.route(message(500, "are you there", 2))
        self.assertEqual(sum("offline" in t for t in self.said(500)), 1)
        self.assertEqual(len(self.bot("getUpdates", timeout="0").json()["result"]), 2)  # nothing lost
        # The PC is back (its Stackee asks for updates): no more notes.
        telegram._told.clear()
        await telegram.route(message(500, "now?", 3))
        self.assertEqual(sum("offline" in t for t in self.said(500)), 1)

    async def test_a_waiting_stackee_hears_at_once(self):
        await self.pair()
        last = self.bot("getUpdates", timeout="0").json()["result"][-1]["update_id"]
        after = str(last + 1)  # what it has taken, as a Stackee says it
        started = time.monotonic()
        waiting = asyncio.create_task(telegram._updates("amy", {"timeout": "10", "offset": after}))
        await asyncio.sleep(0.1)
        await telegram.route(message(500, "ping", 5))
        got = await waiting
        self.assertLess(time.monotonic() - started, 5)
        self.assertEqual([u["message"]["text"] for u in got["result"]], ["ping"])

    async def test_answers_go_only_to_the_users_own_chats_and_taps(self):
        await self.pair("amy", 500)
        await self.pair("ben", 800)
        ok = self.bot("sendMessage", chat_id="500", text="<b>Done</b>", parse_mode="HTML")
        self.assertTrue(ok.json()["ok"])
        self.assertEqual(self.calls[-1], ("sendMessage", {"chat_id": "500", "text": "<b>Done</b>",
                                                          "parse_mode": "HTML"}))
        self.assertEqual(self.bot("sendMessage", chat_id="800", text="hi").status_code, 403)
        await telegram.route({"update_id": 7, "callback_query": {"id": "tap-1", "data": "card:1",
                                                                  "message": {"chat": {"id": 800}}}})
        self.assertEqual(self.bot("answerCallbackQuery", callback_query_id="tap-1").status_code, 403)
        self.assertTrue(self.bot("answerCallbackQuery", "ben", callback_query_id="tap-1").json()["ok"])

    async def test_pairing_again_moves_the_users_chat(self):
        await self.pair("amy", 500)
        await self.pair("amy", 501)
        with Session(self.engine) as s:
            chats = [c.id for c in s.exec(select(TelegramChat).where(TelegramChat.user_id == "amy")).all()]
        self.assertEqual(chats, ["501"])

    def test_the_webhook_needs_telegrams_secret(self):
        update = json.dumps(message(900, "hi"))
        self.assertEqual(self.api.post("/hub/telegram/webhook", content=update).status_code, 403)
        r = self.api.post("/hub/telegram/webhook", content=update,
                          headers={"x-telegram-bot-api-secret-token": telegram._secret})
        self.assertEqual(r.status_code, 200)
        self.assertIn("send me the code", self.said(900)[0])


if __name__ == "__main__":
    unittest.main()
