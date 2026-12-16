"""The hub: accounts and sessions, the signature it puts on API requests, and passing requests on to the
user's own Stackee without leaking the hub's cookie or letting a browser claim to be the hub."""

import json
import unittest
from unittest import mock

import httpx
from fastapi.testclient import TestClient
from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine, select

from app import google, main, pages, passwords, proxy, signing
from app.config import settings
from app.db import HubSession, User


async def chunks(body: bytes):
    yield body


class Hub(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(self.engine)
        self.seen: list[httpx.Request] = []

        async def upstream(request: httpx.Request) -> httpx.Response:
            await request.aread()
            self.seen.append(request)
            # Streamed bodies, as a real Stackee sends them (bytes given at once count as already read).
            if request.url.path == "/api/stream":
                return httpx.Response(200, headers={"content-type": "text/event-stream"}, content=chunks(b"data: hi\n\n"))
            return httpx.Response(200, headers={"content-type": "application/json", "set-cookie": "a=1"},
                                  content=chunks(json.dumps({"from": str(request.url)}).encode()))

        self.upstream = httpx.AsyncClient(transport=httpx.MockTransport(upstream))
        self.patches = [mock.patch.object(pages, "engine", self.engine), mock.patch.object(main, "engine", self.engine),
                        mock.patch.object(proxy, "client", lambda: self.upstream),
                        mock.patch.object(settings, "secret", "s3cret"),
                        mock.patch.object(settings, "signup_open", True)]
        for p in self.patches:
            p.start()
        pages._failed.clear()
        self.client = TestClient(main.app, base_url="http://hub.test")

    def tearDown(self):
        for p in self.patches:
            p.stop()
        self.engine.dispose()

    def signup(self, client=None, email="owner@example.com", password="long enough pw"):
        return (client or self.client).post("/hub/signup", data={"name": "Owner", "email": email, "password": password},
                                            follow_redirects=False)

    def test_passwords_are_hashed_and_checked(self):
        stored = passwords.hash("correct horse battery")
        self.assertNotIn("correct", stored)
        self.assertTrue(passwords.verify("correct horse battery", stored))
        self.assertFalse(passwords.verify("wrong", stored))
        self.assertFalse(passwords.verify("x", "garbage"))
        self.assertIsNotNone(passwords.problem("short"))

    def test_signed_out_goes_to_sign_in_and_the_api_says_401(self):
        r = self.client.get("/projects/abc?x=1", follow_redirects=False)
        self.assertEqual(r.status_code, 303)
        self.assertEqual(r.headers["location"], "/hub/login?next=%2Fprojects%2Fabc%3Fx%3D1")
        self.assertEqual(self.client.get("/api/projects").status_code, 401)
        self.assertEqual(self.seen, [])

    def test_first_account_is_the_owner_and_reaches_the_owners_stackee(self):
        r = self.signup()
        self.assertEqual(r.status_code, 303)
        with Session(self.engine) as s:
            user = s.exec(select(User)).one()
            self.assertTrue(user.is_owner)
            self.assertEqual(user.instance_url, settings.owner_instance)
            token_rows = s.exec(select(HubSession)).all()
        cookie = r.cookies.get("stackee_hub")
        self.assertTrue(cookie)
        self.assertNotIn(cookie, [row.id for row in token_rows])  # only its hash is kept
        self.assertEqual(self.client.get("/hub/me").json()["owner"], True)

    def test_second_account_waits_for_its_own_stackee(self):
        self.signup()
        other = TestClient(main.app, base_url="http://hub.test")
        self.signup(other, "guest@example.com")
        self.assertIn("Connect your PC", other.get("/").text)
        self.assertEqual(other.get("/api/projects").status_code, 409)
        self.assertEqual(self.seen, [])

    def test_api_requests_are_signed_and_the_hubs_cookie_and_fake_headers_stay_behind(self):
        self.signup()
        self.client.cookies.set("theme", "dark")
        r = self.client.get("/api/projects?all=1", headers={"x-stackee-hub-user": "someone-else"})
        self.assertEqual(r.status_code, 200)
        sent = self.seen[-1]
        self.assertEqual(str(sent.url), settings.owner_instance + "/api/projects?all=1")
        self.assertNotIn("stackee_hub", sent.headers.get("cookie", ""))
        self.assertIn("theme=dark", sent.headers.get("cookie", ""))
        with Session(self.engine) as s:
            user_id = s.exec(select(User)).one().id
        self.assertEqual(sent.headers[signing.USER], user_id)
        stamp = sent.headers[signing.TIME]
        self.assertEqual(sent.headers[signing.SIG], signing.signature("s3cret", user_id, stamp, "GET", "/api/projects"))
        self.assertEqual(r.headers.get("set-cookie"), "a=1")

    def test_pages_go_to_the_web_app_unsigned(self):
        self.signup()
        self.client.get("/projects/abc")
        sent = self.seen[-1]
        self.assertEqual(str(sent.url), settings.web_url + "/projects/abc")
        self.assertNotIn(signing.SIG, sent.headers)

    def test_live_streams_pass_through(self):
        self.signup()
        r = self.client.get("/api/stream")
        self.assertEqual(r.text, "data: hi\n\n")
        self.assertEqual(r.headers["x-accel-buffering"], "no")

    def test_wrong_passwords_pause_sign_in(self):
        self.signup()
        other = TestClient(main.app, base_url="http://hub.test")
        for _ in range(pages.LIMIT):
            other.post("/hub/login", data={"email": "owner@example.com", "password": "nope nope nope"})
        r = other.post("/hub/login", data={"email": "owner@example.com", "password": "long enough pw"})
        self.assertEqual(r.status_code, 429)

    def test_sign_in_and_out(self):
        self.signup()
        self.client.post("/hub/logout", follow_redirects=False)
        self.assertEqual(self.client.get("/hub/me").status_code, 401)
        r = self.client.post("/hub/login", data={"email": "Owner@Example.com", "password": "long enough pw",
                                                 "next": "//evil.example"}, follow_redirects=False)
        self.assertEqual(r.status_code, 303)
        self.assertEqual(r.headers["location"], "/")  # never another site
        self.assertEqual(self.client.get("/hub/me").status_code, 200)

    def test_cross_site_posts_are_refused(self):
        r = self.client.post("/hub/signup", data={"name": "X", "email": "x@example.com", "password": "long enough pw"},
                             headers={"origin": "http://evil.example"})
        self.assertEqual(r.status_code, 403)

    def test_duplicate_email_and_closed_signup(self):
        self.signup()
        self.assertEqual(self.signup(TestClient(main.app, base_url="http://hub.test")).status_code, 409)
        with mock.patch.object(settings, "signup_open", False):
            r = self.signup(TestClient(main.app, base_url="http://hub.test"), "new@example.com")
            self.assertEqual(r.status_code, 403)


class GoogleSignIn(Hub):
    def setUp(self):
        super().setUp()
        self.answer = {"sub": "g-123", "email": "Owner@Example.com", "email_verified": True, "name": "Owner G"}
        hub = self

        class FakeGoogle:
            def __init__(self, *a, **k):
                pass

            async def __aenter__(self):
                return self

            async def __aexit__(self, *a):
                return False

            async def post(self, url, data):
                hub.token_form = data
                return httpx.Response(200, json={"access_token": "at"})

            async def get(self, url, headers):
                return httpx.Response(200, json=hub.answer)

        for p in (mock.patch.object(settings, "google_client_id", "cid"),
                  mock.patch.object(settings, "google_client_secret", "csecret"),
                  mock.patch.object(google.httpx, "AsyncClient", FakeGoogle)):
            p.start()
            self.patches.append(p)

    def go(self, client=None, next_path="/projects/x"):
        client = client or self.client
        start = client.get(f"/hub/google/start?next={next_path}", follow_redirects=False)
        self.assertTrue(start.headers["location"].startswith(google.AUTHORIZE))
        state = start.headers["location"].split("state=")[1].split("&")[0]
        return client.get(f"/hub/google/callback?code=c&state={state}", follow_redirects=False)

    def test_button_shows_only_when_configured(self):
        self.assertIn("Continue with Google", self.client.get("/hub/login").text)
        with mock.patch.object(settings, "google_client_id", ""):
            self.assertNotIn("Continue with Google", self.client.get("/hub/login").text)

    def test_new_google_account(self):
        r = self.go()
        self.assertEqual((r.status_code, r.headers["location"]), (303, "/projects/x"))
        self.assertEqual(self.token_form["code_verifier"] != "", True)
        me = self.client.get("/hub/me").json()
        self.assertEqual((me["email"], me["owner"]), ("owner@example.com", True))

    def test_wrong_state_is_refused(self):
        self.client.get("/hub/google/start", follow_redirects=False)
        r = self.client.get("/hub/google/callback?code=c&state=forged", follow_redirects=False)
        self.assertEqual(r.status_code, 400)
        self.assertEqual(self.client.get("/hub/me").status_code, 401)

    def test_unconfirmed_email_is_refused(self):
        self.answer["email_verified"] = False
        self.assertEqual(self.go().status_code, 400)

    def test_linking_drops_the_unproven_password_and_other_sessions(self):
        squatter = TestClient(main.app, base_url="http://hub.test")
        self.signup(squatter)  # someone made an account with this email before its owner came
        self.assertEqual(self.go().status_code, 303)
        self.assertEqual(squatter.get("/hub/me").status_code, 401)
        r = squatter.post("/hub/login", data={"email": "owner@example.com", "password": "long enough pw"})
        self.assertEqual(r.status_code, 401)
        with Session(self.engine) as s:
            self.assertEqual(len(s.exec(select(User)).all()), 1)


class PublicPictures(Hub):
    def test_pictures_load_signed_out_but_nothing_else(self):
        self.assertEqual(self.client.get("/home/hero.jpg").status_code, 200)
        self.assertEqual(str(self.seen[-1].url), settings.web_url + "/home/hero.jpg")
        self.assertEqual(self.client.get("/home/page", follow_redirects=False).status_code, 303)
        self.assertEqual(len(self.seen), 1)


if __name__ == "__main__":
    unittest.main()
