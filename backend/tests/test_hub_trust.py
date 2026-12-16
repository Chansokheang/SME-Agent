"""Stackee behind the hub (hub_trust.py): with HUB_SECRET set, only requests the hub signed, or from this
computer, come in; without it, nothing changes."""

import asyncio
import time
import unittest
from unittest import mock

from fastapi import Request
from fastapi.responses import JSONResponse

from app import hub_trust
from app.config import settings

SECRET = "s3cret"


def request(path="/api/thing", method="GET", client="10.0.0.9", headers=None) -> Request:
    return Request({"type": "http", "method": method, "path": path, "raw_path": path.encode(), "root_path": "",
                    "query_string": b"", "scheme": "http", "server": ("stackee", 8001), "client": (client, 5000),
                    "headers": [(k.encode(), v.encode()) for k, v in (headers or {}).items()]})


def signed(path="/api/thing", method="GET", user="u1", stamp=None, secret=SECRET):
    stamp = str(int(stamp if stamp is not None else time.time()))
    return {hub_trust.USER: user, hub_trust.TIME: stamp,
            hub_trust.SIG: hub_trust.signature(secret, user, stamp, method, path)}


def through_middleware(req: Request) -> int:
    async def call_next(_):
        return JSONResponse({"ok": True})
    return asyncio.run(hub_trust.middleware(req, call_next)).status_code


class HubTrust(unittest.TestCase):
    def test_off_without_a_secret(self):
        with mock.patch.object(settings, "hub_secret", ""):
            self.assertEqual(through_middleware(request()), 200)

    def test_remote_requests_need_the_hubs_signature(self):
        with mock.patch.object(settings, "hub_secret", SECRET):
            self.assertEqual(through_middleware(request()), 401)
            self.assertEqual(through_middleware(request(headers=signed())), 200)

    def test_this_computer_still_comes_in(self):
        self.assertIsNone(hub_trust.problem(SECRET, request(client="127.0.0.1")))
        self.assertIsNone(hub_trust.problem(SECRET, request(client="::1")))

    def test_bad_old_or_moved_signatures_are_refused(self):
        for headers in (signed(secret="other"), signed(stamp=time.time() - 600), signed(path="/api/else"),
                        signed(method="POST"), {**signed(), hub_trust.TIME: "soon"}, {**signed(), hub_trust.USER: ""}):
            self.assertIsNotNone(hub_trust.problem(SECRET, request(headers=headers)), headers)

    def test_a_signature_from_this_computer_is_still_checked(self):
        self.assertIsNotNone(hub_trust.problem(SECRET, request(client="127.0.0.1", headers=signed(secret="other"))))

    def test_same_formula_as_the_hub(self):
        import importlib.util
        from pathlib import Path

        path = Path(__file__).resolve().parents[2] / "hub" / "app" / "signing.py"
        spec = importlib.util.spec_from_file_location("hub_signing", path)
        hub_signing = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(hub_signing)
        self.assertEqual(hub_signing.signature(SECRET, "u", "1", "get", "/api/x"),
                         hub_trust.signature(SECRET, "u", "1", "GET", "/api/x"))
        self.assertEqual((hub_signing.USER, hub_signing.TIME, hub_signing.SIG),
                         (hub_trust.USER, hub_trust.TIME, hub_trust.SIG))
        headers = hub_signing.headers(SECRET, "u9", "GET", "/api/thing")
        self.assertIsNone(hub_trust.problem(SECRET, request(headers=headers)))


if __name__ == "__main__":
    unittest.main()
