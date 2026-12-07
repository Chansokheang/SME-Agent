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
    os.replace(tmp, path)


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
    return {"command": sys.executable, "args": args}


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
        _write(path, data)


def ensure(project_id: str, key: str) -> int:
    """The DevTools port of the bot's browser, starting it if it isn't open."""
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
    args = [exe, "--headless=new", "--remote-debugging-port=0", "--remote-debugging-address=127.0.0.1",
            f"--user-data-dir={profile}", f"--window-size={WIDTH},{HEIGHT}", "--no-first-run",
            "--no-default-browser-check", "--disable-features=Translate", "--hide-scrollbars", "about:blank"]
    if sys.platform.startswith("linux"):
        args.insert(1, "--no-sandbox")  # the container has no user namespaces for Chrome's sandbox
    # Its own process group, without the run's pipes: it outlives the run, and the run isn't held open.
    flags = {"creationflags": subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP} if os.name == "nt" \
        else {"start_new_session": True}
    proc = subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                            close_fds=True, **flags)
    for _ in range(150):
        try:
            text = port_file.read_text(encoding="utf-8").split()
            if text and _port_alive(int(text[0])):
                port = int(text[0])
                _write(here / "state.json", {"pid": proc.pid, "port": port, "started_at": time.time(), "used_at": time.time()})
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

ASK_SPEC = {
    "name": ASK_TOOL,
    "description": (
        "Hand the browser to the owner and wait for them (up to 15 minutes). Use kind \"take_over\" when a person "
        "must act in the browser: signing in, a CAPTCHA, a code sent to their phone, a payment; tell them exactly "
        "what to do. Use kind \"approve\" before any step that can't be undone (submitting, sending, posting, "
        "buying, deleting, changing an account): say exactly what you are about to do. Returns what the owner "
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

    def send(msg: dict) -> None:
        with out_lock:
            stdout.write(json.dumps(msg).encode("utf-8") + b"\n")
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
            if msg.get("id") in calls:
                calls.discard(msg["id"])
                snap_soon()
            if msg.get("id") in lists and isinstance(msg.get("result"), dict):
                lists.discard(msg["id"])
                tools = [t for t in msg["result"].get("tools", []) if t.get("name") not in BLOCKED]
                msg["result"]["tools"] = [*tools, ASK_SPEC]
            send(msg)

    def wait_for_owner(msg_id, args: dict) -> None:
        kind = args.get("kind") if args.get("kind") in ("take_over", "approve") else "take_over"
        message = re.sub(r"\s+", " ", str(args.get("message") or "")).strip()[:600] or "The bot needs you in the browser."
        asked = {"id": uuid.uuid4().hex[:12], "kind": kind, "message": message, "asked_at": _now()}
        (here / "answer.json").unlink(missing_ok=True)
        _write(here / "ask.json", asked)
        _log_step(project_id, key, ("Asked you to approve: " if kind == "approve" else "Handed you the browser: ") + message)
        got = None
        deadline = time.time() + ASK_WAIT
        while time.time() < deadline:
            found = _read(here / "answer.json")
            if found and found.get("id") == asked["id"]:
                got = found
                break
            touch(project_id, key)
            time.sleep(1)
        clear_ask(project_id, key)
        (here / "answer.json").unlink(missing_ok=True)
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
        _log_step(project_id, key, "You answered: " + ("no answer" if not got else str(got.get("answer"))))
        reply_text(msg_id, text)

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
            calls.add(msg_id)
            try:
                _log_step(project_id, key, step_text(name, args if isinstance(args, dict) else {}))
                touch(project_id, key)
            except OSError:
                pass
        assert child and child.stdin
        try:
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
