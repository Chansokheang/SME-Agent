"""OpenAI accounts bots can run on, through the Codex CLI. All are added without a browser on
this computer:

- this computer's own Codex login (whatever `codex login` signed in here);
- ChatGPT subscriptions: each signs in with a device code (`codex login --device-auth`) into a
  Codex folder of its own under data/codex-homes/<id>, so several can sit side by side;
- API keys from platform.openai.com: encrypted at rest, given to a run only in its environment.

Account ids for bots: "openai:codex" (this computer's login) or "openai:<account id>".
"""

import json
import os
import re
import shutil
import subprocess
import threading
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path

from sqlmodel import Session, select

from . import secrets_store
from .config import settings
from .db import OpenAIAccount, engine, new_id, utcnow

KEY = re.compile(r"sk-[A-Za-z0-9_\-]{20,}")
PREFIX = "openai:"
COMPUTER_ID = "openai:codex"
COMPUTER = "This computer's Codex login"
# Credentials a run must not pick up from Stackee's own environment.
AUTH_ENV = ("OPENAI_API_KEY", "CODEX_API_KEY")
_ANSI = re.compile(r"\x1b\[[0-9;]*m")
_status_cache: dict[str, tuple[float, dict]] = {}


def is_openai(account_id: str | None) -> bool:
    return bool(account_id) and account_id.startswith(PREFIX)


def codex_binary() -> str:
    binary = settings.codex_bin or shutil.which("codex")
    if not binary:
        raise RuntimeError("The Codex CLI isn't installed. Install it with `npm install -g @openai/codex`.")
    return binary


def homes_dir() -> Path:
    return settings.data_dir / "codex-homes"


def home(account_id: str) -> Path:
    return homes_dir() / account_id


def _login_status(codex_home: Path | None) -> dict:
    """`codex login status` for a Codex folder (None: this computer's own)."""
    info = {"installed": False, "logged_in": False, "detail": None}
    try:
        binary = codex_binary()
    except RuntimeError:
        return info
    env = {k: v for k, v in os.environ.items() if k not in AUTH_ENV}
    if codex_home:
        env["CODEX_HOME"] = str(codex_home)
    try:
        out = subprocess.run([binary, "login", "status"], env=env, capture_output=True, text=True,
                             encoding="utf-8", errors="replace", timeout=20, stdin=subprocess.DEVNULL)
        text = _ANSI.sub("", out.stdout + out.stderr).strip()
        info["installed"] = "Cannot find module" not in text
        info["logged_in"] = info["installed"] and out.returncode == 0 and "not logged in" not in text.lower()
        lines = [line for line in text.splitlines() if line.strip() and not line.startswith("WARNING")]
        info["detail"] = lines[-1][:120] if info["logged_in"] and lines else None
    except Exception:
        pass
    return info


def _cached_status(key: str, codex_home: Path | None) -> dict:
    hit = _status_cache.get(key)
    if hit and time.time() - hit[0] < 60:
        return hit[1]
    info = _login_status(codex_home)
    _status_cache[key] = (time.time(), info)
    return info


def codex_login() -> dict:
    """Whether the Codex CLI is installed here and signed in (cached for a minute)."""
    return _cached_status("computer", None)


def public(account: OpenAIAccount) -> dict:
    kind = account.kind or "api_key"
    data = {"id": account.id, "name": account.name, "hint": account.hint, "kind": kind,
            "created_at": account.created_at.isoformat() if account.created_at else None,
            "last_used_at": account.last_used_at.isoformat() if account.last_used_at else None}
    if kind == "chatgpt":
        data["logged_in"] = _cached_status(account.id, home(account.id))["logged_in"]
    return data


def overview(session: Session) -> dict:
    accounts = session.exec(select(OpenAIAccount).order_by(OpenAIAccount.created_at)).all()
    return {"computer": codex_login(), "accounts": [public(a) for a in accounts],
            "logins": [login.public() for login in _logins.values() if login.status in ("starting", "waiting")]}


