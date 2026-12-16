"""Settings, Use from anywhere: connect this PC to the owner's Stackee account on a hub, with no terminal.

The owner pastes the hub's address and the code from its Devices page; Stackee trades the code for this PC's
token and runs the connector (connector/) as its own child process, restarting it if it stops, and again each
time Stackee starts. The folders other devices may browse are added with this PC's own folder picker.

Both live in the connector's settings file (~/.stackee/connector.json, its format), so the connector also
works on its own from a terminal. Changes are only made on this PC itself, never through the hub.
"""

from __future__ import annotations

import json
import os
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from . import errors
from .config import REPO_ROOT, settings
from .hub_trust import LOOPBACK

router = APIRouter()

CONNECTOR = REPO_ROOT / "connector"
LOCAL_STACKEE = "http://127.0.0.1:8001"
WATCH_EVERY = 15  # seconds between checks that the connector is still running

_lock = threading.Lock()
_proc: subprocess.Popen | None = None
_watching = False
_stopping = False


# ---------- the connector's files ----------

def config_path() -> Path:
    custom = os.environ.get("STACKEE_CONNECTOR_CONFIG")
    return Path(custom) if custom else Path.home() / ".stackee" / "connector.json"


def load() -> dict:
    try:
        data = json.loads(config_path().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        data = {}
    data = data if isinstance(data, dict) else {}
    data.setdefault("hub", "")
    data.setdefault("token", "")
    data.setdefault("instance_key", "")  # this Stackee's own key for the hub: its phone chats (gateway.py)
    data.setdefault("stackee", LOCAL_STACKEE)
    data["folders"] = [f for f in data.get("folders") or [] if isinstance(f, str)]
    return data


def save(data: dict) -> None:
    target = config_path()
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(data, indent=2), encoding="utf-8")
    try:
        os.chmod(target, 0o600)
    except OSError:
        pass


