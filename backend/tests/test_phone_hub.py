"""The phone through the hub's shared bot (gateway.py with via "hub"): the same Bot API calls go to the hub
with this PC's key instead of to Telegram with the owner's own token; the hub makes the pairing code; and
switching bots pairs the chat again."""

import io
import json
import unittest
from unittest import mock

from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel, create_engine

from app import gateway, hub_link


class Answer(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


class PhoneThroughHub(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(self.engine)
        self.asked = []

        def urlopen(request, timeout=0):
            self.asked.append(request)
            method = request.full_url.rsplit("/", 1)[-1]
            result = {"code": "12345678", "username": "stackee_bot"} if method == "stackeePairCode" else {}
            return Answer(json.dumps({"ok": True, "result": result}).encode())

        self.patches = [mock.patch.object(gateway, "engine", self.engine),
                        mock.patch.object(gateway.urllib.request, "urlopen", urlopen),
                        mock.patch.object(hub_link, "for_phone", lambda: ("https://hub.example", "pc-key"))]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        self.engine.dispose()

    def test_calls_go_to_the_hub_with_this_pcs_key_once_chosen(self):
        self.assertEqual(gateway.hub(), None)  # the owner's own bot until they pick the shared one
        gateway.set_phone(gateway.PhoneBody(via="hub"))
        gateway.call("sendMessage", {"chat_id": "5", "text": "hi"})
        sent = self.asked[-1]
        self.assertEqual(sent.full_url, "https://hub.example/hub/telegram/bot/sendMessage")
        self.assertEqual(sent.get_header("Authorization"), "Bearer pc-key")
        self.assertNotIn("api.telegram.org", sent.full_url)

    def test_the_hub_makes_the_pairing_code(self):
        gateway.set_phone(gateway.PhoneBody(via="hub"))
        out = gateway.pair()
        self.assertEqual((out["code"], out["bot"], out["via"]), ("12345678", "stackee_bot", "hub"))
        self.assertTrue(out["connected"] and out["hub_ready"])

    def test_switching_bots_pairs_the_chat_again(self):
        gateway.change(lambda d: d.update(chat="5", chat_name="Sam", offset=40))
        out = gateway.set_phone(gateway.PhoneBody(via="hub"))
        self.assertFalse(out["paired"])
        self.assertIsNone(gateway.state().get("offset"))

    def test_without_a_connected_pc_the_shared_bot_says_what_to_do(self):
        gateway.set_phone(gateway.PhoneBody(via="hub"))
        with mock.patch.object(hub_link, "for_phone", lambda: None):
            self.assertEqual(gateway.token(), "")
            with self.assertRaises(gateway.Trouble) as caught:
                gateway.call("getMe")
        self.assertIn("Use from anywhere", str(caught.exception))


if __name__ == "__main__":
    unittest.main()
