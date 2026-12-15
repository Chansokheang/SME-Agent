"""The owner's saved sign-ins, for bots to use in their browser without ever seeing them.

Each sign-in (a username and password for one site) is encrypted with the vault's own key. That key is
locked to the owner's Windows account (Windows' DPAPI), so a copy of the data folder alone can't open it,
and it is separate from the key that protects Stackee's other secrets (secrets_store).

Bots only ever see a sign-in's name and site. To use one, a bot asks its browser (bot_browser's
FILL_TOOL); the owner approves each use, and the browser filter then types the values straight into the
page. They never pass through the bot, its tools' answers or any log. One-time codes aren't stored: the
bot hands the browser to the owner for those.
"""

import base64
import json
import re
import sys
import threading
import time
import uuid
from functools import lru_cache
from urllib.parse import urlparse

from cryptography.fernet import Fernet, InvalidToken

from .config import settings

FILE = settings.data_dir / "vault.json"
KEY_FILE = settings.data_dir / "vault.key"
MAX = 50
# Mixed into the Windows lock, so another program run by the same account can't unlock this key by
# accident; it isn't a secret.
_ENTROPY = b"stackee-vault-v1"
_HOST = re.compile(r"^(?:[a-z0-9-]+\.)*[a-z0-9-]+(?::\d+)?$")
_lock = threading.Lock()


class VaultError(ValueError):
    """Shown to the owner (or the bot) as it is."""


# ---------- the key, locked to the Windows account ----------

def problem() -> str | None:
    """Why the vault can't be used here, or None."""
    if sys.platform != "win32":
        return "Saved sign-ins need Stackee running on Windows (the key is locked to your Windows sign-in)."
    return None


def _dpapi(data: bytes, protect: bool) -> bytes:
    import ctypes
    from ctypes import wintypes

    class Blob(ctypes.Structure):
        _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_char))]

    def blob(raw: bytes) -> Blob:
        buf = ctypes.create_string_buffer(raw, len(raw))
        return Blob(len(raw), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char)))

    crypt32, kernel32 = ctypes.windll.crypt32, ctypes.windll.kernel32
    source, entropy, out = blob(data), blob(_ENTROPY), Blob()
    fn = crypt32.CryptProtectData if protect else crypt32.CryptUnprotectData
    # 0x1 = CRYPTPROTECT_UI_FORBIDDEN: never show a Windows prompt.
    if not fn(ctypes.byref(source), None, ctypes.byref(entropy), None, None, 0x1, ctypes.byref(out)):
        raise VaultError("Windows couldn't unlock the vault's key. Was it made under another Windows account?")
    try:
        return ctypes.string_at(out.pbData, out.cbData)
    finally:
        kernel32.LocalFree(out.pbData)


@lru_cache
def _fernet() -> Fernet:
    if problem():
        raise VaultError(problem())
    if KEY_FILE.exists():
        key = _dpapi(base64.b64decode(KEY_FILE.read_bytes()), protect=False)
    else:
        key = Fernet.generate_key()
        KEY_FILE.parent.mkdir(parents=True, exist_ok=True)
        KEY_FILE.write_bytes(base64.b64encode(_dpapi(key, protect=True)))
    return Fernet(key)


# ---------- the saved sign-ins ----------

def clean_site(raw: str) -> str:
    """A site as the owner typed it (a link or a host) -> its host, lower case, without "www."."""
    text = (raw or "").strip().lower()
    host = (urlparse(text if "://" in text else "https://" + text).netloc or "").rsplit("@", 1)[-1]
    host = host.removeprefix("www.")
    if not host or not _HOST.match(host):
        raise VaultError("Type the site's address, like lms.example.ac.kr.")
    return host


