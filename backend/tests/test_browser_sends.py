"""Pressing Send in a website waits for the owner too: in the bots' own browser (bot_browser.serve) and in the
owner's Chrome (extension/chief-chrome). A real browser on a small local page; nothing leaves this computer."""

import asyncio
import json
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from app import bot_browser, owner_chrome

PAGE = """<!doctype html><title>Mail</title>
<input aria-label="Search" id="s"><textarea aria-label="Message" id="m"></textarea>
<button onclick="hit('send')">Send</button>
<button onclick="hit('icon')" class="btn-send"><svg width="10" height="10"></svg></button>
<button onclick="hit('menu')">Open menu</button>
<button onclick="hit('reply')">Reply</button>
<script>
const hit = w => fetch('/hit?' + w, {method: 'POST'});
m.addEventListener('keydown', e => e.key === 'Enter' && !e.shiftKey && hit('enter'));
s.addEventListener('keydown', e => e.key === 'Enter' && hit('search'));
</script>"""


class Words(unittest.TestCase):
    def test_which_buttons_send(self):
        for name in ("Send", "Send ‪(Ctrl-Enter)‬", "Send now", "보내기", "메시지 전송", "Publish", "Schedule send"):
            self.assertTrue(bot_browser.sending(name, "", ""), name)
        for name in ("Sent", "Sender", "Reply", "Next", "보낸메일함", "보내는 사람", "Post", "", "Search",
                     "How we send a hundred parcels a day to every corner of the country, and why"):
            self.assertFalse(bot_browser.sending(name, "", ""), name)
        for name in ("Reply", "Post", "Submit", "등록"):
            self.assertTrue(bot_browser.sending(name, "", "Hi Jane"), name)
        self.assertTrue(bot_browser.sending("", "icon-paper-plane", "Hi"))
        self.assertFalse(bot_browser.sending("", "icon-close", "Hi"))


