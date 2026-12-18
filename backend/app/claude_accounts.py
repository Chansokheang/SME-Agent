"""Which Claude account Stackee's AI runs use.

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
# Stackee started with CLAUDE_CODE_OAUTH_TOKEN or ANTHROPIC_API_KEY set (e.g. in Docker, from .env):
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
    try:
        installed = bool(_claude())
    except RuntimeError:
        installed = False
    info = {"installed": installed, "logged_in": False, "email": None, "plan": None}
    env = _base_env()
    if SERVER_TOKEN:
        _use(env, SERVER_TOKEN)
    try:
        out = subprocess.run([_claude(), "auth", "status"], env=env, capture_output=True, text=True,
                             encoding="utf-8", errors="replace", timeout=30)
        data = json.loads(out.stdout)
        info = {"installed": installed, "logged_in": bool(data.get("loggedIn")), "email": data.get("email"),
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
    from . import claude_signin
    from .config import settings

    # signin: Stackee can run the claude.ai sign-in itself (no terminal); hosted: a friend's online Stackee.
    return {"active_id": active.id if active else None, "computer": computer_login(),
            "accounts": [public(a) for a in accounts], "signin": claude_signin.available(), "hosted": settings.hosted}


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
    elif SERVER_TOKEN:  # this computer's login is the token or key Stackee was started with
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


LEAD = "lead"


def effective(project, key: str) -> str | None:
    """The account a bot runs on: its own, else the lead's (the team follows the lead, so switching the
    lead's account moves every bot that has none of its own), else None: the active account in Settings.
    One exception: a bot that makes images, with no account of its own, runs on the owner's ChatGPT sign-in
    when it would otherwise be on Claude with no OpenAI API key to make images with (images_on_chatgpt)."""
    accounts = bot_accounts(project)
    if accounts.get(key):
        return accounts[key]
    lead = accounts.get(LEAD) if key != LEAD else None
    return images_on_chatgpt(project, key, lead) or lead


def images_on_chatgpt(project, key: str, lead: str | None) -> str | None:
    """The ChatGPT sign-in an image-making bot should run on, so its images come from the owner's ChatGPT plan
    (Codex's own image tool): when its "Generate images" switch is on, no image account or model is picked for
    it, the lead isn't on OpenAI already, and no OpenAI API key is saved. A saved ChatGPT sign-in first, else
    this computer's Codex login. None otherwise."""
    from . import openai_accounts
    from .db import OpenAIAccount

    if not project or key == LEAD or openai_accounts.is_openai(lead):
        return None
    try:
        view = (json.loads(project.team_config or "{}") or {}).get("view") or {}
    except ValueError:
        return None
    if not ((view.get("tools") or {}).get(key) or {}).get("images"):
        return None
    if (view.get("imageAccounts") or {}).get(key) or (view.get("imageModels") or {}).get(key):
        return None
    with Session(engine) as session:
        saved = session.exec(select(OpenAIAccount).order_by(OpenAIAccount.created_at)).all()
    if any((a.kind or "api_key") == "api_key" for a in saved):
        return None  # an API key makes the images; the bot stays where it is
    for found in [*(openai_accounts.PREFIX + a.id for a in saved if a.kind == "chatgpt"), openai_accounts.COMPUTER_ID]:
        if not openai_accounts.problem(found):
            return found
    return None


def usable(account_id: str | None) -> str | None:
    """The account a run really goes on: an OpenAI account that can't run now (signed out, or no Codex on
    this computer) gives way to Claude (None: the active Claude account), so the bot still works."""
    from . import openai_accounts

    return None if openai_accounts.problem(account_id) else account_id


def account_for(project_id: str, run_stage_key: str) -> str | None:
    from .db import Project

    with Session(engine) as session:
        return effective(session.get(Project, project_id), BOT_OF_RUN.get(run_stage_key, run_stage_key))


def default_id() -> str:
    """The account a bot with none of its own, under a lead with none either, runs on: the active Claude
    account, else this computer's login."""
    with Session(engine) as session:
        active = session.exec(select(ClaudeAccount).where(ClaudeAccount.active == True)).first()  # noqa: E712
        return active.id if active else "computer"


# ---------- usage limits: which accounts stopped a run on theirs, and until when ----------

# "You've hit your weekly limit · resets Dec 8, 10pm (Asia/Seoul)", "Claude AI usage limit reached",
# Codex's "You've hit your usage limit".
_LIMIT = re.compile(r"hit your (?:[a-z-]+ )?limit|usage limit|limit reached|out of extra usage", re.I)
_RESET = re.compile(r"resets?\s+(?:at\s+)?(?:(?P<mon>[A-Z][a-z]{2})[a-z]*\.?\s+(?P<day>\d{1,2}),?\s+(?:at\s+)?)?"
                    r"(?P<hour>\d{1,2})(?::(?P<min>\d{2}))?\s*(?P<ap>[ap]m)(?:\s*\((?P<tz>[^)]+)\))?", re.I)
_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


def limit_hit(text: str | None) -> bool:
    """Whether a run's error says its account reached its usage limit."""
    return bool(text and _LIMIT.search(text))


_SIGNED_OUT = re.compile(r"not logged in|please run /login|oauth token has expired|invalid api key|authentication_error", re.I)


def signed_out(text: str | None) -> bool:
    """Whether a run's error says no AI account is signed in (or its sign-in ran out)."""
    return bool(text and _SIGNED_OUT.search(text))


SIGNED_OUT_REPLY = ("I'm not signed in to an AI yet. Sign in with your own Claude or ChatGPT account in Settings "
                    "(AI accounts), then write to me again.")


def reset_phrase(text: str | None) -> str:
    """When the limit lifts, as the error says it ("Dec 8, 10pm (Asia/Seoul)"), else ""."""
    found = _RESET.search(text or "")
    return re.sub(r"^resets?\s+(?:at\s+)?", "", found.group(0), flags=re.I) if found else ""


def reset_at(text: str | None, seen):
    """When the limit lifts, in UTC without a zone (as runs store their times), read from the error;
    `seen` is when the run stopped. None when the error doesn't say."""
    from datetime import timedelta, timezone
    from zoneinfo import ZoneInfo

    found = _RESET.search(text or "")
    if not found:
        return None
    try:
        zone = ZoneInfo(found["tz"]) if found["tz"] else timezone.utc
    except Exception:
        zone = timezone.utc
    local = (seen if seen.tzinfo else seen.replace(tzinfo=timezone.utc)).astimezone(zone)
    hour = int(found["hour"]) % 12 + (12 if found["ap"].lower() == "pm" else 0)
    try:
        if found["mon"] and found["mon"][:3].title() in _MONTHS:
            when = local.replace(month=_MONTHS.index(found["mon"][:3].title()) + 1, day=int(found["day"]),
                                 hour=hour, minute=int(found["min"] or 0), second=0, microsecond=0)
            if when < local - timedelta(days=1):  # "Jan 2" seen on Dec 30: next year's
                when = when.replace(year=when.year + 1)
        else:
            when = local.replace(hour=hour, minute=int(found["min"] or 0), second=0, microsecond=0)
            if when < local:
                when += timedelta(days=1)
    except ValueError:
        return None
    return when.astimezone(timezone.utc).replace(tzinfo=None)


def limited() -> dict[str, str]:
    """Accounts that stopped a run on their usage limit and haven't reset since, by the name runs note
    (Run.account) -> when the limit lifts ("" when the error didn't say). A later run that succeeded on
    the account clears it; with no reset time given, it counts for five hours."""
    from datetime import timedelta

    from .db import Run

    now = utcnow().replace(tzinfo=None)
    with Session(engine) as session:
        runs = session.exec(select(Run).where(Run.started_at >= utcnow() - timedelta(days=8), Run.account != None)  # noqa: E711
                            .order_by(Run.started_at)).all()
    out: dict[str, str] = {}
    for run in runs:  # oldest first: what happened last on an account decides
        if run.status == "failed" and limit_hit(run.error):
            seen = (run.finished_at or run.started_at).replace(tzinfo=None)
            until = reset_at(run.error, seen) or seen + timedelta(hours=5)
            if until > now:
                out[run.account] = reset_phrase(run.error)
            else:
                out.pop(run.account, None)
        elif run.status == "succeeded":
            out.pop(run.account, None)
    return out


def label_of(account_id: str | None) -> str:
    """The name a run on this account notes (Run.account): an account's name, or this computer's login."""
    from . import openai_accounts

    if openai_accounts.is_openai(account_id):
        return openai_accounts.for_run(account_id)[1]
    if not account_id or account_id == "computer":
        return COMPUTER
    with Session(engine) as session:  # read only: for_run would mark the account as used
        account = session.get(ClaudeAccount, account_id)
        return account.name if account else COMPUTER