def link_state() -> dict:
    try:
        data = json.loads(config_path().with_name("connector-state.json").read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def hub_address(raw: str) -> str:
    """The hub's address as the connector uses it. Raises ValueError with what's wrong."""
    hub = raw.strip().rstrip("/")
    if hub and "://" not in hub:
        hub = "https://" + hub
    parts = urlsplit(hub)
    host = parts.hostname or ""
    local = host in ("localhost", "127.0.0.1", "::1") or host.endswith(".localhost")
    if parts.scheme not in ("http", "https") or not host:
        raise ValueError("Give the hub's address, like https://stackee.example.com")
    if parts.scheme == "http" and not local:
        raise ValueError("Use the hub's https:// address: over plain http this PC's token could be read on the way.")
    if host.endswith(".localhost"):  # a hub on this PC: browsers know the name, Windows doesn't
        hub = parts._replace(netloc=f"127.0.0.1:{parts.port}" if parts.port else "127.0.0.1").geturl()
    return hub


# ---------- the connector's process ----------

def _python() -> Path | None:
    venv = CONNECTOR / ".venv" / ("Scripts/python.exe" if sys.platform == "win32" else "bin/python")
    if not venv.exists():
        uv = shutil.which("uv")
        if not uv:
            return None
        try:
            subprocess.run([uv, "sync", "--project", str(CONNECTOR)], capture_output=True, timeout=300, check=False)
        except (OSError, subprocess.TimeoutExpired):
            return None
    return venv if venv.exists() else None


def running() -> bool:
    return _proc is not None and _proc.poll() is None


def start() -> str:
    """Starts the connector if it isn't running. Returns a problem, or ""."""
    global _proc
    with _lock:
        if running():
            return ""
        python = _python()
        if python is None:
            return "The connector couldn't be set up: Stackee needs uv on this PC (it's what runs Stackee)."
        settings.data_dir.mkdir(parents=True, exist_ok=True)
        log = open(settings.data_dir / "connector.log", "ab")  # noqa: SIM115 - the child keeps writing to it
        try:
            _proc = subprocess.Popen(
                [str(python), str(CONNECTOR / "connect.py"), "run"], cwd=str(CONNECTOR), stdout=log,
                stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, env={**os.environ, "PYTHONUNBUFFERED": "1"},
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        except OSError:
            return "The connector couldn't start on this PC."
        finally:
            log.close()
    return ""


def stop() -> None:
    global _proc
    with _lock:
        proc, _proc = _proc, None
    if proc and proc.poll() is None:
        proc.terminate()
        try:
            proc.wait(5)
        except subprocess.TimeoutExpired:
            proc.kill()


def _watch() -> None:
    while not _stopping:
        try:
            if load()["token"] and not running():
                problem = start()
                if problem:
                    errors.log.warning("Use from anywhere: %s", problem)
        except Exception:  # noqa: BLE001 - the watcher keeps going
            errors.log.exception("Use from anywhere: the connector check failed")
        time.sleep(WATCH_EVERY)


def begin() -> None:
    """With Stackee's start: the connector runs whenever this PC is paired."""
    global _watching, _stopping
    _stopping = False
    if not _watching:
        _watching = True
        threading.Thread(target=_watch, name="hub-link", daemon=True).start()


def end() -> None:
    global _stopping
    _stopping = True
    stop()


# ---------- API ----------

def _here(request: Request) -> bool:
    """On this PC itself (not through the hub, which forwards with x-forwarded-host)."""
    return bool(request.client and request.client.host in LOOPBACK) and "x-forwarded-host" not in request.headers


def _require_here(request: Request) -> None:
    if not _here(request):
        raise HTTPException(403, "Change this on the PC itself, in Stackee's Settings there.")


def _out(request: Request, problem: str = "") -> dict:
    data, state = load(), link_state()
    paired = bool(data["token"])
    connected = paired and running() and bool(state.get("connected"))
    if not paired:
        status = state.get("message") if state.get("message", "").startswith("This PC was removed") else ""
    elif connected:
        status = "Connected"
    elif running():
        status = state.get("message") or "Connecting..."
    else:
        status = "Starting..."
    home = str(Path.home())
    return {"here": _here(request), "paired": paired, "hub": data["hub"], "connected": connected,
            "status": status, "problem": problem, "folders": data["folders"], "home": home}


@router.get("/api/hub-link")
def get_link(request: Request) -> dict:
    return _out(request)


class PairBody(BaseModel):
    hub: str
    code: str


@router.post("/api/hub-link/pair")
def pair(body: PairBody, request: Request) -> dict:
    _require_here(request)
    try:
        hub = hub_address(body.hub)
    except ValueError as problem:
        raise HTTPException(400, str(problem)) from None
    payload = json.dumps({"code": body.code.strip(), "name": socket.gethostname()[:80]}).encode()
    ask = urllib.request.Request(f"{hub}/hub/devices/pair", data=payload, method="POST",
                                 headers={"content-type": "application/json"})
    try:
        with urllib.request.urlopen(ask, timeout=20) as answer:
            given = json.loads(answer.read().decode("utf-8"))
            token, instance_key = given.get("token") or "", given.get("instance_key") or ""
    except urllib.error.HTTPError as e:
        try:
            detail = json.loads(e.read().decode("utf-8")).get("detail")
        except ValueError:
            detail = None
        raise HTTPException(400, detail or f"The hub said no ({e.code}).") from None
    except (urllib.error.URLError, TimeoutError, OSError, ValueError):
        raise HTTPException(400, f"Couldn't reach {hub}. Check the address and this PC's internet.") from None
    if not token:
        raise HTTPException(400, "The hub's answer had no token. Try a new code.")
    stop()  # a connector still running for an earlier pairing
    data = load()
    data.update(hub=hub, token=token, instance_key=instance_key)
    save(data)
    begin()
    return _out(request, start())


@router.post("/api/hub-link/disconnect")
def disconnect(request: Request) -> dict:
    """Stops the connector and forgets this PC's token (remove the PC on the hub's Devices page too)."""
    _require_here(request)
    stop()
    data = load()
    data["token"] = data["instance_key"] = ""
    save(data)
    return _out(request)


class FolderBody(BaseModel):
    folder: str | None = None  # remove this one; None: pick one to add with this PC's folder picker


@router.post("/api/hub-link/folders/add")
def add_folder(request: Request) -> dict:
    _require_here(request)
    from .main import pick_folder  # this PC's folder picker, the one new teams use

    chosen = pick_folder().get("folder")
    if chosen:
        data = load()
        folder = str(Path(chosen).resolve())
        if folder not in data["folders"]:
            data["folders"].append(folder)
            save(data)
    return _out(request)


@router.post("/api/hub-link/folders/remove")
def remove_folder(body: FolderBody, request: Request) -> dict:
    _require_here(request)
    data = load()
    data["folders"] = [f for f in data["folders"] if f != body.folder]
    save(data)
    return _out(request)


def for_phone() -> tuple[str, str] | None:
    """The hub's address and this Stackee's key for it, when this PC is paired with a hub (gateway.py)."""
    data = load()
    return (data["hub"], data["instance_key"]) if data["hub"] and data["instance_key"] and data["token"] else None
