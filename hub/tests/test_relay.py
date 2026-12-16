"""The relay, end to end on this computer: a real hub (uvicorn) and the real connector (connector/) linked over
a WebSocket, with a stand-in for the PC's Stackee. Pairing, requests and bodies both ways, live streams that
arrive as they happen, a browser leaving mid-stream, the PC going offline, and removing the PC."""

import asyncio
import hashlib
import re
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

import httpx
import uvicorn
from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine, select

from app import devices, main, pages, relay
from app.config import settings
from app.db import Device, InstanceKey

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "connector"))
from stackee_connector import link  # noqa: E402
from stackee_connector.settings import Settings  # noqa: E402


class Relay(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(self.engine)
        self.patches = [mock.patch.object(m, "engine", self.engine) for m in (pages, main, relay, devices)]
        self.patches.append(mock.patch.object(settings, "signup_open", True))
        for p in self.patches:
            p.start()
        pages._failed.clear()
        relay._links.clear()

        self.server = uvicorn.Server(uvicorn.Config(main.app, host="127.0.0.1", port=0, lifespan="off",
                                                    log_level="warning"))
        self.server_thread = threading.Thread(target=self.server.run, daemon=True)
        self.server_thread.start()
        self.wait_for(lambda: self.server.started)
        port = self.server.servers[0].sockets[0].getsockname()[1]
        self.base = f"http://127.0.0.1:{port}"

        self.seen: list[tuple[str, str, dict, bytes]] = []
        self.release = threading.Event()
        self.stream_closed = threading.Event()
        self.folder = Path(tempfile.mkdtemp())
        # The connector's own files go here, never into the home folder of whoever runs the tests.
        self.patches.append(mock.patch.dict("os.environ", {"STACKEE_CONNECTOR_CONFIG": str(self.folder / "c.json")}))
        self.patches[-1].start()
        (self.folder / "shop").mkdir()
        (self.folder / ".hidden").mkdir()
        self.connector: tuple[asyncio.AbstractEventLoop, asyncio.Task, threading.Thread] | None = None
        self.connector_error: BaseException | None = None
        self.clients: list[httpx.Client] = []

    def tearDown(self):
        self.stop_connector()
        for client in self.clients:
            client.close()
        self.server.should_exit = True
        self.server_thread.join(5)
        for p in self.patches:
            p.stop()
        self.engine.dispose()

    # ---------- helpers ----------

    @staticmethod
    def wait_for(check, seconds=10):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            if check():
                return
            time.sleep(0.02)
        raise AssertionError("timed out")

    def browser(self, email: str) -> httpx.Client:
        client = httpx.Client(base_url=self.base, timeout=10)
        self.clients.append(client)
        r = client.post("/hub/signup", data={"name": "Someone", "email": email, "password": "long enough pw"})
        self.assertEqual(r.status_code, 303)
        return client

    def code(self, client: httpx.Client) -> str:
        page = client.post("/hub/devices/code").text
        return re.search(r'class="code"[^>]*>([A-Z0-9]{4}-[A-Z0-9]{4})<', page).group(1)

    def pair(self, client: httpx.Client) -> str:
        r = httpx.post(self.base + "/hub/devices/pair", json={"code": self.code(client), "name": "Desk PC"})
        self.assertEqual(r.status_code, 200)
        return r.json()["token"]

    async def stackee(self, request: httpx.Request) -> httpx.Response:
        """The stand-in for the PC's own Stackee."""
        body = await request.aread()
        self.seen.append((request.method, str(request.url), dict(request.headers), body))
        if request.url.path == "/api/stream":
            async def live():
                try:
                    yield b"data: first\n\n"
                    while not self.release.is_set():
                        await asyncio.sleep(0.02)
                    yield b"data: second\n\n"
                finally:
                    self.stream_closed.set()
            return httpx.Response(200, headers={"content-type": "text/event-stream"}, content=live())

        async def whole():
            yield (f"{request.method} {request.url.path}?{request.url.query.decode()} "
                   f"{len(body)} {hashlib.sha256(body).hexdigest()}").encode()
        return httpx.Response(201, headers={"content-type": "text/plain", "x-from": "pc"}, content=whole())

    def start_connector(self, token: str) -> None:
        loop = asyncio.new_event_loop()
        local = httpx.AsyncClient(transport=httpx.MockTransport(self.stackee))
        settings_ = Settings(hub=self.base, token=token, folders=[str(self.folder)])
        task = loop.create_task(link.run(settings_, say=lambda _text: None, local=local))

        def go():
            try:
                loop.run_until_complete(task)
            except BaseException as problem:  # noqa: BLE001 - kept for the test to look at
                self.connector_error = problem

        thread = threading.Thread(target=go, daemon=True)
        thread.start()
        self.connector = (loop, task, thread)

    def stop_connector(self) -> None:
        if self.connector:
            loop, task, thread = self.connector
            loop.call_soon_threadsafe(task.cancel)
            thread.join(5)
            self.connector = None

    def online(self, client: httpx.Client) -> bool:
        device = client.get("/hub/devices/status").json()["device"]
        return bool(device and device["online"])

    def connected_guest(self) -> httpx.Client:
        self.browser("owner@example.com")  # the first account is the owner's; the guest has no Stackee but its PC
        guest = self.browser("guest@example.com")
        self.start_connector(self.pair(guest))
        self.wait_for(lambda: self.online(guest))
        return guest

    # ---------- tests ----------

    def test_requests_and_bodies_go_both_ways(self):
        guest = self.connected_guest()
        guest.cookies.set("theme", "dark")
        body = bytes(range(256)) * 1000  # 256 KB: several frames each way
        r = guest.post("/api/projects?x=1", content=body, headers={"x-stackee-hub-user": "someone-else"})
        self.assertEqual(r.status_code, 201)
        self.assertEqual(r.text, f"POST /api/projects?x=1 {len(body)} {hashlib.sha256(body).hexdigest()}")
        self.assertEqual(r.headers["x-from"], "pc")
        method, url, headers, _ = self.seen[-1]
        self.assertTrue(url.startswith("http://127.0.0.1:8001/api/projects"))
        self.assertNotIn("stackee_hub", headers.get("cookie", ""))
        self.assertIn("theme=dark", headers.get("cookie", ""))
        self.assertNotIn("x-stackee-hub-user", headers)

    def test_live_streams_arrive_as_they_happen_and_stop_when_the_browser_leaves(self):
        guest = self.connected_guest()
        with guest.stream("GET", "/api/stream") as r:
            parts = r.iter_raw()
            self.assertEqual(next(parts), b"data: first\n\n")  # before the second is even made
            self.release.set()
            self.assertEqual(next(parts), b"data: second\n\n")
        self.release.clear()
        with guest.stream("GET", "/api/stream") as r:
            self.assertEqual(next(r.iter_raw()), b"data: first\n\n")
            self.stream_closed.clear()
        self.wait_for(self.stream_closed.is_set)  # the PC stopped sending once the browser went away

    def test_the_connector_answers_folders_itself_only_inside_allowed_ones(self):
        guest = self.connected_guest()
        roots = guest.get("/api/local/folders").json()
        self.assertEqual([f["path"] for f in roots["folders"]], [str(self.folder.resolve())])
        inside = guest.get("/api/local/folders", params={"path": str(self.folder)}).json()
        self.assertEqual([f["name"] for f in inside["folders"]], ["shop"])
        self.assertIsNone(inside["parent"])
        shop = guest.get("/api/local/folders", params={"path": str(self.folder / "shop")}).json()
        self.assertEqual(shop["parent"], str(self.folder.resolve()))
        self.assertEqual(guest.get("/api/local/folders", params={"path": str(self.folder.parent)}).status_code, 403)
        self.assertEqual(guest.get("/api/local/folders",
                                   params={"path": str(self.folder / "shop" / ".." / "..")}).status_code, 403)
        self.assertEqual(guest.post("/api/local/pick-folder").status_code, 501)
        self.assertEqual(self.seen, [])  # none of it reached Stackee

    def test_a_code_works_once_and_a_wrong_one_not_at_all(self):
        guest = self.browser("guest@example.com")
        code = self.code(guest)
        bad = httpx.post(self.base + "/hub/devices/pair", json={"code": "AAAA-AAAA"})
        self.assertEqual(bad.status_code, 400)
        first = httpx.post(self.base + "/hub/devices/pair", json={"code": code.lower().replace("-", " ")})
        self.assertEqual(first.status_code, 200)
        again = httpx.post(self.base + "/hub/devices/pair", json={"code": code})
        self.assertEqual(again.status_code, 400)
        with Session(self.engine) as s:
            stored = s.exec(select(Device)).one()
        self.assertNotEqual(stored.token_hash, first.json()["token"])  # only its hash is kept
        key = first.json()["instance_key"]  # the PC's Stackee's own key, for its phone chats
        with Session(self.engine) as s:
            self.assertEqual([k.id for k in s.exec(select(InstanceKey)).all()],
                             [hashlib.sha256(key.encode()).hexdigest()])

    def test_the_pc_going_off_shows_offline(self):
        guest = self.connected_guest()
        self.stop_connector()
        self.wait_for(lambda: not self.online(guest))
        self.assertEqual(guest.get("/api/projects").status_code, 503)
        page = guest.get("/projects")
        self.assertEqual(page.status_code, 503)
        self.assertIn("Your PC is offline", page.text)

    def test_a_removed_pc_is_cut_off_and_its_token_stops_working(self):
        guest = self.connected_guest()
        with Session(self.engine) as s:
            self.assertEqual(len(s.exec(select(Device)).all()), 1)
        guest.post("/hub/devices/remove")
        self.wait_for(lambda: self.connector[2].is_alive() is False)
        self.assertIsInstance(self.connector_error, link.Removed)
        self.assertEqual(guest.get("/api/projects").status_code, 409)
        with Session(self.engine) as s:
            self.assertEqual(s.exec(select(InstanceKey)).all(), [])  # its Stackee's key stops working too

    def test_the_owners_pc_wins_over_the_owners_direct_address(self):
        owner = self.browser("owner@example.com")
        self.start_connector(self.pair(owner))
        self.wait_for(lambda: self.online(owner))
        self.assertEqual(owner.get("/api/anything").headers.get("x-from"), "pc")

    def test_someone_elses_token_reaches_nothing(self):
        r = httpx.get(self.base + "/api/projects")
        self.assertEqual(r.status_code, 401)
        self.start_connector("not-a-real-token")
        self.connector[2].join(10)
        self.assertIsInstance(self.connector_error, link.Removed)


if __name__ == "__main__":
    unittest.main()
