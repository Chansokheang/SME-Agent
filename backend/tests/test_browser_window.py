"""Signing in in a normal window: during a hand-over the owner can open the bot's own browser on their screen
(same profile, so the sign-in stays with the bot); the route only works while the bot waits for that."""

import shutil
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from app import bot_browser


class WantWindow(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        self.patch = mock.patch.object(bot_browser, "ROOT", self.root)
        self.patch.start()

    def tearDown(self):
        self.patch.stop()
        shutil.rmtree(self.root, ignore_errors=True)

    def asked(self, kind="take_over"):
        bot_browser._write(bot_browser.home("p1", "bot") / "ask.json", {"id": "a1", "kind": kind, "message": "Sign in"})

    def test_only_for_the_hand_over_waiting_now(self):
        self.assertFalse(bot_browser.want_window("p1", "bot", "a1"))  # nothing asked
        self.asked()
        self.assertFalse(bot_browser.want_window("p1", "bot", "other"))  # an older hand-over
        self.assertTrue(bot_browser.want_window("p1", "bot", "a1"))
        self.assertEqual(bot_browser._read(bot_browser.home("p1", "bot") / "window.json")["id"], "a1")

    def test_not_for_an_approval(self):
        self.asked(kind="approve")
        self.assertFalse(bot_browser.want_window("p1", "bot", "a1"))

    def test_the_request_goes_with_the_hand_over(self):
        self.asked()
        bot_browser.want_window("p1", "bot", "a1")
        bot_browser.clear_ask("p1", "bot")
        self.assertFalse((bot_browser.home("p1", "bot") / "window.json").exists())


class WindowProblem(unittest.TestCase):
    def test_no_screen_in_a_container(self):
        with mock.patch.object(bot_browser.os, "name", "posix"), mock.patch.object(bot_browser.sys, "platform", "linux"), \
                mock.patch.dict("os.environ", {}, clear=True):
            self.assertIn("without a screen", bot_browser.window_problem())

    def test_a_desktop_with_chrome(self):
        with mock.patch.object(bot_browser.os, "name", "nt"), mock.patch.object(bot_browser, "chrome_path", return_value="chrome.exe"):
            self.assertIsNone(bot_browser.window_problem())


class VisibleLaunch(unittest.TestCase):
    """A visible window opens the page on the owner's screen: not headless, not on the bot's hidden desktop."""

    def test_args(self):
        root = Path(tempfile.mkdtemp())
        seen = {}

        class Proc:
            pid = 1

            def poll(self):
                return None

            def kill(self):
                pass

        def popen(args, **_k):
            seen["args"] = args
            return Proc()

        try:
            with mock.patch.object(bot_browser, "ROOT", root), mock.patch.object(bot_browser, "chrome_path", return_value="chrome"), \
                    mock.patch.object(bot_browser.subprocess, "Popen", side_effect=popen), \
                    mock.patch.object(bot_browser, "_port_alive", side_effect=lambda p: p == 9333), \
                    mock.patch.object(bot_browser, "state", return_value=None):
                port = bot_browser.ensure("p1", "bot", port=9333, visible="https://www.agoda.com/")
                saved = bot_browser._read(bot_browser.home("p1", "bot") / "state.json")
            self.assertEqual(port, 9333)
            self.assertNotIn("--headless=new", seen["args"])
            self.assertEqual(seen["args"][-1], "https://www.agoda.com/")
            self.assertTrue(saved["visible"])
        finally:
            shutil.rmtree(root, ignore_errors=True)


class SavingWhileRead(unittest.TestCase):
    """Windows can't replace a file another process is reading: saving tries again instead of failing (a failure
    here once stopped a hand-over without a word, and the bot waited for the owner forever)."""

    def test_tries_again(self):
        root = Path(tempfile.mkdtemp())
        real = bot_browser.os.replace
        calls = []

        def busy_twice(a, b):
            calls.append(1)
            if len(calls) < 3:
                raise PermissionError("in use")
            real(a, b)

        try:
            with mock.patch.object(bot_browser.os, "replace", side_effect=busy_twice):
                bot_browser._write(root / "state.json", {"a": 1})
            self.assertEqual(bot_browser._read(root / "state.json"), {"a": 1})
            self.assertEqual(list(root.glob("*.tmp")), [])
        finally:
            shutil.rmtree(root, ignore_errors=True)


LAZY_LIST = """<title>Hotels</title><body style="margin:0"><script>
for (let i = 1; i <= 30; i++) { const d = document.createElement('div'); d.style.height = '300px'; document.body.append(d);
  new IntersectionObserver((e, o) => { if (e[0].isIntersecting) { d.textContent = 'Hotel ' + i + ' KRW'; o.disconnect(); } }).observe(d); }
</script>"""


@unittest.skipIf(bot_browser.chrome_path() is None, "needs Chrome")
class WholePage(unittest.TestCase):
    def test_a_list_that_loads_on_scroll_is_read_to_its_end(self):
        import asyncio
        import shutil
        import tempfile
        import time
        import urllib.parse
        from pathlib import Path
        from unittest import mock

        root = Path(tempfile.mkdtemp())
        try:
            with mock.patch.object(bot_browser, "ROOT", root):
                port = bot_browser.ensure("test", "reader")
                try:
                    url = "data:text/html," + urllib.parse.quote(LAZY_LIST)
                    asyncio.run(bot_browser._cdp(port, [("Page.navigate", {"url": url})]))
                    time.sleep(1)
                    before = asyncio.run(bot_browser._cdp(port, [("Runtime.evaluate", {
                        "expression": "document.body.innerText", "returnByValue": True})]))[0]["result"]["value"]
                    self.assertNotIn("Hotel 30 KRW", before)
                    text = bot_browser.read_page(port)
                    for n in range(1, 31):
                        self.assertIn(f"Hotel {n} KRW", text)
                finally:
                    bot_browser.close("test", "reader")
        finally:
            shutil.rmtree(root, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
