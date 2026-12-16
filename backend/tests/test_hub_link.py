"""Settings, Use from anywhere: the hub's address is checked, changes are only made on this PC itself (never
through the hub), and the connector's settings file keeps its folders when the PC is paired again."""

import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from fastapi import HTTPException
from starlette.requests import Request

from app import hub_link


def request(client: str, headers: dict[str, str] | None = None) -> Request:
    raw = [(k.encode(), v.encode()) for k, v in (headers or {}).items()]
    return Request({"type": "http", "method": "POST", "path": "/api/hub-link", "headers": raw,
                    "client": (client, 5000), "query_string": b""})


class HubLink(unittest.TestCase):
    def setUp(self):
        self.folder = Path(tempfile.mkdtemp())
        self.env = mock.patch.dict(os.environ, {"STACKEE_CONNECTOR_CONFIG": str(self.folder / "connector.json")})
        self.env.start()

    def tearDown(self):
        self.env.stop()

    def test_the_hubs_address_is_checked(self):
        self.assertEqual(hub_link.hub_address("stackee.example.com/"), "https://stackee.example.com")
        self.assertEqual(hub_link.hub_address("http://hub.localhost:8090"), "http://127.0.0.1:8090")
        with self.assertRaises(ValueError):
            hub_link.hub_address("http://stackee.example.com")  # the token would travel unencrypted
        with self.assertRaises(ValueError):
            hub_link.hub_address("ftp://x")

    def test_only_this_pc_itself_changes_it(self):
        self.assertTrue(hub_link._here(request("127.0.0.1")))
        through_hub = request("127.0.0.1", {"x-forwarded-host": "stackee.example.com"})
        self.assertFalse(hub_link._here(through_hub))
        self.assertFalse(hub_link._here(request("10.0.0.5")))
        with self.assertRaises(HTTPException) as caught:
            hub_link.disconnect(through_hub)
        self.assertEqual(caught.exception.status_code, 403)

    def test_disconnecting_forgets_the_token_and_keeps_the_folders(self):
        hub_link.save({"hub": "https://h.example", "token": "t", "stackee": "http://127.0.0.1:8001",
                       "folders": ["D:\\Projects"]})
        with mock.patch.object(hub_link, "stop"):
            out = hub_link.disconnect(request("127.0.0.1"))
        self.assertFalse(out["paired"])
        saved = json.loads((self.folder / "connector.json").read_text(encoding="utf-8"))
        self.assertEqual(saved["token"], "")
        self.assertEqual(saved["folders"], ["D:\\Projects"])
        removed = hub_link.remove_folder(hub_link.FolderBody(folder="D:\\Projects"), request("127.0.0.1"))
        self.assertEqual(removed["folders"], [])


if __name__ == "__main__":
    unittest.main()