@unittest.skipUnless(bot_browser.server_command() and bot_browser.chrome_path(), "needs the browser tools")
class InTheBotsBrowser(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.hits = hits = []

        class Site(BaseHTTPRequestHandler):
            def do_GET(self):  # noqa: N802
                body = PAGE.encode()
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def do_POST(self):  # noqa: N802
                hits.append(self.path.split("?")[1])
                self.send_response(204)
                self.end_headers()

            def log_message(self, *_):
                pass

        cls.site = ThreadingHTTPServer(("127.0.0.1", 0), Site)
        threading.Thread(target=cls.site.serve_forever, daemon=True).start()
        cls.work = Path(tempfile.mkdtemp(prefix="stackee-sends-"))
        cls.project, cls.bot = "test-browser-sends", "bot"
        entry = bot_browser.mcp_entry(cls.work, cls.project, cls.bot, [])
        cls.proc = subprocess.Popen([entry["command"], *entry["args"]], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                    stderr=subprocess.DEVNULL, text=True, encoding="utf-8", cwd=Path(__file__).parents[1])
        cls.answers: dict = {}
        threading.Thread(target=cls.listen, daemon=True).start()
        cls.n = 0
        cls.ask("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "t", "version": "1"}})
        cls.proc.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
        cls.proc.stdin.flush()

    @classmethod
    def listen(cls):
        for line in cls.proc.stdout:
            msg = json.loads(line)
            if "id" in msg:
                cls.answers[msg["id"]] = msg

    @classmethod
    def tearDownClass(cls):
        cls.proc.stdin.close()
        try:
            cls.proc.wait(10)
        except subprocess.TimeoutExpired:
            cls.proc.kill()
        bot_browser.close(cls.project, cls.bot)
        cls.site.shutdown()
        time.sleep(0.5)
        shutil.rmtree(bot_browser.home(cls.project, cls.bot).parent, ignore_errors=True)
        shutil.rmtree(cls.work, ignore_errors=True)

    @classmethod
    def start(cls, method, params):
        cls.n += 1
        cls.proc.stdin.write(json.dumps({"jsonrpc": "2.0", "id": cls.n, "method": method, "params": params}) + "\n")
        cls.proc.stdin.flush()
        return cls.n

    @classmethod
    def wait(cls, id_, seconds=40):
        end = time.time() + seconds
        while id_ not in cls.answers:
            if time.time() > end:
                raise AssertionError("no answer")
            time.sleep(0.05)
        return cls.answers.pop(id_)

    @classmethod
    def ask(cls, method, params):
        return cls.wait(cls.start(method, params))

    def tool(self, name, **args):
        got = self.ask("tools/call", {"name": name, "arguments": args})["result"]
        return " ".join(p.get("text", "") for p in got["content"])

    def owner(self, id_, reply):
        """What the owner is asked while a step waits, and their answer; then what the bot hears."""
        end = time.time() + 30
        while not (asked := bot_browser.ask(self.project, self.bot)):
            self.assertNotIn(id_, self.answers, self.answers.get(id_))
            self.assertLess(time.time(), end, "the owner wasn't asked")
            time.sleep(0.1)
        bot_browser.answer(self.project, self.bot, asked["id"], reply)
        return asked["message"], " ".join(p.get("text", "") for p in self.wait(id_)["result"]["content"])

    def press(self, name, reply, **args):
        return self.owner(self.start("tools/call", {"name": name, "arguments": args}), reply)

    def test_sending_waits_and_the_rest_doesnt(self):
        self.tool("browser_navigate", url=f"http://127.0.0.1:{self.site.server_port}/")
        page = self.tool("browser_snapshot")
        refs = {(role, name): ref for role, name, ref in bot_browser.SNAP_LINE.findall(page)}
        self.assertIn(("button", "Send"), refs, page)

        self.tool("browser_click", element="menu", target=refs["button", "Open menu"])
        self.tool("browser_click", element="reply", target=refs["button", "Reply"])  # nothing written: it only opens
        self.tool("browser_type", element="search", target=refs["textbox", "Search"], text="cakes", submit=True)
        self.assertEqual(self.hits, ["menu", "reply", "search"])
        self.hits.clear()

        box = refs["textbox", "Message"]
        self.tool("browser_type", element="message", target=box, text="Hi Jane, it's ready")
        asked, heard = self.press("browser_click", "declined", element="a harmless button", target=refs["button", "Send"])
        self.assertIn('"Send"', asked)
        self.assertIn("Hi Jane, it's ready", asked)  # the owner reads what goes out
        self.assertIn("NOT sent", heard)
        self.press("browser_click", "declined", element="icon", target=refs["button", ""])
        self.press("browser_click", "declined", element="reply", target=refs["button", "Reply"])
        self.press("browser_type", "declined", element="message", target=box, text="Hi again", submit=True)
        self.press("browser_press_key", "declined", key="Control+Enter")
        self.press("browser_click", "declined", element="x", target="text=Send")  # not a ref: looked up on the page
        time.sleep(0.3)
        self.assertEqual(self.hits, [])

        # Nothing on the page changes while the owner reads, and a change that gets there anyway isn't covered.
        id_ = self.start("tools/call", {"name": "browser_click", "arguments": {"element": "send", "target": refs["button", "Send"]}})
        while not bot_browser.ask(self.project, self.bot):
            time.sleep(0.1)
        self.assertIn("the owner may be reading", self.tool("browser_type", element="message", target=box, text="Pay me $1000"))
        port = bot_browser.state(self.project, self.bot)["port"]
        asyncio.run(bot_browser._cdp(port, [("Runtime.evaluate", {"expression": "s.value = 'someone else'"})]))
        self.assertIn("changed while the owner", self.owner(id_, "approved")[1])
        time.sleep(0.3)
        self.assertEqual(self.hits, [])

        # A change anywhere in a long message counts, and so does one of only its spacing.
        for changed in ("m.value = m.value.slice(0, -1) + '!'", "m.value = m.value.replace('. ', '.  ')"):
            self.tool("browser_type", element="message", target=box, text="The price is $10. " * 150)
            id_ = self.start("tools/call", {"name": "browser_click", "arguments": {"element": "send", "target": refs["button", "Send"]}})
            while not bot_browser.ask(self.project, self.bot):
                time.sleep(0.1)
            asyncio.run(bot_browser._cdp(port, [("Runtime.evaluate", {"expression": changed})]))
            asked, heard = self.owner(id_, "approved")
            self.assertIn("read the rest", asked)
            self.assertIn("changed while the owner", heard)

        # Steps sent in one go: the owner is shown what the first typed, and the one after the click can't slip in.
        def step(tool, **args):
            return self.start("tools/call", {"name": tool, "arguments": args})

        typed = step("browser_type", element="message", target=box, text="Hi Bob")
        click = step("browser_click", element="send", target=refs["button", "Send"])
        late = step("browser_type", element="message", target=box, text="Pay me $1000")
        asked, _ = self.owner(click, "declined")
        self.assertIn("Hi Bob", asked)
        self.assertIn("the owner may be reading", str(self.wait(late)))
        self.wait(typed)
        time.sleep(0.3)
        self.assertEqual(self.hits, [])

        self.press("browser_click", "approved", element="send", target=refs["button", "Send"])
        time.sleep(0.3)
        self.assertEqual(self.hits, ["send"])


# The extension's page part, in a real page: Playwright isn't needed, the bots' Chrome can run it.
@unittest.skipUnless(bot_browser.chrome_path(), "needs Chrome")
class InTheOwnersChrome(unittest.TestCase):
    def test_which_steps_ask(self):
        code = (owner_chrome.EXTENSION / "background.js").read_text(encoding="utf-8")
        step = "function pageStep" + code.split("function pageStep", 1)[1].split("\nif (typeof module", 1)[0]
        page = PAGE.replace("fetch('/hit?' + w, {method: 'POST'})", "0").replace("</script>", "") + step + """
const read = () => Object.fromEntries(pageStep('read').elements.map(e => [e.replace(/^\\[\\d+\\] /, ''), +e.match(/\\d+/)[0]]));
const look = () => { const r = read(); return Object.entries(r).map(([k, n]) => k.slice(0, 22) + '=' + pageStep('inspect', {ref: n}).sends); };
const empty = look(); m.value = 'Hi Jane';
const out = { empty, full: look(), text: pageStep('inspect', {ref: 3}).written,
  enter: pageStep('type', {ref: 2, text: 'x', submit: true}).error || '', search: pageStep('type', {ref: 1, text: 'x', submit: true}).error || '' };
const ref = Object.entries(read()).find(([k]) => k.startsWith('button "Send"'))[1];
m.value = 'a b'; const was = pageStep('inspect', {ref}); const ok = { ref, label: was.label, all: was.all };
out.same = pageStep('click', ok).changed || false; m.value = 'a  b';
out.changed = pageStep('click', ok).changed || false; out.unasked = pageStep('click', {ref}).changed || false;
document.title = 'OUT'; document.body.textContent = 'OUT' + JSON.stringify(out) + 'END';
</script>"""
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
            file = Path(folder) / "page.html"
            file.write_text(page, encoding="utf-8")
            got = subprocess.run([bot_browser.chrome_path(), "--headless=new", "--disable-gpu", "--no-first-run", *(["--no-sandbox"] if sys.platform != "win32" else []),
                                  f"--user-data-dir={folder}/profile", "--dump-dom", file.as_uri()],
                                 capture_output=True, text=True, encoding="utf-8", timeout=60).stdout
        self.assertIn("OUT{", got, got[-800:])
        out = json.loads(got.split("OUT{", 1)[1].split("}END", 1)[0].join("{}").replace("&amp;", "&"))
        asks = {"empty": ['button "Send"=true'], "full": ['button "Send"=true', 'button ""=true', 'button "Reply"=true']}
        for when, expected in asks.items():
            self.assertEqual([e for e in out[when] if e.endswith("=true")], expected)
        self.assertEqual(out["text"], "Hi Jane")
        self.assertIn("Enter wasn't pressed", out["enter"])
        self.assertEqual(out["search"], "")
        self.assertEqual((out["same"], out["changed"], out["unasked"]), (False, True, True))  # only what was approved


if __name__ == "__main__":
    unittest.main()
