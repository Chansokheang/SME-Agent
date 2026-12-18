"""Online Stackees (instances.py, online.py): only the people on the owner's list get "Use it online"; each
gets their own container, port and secret; their requests go to their own Stackee, signed with their own
secret; taken off the list, theirs stops. Docker itself is faked."""

import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import httpx
from fastapi.testclient import TestClient
from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine, select

from app import instances, main, online, pages, proxy, signing
from app.config import settings
from app.db import Instance, User


async def chunks(body: bytes):
    yield body


class Online(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(self.engine)
        self.folder = tempfile.TemporaryDirectory()
        self.seen: list[httpx.Request] = []
        self.docker: list[list[str]] = []
        self.running: set[str] = set()

        async def upstream(request: httpx.Request) -> httpx.Response:
            await request.aread()
            self.seen.append(request)
            return httpx.Response(200, headers={"content-type": "application/json"},
                                  content=chunks(json.dumps({"from": str(request.url)}).encode()))

        def docker(*args, timeout=120):
            self.docker.append(list(args))
            if args[0] == "inspect":
                known = args[-1] in self.running or args[-1] in self.made
                out = "true" if args[-1] in self.running else "false"
                return subprocess.CompletedProcess(args, 0 if known else 1, out, "")
            if args[0] == "run":
                self.made.add(args[args.index("--name") + 1])
                self.running.add(args[args.index("--name") + 1])
            if args[0] == "start":
                self.running.add(args[-1])
            if args[0] == "stop":
                self.running.discard(args[-1])
            return subprocess.CompletedProcess(args, 0, "", "")

        self.made: set[str] = set()
        self.ready = True

        async def ready(instance):
            return self.ready

        self.upstream = httpx.AsyncClient(transport=httpx.MockTransport(upstream))
        self.patches = [mock.patch.object(pages, "engine", self.engine), mock.patch.object(main, "engine", self.engine),
                        mock.patch.object(online, "engine", self.engine),
                        mock.patch.object(proxy, "client", lambda: self.upstream),
                        mock.patch.object(instances, "_docker", docker), mock.patch.object(instances, "ready", ready),
                        mock.patch.object(settings, "secret", "owner-secret"),
                        mock.patch.object(settings, "signup_open", True),
                        mock.patch.object(settings, "instances_dir", self.folder.name),
                        mock.patch.object(settings, "instance_code", ""),
                        mock.patch.object(settings, "online_emails", "friend@example.com, Pal@Example.com")]
        for p in self.patches:
            p.start()
        pages._failed.clear()
        self.owner = TestClient(main.app, base_url="http://hub.test")
        self.signup(self.owner, "owner@example.com")

    def tearDown(self):
        for p in self.patches:
            p.stop()
        self.engine.dispose()
        self.folder.cleanup()

    def signup(self, client, email):
        client.post("/hub/signup", data={"name": email.split("@")[0], "email": email, "password": "long enough pw"},
                    follow_redirects=False)
        return client

    def person(self, email):
        return self.signup(TestClient(main.app, base_url="http://hub.test"), email)

    def user(self, email) -> User:
        with Session(self.engine) as s:
            return s.exec(select(User).where(User.email == email)).one()

    def go_online(self, client):
        return client.post("/hub/online", headers={"origin": "http://hub.test"}, follow_redirects=False)

    def test_only_people_on_the_list_get_use_it_online(self):
        friend, stranger = self.person("friend@example.com"), self.person("stranger@example.com")
        self.assertIn("Use it online", friend.get("/").text)
        page = stranger.get("/").text
        self.assertNotIn("Use it online", page)
        self.assertIn("Connect your PC", page)
        self.assertEqual(self.go_online(stranger).headers["location"], "/")
        self.assertEqual(self.docker, [])
        with Session(self.engine) as s:
            self.assertEqual(s.exec(select(Instance)).all(), [])

    def test_the_list_ignores_case_and_spaces_and_never_includes_the_owner(self):
        self.assertIn("Use it online", self.person("pal@example.com").get("/").text)
        with mock.patch.object(settings, "online_emails", "owner@example.com"):
            self.assertFalse(instances.allowed(self.user("owner@example.com")))

    def test_off_without_an_instances_folder(self):
        with mock.patch.object(settings, "instances_dir", ""):
            self.assertNotIn("Use it online", self.person("friend@example.com").get("/").text)

    def test_use_it_online_needs_the_hubs_own_page(self):
        friend = self.person("friend@example.com")
        r = friend.post("/hub/online", headers={"origin": "http://evil.example"}, follow_redirects=False)
        self.assertEqual(r.status_code, 403)
        self.assertEqual(self.docker, [])

    def test_each_friend_gets_a_container_of_their_own(self):
        a, b = self.person("friend@example.com"), self.person("pal@example.com")
        self.assertEqual(self.go_online(a).headers["location"], "/hub/online/starting")
        self.go_online(b)
        self.go_online(a)  # again: the same one, not a second
        with Session(self.engine) as s:
            rows = s.exec(select(Instance)).all()
        self.assertEqual(len(rows), 2)
        self.assertNotEqual(rows[0].port, rows[1].port)
        self.assertNotEqual(rows[0].secret, rows[1].secret)
        runs = [c for c in self.docker if c[0] == "run"]
        self.assertEqual(len(runs), 2)
        for row in rows:  # each container: its user's name and port
            run = next(c for c in runs if f"stackee-u-{row.user_id}" in c)
            self.assertIn(f"127.0.0.1:{row.port}:8001", run)
        joined = " ".join(runs[0])
        for limit in ("--memory", "--cpus", "--pids-limit", "no-new-privileges", "--cap-drop"):
            self.assertIn(limit, joined)
        self.assertNotIn("docker.sock", joined)
        for row in rows:  # the secret goes in a file next to its data, never on the command line
            self.assertNotIn(row.secret, joined)
            self.assertIn(row.secret, (Path(self.folder.name) / row.user_id / "hub.env").read_text())
            self.assertTrue((Path(self.folder.name) / row.user_id / "data").is_dir())

    def test_requests_go_to_their_own_stackee_signed_with_their_own_secret(self):
        a, b = self.person("friend@example.com"), self.person("pal@example.com")
        self.go_online(a)
        self.go_online(b)
        with Session(self.engine) as s:
            mine = {r.user_id: r for r in s.exec(select(Instance))}
        for client, email in ((a, "friend@example.com"), (b, "pal@example.com")):
            user = self.user(email)
            r = client.get("/api/projects", headers={signing.USER: "someone-else"})
            self.assertEqual(r.status_code, 200)
            sent = self.seen[-1]
            self.assertEqual(str(sent.url), f"http://127.0.0.1:{mine[user.id].port}/api/projects")
            self.assertEqual(sent.headers[signing.USER], user.id)
            stamp = sent.headers[signing.TIME]
            self.assertEqual(sent.headers[signing.SIG],
                             signing.signature(mine[user.id].secret, user.id, stamp, "GET", "/api/projects"))
            self.assertNotEqual(sent.headers[signing.SIG],
                                signing.signature("owner-secret", user.id, stamp, "GET", "/api/projects"))

    def test_the_owner_still_reaches_their_own_stackee(self):
        self.owner.get("/api/projects")
        self.assertEqual(str(self.seen[-1].url), settings.owner_instance + "/api/projects")

    def test_a_page_while_it_isnt_answering_goes_to_the_setting_up_page(self):
        friend = self.person("friend@example.com")
        self.go_online(friend)
        self.ready = False
        r = friend.get("/", follow_redirects=False)
        self.assertEqual(r.headers["location"], "/hub/online/starting")
        self.ready = True
        self.assertEqual(friend.get("/", follow_redirects=False).status_code, 200)

    def test_status_starts_a_stopped_one(self):
        friend = self.person("friend@example.com")
        self.go_online(friend)
        self.running.clear()
        self.ready = False
        self.assertEqual(friend.get("/hub/online/status").json(), {"ready": False, "problem": ""})
        self.assertIn(["start", f"stackee-u-{self.user('friend@example.com').id}"], self.docker)
        self.ready = True
        self.assertEqual(friend.get("/hub/online/status").json(), {"ready": True})

    def test_taken_off_the_list_it_stops_and_keeps_its_files(self):
        friend = self.person("friend@example.com")
        self.go_online(friend)
        user = self.user("friend@example.com")
        with mock.patch.object(settings, "online_emails", "pal@example.com"):
            page = friend.get("/").text
            self.assertNotIn("Use it online", page)
            self.assertEqual(friend.get("/api/projects").status_code, 409)
        self.assertIn(["stop", f"stackee-u-{user.id}"], self.docker)
        self.assertTrue((Path(self.folder.name) / user.id / "data").is_dir())
        self.assertEqual(self.seen, [])


if __name__ == "__main__":
    unittest.main()
