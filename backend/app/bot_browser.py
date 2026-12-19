"""A real browser for a bot the owner made, with its "Use a browser" switch on: the bot opens sites,
clicks and fills in forms with Playwright's MCP server, while the owner watches it live in the bot's
work view and takes over where a person is needed (signing in, a CAPTCHA, a payment).

- Each bot has its own Chrome profile in data/bot-browsers/<project>/<bot>/profile, so sign-ins the
  owner makes stay for the bot's next runs, and no two bots share cookies. It's started (headless,
  DevTools on 127.0.0.1 only) when the bot's run starts the browser tools, and closed after it has
  been idle for a while with no run (`reap`).
- The run starts `browser_mcp.py` (`serve` below), which starts Playwright's MCP server on that
  browser and sits between it and the bot: it hides the tools a bot must not have (running code on
  this computer, uploading files), keeps the bot on the owner's list of sites when there is one, logs
  each step for the live view, and adds `hand_to_owner`, which waits for the owner (take over, or
  approve a step that can't be undone).
- Stackee shows the browser by taking screenshots over DevTools, and passes the owner's clicks and
  typing to it, only while the bot has handed it over or isn't running. Nothing the owner types is
  logged or shown to the bot.
"""

import json
import os
import re
import shutil
import signal
import subprocess
import sys
import threading
import time
import urllib.request
import uuid
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import unquote
from urllib.parse import urlparse

from .config import settings

SERVER = "browser"  # the bot's tools are mcp__browser__*
ASK_TOOL = "hand_to_owner"
ROOT = settings.data_dir / "bot-browsers"
LAUNCHER = Path(__file__).resolve().parents[1] / "browser_mcp.py"
POINTER = Path(__file__).resolve().parents[1] / "browser_pointer.js"  # the pointer drawn in its pages
PLAYWRIGHT_MCP = "0.0.86"  # the version Stackee is tested with (Dockerfile installs the same)
LOCAL_MCP = settings.data_dir / "tools" / "playwright-mcp" / "node_modules" / "@playwright" / "mcp" / "cli.js"
# Tools of Playwright's MCP server a bot never gets: code run on this computer or in the page, and
# files sent from this computer to a website.
BLOCKED = {"browser_run_code_unsafe", "browser_evaluate", "browser_file_upload", "browser_drop", "browser_install"}
ASK_WAIT = 15 * 60  # seconds a bot waits for the owner before giving up on that step
IDLE = 10 * 60  # seconds a browser stays open with no run and nobody watching
WIDTH, HEIGHT = 1280, 800
KEY = re.compile(r"^[A-Za-z0-9_-]{1,80}$")
HOST = re.compile(r"^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)*(:\d+)?$")
# A note to the bot that looks like a sign-in detail: the bot reads notes word for word, so passwords and
# codes go in the page itself, never in a note.
SECRET = re.compile(r"pass ?word|passwd|passcode|\bpwd?\b|\botp\b|비밀 ?번호|비번|암호|인증 ?번호", re.I)
SECRET_NOTE = ("That note looks like a password or a code. The bot reads notes, so type sign-in details "
               "in the page below instead, and send the note without them.")


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def home(project_id: str, key: str) -> Path:
    if not KEY.match(project_id) or not KEY.match(key):
        raise ValueError("bad bot")
    return ROOT / project_id / key


def out_dir(key: str) -> str:
    """Where the bot's screenshots go, in the workspace (its report shows them)."""
    return f"docs/bots/{key}/browser"


def _read(path: Path) -> dict | None:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def _write(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(f".{uuid.uuid4().hex[:6]}.tmp")
    tmp.write_text(json.dumps(data), encoding="utf-8")
    for attempt in range(20):  # Windows: the file can't be replaced while another process reads it
        try:
            os.replace(tmp, path)
            return
        except PermissionError:
            if attempt == 19:
                tmp.unlink(missing_ok=True)
                raise
            time.sleep(0.05)


# ---------- what it needs on this computer ----------

def chrome_path() -> str | None:
    """Chrome, Edge or Chromium on this computer (Playwright's own Chromium in the Docker image)."""
    found = os.environ.get("STACKEE_BROWSER")
    if found and Path(found).exists():
        return found
    for name in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome", "msedge"):
        if shutil.which(name):
            return shutil.which(name)
    places = []
    for base in (os.environ.get("PROGRAMFILES"), os.environ.get("PROGRAMFILES(X86)"), os.environ.get("LOCALAPPDATA")):
        if base:
            places += [Path(base) / "Google/Chrome/Application/chrome.exe", Path(base) / "Microsoft/Edge/Application/msedge.exe"]
    places += [Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
               Path("/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge")]
    for place in places:
        if place.exists():
            return str(place)
    try:  # Playwright's Chromium (what the self-test uses)
        browsers = Path(os.environ.get("PLAYWRIGHT_BROWSERS_PATH") or "")
        if browsers.is_dir():
            for exe in sorted(browsers.glob("chromium-*/chrome-linux*/chrome")) + sorted(browsers.glob("chromium-*/chrome-win*/chrome.exe")):
                return str(exe)
    except OSError:
        pass
    return None


def server_command() -> list[str] | None:
    """How to start Playwright's MCP server: installed globally (the Docker image) or in data/tools."""
    found = shutil.which("playwright-mcp")
    if found:
        return [found]
    node = shutil.which("node")
    if node and LOCAL_MCP.exists():
        return [node, str(LOCAL_MCP)]
    return None


def problem() -> str | None:
    """Why no bot can use a browser on this computer, in plain words. None: it can."""
    if not chrome_path():
        return "Stackee can't find Chrome, Edge or Chromium on this computer. Install Google Chrome and try again."
    if not server_command():
        return ("Stackee's browser tools aren't installed on this computer. Run "
                f"`npm install --prefix data/tools/playwright-mcp @playwright/mcp@{PLAYWRIGHT_MCP}` in Stackee's folder.")
    return None


def clean_sites(value) -> list[str]:
    """The owner's list of sites (hosts like example.com or *.example.com), cleaned."""
    out = []
    for raw in value if isinstance(value, list) else []:
        text = str(raw).strip().lower()
        text = re.sub(r"^[a-z]+://", "", text).split("/")[0]
        if HOST.match(text) and text not in out:
            out.append(text)
    return out[:30]


def allowed(url: str, sites: list[str]) -> bool:
    if not sites:
        return True
    parsed = urlparse(url)
    if parsed.scheme in ("about", "data") or url in ("about:blank",):
        return True
    host = (parsed.hostname or "").lower()
    for site in sites:
        site_host = site.split(":")[0]
        if site_host.startswith("*."):
            if host == site_host[2:] or host.endswith(site_host[1:]):
                return True
        elif host == site_host or host == "www." + site_host:
            return True
    return False


def mcp_entry(workspace: Path, project_id: str, key: str, sites: list[str]) -> dict:
    """The bot's MCP server: the launcher, by ids only."""
    args = [str(LAUNCHER), "--workspace", str(workspace), "--project", project_id, "--bot", key]
    if sites:
        args += ["--sites", ",".join(sites)]
    # UTF-8 throughout: on Windows the default code page garbles a page's Korean (or any non-English) text.
    return {"command": sys.executable, "args": ["-X", "utf8", *args]}


# ---------- the browser ----------

def _port_alive(port: int) -> bool:
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/json/version", timeout=1.5) as r:
            return r.status == 200
    except OSError:
        return False


def state(project_id: str, key: str) -> dict | None:
    """{pid, port, started_at, used_at} of the bot's open browser. None: closed."""
    data = _read(home(project_id, key) / "state.json")
    if data and isinstance(data.get("port"), int) and _port_alive(data["port"]):
        return data
    return None


def touch(project_id: str, key: str) -> None:
    path = home(project_id, key) / "state.json"
    data = _read(path)
    if data:
        data["used_at"] = time.time()
        try:
            _write(path, data)
        except OSError:
            pass


def ensure(project_id: str, key: str, *, port: int = 0, visible: str = "") -> int:
    """The DevTools port of the bot's browser, starting it if it isn't open. `visible`: a page to open in a
    normal window on the owner's own screen instead (for them to sign in; see want_window)."""
    here = home(project_id, key)
    found = state(project_id, key)
    if found:
        touch(project_id, key)
        return found["port"]
    exe = chrome_path()
    if not exe:
        raise RuntimeError(problem() or "No browser")
    profile = here / "profile"
    profile.mkdir(parents=True, exist_ok=True)
    port_file = profile / "DevToolsActivePort"
    port_file.unlink(missing_ok=True)
    args = [exe, f"--remote-debugging-port={port}", "--remote-debugging-address=127.0.0.1",
            f"--user-data-dir={profile}", f"--window-size={WIDTH},{HEIGHT}", "--no-first-run",
            "--no-default-browser-check", "--disable-features=Translate", "--hide-scrollbars", "about:blank"]
    if visible:  # the owner's own screen: a plain window at the page, nothing hidden
        args = [a for a in args if a not in ("--hide-scrollbars", "about:blank")] + ["--new-window", visible]
    else:
        args.insert(1, "--headless=new")
    if sys.platform.startswith("linux"):
        args.insert(1, "--no-sandbox")  # the container has no user namespaces for Chrome's sandbox
    # Its own process group, without the run's pipes: it outlives the run, and the run isn't held open.
    flags = {"creationflags": subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP} if os.name == "nt" \
        else {"start_new_session": True}
    proc = subprocess.Popen(
        args, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        close_fds=True, **flags)
    for _ in range(150):
        try:
            text = [str(port)] if port else port_file.read_text(encoding="utf-8").split()
            if text and _port_alive(int(text[0])):
                port = int(text[0])
                _write(here / "state.json", {"pid": proc.pid, "port": port, "visible": bool(visible),
                                             "started_at": time.time(), "used_at": time.time()})
                return port
        except (OSError, ValueError):
            pass
        if proc.poll() is not None:
            break
        time.sleep(0.1)
    proc.kill()
    raise RuntimeError("The browser didn't start.")


def close(project_id: str, key: str) -> None:
    here = home(project_id, key)
    data = _read(here / "state.json")
    if data and isinstance(data.get("pid"), int) and isinstance(data.get("port"), int) and _port_alive(data["port"]):
        pid = data["pid"]
        try:
            if os.name == "nt":
                subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], capture_output=True, timeout=15)
            else:
                os.killpg(pid, signal.SIGTERM)
        except (OSError, subprocess.SubprocessError):
            pass
    (here / "state.json").unlink(missing_ok=True)
    (here / "ask.json").unlink(missing_ok=True)


