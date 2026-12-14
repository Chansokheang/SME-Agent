"""Signing in to Google's own MCP servers with the owner's Google app (google_app.py, service_signin.py)."""

import tempfile
import time
import unittest
import urllib.parse
from pathlib import Path
from unittest import mock

from fastapi import HTTPException, Request
from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine

from app import google_app, service_signin
from app.db import Connector

CLIENT = "123456789012-abcdefghijklmnop.apps.googleusercontent.com"


def _request() -> Request:
    return Request({"type": "http", "method": "GET", "scheme": "http", "path": "/", "query_string": b"",
                    "headers": [(b"host", b"localhost:8001")], "server": ("localhost", 8001)})


class GoogleSignIn(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(self.engine)
        self._dir = tempfile.TemporaryDirectory()
        place = Path(self._dir.name) / "google-app.enc"
        self.patches = [mock.patch.object(service_signin, "engine", self.engine),
                        mock.patch.object(google_app, "_file", lambda: place),
                        # Google's servers are known: nothing is asked of them to decide how they sign in.
                        mock.patch.object(service_signin, "_probe", side_effect=AssertionError("probed"))]
        for p in self.patches:
            p.start()
        with Session(self.engine) as s:
            s.add(Connector(id="gm", name="Gmail", brand="gmail", transport="http",
                            url="https://gmailmcp.googleapis.com/mcp/v1"))
            s.add(Connector(id="other", name="Other", transport="http", url="https://mcp.example.com/mcp"))
            s.commit()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        service_signin._pending.clear()
        self._dir.cleanup()
        self.engine.dispose()

    def row(self, cid="gm") -> Connector:
        with Session(self.engine) as s:
            return s.get(Connector, cid)

    def test_google_signs_in_without_asking_the_server(self):
        c = self.row()
        self.assertTrue(service_signin.can_sign_in(c))
        self.assertFalse(service_signin.needs_token(c))
        service_signin.check([c])  # not probed

    def test_needs_the_owners_app_first(self):
        with self.assertRaises(service_signin.SignInError) as caught:
            service_signin.start(self.row(), _request())
        self.assertIn("Google app", str(caught.exception))

    def test_sign_in_page(self):
        google_app.save(CLIENT, "GOCSPX-secret")
        url = service_signin.start(self.row(), _request())
        parts = urllib.parse.urlsplit(url)
        query = dict(urllib.parse.parse_qsl(parts.query))
        self.assertEqual(parts.netloc, "accounts.google.com")
        self.assertEqual(query["client_id"], CLIENT)
        self.assertEqual(query["redirect_uri"], "http://localhost:8001/api/services/signin/callback")
        self.assertEqual(query["access_type"], "offline")
        self.assertIn("https://www.googleapis.com/auth/gmail.readonly", query["scope"].split())
        self.assertNotIn("drive", query["scope"])  # Gmail asks only for Gmail
        self.assertNotIn("resource", query)
        self.assertNotIn("GOCSPX", url)  # the secret never goes to the browser

    def test_finish_and_renew(self):
        google_app.save(CLIENT, "GOCSPX-secret")
        url = service_signin.start(self.row(), _request())
        state = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(url).query))["state"]
        sent = []

        def answer(endpoint, data=None, form=False, headers=None):
            sent.append((endpoint, data))
            return 200, {}, {"access_token": f"at-{len(sent)}", "refresh_token": "rt", "expires_in": 3600}

        with mock.patch.object(service_signin, "_call", side_effect=answer):
            self.assertEqual(service_signin.finish(state, "the-code"), "Gmail")
            endpoint, form = sent[0]
            self.assertEqual(endpoint, google_app.TOKEN)
            self.assertEqual(form["client_secret"], "GOCSPX-secret")
            self.assertNotIn("resource", form)
            self.assertTrue(service_signin.status(self.row())["signed_in"])
            self.assertEqual(service_signin.token(self.row()), "at-1")
            # An hour later: renewed with the refresh token, no new sign-in.
            data = service_signin._saved(self.row())
            service_signin._save("gm", {**data, "expires_at": time.time() + 10})
            self.assertEqual(service_signin.token(self.row()), "at-2")
            self.assertEqual(sent[1][1]["grant_type"], "refresh_token")

    def test_other_services_unchanged(self):
        self.assertIsNone(service_signin._google(self.row("other")))
        with Session(self.engine) as s:
            s.add(Connector(id="keyed", name="Keyed", transport="http", keys='["X_TOKEN"]',
                            url="https://drivemcp.googleapis.com/mcp/v1"))
            s.commit()
        self.assertIsNone(service_signin._google(self.row("keyed")))  # a token of its own: no sign-in

    def test_the_app_is_checked_and_kept_secret(self):
        with self.assertRaises(HTTPException):
            google_app.set_google_app(google_app.AppBody(client_id="not-a-client-id", client_secret="GOCSPX-x"), _request())
        with self.assertRaises(HTTPException):
            google_app.set_google_app(google_app.AppBody(client_id=CLIENT, client_secret=CLIENT), _request())
        view = google_app.set_google_app(google_app.AppBody(client_id=f" {CLIENT} ", client_secret="GOCSPX-s"), _request())
        self.assertEqual(view, {"set": True, "client_id": CLIENT,
                                "redirect": "http://localhost:8001/api/services/signin/callback"})
        self.assertNotIn("GOCSPX", google_app._file().read_text(encoding="utf-8"))
        self.assertFalse(google_app.remove_google_app(_request())["set"])


if __name__ == "__main__":
    unittest.main()
