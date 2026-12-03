"""OpenAI accounts Gagesite can use, added headlessly: an API key pasted once (encrypted at rest,
never returned), or the Codex CLI's own login on this computer (`codex login --device-auth`).

Bots can be set to one of these, but runs still go through Claude Code: running a bot on OpenAI
needs the Codex CLI runner, which isn't built yet. The settings say so.
"""

import json
import re
import shutil
import subprocess
import time
import urllib.error
import urllib.request

from sqlmodel import Session, select

from .db import OpenAIAccount

KEY = re.compile(r"sk-[A-Za-z0-9_\-]{20,}")
_codex_cache: tuple[float, dict] | None = None


def public(account: OpenAIAccount) -> dict:
    return {"id": account.id, "name": account.name, "hint": account.hint,
            "created_at": account.created_at.isoformat() if account.created_at else None}


def codex_login() -> dict:
    """Whether the Codex CLI is installed here and signed in (cached for a minute)."""
    global _codex_cache
    if _codex_cache and time.time() - _codex_cache[0] < 60:
        return _codex_cache[1]
    info = {"installed": False, "logged_in": False, "detail": None}
    binary = shutil.which("codex")
    if binary:
        try:
            out = subprocess.run([binary, "login", "status"], capture_output=True, text=True,
                                 encoding="utf-8", errors="replace", timeout=20)
            text = (out.stdout + out.stderr).strip()
            info["installed"] = "Cannot find module" not in text
            info["logged_in"] = info["installed"] and out.returncode == 0 and "not logged in" not in text.lower()
            info["detail"] = text.splitlines()[0][:120] if info["logged_in"] and text else None
        except Exception:
            pass
    _codex_cache = (time.time(), info)
    return info


def overview(session: Session) -> dict:
    accounts = session.exec(select(OpenAIAccount).order_by(OpenAIAccount.created_at)).all()
    return {"computer": codex_login(), "accounts": [public(a) for a in accounts]}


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
