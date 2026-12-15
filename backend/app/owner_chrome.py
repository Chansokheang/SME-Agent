"""The owner's own Chrome, for the Chief.

A small extension the owner loads in their everyday Chrome (extension/chief-chrome in this repository)
connects here over a WebSocket, paired once with a code from Settings. The Chief's tools
(owner_chrome_mcp.py, server "your_chrome") send it steps through this relay: open a page, read it, click,
type. It is the owner's real browser, on their screen, with them there: nothing about it is disguised, and
when a site still refuses it, the Chief stops and says so.

What the extension holds to, whatever the Chief asks (see extension/chief-chrome/background.js):
- It works only in the tabs the Chief opened (a tab group named "Chief"), never the owner's other tabs.
- It never types into password, card or one-time-code fields: the owner types those.
- A click that books, pays, orders or confirms waits for the owner's Approve in a window of the extension.
- The owner can pause it from its toolbar button; nothing runs while paused.
"""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import json
import os
import secrets
import sys
import time
import uuid
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request, WebSocket, WebSocketDisconnect
from pydantic import BaseModel

from .config import settings

SERVER = "your_chrome"  # the Chief's tools are mcp__your_chrome__*
HOME = settings.data_dir / "owner-chrome"
LAUNCHER = Path(__file__).resolve().parents[1] / "owner_chrome_mcp.py"
EXTENSION = Path(__file__).resolve().parents[2] / "extension" / "chief-chrome"
PORT = int(os.environ.get("STACKEE_PORT", "8001"))
STEP_WAIT = 60  # an ordinary step: a page load and a read
ASK_WAIT = 15 * 60  # waiting for the owner (an approval, or something they do in the page)
WAITS_FOR_OWNER = {"chrome_ask_owner"}  # and any click the extension decides needs the owner's OK
STEPS = ("chrome_open", "chrome_read", "chrome_click", "chrome_type", "chrome_select", "chrome_scroll",
         "chrome_back", "chrome_ask_owner", "chrome_screenshot")

_conn: dict = {"ws": None, "since": 0.0, "version": ""}
_pending: dict[str, asyncio.Future] = {}
_steps: list[dict] = []


# ---------- pairing ----------

def _read(path: Path) -> dict | None:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def paired() -> bool:
    return bool((_read(HOME / "pairing.json") or {}).get("hash"))


def pair() -> str:
    """A new pairing code for the extension, shown to the owner once. Only its hash is kept; an earlier
    pairing stops working (its connection is dropped)."""
    token = "stk-" + secrets.token_urlsafe(24)
    HOME.mkdir(parents=True, exist_ok=True)
    (HOME / "pairing.json").write_text(json.dumps({"hash": _hash(token), "paired_at": time.time()}), encoding="utf-8")
    _drop()
    return token


def unpair() -> None:
    (HOME / "pairing.json").unlink(missing_ok=True)
    _drop()


def token_ok(token: str) -> bool:
    stored = (_read(HOME / "pairing.json") or {}).get("hash")
    return bool(stored and token) and hmac.compare_digest(_hash(token), str(stored))


def internal_key() -> str:
    """The key the Chief's tool server sends with each step, so web pages can't send steps to the owner's
    Chrome through this server (they can't read this file, and can't set the header without a CORS check)."""
    path = HOME / "internal.key"
    try:
        key = path.read_text(encoding="utf-8").strip()
        if key:
            return key
    except OSError:
        pass
    HOME.mkdir(parents=True, exist_ok=True)
    key = secrets.token_urlsafe(32)
    path.write_text(key, encoding="utf-8")
    return key


# ---------- the connection ----------

def connected() -> bool:
    return _conn["ws"] is not None


def _drop() -> None:
    ws = _conn["ws"]
    _conn.update(ws=None, since=0.0, version="")
    for fut in list(_pending.values()):
        if not fut.done():
            fut.set_exception(RuntimeError("The owner's Chrome disconnected."))
    _pending.clear()
    if ws is not None:
        try:
            asyncio.get_event_loop().create_task(ws.close())
        except RuntimeError:
            pass


def status() -> dict:
    return {"paired": paired(), "connected": connected(), "version": _conn["version"] or None,
            "since": _conn["since"] or None, "extension_folder": str(EXTENSION), "steps": _steps[-20:]}