def site_matches(site: str, url: str) -> bool:
    """The page is on the saved site or one of its subdomains (sign-in pages often are: login.x.com)."""
    try:
        parsed = urlparse(url or "")
    except ValueError:
        return False
    if parsed.scheme not in ("https", "http"):
        return False
    host = (parsed.hostname or "").lower().removeprefix("www.")
    if parsed.port and ":" in site:
        host = f"{host}:{parsed.port}"
    bare = site.split(":", 1)[0] if ":" in site and not parsed.port else site
    return bool(host) and (host == bare or host.endswith("." + bare))


def _load() -> list[dict]:
    try:
        found = json.loads(FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    return [e for e in found.get("logins", []) if isinstance(e, dict)] if isinstance(found, dict) else []


def _save(entries: list[dict]) -> None:
    FILE.parent.mkdir(parents=True, exist_ok=True)
    tmp = FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps({"logins": entries}, indent=1), encoding="utf-8")
    tmp.replace(FILE)


def _public(entry: dict) -> dict:
    return {k: entry.get(k) for k in ("id", "name", "site", "created_at", "last_used")}


def logins() -> list[dict]:
    """Every saved sign-in's name and site: never its username or password."""
    return [_public(e) for e in _load()]


def add(name: str, site: str, username: str, password: str) -> dict:
    name = re.sub(r"\s+", " ", name or "").strip()[:60]
    if not name:
        raise VaultError("Give the sign-in a name, like \"School LMS\".")
    host = clean_site(site)
    if not username or not password:
        raise VaultError("Type both the username and the password.")
    if len(username) > 300 or len(password) > 300:
        raise VaultError("That username or password is too long.")
    sealed = _fernet().encrypt(json.dumps({"u": username, "p": password}).encode()).decode()
    with _lock:
        entries = _load()
        if any(e.get("name", "").lower() == name.lower() for e in entries):
            raise VaultError(f"You already have a sign-in called \"{name}\". Remove it first, or use another name.")
        if len(entries) >= MAX:
            raise VaultError(f"The vault holds up to {MAX} sign-ins.")
        entry = {"id": uuid.uuid4().hex[:12], "name": name, "site": host, "sealed": sealed,
                 "created_at": int(time.time()), "last_used": None}
        _save([*entries, entry])
    return _public(entry)


def remove(login_id: str) -> bool:
    with _lock:
        entries = _load()
        kept = [e for e in entries if e.get("id") != login_id]
        if len(kept) == len(entries):
            return False
        _save(kept)
    return True


def find(name: str) -> dict | None:
    """A saved sign-in by its name (what bots use), without its values."""
    wanted = re.sub(r"\s+", " ", name or "").strip().lower()
    return next((_public(e) for e in _load() if e.get("name", "").lower() == wanted), None)


def open_login(login_id: str) -> tuple[str, str]:
    """The username and password, for bot_browser to type into the page. Nothing else calls this."""
    with _lock:
        entries = _load()
        entry = next((e for e in entries if e.get("id") == login_id), None)
        if not entry:
            raise VaultError("That saved sign-in was removed.")
        try:
            values = json.loads(_fernet().decrypt(entry["sealed"].encode()))
        except (InvalidToken, KeyError, ValueError) as exc:
            raise VaultError("That saved sign-in can't be opened. Remove it and save it again.") from exc
        entry["last_used"] = int(time.time())
        _save(entries)
    return str(values.get("u") or ""), str(values.get("p") or "")


# ---------- the owner's page ----------

from fastapi import APIRouter, HTTPException  # noqa: E402
from pydantic import BaseModel  # noqa: E402

router = APIRouter()


class NewLogin(BaseModel):
    name: str
    site: str
    username: str
    password: str


@router.get("/api/vault")
def list_logins() -> dict:
    return {"logins": logins(), "problem": problem()}


@router.post("/api/vault")
def add_login(body: NewLogin) -> dict:
    try:
        return add(body.name, body.site, body.username, body.password)
    except VaultError as exc:
        raise HTTPException(400, str(exc)) from exc


@router.delete("/api/vault/{login_id}")
def remove_login(login_id: str) -> dict:
    if not remove(login_id):
        raise HTTPException(404, "That sign-in isn't saved.")
    return {"ok": True}
