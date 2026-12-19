"""The owner's own Chrome, for the Chief: only a paired Chrome extension connects, only the Chief's tool server
(with the internal key) sends it steps, and the Chief gets the tools only while that Chrome is connected."""

import asyncio
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from fastapi import HTTPException

from app import chief, owner_chrome

EXT = "chrome-extension://abcdefghijklmnop"


class FakeSocket:
    """The extension's side of the WebSocket, as the relay sees it."""

    def __init__(self, origin=EXT):
        self.headers = {"origin": origin}
        self.inbox: asyncio.Queue = asyncio.Queue()
        self.sent: asyncio.Queue = asyncio.Queue()
        self.closed = None

    async def accept(self):
        pass

    async def receive_text(self):
        got = await self.inbox.get()
        if got is None:
            from fastapi import WebSocketDisconnect
            raise WebSocketDisconnect()
        return got

    async def send_text(self, text):
        await self.sent.put(json.loads(text))

    async def close(self, code=1000):
        self.closed = code


class FakeRequest:
    def __init__(self, key):
        self.headers = {"x-stackee-key": key}


class Relay(unittest.TestCase):
    def setUp(self):
        self.home = Path(tempfile.mkdtemp())
        self.patch = mock.patch.object(owner_chrome, "HOME", self.home)
        self.patch.start()

    def tearDown(self):
        owner_chrome._conn.update(ws=None, since=0.0, version="")
        self.patch.stop()
        shutil.rmtree(self.home, ignore_errors=True)

    def run_async(self, coro):
        return asyncio.run(asyncio.wait_for(coro, 10))

    def test_pairing_keeps_only_a_hash(self):
        code = owner_chrome.new_pairing()["code"]
        self.assertTrue(code.startswith("stk-"))
        self.assertNotIn(code, (self.home / "pairing.json").read_text())
        self.assertTrue(owner_chrome.token_ok(code))
        self.assertFalse(owner_chrome.token_ok("stk-wrong"))
        owner_chrome.remove_pairing()
        self.assertFalse(owner_chrome.token_ok(code))

    def test_wrong_code_is_turned_away(self):
        owner_chrome.pair()

        async def go():
            ws = FakeSocket()
            await ws.inbox.put(json.dumps({"type": "hello", "token": "stk-wrong"}))
            await owner_chrome.extension_socket(ws)
            return ws

        ws = self.run_async(go())
        self.assertEqual(ws.sent.get_nowait()["type"], "unpaired")
        self.assertEqual(ws.closed, 4401)
        self.assertFalse(owner_chrome.connected())

    def test_web_pages_cant_connect(self):
        code = owner_chrome.pair()

        async def go():
            ws = FakeSocket(origin="https://evil.example")
            await ws.inbox.put(json.dumps({"type": "hello", "token": code}))
            await owner_chrome.extension_socket(ws)
            return ws

        ws = self.run_async(go())
        self.assertEqual(ws.closed, 4403)
        self.assertFalse(owner_chrome.connected())

    def test_steps_need_the_internal_key(self):
        for key in ("", "nope"):
            with self.assertRaises(HTTPException) as caught:
                self.run_async(owner_chrome.step(owner_chrome.Step(name="chrome_read"), FakeRequest(key)))
            self.assertEqual(caught.exception.status_code, 403)

    def test_not_connected_says_so(self):
        got = self.run_async(owner_chrome.step(owner_chrome.Step(name="chrome_read"), FakeRequest(owner_chrome.internal_key())))
        self.assertIn("isn't connected", got["error"])

    def test_unknown_steps_refused(self):
        with self.assertRaises(HTTPException) as caught:
            self.run_async(owner_chrome.step(owner_chrome.Step(name="chrome_eval"), FakeRequest(owner_chrome.internal_key())))
        self.assertEqual(caught.exception.status_code, 400)

    def test_a_step_goes_to_chrome_and_back(self):
        code = owner_chrome.pair()
        key = owner_chrome.internal_key()

        async def go():
            ws = FakeSocket()
            await ws.inbox.put(json.dumps({"type": "hello", "token": code, "version": "0.2.0"}))
            socket = asyncio.create_task(owner_chrome.extension_socket(ws))
            self.assertEqual((await ws.sent.get())["type"], "welcome")
            self.assertTrue(owner_chrome.status()["connected"])

            opening = asyncio.create_task(owner_chrome.step(
                owner_chrome.Step(name="chrome_open", args={"url": "https://example.com"}), FakeRequest(key)))
            asked = await ws.sent.get()
            self.assertEqual((asked["do"], asked["args"]["url"]), ("chrome_open", "https://example.com"))
            await ws.inbox.put(json.dumps({"id": asked["id"], "ok": True,
                                           "result": {"content": [{"type": "text", "text": "Title: Example"}]}}))
            self.assertEqual((await opening)["content"][0]["text"], "Title: Example")

            typing = asyncio.create_task(owner_chrome.step(
                owner_chrome.Step(name="chrome_type", args={"ref": 3, "text": "x"}), FakeRequest(key)))
            asked = await ws.sent.get()
            await ws.inbox.put(json.dumps({"id": asked["id"], "ok": False, "error": "This is a password, card or code field"}))
            self.assertIn("password", (await typing)["error"])

            await ws.inbox.put(None)  # Chrome closes
            await socket
            self.assertFalse(owner_chrome.connected())

        self.run_async(go())