def reap(running) -> None:
    """Closes browsers idle for a while: no run of their bot (running(project, key) is False) and
    nobody watching. Called every minute by the server."""
    if not ROOT.is_dir():
        return
    for path in ROOT.glob("*/*/state.json"):
        project_id, key = path.parent.parent.name, path.parent.name
        data = _read(path) or {}
        if time.time() - float(data.get("used_at") or 0) < IDLE:
            continue
        try:
            if not running(project_id, key):
                close(project_id, key)
        except Exception:  # noqa: BLE001 - one bad entry never stops the rest
            continue


def steps(project_id: str, key: str) -> list[dict]:
    data = _read(home(project_id, key) / "steps.json")
    return data.get("steps", []) if data else []


def _log_step(project_id: str, key: str, text: str) -> None:
    path = home(project_id, key) / "steps.json"
    found = (_read(path) or {}).get("steps", [])
    found = [*found, {"at": _now(), "text": text[:200]}][-30:]
    _write(path, {"steps": found})


# ---------- the owner's side: asking, answering ----------

def ask(project_id: str, key: str) -> dict | None:
    """What the bot is waiting for the owner to do: {id, kind: take_over | approve, message, asked_at}."""
    return _read(home(project_id, key) / "ask.json")


def answer(project_id: str, key: str, ask_id: str, reply: str, note: str = "") -> bool:
    waiting = ask(project_id, key)
    if not waiting or waiting.get("id") != ask_id:
        return False
    _write(home(project_id, key) / "answer.json", {"id": ask_id, "answer": reply, "note": note[:1000]})
    return True


def clear_ask(project_id: str, key: str) -> None:
    (home(project_id, key) / "ask.json").unlink(missing_ok=True)
    (home(project_id, key) / "window.json").unlink(missing_ok=True)


def window_problem() -> str | None:
    """Why the bot's browser can't open as a window on the owner's screen here (None: it can)."""
    if os.name == "nt" or sys.platform == "darwin" or os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY"):
        return None if chrome_path() else (problem() or "No browser")
    return "Stackee runs without a screen here (a server or container), so it can't open a window for you."


def want_window(project_id: str, key: str, ask_id: str) -> bool:
    """The owner asks to sign in in a normal window during the bot's hand-over: the bot's own browser (its
    profile, so the sign-in stays with it) reopens on their screen at the same page. False: no such hand-over."""
    waiting = ask(project_id, key)
    if not waiting or waiting.get("id") != ask_id or waiting.get("kind") != "take_over":
        return False
    _write(home(project_id, key) / "window.json", {"id": ask_id, "at": _now()})
    return True


# ---------- DevTools: looking and acting, for the live view ----------

def _targets(port: int) -> list[dict]:
    with urllib.request.urlopen(f"http://127.0.0.1:{port}/json/list", timeout=3) as r:
        found = json.load(r)
    return [t for t in found if t.get("type") == "page"
            and not str(t.get("url", "")).startswith(("devtools://", "chrome://", "chrome-extension://"))]


async def _cdp(port: int, calls: list[tuple[str, dict]]) -> list[dict]:
    """Sends DevTools commands to the bot's current page, in order; their results."""
    import asyncio

    import websockets

    pages = await asyncio.to_thread(_targets, port)
    if not pages:
        return []
    out = []
    async with websockets.connect(pages[0]["webSocketDebuggerUrl"], max_size=None, open_timeout=5) as ws:
        for n, (method, params) in enumerate(calls, start=1):
            await ws.send(json.dumps({"id": n, "method": method, "params": params}))
            while True:
                msg = json.loads(await asyncio.wait_for(ws.recv(), timeout=15))
                if msg.get("id") == n:
                    out.append(msg.get("result") or {})
                    break
    return out


async def frame(project_id: str, key: str) -> bytes | None:
    import base64

    found = state(project_id, key)
    if not found:
        return None
    touch(project_id, key)  # someone is watching: keep it open
    result = await _cdp(found["port"], [("Page.captureScreenshot", {"format": "jpeg", "quality": 70})])
    data = result[0].get("data") if result else None
    return base64.b64decode(data) if data else None


STREAM_FOR = 15 * 60  # seconds one live stream lasts; the page asks again if it's still open
BOUNDARY = "stackeeframe"