def _log(text: str) -> None:
    _steps.append({"at": time.time(), "text": text[:300]})
    del _steps[:-100]


def mcp_entry() -> dict:
    """The Chief's tool server for the owner's Chrome."""
    internal_key()  # it reads the key from this file
    return {"command": sys.executable,
            "args": [str(LAUNCHER), "--server", f"http://127.0.0.1:{PORT}", "--key-file", str(HOME / "internal.key")]}


async def call(name: str, args: dict) -> dict:
    """One step in the owner's Chrome: its result ({content: [...]} as MCP tools return), or an error."""
    ws = _conn["ws"]
    if ws is None:
        raise RuntimeError("The owner's Chrome isn't connected: Chrome is closed, or the Stackee Chief "
                           "extension is paused or not paired.")
    step_id = uuid.uuid4().hex[:12]
    fut: asyncio.Future = asyncio.get_event_loop().create_future()
    _pending[step_id] = fut
    try:
        await ws.send_text(json.dumps({"id": step_id, "do": name, "args": args}))
        # Clicks may turn into a wait for the owner's OK (the extension decides), so they get the long wait too.
        wait = ASK_WAIT + 30 if name in WAITS_FOR_OWNER or name == "chrome_click" else STEP_WAIT
        return await asyncio.wait_for(fut, wait)
    except asyncio.TimeoutError:
        raise RuntimeError("The owner's Chrome didn't answer in time.") from None
    finally:
        _pending.pop(step_id, None)


# ---------- routes ----------

router = APIRouter()


@router.get("/api/owner-chrome")
def get_status() -> dict:
    return status()


@router.post("/api/owner-chrome/pair")
def new_pairing() -> dict:
    return {"code": pair(), **status()}


@router.delete("/api/owner-chrome/pair")
def remove_pairing() -> dict:
    unpair()
    return status()


class Step(BaseModel):
    name: str
    args: dict = {}


@router.post("/api/owner-chrome/step")
async def step(body: Step, request: Request) -> dict:
    """From the Chief's tool server only (owner_chrome_mcp.py), with the internal key."""
    if not hmac.compare_digest(request.headers.get("x-stackee-key", ""), internal_key()):
        raise HTTPException(403, "Not allowed.")
    if body.name not in STEPS:
        raise HTTPException(400, "Unknown step.")
    try:
        result = await call(body.name, body.args)
    except RuntimeError as exc:
        _log(f"{body.name}: {exc}")
        return {"error": str(exc)}
    _log(body.name + (": " + str(body.args.get("url"))[:200] if body.args.get("url") else ""))
    return result


@router.websocket("/api/owner-chrome/ws")
async def extension_socket(ws: WebSocket) -> None:
    """The extension's connection. Only from a Chrome extension, and only with the pairing code."""
    origin = ws.headers.get("origin", "")
    if not origin.startswith("chrome-extension://"):
        await ws.close(code=4403)
        return
    await ws.accept()
    try:
        hello = json.loads(await asyncio.wait_for(ws.receive_text(), 10))
    except (asyncio.TimeoutError, ValueError, WebSocketDisconnect):
        await ws.close(code=4400)
        return
    if not isinstance(hello, dict) or hello.get("type") != "hello" or not token_ok(str(hello.get("token") or "")):
        await ws.send_text(json.dumps({"type": "unpaired"}))
        await ws.close(code=4401)
        return
    if _conn["ws"] is not None and _conn["ws"] is not ws:
        _drop()  # a newer connection (Chrome restarted) replaces the old one
    _conn.update(ws=ws, since=time.time(), version=str(hello.get("version") or "")[:20])
    await ws.send_text(json.dumps({"type": "welcome"}))
    try:
        while True:
            msg = json.loads(await ws.receive_text())
            if not isinstance(msg, dict) or msg.get("type") == "ping":
                continue
            fut = _pending.get(str(msg.get("id") or ""))
            if fut is None or fut.done():
                continue
            if msg.get("ok"):
                fut.set_result(msg.get("result") if isinstance(msg.get("result"), dict) else {"content": []})
            else:
                fut.set_exception(RuntimeError(str(msg.get("error") or "The step failed in Chrome.")[:500]))
    except (WebSocketDisconnect, ValueError, RuntimeError):
        pass
    finally:
        if _conn["ws"] is ws:
            _drop()
