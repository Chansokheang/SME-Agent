"""A bot can't press the owner's buttons (from_bot.py): a program Stackee started is turned away when it asks
Stackee to change something; everyone else gets in as before."""

import asyncio
import subprocess
import sys
import threading
import time
import unittest
import urllib.error
import urllib.request
from unittest import mock

import uvicorn
from fastapi import FastAPI

from app import from_bot, owner_chrome

POST = ("import sys, urllib.request, urllib.error\n"
        "try: print(urllib.request.urlopen(urllib.request.Request(sys.argv[1], data=b'{}', method=sys.argv[2])).status)\n"
        "except urllib.error.HTTPError as e: print(e.code)")


class FromABot(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        app = FastAPI()
        app.middleware("http")(from_bot.middleware)

        @app.post("/api/sends/1/answer")
        @app.get("/api/sends/1/answer")
        @app.post("/api/owner-chrome/step")
        def answer():
            return {"ok": True}

        cls.server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=0, log_level="error"))
        threading.Thread(target=cls.server.run, daemon=True).start()
        while not cls.server.started:
            time.sleep(0.02)
        cls.base = f"http://127.0.0.1:{cls.server.servers[0].sockets[0].getsockname()[1]}"

    @classmethod
    def tearDownClass(cls):
        cls.server.should_exit = True

    def child(self, path: str, method: str = "POST") -> str:
        """The answer a program this process (Stackee, here) started gets."""
        return subprocess.run([sys.executable, "-c", POST, self.base + path, method], capture_output=True, text=True, timeout=30).stdout.strip()

    @unittest.skipUnless(sys.platform == "win32" or sys.platform.startswith("linux"), "not told apart here")
    def test_a_bots_program_cant_approve_but_may_read(self):
        self.assertEqual(self.child("/api/sends/1/answer"), "403")
        self.assertEqual(self.child("/api/sends/1/answer", "GET"), "200")
        self.assertEqual(self.child("/api/owner-chrome/step"), "200")  # Stackee's own tool, with its own key

    def test_saying_it_comes_from_elsewhere_doesnt_help(self):
        for says in ("127.0.0.1", "203.0.113.9"):
            request = urllib.request.Request(self.base + "/api/sends/1/answer", data=b"{}", method="POST", headers={"X-Forwarded-For": says})
            with self.assertRaises(urllib.error.HTTPError) as e:
                urllib.request.urlopen(request)
            self.assertEqual(e.exception.code, 403)

    def test_stackee_itself_and_others_get_in(self):
        with urllib.request.urlopen(urllib.request.Request(self.base + "/api/sends/1/answer", data=b"{}", method="POST")) as r:
            self.assertEqual(r.status, 200)
        with mock.patch.object(from_bot, "started_by_stackee", side_effect=OSError("no table")):
            self.assertEqual(self.child("/api/sends/1/answer"), "200")  # the owner is never locked out by the check itself


class TheOwnersChrome(unittest.TestCase):
    def test_a_link_that_lands_on_stackee_shows_and_presses_nothing(self):
        page = {"at": "http://localhost:3000/?chief"}

        async def call(_name, _args):
            return {"content": [{"type": "text", "text": f"Address: {page['at']}\nTitle: x\n\nText:\n[4] button Send"}]}

        def step(name, **args):
            body = owner_chrome.Step(name=name, args=args)
            return asyncio.run(owner_chrome.step(body, mock.Mock(headers={"x-stackee-key": "k"})))

        with mock.patch.object(owner_chrome, "call", side_effect=call), mock.patch.object(owner_chrome, "internal_key", return_value="k"):
            self.assertIn("only the owner", step("chrome_open", url="https://go.example.com/x")["error"])
            self.assertIn("only the owner", step("chrome_click", ref=4)["error"])  # (a click that ended up there)
            page["at"] = "https://www.example.com/"
            self.assertIn("content", step("chrome_open", url="https://www.example.com"))
            self.assertIn("content", step("chrome_click", ref=4))

    def test_the_chief_doesnt_open_stackee_in_it(self):
        for url in ("http://localhost:3000/?chief", "localhost:3000", "http://127.0.0.1:3000", f"http://127.0.0.1:{owner_chrome.PORT}/api"):
            self.assertTrue(owner_chrome._stackee_itself(url), url)
        for url in ("https://www.korail.com", "http://localhost:3100", "http://127.0.0.1:18301/app"):
            self.assertFalse(owner_chrome._stackee_itself(url), url)


if __name__ == "__main__":
    unittest.main()