async def stream(project_id: str, key: str):
    """The bot's screen, live: Chrome's own screencast (a picture each time the page changes), as a
    motion-JPEG stream an <img> plays by itself. Follows the bot to a new tab; ends when the browser closes."""
    import asyncio
    import base64

    import websockets

    ends = time.time() + STREAM_FOR
    while time.time() < ends:
        found = state(project_id, key)
        if not found:
            return
        try:
            pages = await asyncio.to_thread(_targets, found["port"])
        except OSError:
            return
        if not pages:
            await asyncio.sleep(1)
            continue
        page = pages[0]
        try:
            async with websockets.connect(page["webSocketDebuggerUrl"], max_size=None, open_timeout=5) as ws:
                await ws.send(json.dumps({"id": 1, "method": "Page.startScreencast", "params": {
                    "format": "jpeg", "quality": 60, "maxWidth": WIDTH, "maxHeight": HEIGHT, "everyNthFrame": 1}}))
                checked = time.time()
                while time.time() < ends:
                    try:
                        msg = json.loads(await asyncio.wait_for(ws.recv(), timeout=3))
                    except asyncio.TimeoutError:
                        msg = {}
                    if msg.get("method") == "Page.screencastFrame":
                        params = msg.get("params") or {}
                        await ws.send(json.dumps({"id": 2, "method": "Page.screencastFrameAck",
                                                  "params": {"sessionId": params.get("sessionId")}}))
                        data = base64.b64decode(params.get("data") or "")
                        if data:
                            yield (f"--{BOUNDARY}\r\nContent-Type: image/jpeg\r\nContent-Length: {len(data)}\r\n\r\n"
                                   .encode() + data + b"\r\n")
                    if time.time() - checked > 3:  # someone is watching: keep it open; and follow a new tab
                        checked = time.time()
                        touch(project_id, key)
                        if not state(project_id, key):
                            return
                        now = await asyncio.to_thread(_targets, found["port"])
                        if not now or now[0].get("id") != page.get("id"):
                            break
        except (OSError, websockets.WebSocketException, ValueError):
            await asyncio.sleep(1)


SHOT = re.compile(r"^[A-Za-z0-9_-]{1,80}$")
TRAIL = 40  # pictures kept per browser, newest last


def snap(project_id: str, key: str) -> None:
    """A picture of the bot's page after a step (last.jpg, with its address in last.json): a task done in
    seconds still leaves what the bot saw. Never while the owner has the browser (they may be signing in)."""
    import asyncio
    import base64

    here = home(project_id, key)
    found = state(project_id, key)
    if not found or (here / "ask.json").exists():
        return
    try:
        result = asyncio.run(_cdp(found["port"], [("Page.captureScreenshot", {"format": "jpeg", "quality": 70})]))
        data = result[0].get("data") if result else None
        if not data:
            return
        info = page_info(project_id, key)
        picture = base64.b64decode(data)
        tmp = here / f"last.{uuid.uuid4().hex[:6]}.tmp"
        tmp.write_bytes(picture)
        os.replace(tmp, here / "last.jpg")
        now = time.time()
        _write(here / "last.json", {"at": now, "url": info.get("url", ""), "title": info.get("title", "")})
        # The trail: a picture after each step (or each burst of steps), for the replay in the chat.
        trail_dir = here / "trail"
        trail_dir.mkdir(exist_ok=True)
        file = f"{int(now * 1000)}.jpg"
        (trail_dir / file).write_bytes(picture)
        done = steps(project_id, key)
        entries = [*(_read(here / "trail.json") or {}).get("frames", []),
                   {"at": now, "file": file, "url": info.get("url", ""), "title": info.get("title", ""),
                    "step": done[-1]["text"] if done else ""}]
        for old in entries[:-TRAIL]:
            (trail_dir / str(old.get("file") or "x")).unlink(missing_ok=True)
        _write(here / "trail.json", {"frames": entries[-TRAIL:]})
    except Exception:  # noqa: BLE001 - a page mid-load: the next step takes another
        pass


def _since(at: str, since: float) -> bool:
    try:
        return datetime.fromisoformat(at).timestamp() >= since
    except (TypeError, ValueError):
        return False


def keep_shot(project_id: str, key: str, since: float, name: str) -> dict | None:
    """Keeps the bot's last page picture as shots/<name>.jpg if it was taken after `since` (a run's
    start): {url, title} of that page, or None when the bot didn't use its browser."""
    here = home(project_id, key)
    meta = _read(here / "last.json")
    if not SHOT.match(name) or not meta or float(meta.get("at") or 0) < since or not (here / "last.jpg").exists():
        return None
    (here / "shots").mkdir(parents=True, exist_ok=True)
    shutil.copyfile(here / "last.jpg", here / "shots" / f"{name}.jpg")
    # What it did, in order, and a picture after each step (shots/<name>-<n>.jpg): the replay.
    did = [{"at": x.get("at"), "text": str(x.get("text") or "")[:200]} for x in steps(project_id, key)
           if _since(str(x.get("at") or ""), since)]
    frames = []
    for n, f in enumerate(f for f in (_read(here / "trail.json") or {}).get("frames", []) if float(f.get("at") or 0) >= since):
        source = here / "trail" / str(f.get("file") or "x")
        if source.is_file():
            shutil.copyfile(source, here / "shots" / f"{name}-{n}.jpg")
            frames.append({"n": n, "step": str(f.get("step") or "")[:200], "url": str(f.get("url") or "")[:500],
                           "title": str(f.get("title") or "")[:200]})
    return {"url": str(meta.get("url") or "")[:500], "title": str(meta.get("title") or "")[:200],
            "steps": did[-30:], "frames": frames[-TRAIL:]}


def shot(project_id: str, key: str, name: str) -> bytes | None:
    path = home(project_id, key) / "shots" / f"{name}.jpg"
    if not SHOT.match(name) or not path.is_file():
        return None
    return path.read_bytes()


def page_info(project_id: str, key: str) -> dict:
    found = state(project_id, key)
    if not found:
        return {}
    try:
        pages = _targets(found["port"])
    except OSError:
        return {}
    return {"url": pages[0].get("url", ""), "title": pages[0].get("title", ""), "tabs": len(pages)} if pages else {"tabs": 0}


KEYS = {"Enter": (13, "\r"), "Tab": (9, ""), "Backspace": (8, ""), "Escape": (27, ""), "ArrowLeft": (37, ""),
        "ArrowUp": (38, ""), "ArrowRight": (39, ""), "ArrowDown": (40, ""), "PageDown": (34, ""), "PageUp": (33, "")}


async def act(project_id: str, key: str, kind: str, x: float = 0, y: float = 0, text: str = "", dy: float = 0) -> None:
    """The owner's click (x, y: 0-1 across the picture), typing, key, scroll or address, on the bot's page."""
    found = state(project_id, key)
    if not found:
        raise RuntimeError("The browser is closed.")
    touch(project_id, key)
    port = found["port"]
    if kind in ("click", "scroll"):
        metrics = await _cdp(port, [("Page.getLayoutMetrics", {})])
        view = (metrics[0].get("cssLayoutViewport") if metrics else None) or {"clientWidth": WIDTH, "clientHeight": HEIGHT}
        px, py = max(0.0, min(1.0, x)) * view["clientWidth"], max(0.0, min(1.0, y)) * view["clientHeight"]
        if kind == "click":
            base = {"x": px, "y": py, "button": "left", "clickCount": 1}
            await _cdp(port, [("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": px, "y": py}),
                              ("Input.dispatchMouseEvent", {"type": "mousePressed", **base}),
                              ("Input.dispatchMouseEvent", {"type": "mouseReleased", **base})])
        else:
            await _cdp(port, [("Input.dispatchMouseEvent", {"type": "mouseWheel", "x": px, "y": py, "deltaX": 0,
                                                            "deltaY": max(-3000.0, min(3000.0, dy))})])
    elif kind == "type":
        await _cdp(port, [("Input.insertText", {"text": text[:5000]})])
    elif kind == "key" and text in KEYS:
        code, char = KEYS[text]
        down = {"type": "keyDown", "key": text, "code": text, "windowsVirtualKeyCode": code, "nativeVirtualKeyCode": code}
        if char:
            down["text"] = char
        await _cdp(port, [("Input.dispatchKeyEvent", down),
                          ("Input.dispatchKeyEvent", {"type": "keyUp", "key": text, "code": text, "windowsVirtualKeyCode": code})])
    elif kind == "go":
        url = text.strip()
        if not re.match(r"^https?://", url):
            url = "https://" + url
        await _cdp(port, [("Page.navigate", {"url": url})])
    elif kind == "back":
        await _cdp(port, [("Runtime.evaluate", {"expression": "history.back()"})])
    else:
        raise ValueError("Unknown action")


