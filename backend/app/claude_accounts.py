"""Which Claude account Gagesite's AI runs use.

The owner adds accounts with a long-lived token from `claude setup-token` (a Claude subscription) or
an API key from the Anthropic Console (paid per use), and picks one. Every run then gets it in its
environment (CLAUDE_CODE_OAUTH_TOKEN for a token, ANTHROPIC_API_KEY for a key); with no account
picked, runs use the computer's own Claude Code login, as before. The choice is manual on purpose:
nothing switches accounts by itself (e.g. when one reaches its usage limit).

Tokens are encrypted at rest and never returned, logged or put on a command line.
"""

import json
import os
import re
import shutil
import subprocess
import tempfile
import time

from sqlmodel import Session, select

from . import secrets_store
from .db import ClaudeAccount, engine, utcnow

COMPUTER = "This computer's login"
TOKEN_ENV = "CLAUDE_CODE_OAUTH_TOKEN"
API_KEY_ENV = "ANTHROPIC_API_KEY"
# Other ways the CLI could pick up credentials: removed so the chosen account is the one used.
OTHER_AUTH_ENV = (API_KEY_ENV, "ANTHROPIC_AUTH_TOKEN")
_SECRET = re.compile(r"sk-ant-[A-Za-z0-9_\-]+")
_computer_cache: tuple[float, dict] | None = None
# Gagesite started with CLAUDE_CODE_OAUTH_TOKEN or ANTHROPIC_API_KEY set (e.g. in Docker, from .env):
# that is this computer's login. Read once at start; runs get it only through run_env, like any account.
SERVER_TOKEN = (os.environ.get(TOKEN_ENV) or os.environ.get(API_KEY_ENV) or "").strip() or None


def scrub(text: str) -> str:
    return _SECRET.sub("<hidden>", text or "")


def kind_of(secret: str) -> str:
    """"api_key" for an Anthropic Console key (sk-ant-api…), else "token" (from claude setup-token)."""
    return "api_key" if secret.startswith("sk-ant-api") else "token"


def _use(env: dict[str, str], secret: str) -> None:
    """Give a run this token or key, and nothing else that could take precedence."""
    for name in (TOKEN_ENV, *OTHER_AUTH_ENV):
        env.pop(name, None)
    env[API_KEY_ENV if kind_of(secret) == "api_key" else TOKEN_ENV] = secret


def _claude() -> str:
    from .runner import claude_binary

    return claude_binary()


def _base_env() -> dict[str, str]:
    from .runner import NESTED_SESSION_VARS

    env = {k: v for k, v in os.environ.items() if k not in NESTED_SESSION_VARS and k not in OTHER_AUTH_ENV}
    env.pop(TOKEN_ENV, None)
    return env


def computer_login() -> dict:
    """The account Claude Code is signed in with on this computer (cached for a minute)."""
    global _computer_cache
    if _computer_cache and time.time() - _computer_cache[0] < 60:
        return _computer_cache[1]
    info = {"logged_in": False, "email": None, "plan": None}
    env = _base_env()
    if SERVER_TOKEN:
        _use(env, SERVER_TOKEN)
    try:
        out = subprocess.run([_claude(), "auth", "status"], env=env, capture_output=True, text=True,
                             encoding="utf-8", errors="replace", timeout=30)
        data = json.loads(out.stdout)
        info = {"logged_in": bool(data.get("loggedIn")), "email": data.get("email"),
                "plan": data.get("subscriptionType")}
    except Exception:
        pass
    _computer_cache = (time.time(), info)
    return info


def check_token(token: str) -> str | None:
    """Make one tiny request with the token or API key. Returns None when it works, else a plain reason."""
    env = _base_env()
    _use(env, token)
    key = kind_of(token) == "api_key"
    what = "API key" if key else "token"
    folder = tempfile.mkdtemp(prefix="gagesite-token-check-")
    try:
        out = subprocess.run(
            [_claude(), "-p", "Reply with OK", "--max-turns", "1", "--model", "haiku",
             "--setting-sources", "project", "--strict-mcp-config"],
            cwd=folder, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120,
        )
    except subprocess.TimeoutExpired:
        return "Claude didn't answer in time. Check your connection and try again."
    finally:
        shutil.rmtree(folder, ignore_errors=True)
    if out.returncode == 0:
        return None
    detail = scrub((out.stdout + out.stderr).strip())
    low = detail.lower()
    if "401" in detail or "invalid" in low or "authenticate" in low:
        return ("That API key didn't work. Copy it again from console.anthropic.com (Settings, API keys) and paste the whole key."
                if key else "That token didn't work. Run `claude setup-token` again and paste the whole token.")
    if "credit balance" in low:
        return "The API key works, but its organization has no credit left. Add credit at console.anthropic.com, then try again."
    if "limit" in low:
        return f"The {what} works, but this account has reached its usage limit right now. Try adding it later."
    return f"Claude couldn't be reached with that {what}: " + detail[-200:]


def public(account: ClaudeAccount) -> dict:
    return {"id": account.id, "name": account.name, "hint": account.hint, "active": account.active,
            "kind": account.kind or "token",
            "created_at": account.created_at.isoformat() if account.created_at else None,
            "last_used_at": account.last_used_at.isoformat() if account.last_used_at else None}


def overview(session: Session) -> dict:
    accounts = session.exec(select(ClaudeAccount).order_by(ClaudeAccount.created_at)).all()
    active = next((a for a in accounts if a.active), None)
    return {"active_id": active.id if active else None, "computer": computer_login(),
            "accounts": [public(a) for a in accounts]}


def for_run(account_id: str | None = None) -> tuple[str, str, str | None]:
    """(key, label, token) for a run. `account_id` is the bot's own account ("computer" = this
    computer's login); with none, or one since removed, the active account (or the computer's login).
    `key` names the account for its one-run-at-a-time lock."""
    with Session(engine) as session:
        if account_id == "computer":
            return "computer", COMPUTER, None
        account = session.get(ClaudeAccount, account_id) if account_id else None
        if not account:
            account = session.exec(select(ClaudeAccount).where(ClaudeAccount.active == True)).first()  # noqa: E712
        if not account:
            return "computer", COMPUTER, None
        account.last_used_at = utcnow()
        session.add(account)
        session.commit()
        return account.id, account.name, secrets_store.decrypt(account.encrypted_token)


def run_env(env: dict[str, str], choice: tuple[str, str, str | None] | None = None) -> str:
    """Point a run's environment at its account (`choice` from for_run, else the active one).
    Returns the account's label."""
    _, label, token = choice or for_run()
    if token:  # nothing else may take precedence over the chosen account
        _use(env, token)
    elif SERVER_TOKEN:  # this computer's login is the token or key Gagesite was started with
        _use(env, SERVER_TOKEN)
    else:
        env.pop(TOKEN_ENV, None)  # the computer's login, exactly as Claude Code would use it
    return label


# Runs whose stage key isn't a bot's own: the bot they belong to.
BOT_OF_RUN = {"01-flowchart": "01-scope"}


def bot_accounts(project) -> dict[str, str]:
    """The project's bots and the account each runs on (bot key -> account id or "computer")."""
    try:
        data = json.loads(project.bot_accounts or "{}") if project else {}
    except ValueError:
        return {}
    return {k: v for k, v in data.items() if isinstance(k, str) and isinstance(v, str)}


def account_for(project_id: str, run_stage_key: str) -> str | None:
    from .db import Project

    with Session(engine) as session:
        return bot_accounts(session.get(Project, project_id)).get(BOT_OF_RUN.get(run_stage_key, run_stage_key))