class OlderExtension(unittest.TestCase):
    def test_it_may_read_but_not_press(self):
        step = lambda name: asyncio.run(owner_chrome.step(owner_chrome.Step(name=name), FakeRequest(owner_chrome.internal_key())))  # noqa: E731

        async def call(_name, _args):
            return {"content": []}

        for version, old in (("0.1.0", True), ("", True), ("0.2.0", False), ("1.0", False)):
            with mock.patch.dict(owner_chrome._conn, {"ws": object(), "version": version}), mock.patch.object(owner_chrome, "call", side_effect=call):
                self.assertEqual(owner_chrome.status()["outdated"], old, version)
                self.assertEqual("error" in step("chrome_click"), old, version)
                self.assertNotIn("error", step("chrome_read"))


class ChiefSees(unittest.TestCase):
    def test_tools_only_while_connected(self):
        on = {"web": True, "browser": True, "connectors": False}
        with mock.patch.object(owner_chrome, "connected", return_value=False):
            self.assertNotIn("your_chrome", chief._tools_part(on, []))
        with mock.patch.object(owner_chrome, "connected", return_value=True):
            text = chief._tools_part(on, [])
        self.assertIn("chrome_open", text)
        self.assertIn("never try to get around it", text)

    def test_a_refusing_site_goes_on_in_the_owners_chrome(self):
        on = {"web": True, "browser": True, "connectors": False}
        with mock.patch.object(owner_chrome, "connected", return_value=True):
            text = chief._tools_part(on, [])
        self.assertIn("Go on in the owner's own Chrome", text)
        self.assertNotIn("it isn't connected now", text)

    def test_a_refusing_site_offers_the_connect_chrome_button(self):
        on = {"web": True, "browser": True, "connectors": False}
        with mock.patch.object(owner_chrome, "connected", return_value=False):
            text = chief._tools_part(on, [])
        self.assertIn('set "needs_chrome" to true', text)
        self.assertNotIn("Go on in the owner's own Chrome", text)

    def test_a_result_card_keeps_real_links_only(self):
        card = chief._result_card({"title": "Seoul -> Busan", "subtitle": "2 trains", "note": "",
                                   "rows": [{"text": "KTX 001", "note": "seats", "url": "javascript:alert(1)"},
                                            {"text": "", "note": "dropped: no text"},
                                            {"text": "KTX 003", "note": "", "url": "https://www.korail.com/x"}],
                                   "sources": [{"label": "Korail", "url": "https://www.korail.com"},
                                               {"label": "bad", "url": "ftp://x"}]})
        self.assertEqual([r["text"] for r in card["rows"]], ["KTX 001", "KTX 003"])
        self.assertEqual(card["rows"][0]["url"], "")
        self.assertEqual(card["rows"][1]["url"], "https://www.korail.com/x")
        self.assertEqual(card["sources"], [{"label": "Korail", "url": "https://www.korail.com"}])
        self.assertIsNone(chief._result_card({"title": "x", "rows": []}))


# background.js runs in Chrome: stand-ins for what it touches as it loads.
LOAD_EXTENSION = """
const any = new Proxy(function () {}, { get: (t, k) => (k === "then" ? undefined : any), apply: () => any });
const chrome = { runtime: { getManifest: () => ({ version: "t" }), onStartup: any, onInstalled: any, onMessage: any },
  storage: { local: { get: async () => ({ token: "", paused: false }) }, session: any, onChanged: any }, alarms: any, action: any };
const module_ = { exports: {} };
new Function("module", "chrome", "setInterval", require("fs").readFileSync(process.argv[1], "utf8"))(module_, chrome, () => {});
const { pagePart, ownPage } = module_.exports;
"""


@unittest.skipUnless(shutil.which("node"), "needs node")
class LongPages(unittest.TestCase):
    def test_it_knows_stackees_own_pages(self):
        script = LOAD_EXTENSION + """
console.log(JSON.stringify(["http://localhost:3000/?chief", "http://127.0.0.1:8001/api", "https://mail.google.com/", "http://localhost:3100", ""].map((u) => ownPage(u))));
"""
        done = subprocess.run(["node", "-e", script, str(owner_chrome.EXTENSION / "background.js")], capture_output=True, text=True, timeout=30)
        self.assertEqual(done.stdout.strip(), "[true,true,false,false,false]", done.stderr)

    def test_a_long_page_can_be_read_to_its_end(self):
        script = LOAD_EXTENSION + """
const page = { url: "u", title: "t", text: "a".repeat(7000) + "b".repeat(7000) + "LAST HOTEL", elements: ["[1] link"] };
console.log(JSON.stringify([pagePart(page), pagePart(page, 3), pagePart({ ...page, text: "short" })]));
"""
        done = subprocess.run(["node", "-e", script, str(owner_chrome.EXTENSION / "background.js")],
                              capture_output=True, text=True, timeout=30)
        self.assertEqual(done.returncode, 0, done.stderr)
        first, last, short = json.loads(done.stdout)
        self.assertIn("Part 1 of 3: chrome_read with part 2", first)
        self.assertNotIn("LAST HOTEL", first)
        self.assertIn("LAST HOTEL", last)
        self.assertNotIn("(Part ", short)


class ToolServer(unittest.TestCase):
    def test_lists_its_tools(self):
        proc = subprocess.run(
            [sys.executable, str(owner_chrome.LAUNCHER), "--server", "http://127.0.0.1:9", "--key-file", "missing"],
            input=json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/list"}) + "\n",
            capture_output=True, text=True, timeout=30)
        names = [t["name"] for t in json.loads(proc.stdout.splitlines()[0])["result"]["tools"]]
        self.assertEqual(sorted(names), sorted(owner_chrome.STEPS))


if __name__ == "__main__":
    unittest.main()