# ---------- the bot's MCP server (runs in browser_mcp.py, started by the bot's run) ----------

READ_TOOL = "browser_read_whole_page"
READ_PART = 15000  # characters of a page's text in one answer
READ_ROUNDS = 5  # rounds of scrolling (8 screens each): enough for long lists, and an endless feed still ends

READ_SPEC = {
    "name": READ_TOOL,
    "description": (
        "Read all the text of the current page: scrolls it from top to bottom first, so lists that load as you go "
        "down (search results, prices, products, posts) are filled in, then returns the words on it. Use it for any "
        "list or long page; browser_snapshot and a full-page screenshot miss what hasn't loaded yet. A long text "
        "comes in parts: ask for part 2, 3... to get the rest."),
    "inputSchema": {"type": "object", "properties": {
        "part": {"type": "integer", "description": "Which part of the text, from 1. Default 1 (scrolls the page first)."}},
        "additionalProperties": False},
}

# Scrolls up to 8 screens, waiting for each to load; true at the bottom. The page itself, or (when the page
# doesn't scroll) its largest scrolling box.
SCROLL_ON = r"""(async top => {
  let box = document.scrollingElement || document.documentElement;
  if (box.scrollHeight <= innerHeight + 5) {
    const inner = [...document.querySelectorAll('*')].filter(el => el.scrollHeight > el.clientHeight + 5 &&
      el.clientHeight > innerHeight / 3 && /auto|scroll/.test(getComputedStyle(el).overflowY))
      .sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
    if (inner) box = inner;
  }
  const wait = ms => new Promise(r => setTimeout(r, ms));
  if (top) { box.scrollTop = 0; await wait(200); }
  for (let i = 0; i < 8; i++) {
    const was = box.scrollTop, tall = box.scrollHeight;
    box.scrollTop = was + (box === document.scrollingElement ? innerHeight : box.clientHeight) * 0.85;
    await wait(700);
    if (box.scrollTop <= was + 1 && box.scrollHeight <= tall) return true;
  }
  return false;
})"""