def remove(session: Session, account: OpenAIAccount) -> None:
    session.delete(account)
    session.commit()
    _status_cache.pop(account.id, None)
    shutil.rmtree(home(account.id), ignore_errors=True)


def check_key(key: str) -> str | None:
    """One request listing the models. None when the key works, else a plain reason."""
    request = urllib.request.Request("https://api.openai.com/v1/models", headers={"Authorization": f"Bearer {key}"})
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            json.load(response)
        return None
    except urllib.error.HTTPError as exc:
        if exc.code == 401:
            return "OpenAI didn't accept that key. Copy it again from platform.openai.com/api-keys."
        if exc.code == 429:
            return "The key works, but this account is out of quota or rate-limited right now."
        return f"OpenAI answered with an error ({exc.code}). Try again in a moment."
    except Exception:
        return "OpenAI couldn't be reached. Check your connection and try again."


# ---------- running on an account ----------

def for_run(account_id: str) -> tuple[str, str, None]:
    """(key, label, None) for a run on an OpenAI account; the key names its one-run-at-a-time lock.
    An account since removed falls back to this computer's Codex login."""
    if account_id != COMPUTER_ID:
        with Session(engine) as session:
            account = session.get(OpenAIAccount, account_id[len(PREFIX):])
            if account:
                return PREFIX + account.id, account.name, None
    return COMPUTER_ID, COMPUTER, None


def problem(account_id: str | None) -> str | None:
    """Why a bot set to this OpenAI account can't run on it now, in plain words; None when it can. A removed
    account means this computer's Codex login (for_run), so that one is checked instead."""
    if not is_openai(account_id):
        return None
    if account_id != COMPUTER_ID:
        with Session(engine) as session:
            account = session.get(OpenAIAccount, account_id[len(PREFIX):])
        if account and (account.kind or "api_key") == "api_key":
            return None
        if account:
            if _cached_status(account.id, home(account.id))["logged_in"]:
                return None
            return f'The ChatGPT sign-in "{account.name}" has signed out. Sign in again in Settings, under AI accounts.'
    found = codex_login()
    if not found["installed"]:
        return "No ChatGPT or OpenAI account is set up: the Codex CLI isn't installed on this computer."
    if not found["logged_in"]:
        return "No ChatGPT or OpenAI account is set up: this computer's Codex isn't signed in."
    return None


def run_env(env: dict[str, str], key: str) -> None:
    """Point a Codex run at its account: its own Codex folder, and for an API key the key itself.
    Nothing from Stackee's own environment may take its place."""
    for name in AUTH_ENV:
        env.pop(name, None)
    if key == COMPUTER_ID:
        return  # this computer's Codex login, exactly as `codex` uses it here
    with Session(engine) as session:
        account = session.get(OpenAIAccount, key[len(PREFIX):])
        if not account:
            return
        account.last_used_at = utcnow()
        session.add(account)
        session.commit()
        folder = home(account.id)
        folder.mkdir(parents=True, exist_ok=True)
        env["CODEX_HOME"] = str(folder)
        if (account.kind or "api_key") == "api_key":
            secret = secrets_store.decrypt(account.encrypted_key)
            env["CODEX_API_KEY"] = secret
            env["OPENAI_API_KEY"] = secret


# ---------- signing in a ChatGPT account with a device code ----------

@dataclass
class Login:
    id: str
    name: str
    folder: Path
    process: subprocess.Popen | None = None
    url: str | None = None
    code: str | None = None
    status: str = "starting"  # starting -> waiting -> done | failed | cancelled
    error: str | None = None
    account_id: str | None = None
    started: float = field(default_factory=time.time)

    def public(self) -> dict:
        return {"id": self.id, "name": self.name, "status": self.status, "url": self.url, "code": self.code,
                "error": self.error, "account_id": self.account_id}


_logins: dict[str, Login] = {}
_URL = re.compile(r"https://\S+")
_CODE = re.compile(r"\b[A-Z0-9]{4}-[A-Z0-9]{4,6}\b")