def read_page(port: int, part: int = 1) -> str:
    """The current page's text (scrolled to its end first, for part 1), with its address and title."""
    import asyncio

    def run(script: str):
        got = asyncio.run(_cdp(port, [("Runtime.evaluate", {
            "expression": script, "returnByValue": True, "awaitPromise": True})]))
        return ((got or [{}])[0].get("result") or {}).get("value")

    ended = True
    if part <= 1:
        for n in range(READ_ROUNDS):
            ended = bool(run(f"{SCROLL_ON}({'true' if n == 0 else 'false'})"))
            if ended:
                break
    page = run("({url: location.href, title: document.title, text: document.body ? document.body.innerText : ''})")
    if not isinstance(page, dict):
        raise ValueError("The page couldn't be read. Try browser_snapshot.")
    text = re.sub(r"\s*\n\s*", "\n", str(page.get("text") or "")).strip()
    parts = max(1, -(-len(text) // READ_PART))
    part = min(max(part, 1), parts)
    out = f"Address: {str(page.get('url') or '')[:300]}\nTitle: {page.get('title')}\n\n" \
        + (text[(part - 1) * READ_PART:part * READ_PART] or "(no text on this page)")
    if part < parts:
        out += f"\n\n(Part {part} of {parts}: call this again with part {part + 1} for the rest.)"
    if not ended:
        out += "\n\n(The page goes on below this: it keeps loading more.)"
    return out


FILL_TOOL = "browser_fill_saved_login"
FILL_OK_FOR = 600  # the owner's OK for one saved sign-in on one site lasts 10 minutes (two-page sign-ins)


def fill_spec() -> dict | None:
    """The tool that signs in with one of the owner's saved sign-ins (app/vault.py), or None if there are none."""
    from . import vault

    if vault.problem():
        return None
    saved = vault.logins()
    if not saved:
        return None
    names = "; ".join(f"\"{e['name']}\" for {e['site']}" for e in saved)
    return {
        "name": FILL_TOOL,
        "description": (
            "Sign in with one of the owner's saved sign-ins. Open the site's sign-in page first. Stackee asks "
            "the owner to approve, then types the saved username and password into the page's sign-in boxes "
            "itself: you never see them, so never ask for them or type them. Then press the page's sign-in "
            "button. If the site shows the username and password on separate pages, call this again on the "
            "second page. For a code sent to a phone or an app, use hand_to_owner. Saved sign-ins: " + names + "."),
        "inputSchema": {"type": "object", "properties": {
            "login": {"type": "string", "description": "The saved sign-in's name, exactly as listed."},
            "reason": {"type": "string", "description": "One sentence for the owner: why you need to sign in."}},
            "required": ["login", "reason"], "additionalProperties": False},
    }


# Finds the sign-in boxes like a password manager does: the visible password box, and the text or email
# box just before it (in its form). Only the page itself and frames from the same site, never other sites'
# frames. Marks them; the values are typed afterwards as keystrokes.
FIND_BOXES = r"""(() => {
  const shown = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !el.disabled && !el.readOnly; };
  const docs = [document];
  for (const f of document.querySelectorAll('iframe')) {
    try { if (f.contentWindow.location.origin === location.origin && f.contentDocument) docs.push(f.contentDocument); } catch (e) {}
  }
  docs.forEach(d => d.querySelectorAll('[data-stackee-fill]').forEach(e => e.removeAttribute('data-stackee-fill')));
  const textish = el => ['text', 'email', 'tel', ''].includes((el.getAttribute('type') || '').toLowerCase()) && shown(el);
  let pw = null, user = null;
  for (const d of docs) { pw = [...d.querySelectorAll('input[type=password]')].find(shown) || null; if (pw) break; }
  if (pw) {
    const scope = pw.form || pw.ownerDocument;
    const before = [...scope.querySelectorAll('input')].filter(el => textish(el) && (el.compareDocumentPosition(pw) & Node.DOCUMENT_POSITION_FOLLOWING));
    user = before[before.length - 1] || null;
  } else {
    const named = el => /user|login|e-?mail|account|\bid\b|username|아이디|학번/i.test(
      [el.name, el.id, el.autocomplete, el.placeholder, el.getAttribute('aria-label')].join(' '));
    for (const d of docs) { user = [...d.querySelectorAll('input')].find(el => textish(el) && named(el)) || null; if (user) break; }
  }
  if (user) user.setAttribute('data-stackee-fill', 'u');
  if (pw) pw.setAttribute('data-stackee-fill', 'p');
  return {user: !!user, password: !!pw};
})()"""


def _box(which: str, then: str) -> str:
    """Script: find the marked box ("u" or "p") and focus it with its text selected, or report its length."""
    return ("(() => { const docs = [document]; for (const f of document.querySelectorAll('iframe')) { try { "
            "if (f.contentWindow.location.origin === location.origin && f.contentDocument) docs.push(f.contentDocument); "
            "} catch (e) {} } for (const d of docs) { const el = d.querySelector('[data-stackee-fill=\"" + which + "\"]'); "
            "if (el) { " + then + " } } return -1; })()")


def fill_login(port: int, site: str, username: str, password: str) -> dict:
    """Types a saved sign-in into the bot's current page: {user, password} = which boxes got filled.
    Checks the page is on the saved site first. Nothing here is logged or returned to the bot."""
    import asyncio

    from . import vault

    pages = _targets(port)
    if not pages or not vault.site_matches(site, pages[0].get("url", "")):
        raise ValueError(f"This sign-in is only for {site}, and the page isn't on it. Open {site}'s sign-in page first.")
    found = asyncio.run(_cdp(port, [("Runtime.evaluate", {"expression": FIND_BOXES, "returnByValue": True})]))
    boxes = ((found or [{}])[0].get("result") or {}).get("value") or {}
    if not boxes.get("user") and not boxes.get("password"):
        raise ValueError("There's no sign-in box on this page. Open the sign-in page (or its form) first.")
    done = {"user": False, "password": False}
    for which, value, field in (("u", username, "user"), ("p", password, "password")):
        if not boxes.get(field):
            continue
        focus = _box(which, "el.focus(); if (el.select) el.select(); return 1;")
        check = _box(which, "const v = el.value.length; el.removeAttribute('data-stackee-fill'); return v;")
        got = asyncio.run(_cdp(port, [("Runtime.evaluate", {"expression": focus, "returnByValue": True}),
                                      ("Input.insertText", {"text": value}),
                                      ("Runtime.evaluate", {"expression": check, "returnByValue": True})]))
        done[field] = len(got) == 3 and (got[2].get("result") or {}).get("value") == len(value)
    return done


# Pressing Send in a website: the same rule as a connected service (send_gate.py), kept here because every step
# of the bot's browser passes through this process. Scripts are off for bots (BLOCKED), so a click or a key is the
# only way to press anything.
SEND = re.compile(r"\b(send|resend|tweet|publish|invite)\b|보내기|보내요|전송|발송|초대하기", re.I)
SEND_IF_WRITTEN = re.compile(r"^(post|reply|reply all|comment|submit|share|add comment|답장|답글|답글 달기|댓글|공유|등록|게시|제출|완료)$", re.I)
SEND_HINT = re.compile(r"send|submit|paper-?plane", re.I)
REF = re.compile(r"^(f\d+)?e\d+$")
SNAP_LINE = re.compile(r"""^\s*- '?([a-z]+)(?: "((?:[^"\\]|\\.)*)")?[^\n]*?\[ref=((?:f\d+)?e\d+)\]""", re.M)

# What's written in the page's message boxes now, and where the cursor is. Search boxes aren't message boxes.
WRITTEN = r"""(() => {
  const hints = el => [el.getAttribute('aria-label'), el.getAttribute('placeholder'), el.title, el.name, el.id].join(' ');
  const text = el => ((el.isContentEditable ? el.innerText : el.value) || '').trim();
  const box = el => {
    if (!el || !el.tagName || /search|find|filter|검색|찾기/i.test(hints(el)) || /combobox|searchbox/.test(el.getAttribute('role') || '') ||
        el.name === 'q' || el.type === 'search') return false;
    if (el.isContentEditable || el.tagName === 'TEXTAREA') return true;
    return el.tagName === 'INPUT' && /message|chat|reply|comment|메시지|채팅|답글|댓글/i.test(hints(el));
  };
  const roots = [document], boxes = [], all = [location.href.split('#')[0]];
  for (const root of roots) {
    for (const el of root.querySelectorAll('*')) {
      if (el.shadowRoot) roots.push(el.shadowRoot);
      if (el.tagName === 'IFRAME') { try { if (el.contentDocument) roots.push(el.contentDocument); } catch {} }
      if ((/^(TEXTAREA|INPUT|SELECT)$/.test(el.tagName) || el.hasAttribute('contenteditable')) && el.getClientRects().length) {
        if (el.type !== 'password') all.push(/checkbox|radio/.test(el.type || '') ? String(el.checked) : (el.isContentEditable ? el.innerText : el.value) || '');
        if (box(el) && text(el)) boxes.push(text(el));
      }
    }
  }
  let at = document.activeElement;
  for (let i = 0; i < 9 && at; i++) {
    let inner = at.shadowRoot && at.shadowRoot.activeElement;
    try { inner = inner || (at.tagName === 'IFRAME' && at.contentDocument && at.contentDocument.activeElement); } catch {}
    if (!inner) break;
    at = inner;
  }
  const button = at && at.closest && at.closest('button,a,[role=button],[role=menuitem],input[type=submit],input[type=button]');
  const inForm = at && at.form && [...at.form.elements].some(el => box(el) && text(el));
  return { host: location.hostname, written: boxes.join('\n'), all: all.join('\u0001'),
    in_box: !!at && (box(at) ? !!text(at) : !!inForm || at.tagName === 'IFRAME'),
    button: button ? (button.getAttribute('aria-label') || button.innerText || button.value || button.title || '').trim().slice(0, 120) : '' };
})()"""

# One element the bot is about to click: its name, and what the page calls it when it's only an icon.
ELEMENT = r"""(el) => {
  const b = el.closest('button,a,[role=button],[role=menuitem],input') || el;
  const name = (b.getAttribute('aria-label') || b.innerText || b.value || b.title || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  const marks = [b, ...b.querySelectorAll('*')].map(e => [e.id, e.getAttribute('class'), e.getAttribute('name'), e.getAttribute('data-testid'),
    e.getAttribute('data-icon')].join(' ')).join(' ').slice(0, 600);
  return 'STACKEE<' + encodeURIComponent(name) + '|' + encodeURIComponent(marks) + '>';
}"""


def sending(name: str, marks: str, written: str) -> bool:
    """Whether pressing this sends something to people. `marks`: what the page calls an icon without a name."""
    name = re.sub(r"\s+", " ", re.sub("[\u200b-\u200f\u202a-\u202e]", "", name)).strip()
    if len(name) <= 60 and SEND.search(name):
        return True
    return bool(written) and bool(SEND_IF_WRITTEN.match(name) or (not name and SEND_HINT.search(marks)))


ASK_SPEC = {
    "name": ASK_TOOL,
    "description": (
        "Hand the browser to the owner and wait for them (up to 15 minutes). Use kind \"take_over\" when a person "
        "must act in the browser: signing in, a CAPTCHA, a code sent to their phone, a payment; tell them exactly "
        "what to do. Use kind \"approve\" before any step that can't be undone (submitting, "
        "buying, deleting, changing an account): say exactly what you are about to do. Not before sending a message: "
        "write it, then click its Send button, and the owner is asked by itself, with the words you wrote. Returns what the owner "
        "answered; continue only when they say done or approved."),
    "inputSchema": {
        "type": "object",
        "properties": {
            "kind": {"type": "string", "enum": ["take_over", "approve"]},
            "message": {"type": "string", "description": "For the owner, in plain words: what to do or approve, and why."},
        },
        "required": ["kind", "message"],
    },
}


def step_text(name: str, args: dict) -> str:
    """One line for the live view and the chat: what the bot does in the browser."""
    if name == ASK_TOOL:
        return ("Asking you to approve: " if args.get("kind") == "approve" else "Waiting for you in the browser: ") \
            + str(args.get("message") or "")[:150]
    what = str(args.get("element") or args.get("target") or args.get("ref") or "")[:80]
    if name == "browser_navigate":
        return f"Opened {str(args.get('url') or '')[:150]}"
    if name == "browser_navigate_back":
        return "Went back"
    if name == "browser_click":
        return f"Clicked {what}".strip()
    if name == "browser_type":
        return f"Typed into {what}".strip()
    if name == "browser_fill_form":
        return "Filled in a form"
    if name == "browser_select_option":
        return f"Chose an option in {what}".strip()
    if name == "browser_press_key":
        return f"Pressed {str(args.get('key') or '')[:20]}"
    if name == "browser_take_screenshot":
        return "Took a screenshot"
    if name == "browser_snapshot":
        return "Read the page"
    if name == "browser_tabs":
        return "Switched tabs"
    if name == READ_TOOL:
        return "Read the whole page"
    return name.removeprefix("browser_").replace("_", " ").capitalize()


def serve(argv: list[str]) -> None:
    """Playwright's MCP server on the bot's browser, behind a filter (see the module's docstring).
    MCP over stdio is one JSON-RPC message per line, both ways."""
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("--workspace", required=True)
    parser.add_argument("--project", required=True)
    parser.add_argument("--bot", required=True)
    parser.add_argument("--sites", default="")
    opts = parser.parse_args(argv)
    project_id, key, workspace = opts.project, opts.bot, Path(opts.workspace)
    sites = clean_sites(opts.sites.split(",") if opts.sites else [])
    here = home(project_id, key)
    here.mkdir(parents=True, exist_ok=True)
    clear_ask(project_id, key)  # an earlier run that was stopped while waiting
    (workspace / out_dir(key)).mkdir(parents=True, exist_ok=True)

    out_lock = threading.Lock()
    stdout = sys.stdout.buffer

    hidden: list[str] = []  # saved sign-in values typed in this run: never shown to the bot

    def send(msg: dict) -> None:
        text = json.dumps(msg)
        for value in hidden:
            text = text.replace(json.dumps(value)[1:-1], "(saved sign-in)")
        with out_lock:
            stdout.write(text.encode("utf-8") + b"\n")
            stdout.flush()

    def reply_text(msg_id, text: str, error: bool = False) -> None:
        send({"jsonrpc": "2.0", "id": msg_id, "result": {"content": [{"type": "text", "text": text}], "isError": error}})

    command = server_command()
    child = None
    failure = None
    try:
        if not command:
            raise RuntimeError(problem() or "No browser tools")
        port = ensure(project_id, key)
        # The orange pointer the live view shows (headless Chrome draws none), in every page it opens.
        pointer = ["--init-script", str(POINTER)] if POINTER.is_file() else []
        args = [*command, "--cdp-endpoint", f"http://127.0.0.1:{port}", "--no-webmcp", *pointer,
                "--output-dir", str(workspace / out_dir(key)), "--output-max-size", str(50 * 1024 * 1024)]
        # The owner's list of sites is kept below, on the pages the bot opens (not on what those pages
        # load: sites load their scripts and images from other places).
        log = open(here / "server.log", "ab")
        child = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=log, cwd=str(workspace))
    except Exception as exc:  # noqa: BLE001 - the bot hears it plainly instead of a silent missing server
        failure = str(exc) or "The browser didn't start."

    lists: set = set()  # ids of the bot's tools/list requests, whose answers get filtered
    calls: set = set()  # ids of its browser steps: a picture of the page follows each (the last one wins)
    later: list = [None]
    internal: dict = {}
    input_lock = threading.Lock()

    def child_call(name: str, arguments: dict) -> dict:
        request_id = "stackee-" + uuid.uuid4().hex
        event, result = threading.Event(), {}
        internal[request_id] = (event, result)
        try:
            assert child and child.stdin
            with input_lock:
                child.stdin.write((json.dumps({"jsonrpc": "2.0", "id": request_id, "method": "tools/call",
                                              "params": {"name": name, "arguments": arguments}}) + "\n").encode())
                child.stdin.flush()
            if not event.wait(30):
                raise RuntimeError("The browser did not respond while switching windows.")
            if result.get("error") or result.get("result", {}).get("isError"):
                raise RuntimeError("The browser could not switch windows. Try web search for the URL.")
            return result.get("result", {})
        finally:
            internal.pop(request_id, None)

    names: dict = {}  # ref -> (role, name) from the pages the bot was shown: what each of its clicks presses

    def look() -> dict:
        import asyncio

        got = asyncio.run(_cdp(port, [("Runtime.evaluate", {"expression": WRITTEN, "returnByValue": True})]))
        found = ((got or [{}])[0].get("result") or {}).get("value")
        return found if isinstance(found, dict) else {}

    def forward(msg: dict, name: str, args: dict) -> None:
        calls.add(msg.get("id"))
        try:
            _log_step(project_id, key, step_text(name, args))
            touch(project_id, key)
        except OSError:
            pass
        assert child and child.stdin
        with input_lock:
            child.stdin.write((json.dumps(msg) + "\n").encode())
            child.stdin.flush()

    def pressing(name: str, args: dict) -> tuple[str, dict] | None:
        """(the button, the page as it stands) when this step sends something, else None."""
        page = look()
        written = str(page.get("written") or "")
        if name == "browser_press_key":
            *held, last = re.split(r"\+(?=.)", str(args.get("key") or ""))
            button = str(page.get("button") or "")
            if button and last in ("Enter", "NumpadEnter", "Return", "Space", " ", "\n", "\r"):
                return (button, page) if sending(button, "", written) else None
            if last not in ("Enter", "NumpadEnter", "Return", "\n", "\r") or "Shift" in held:
                return None
            return ("Enter", page) if page.get("in_box") or (held and written) else None
        target = str(args.get("target") or args.get("ref") or "")
        role, label = names.get(target, ("", ""))
        marks = ""
        if role in ("textbox", "searchbox", "combobox", "checkbox", "radio"):
            return None
        if not label:  # an icon, or an element it was never shown
            try:
                found = child_call("browser_evaluate", {"element": "element", "target": target, "function": ELEMENT})
                text = " ".join(str(p.get("text") or "") for p in found.get("content") or [] if isinstance(p, dict))
                match = re.search(r"STACKEE<([^|>]*)\|([^>]*)>", text)
                label, marks = (unquote(match.group(1)), unquote(match.group(2))) if match else ("", "")
            except RuntimeError:  # gone, or a page that allows no scripts
                if not REF.match(target):
                    raise ValueError("Use an element's ref from browser_snapshot, so it's clear what you click.") from None
                label = str(args.get("element") or "")
        return (label or "a button without a name", page) if sending(label, marks, written) else None

    # One step at a time around a click: `stepping` from when it's taken up until it's passed on (the next step
    # waits), `asking` while the owner reads what it would do (the next step is refused, since that can take minutes).
    stepping, asking = threading.Event(), threading.Event()

    def alone(work, *args) -> None:
        try:
            work(*args)
        finally:
            asking.clear()
            stepping.clear()

    def settled() -> bool:
        """The steps sent before this one are over, so the page is what the owner will be shown."""
        before, end = set(calls), time.time() + 30
        while before & calls:
            if time.time() > end:  # it could still change the page: no click until it's over
                return False
            time.sleep(0.03)
        return True

    def guarded(msg: dict, name: str, args: dict) -> None:
        """A click or a key: one that sends something waits for the owner first."""
        msg_id = msg.get("id")
        if not settled():
            reply_text(msg_id, "Not pressed: an earlier step is still running. Wait for it, then try again; if it never ends, say so in your reply.", error=True)
            return
        try:
            if name == "browser_type" and args.get("submit"):  # type first, then Enter, which may send it
                try:
                    child_call("browser_type", {k: v for k, v in args.items() if k != "submit"})
                except RuntimeError:
                    reply_text(msg_id, "Couldn't type there. Take a browser_snapshot and use the field's ref.", error=True)
                    return
                name, args = "browser_press_key", {"key": "Enter"}
                msg = {**msg, "params": {"name": name, "arguments": args}}
            found = pressing(name, args)
        except ValueError as exc:
            reply_text(msg_id, str(exc), error=True)
            return
        except Exception as exc:  # noqa: BLE001 - not knowing what it presses isn't a yes
            _log_step(project_id, key, "Couldn't check a step: " + str(exc)[:120])
            reply_text(msg_id, "Couldn't check what that presses, so it wasn't pressed. Take a browser_snapshot and try again.", error=True)
            return
        if found:
            button, page = found
            host, written = str(page.get("host") or "this page"), re.sub(r"\s+", " ", str(page.get("written") or ""))
            if unanswered:
                reply_text(msg_id, "NOT sent: the owner didn't answer the last time, so they're away. Say in your reply what is waiting for them.")
                return
            from . import owner_lang

            korean = owner_lang.get() == "ko"
            message = (f'{host}에서 "{button}"을(를) 눌러 보내도 될까요?' if korean else f'Press "{button}" on {host}? This sends it.')
            if written:
                message += (" 내용: " if korean else " It says: ") + written[:1500]
                if len(written) > 1500:
                    message += " ... (나머지는 화면에서 확인해 주세요)" if korean else " ... (read the rest in the browser picture)"
            asking.set()
            try:
                got = ask_owner("approve", message)
            except Exception as exc:  # noqa: BLE001
                clear_ask(project_id, key)
                _log_step(project_id, key, "The question stopped: " + str(exc)[:120])
                got = {"answer": "stopped"}
            if not got:
                unanswered.append(message)
            if not got or got.get("answer") != "approved":
                note = str((got or {}).get("note") or "").strip()
                reply_text(msg_id, "NOT sent: the owner " + ("said no." if got else "didn't answer within 15 minutes.")
                           + " Don't press it and don't try another way; say so in your reply." + (f' They added: "{note}"' if note else ""))
                return
            if {k: look().get(k) for k in ("host", "all")} != {k: page.get(k) for k in ("host", "all")}:
                reply_text(msg_id, "NOT sent: the words on the page changed while the owner was reading them. Check the page, then press it again "
                                   "so they're asked about what it says now.")
                return
        forward(msg, name, args)

    def snap_soon() -> None:
        if later[0]:
            later[0].cancel()
        later[0] = threading.Timer(0.8, snap, args=(project_id, key))
        later[0].daemon = True
        later[0].start()

    def from_child() -> None:
        assert child and child.stdout
        for line in child.stdout:
            try:
                msg = json.loads(line)
            except ValueError:
                continue
            if str(msg.get("id", "")).startswith("stackee-"):
                waiting = internal.get(msg.get("id"))
                if waiting:
                    waiting[1].update(msg)
                    waiting[0].set()
                continue
            if msg.get("id") in calls:
                calls.discard(msg["id"])
                for part in (msg.get("result") or {}).get("content") or []:
                    for role, label, ref in SNAP_LINE.findall(str(part.get("text") or "") if isinstance(part, dict) else ""):
                        names[ref] = (role, label)
                snap_soon()
            if msg.get("id") in lists and isinstance(msg.get("result"), dict):
                lists.discard(msg["id"])
                tools = [t for t in msg["result"].get("tools", []) if t.get("name") not in BLOCKED]
                filler = fill_spec()
                msg["result"]["tools"] = [*tools, READ_SPEC, ASK_SPEC, *([filler] if filler else [])]
            send(msg)

    def ask_owner(kind: str, message: str) -> dict | None:
        """Waits (up to ASK_WAIT) for the owner's answer: {answer, note}, or None."""
        asked = {"id": uuid.uuid4().hex[:12], "kind": kind, "message": message, "asked_at": _now()}
        (here / "answer.json").unlink(missing_ok=True)
        _write(here / "ask.json", asked)
        _log_step(project_id, key, ("Asked you to approve: " if kind == "approve" else "Handed you the browser: ") + message)
        got = None
        windowed = False
        last_url = [""]  # the window's page, kept as it goes: closing the window takes it with it
        deadline = time.time() + ASK_WAIT
        while time.time() < deadline:
            found = _read(here / "answer.json")
            if found and found.get("id") == asked["id"]:
                got = found
                break
            wanted = _read(here / "window.json")
            if not windowed and wanted and wanted.get("id") == asked["id"]:
                windowed = to_window(asked)
                deadline = max(deadline, time.time() + ASK_WAIT)  # a fresh 15 minutes to sign in there
            elif windowed and not _port_alive(port):
                got = {"answer": "done", "note": ""}  # the owner closed the window: their way of saying done
                break
            elif windowed:
                try:
                    pages = [t for t in _targets(port) if str(t.get("url", "")).startswith(("http://", "https://"))]
                    if pages:
                        last_url[0] = pages[0]["url"]
                except OSError:
                    pass
            touch(project_id, key)
            time.sleep(1)
        if windowed:
            from_window(last_url[0])
        clear_ask(project_id, key)
        (here / "answer.json").unlink(missing_ok=True)
        _log_step(project_id, key, "You answered: " + ("no answer" if not got else str(got.get("answer"))))
        return got

    unanswered = []  # a hand-over in this run that the owner didn't answer: they're away, so no second wait

    def to_window(asked: dict) -> bool:
        """The bot's browser, from hidden to a normal window on the owner's screen, at the same page."""
        switching.set()
        try:
            pages = _targets(port) if _port_alive(port) else []
            url = pages[0].get("url", "") if pages else ""
            if not url.startswith(("http://", "https://")):
                url = "about:blank"
            child_call("browser_close", {})  # Playwright lets go of this browser first
            close(project_id, key)
            for _ in range(50):
                if not _port_alive(port):
                    break
                time.sleep(0.1)
            _write(here / "ask.json", {**asked, "window": "open"})
            ensure(project_id, key, port=port, visible=url)
            _log_step(project_id, key, "Opened in a window on your screen, for you to sign in: " + url)
            return True
        except Exception as exc:  # noqa: BLE001 - the owner can still use the picture view
            _write(here / "ask.json", {**asked, "window": "failed"})
            _log_step(project_id, key, "Couldn't open a window on your screen: " + str(exc)[:120])
            if not _port_alive(port):
                try:
                    ensure(project_id, key, port=port)
                except Exception:  # noqa: BLE001
                    pass
            return False
        finally:
            (here / "window.json").unlink(missing_ok=True)
            switching.clear()

    def from_window(seen: str = "") -> None:
        """Back to the hidden browser, on the page the owner ended on (signed in: same profile)."""
        switching.set()
        try:
            pages = [t for t in (_targets(port) if _port_alive(port) else [])
                     if str(t.get("url", "")).startswith(("http://", "https://"))]
            url = pages[0]["url"] if pages else seen
            close(project_id, key)
            for _ in range(50):
                if not _port_alive(port):
                    break
                time.sleep(0.1)
            ensure(project_id, key, port=port)
            if url.startswith(("http://", "https://")):
                child_call("browser_navigate", {"url": url})
            _log_step(project_id, key, "Back in its own browser" + (": " + url if url else ""))
            snap_soon()
        except Exception as exc:  # noqa: BLE001 - the bot hears the browser is gone on its next step
            _log_step(project_id, key, "Couldn't reopen its own browser: " + str(exc)[:120])
        finally:
            switching.clear()

    def wait_for_owner(msg_id, args: dict) -> None:
        kind = args.get("kind") if args.get("kind") in ("take_over", "approve") else "take_over"
        message = re.sub(r"\s+", " ", str(args.get("message") or "")).strip()[:600] or "The bot needs you in the browser."
        if unanswered:
            reply_text(msg_id, "The owner didn't answer your last hand-over, so they're away: don't wait for them again. "
                               "Finish what you can without this step, and say in your reply what is waiting for them.")
            return
        try:
            got = ask_owner(kind, message)
        except Exception as exc:  # noqa: BLE001 - the bot hears it instead of waiting for a reply that never comes
            clear_ask(project_id, key)
            _log_step(project_id, key, "The hand-over stopped: " + str(exc)[:120])
            reply_text(msg_id, "The hand-over to the owner stopped because of a problem in Stackee. Don't do this step: "
                               "finish what you can, and say in your reply what is waiting for them.", error=True)
            return
        if not got:
            unanswered.append(message)
        note = str((got or {}).get("note") or "").strip()
        said = f' They added: "{note}"' if note else ""
        if not got:
            text = ("The owner didn't answer within 15 minutes. Don't do this step: finish what you can, and say in "
                    "your reply and report what is waiting for them.")
        elif got.get("answer") == "approved":
            text = "The owner approved. Go ahead with exactly that step." + said
        elif got.get("answer") == "done":
            text = "The owner says they're done and handed the browser back. Look at the page again before you go on." + said
        else:
            text = "The owner declined. Don't do it; say so in your report." + said
        reply_text(msg_id, text)

    def read_whole(msg_id, args: dict) -> None:
        try:
            part = int(args.get("part") or 1)
        except (TypeError, ValueError):
            part = 1
        try:
            _log_step(project_id, key, step_text(READ_TOOL, args))
            touch(project_id, key)
            reply_text(msg_id, read_page(port, part))
            snap_soon()
        except Exception as exc:  # noqa: BLE001 - the bot hears it and can use browser_snapshot
            reply_text(msg_id, "Couldn't read the page: " + (str(exc)[:200] or "it didn't answer") + ". Try browser_snapshot.",
                       error=True)

    approved_at: dict = {}  # (sign-in id, host) -> when the owner said yes

    def use_saved_login(msg_id, args: dict) -> None:
        from . import vault

        try:
            login = vault.find(str(args.get("login") or ""))
            if not login:
                spec = fill_spec()
                raise ValueError("No saved sign-in has that name. " + (spec["description"].rsplit("Saved sign-ins: ", 1)[-1]
                                                                      if spec else "The owner has none."))
            pages = _targets(port)
            url = pages[0].get("url", "") if pages else ""
            if not vault.site_matches(login["site"], url):
                here_host = (urlparse(url).hostname or "this page").lower()
                raise ValueError(f"\"{login['name']}\" is saved for {login['site']}, and this page is on {here_host}. "
                                 "If this is its sign-in page (some sites sign in on another address), don't sign in: "
                                 f"tell the owner the sign-in page is on {here_host}, so they can save it for that site.")
            if not allowed(url, sites):
                raise ValueError("That site isn't on the owner's list of sites for you.")
            host = (urlparse(url).hostname or "").lower()
            if time.time() - approved_at.get((login["id"], host), 0) > FILL_OK_FOR:
                reason = re.sub(r"\s+", " ", str(args.get("reason") or "")).strip()[:300]
                got = ask_owner("approve", f"Sign in on {host} with your saved sign-in \"{login['name']}\"? "
                                           f"The bot never sees it. Why: {reason or 'not given'}")
                if not got or got.get("answer") != "approved":
                    reply_text(msg_id, "The owner didn't approve using that saved sign-in. Don't sign in; say so in "
                                       "your report.", error=True)
                    return
                approved_at[(login["id"], host)] = time.time()
            username, password = vault.open_login(login["id"])
            hidden.extend(v for v in (username, password) if len(v) >= 3 and v not in hidden)
            done = fill_login(port, login["site"], username, password)
            del username, password
            filled = " and ".join(w for w, ok in (("the username", done["user"]), ("the password", done["password"])) if ok)
            if not filled:
                raise ValueError("Couldn't type into the sign-in boxes. Use hand_to_owner so the owner signs in.")
            _log_step(project_id, key, f"Filled your saved sign-in \"{login['name']}\"")
            snap_soon()
            more = "" if done["password"] else (" This page had no password box: go on (for example Next), then call "
                                                 "this tool again on the next page; the owner's OK still holds.")
            reply_text(msg_id, f"Typed {filled} of \"{login['name']}\" into the page; they're hidden from you. Look "
                               "at the page, then press its sign-in button." + more)
        except Exception as exc:  # noqa: BLE001 - the bot hears what went wrong, never a value
            reply_text(msg_id, str(exc) or "Couldn't use the saved sign-in.", error=True)

    switching = threading.Event()

    if child:
        threading.Thread(target=from_child, daemon=True).start()

    for line in sys.stdin.buffer:
        try:
            msg = json.loads(line)
        except ValueError:
            continue
        method, msg_id = msg.get("method"), msg.get("id")
        if failure:  # no browser: a minimal server that says why on every call
            if method == "initialize":
                send({"jsonrpc": "2.0", "id": msg_id, "result": {
                    "protocolVersion": (msg.get("params") or {}).get("protocolVersion") or "2025-06-18",
                    "capabilities": {"tools": {}}, "serverInfo": {"name": "stackee-browser", "version": "1"}}})
            elif method == "tools/list":
                send({"jsonrpc": "2.0", "id": msg_id, "result": {"tools": [ASK_SPEC]}})
            elif method == "tools/call":
                reply_text(msg_id, f"The browser isn't available: {failure}", error=True)
            elif msg_id is not None and method:
                send({"jsonrpc": "2.0", "id": msg_id, "result": {}})
            continue
        if method == "tools/list":
            lists.add(msg_id)
        elif method == "tools/call":
            params = msg.get("params") or {}
            name, args = str(params.get("name") or ""), params.get("arguments") or {}
            if switching.is_set():
                reply_text(msg_id, "The browser is switching windows; wait for that tool to finish.", error=True)
                continue
            while stepping.is_set() and not asking.is_set():
                time.sleep(0.03)
            if asking.is_set():
                reply_text(msg_id, "Not done: the owner may be reading what your last step would do. Wait for that step's answer first.", error=True)
                continue
            if name == FILL_TOOL:
                stepping.set()
                asking.set()
                threading.Thread(target=alone, args=(use_saved_login, msg_id, args if isinstance(args, dict) else {}),
                                 daemon=True).start()
                continue
            if name == READ_TOOL:
                threading.Thread(target=read_whole, args=(msg_id, args if isinstance(args, dict) else {}), daemon=True).start()
                continue
            if name == ASK_TOOL:
                threading.Thread(target=wait_for_owner, args=(msg_id, args if isinstance(args, dict) else {}), daemon=True).start()
                continue
            if name in BLOCKED:
                reply_text(msg_id, "This tool is turned off in Stackee.", error=True)
                continue
            if name == "browser_navigate" and not allowed(str(args.get("url") or ""), sites):
                reply_text(msg_id, "The owner only lets you use these sites: " + ", ".join(sites)
                           + ". Don't open others; say in your report if the task needs one.", error=True)
                continue
            args = args if isinstance(args, dict) else {}
            if name == "browser_type" and args.get("slowly"):  # key by key, a line break would be an Enter
                args = {k: v for k, v in args.items() if k != "slowly"}
            if name in ("browser_click", "browser_press_key") or (name == "browser_type" and args.get("submit")):
                stepping.set()
                threading.Thread(target=alone, args=(guarded, msg, name, args), daemon=True).start()
                continue
            try:
                forward({**msg, "params": {**params, "arguments": args}}, name, args)
            except OSError:
                break
            continue
        assert child and child.stdin
        try:
            with input_lock:
                child.stdin.write(line if line.endswith(b"\n") else line + b"\n")
                child.stdin.flush()
        except OSError:
            break
    if child:
        try:
            child.stdin.close()
            child.wait(timeout=5)
        except (OSError, subprocess.TimeoutExpired):
            child.kill()