def start_login(name: str) -> Login:
    """Start `codex login --device-auth` in a new Codex folder. Returns once the link and code are
    shown (or it failed). The owner opens the link on any device and types the code."""
    login = Login(id=new_id(), name=name, folder=homes_dir() / f"login-{new_id()}")
    login.folder.mkdir(parents=True, exist_ok=True)
    env = {k: v for k, v in os.environ.items() if k not in AUTH_ENV}
    env["CODEX_HOME"] = str(login.folder)
    login.process = subprocess.Popen(
        [codex_binary(), "login", "--device-auth"], env=env, stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace",
    )
    _logins[login.id] = login
    threading.Thread(target=_follow, args=(login,), daemon=True).start()
    deadline = time.time() + 20
    while time.time() < deadline and login.status == "starting":
        time.sleep(0.2)
    if login.status == "starting":
        cancel_login(login.id)
        login.status, login.error = "failed", "Codex didn't show a sign-in code. Try again."
    return login


def _follow(login: Login) -> None:
    """Read the CLI's output for the link and code, then wait for the owner to finish signing in."""
    tail: list[str] = []
    for line in login.process.stdout:
        line = _ANSI.sub("", line).strip()
        if not line:
            continue
        tail = (tail + [line])[-6:]
        if not login.url and (url := _URL.search(line)):
            login.url = url.group(0)
        if not login.code and "http" not in line and (code := _CODE.search(line)):
            login.code = code.group(0)
        if login.url and login.code and login.status == "starting":
            login.status = "waiting"
    login.process.wait()
    if login.status == "cancelled":
        return
    if login.process.returncode == 0 and _login_status(login.folder)["logged_in"]:
        with Session(engine) as session:
            account = OpenAIAccount(name=login.name, encrypted_key="", hint="", kind="chatgpt")
            session.add(account)
            session.commit()
            login.account_id = account.id
        try:
            login.folder.rename(home(login.account_id))
        except OSError:
            shutil.copytree(login.folder, home(login.account_id), dirs_exist_ok=True)
            shutil.rmtree(login.folder, ignore_errors=True)
        login.status = "done"
    else:
        login.status = "failed"
        detail = " ".join(line for line in tail if "http" not in line)[-200:]
        login.error = "The sign-in didn't finish" + (f": {detail}" if detail else ". The code may have expired.")
        shutil.rmtree(login.folder, ignore_errors=True)


def login_info(login_id: str) -> dict | None:
    login = _logins.get(login_id)
    return login.public() if login else None


def cancel_login(login_id: str) -> None:
    login = _logins.get(login_id)
    if not login or login.status in ("done", "failed", "cancelled"):
        return
    login.status = "cancelled"
    if login.process and login.process.poll() is None:
        if os.name == "nt":
            subprocess.run(["taskkill", "/PID", str(login.process.pid), "/T", "/F"], capture_output=True)
        else:
            login.process.kill()
    shutil.rmtree(login.folder, ignore_errors=True)


MODEL_ID = re.compile(r"^[a-z0-9][a-z0-9.\-]{0,47}$")


def models() -> list[dict]:
    """The OpenAI models Codex offers for picking ({id, name, note}, best first), from the model list
    Codex keeps (models_cache.json in this computer's Codex folder or an account's). Only its names and
    descriptions are read, never a login. Empty when Codex hasn't fetched one yet."""
    caches = [Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex") / "models_cache.json"]
    if homes_dir().is_dir():
        caches += [folder / "models_cache.json" for folder in homes_dir().iterdir()]
    newest: tuple[str, list] = ("", [])
    for cache in caches:
        try:
            data = json.loads(cache.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if isinstance(data, dict) and isinstance(data.get("models"), list) and str(data.get("fetched_at") or "") >= newest[0]:
            newest = (str(data.get("fetched_at") or ""), data["models"])
    out = []
    for m in sorted((m for m in newest[1] if isinstance(m, dict)), key=lambda m: m.get("priority") or 99):
        slug = str(m.get("slug") or "")
        if m.get("visibility") == "list" and MODEL_ID.match(slug):
            out.append({"id": slug, "name": str(m.get("display_name") or slug)[:40],
                        "note": str(m.get("description") or "")[:120]})
    return out
