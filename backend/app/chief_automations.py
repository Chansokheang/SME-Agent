"""The Chief setting up an automation for the owner: "every month, when Anthropic's receipt emails come,
save the PDFs to my Google Drive".

The Chief doesn't know in advance which services the owner uses for a job, so it reads what is connected
(services_text: every connector, whether it's ready, and its tools) and plans the job from that. It picks
one of the owner's own bots (or makes one for the job), lists the services the job needs, writes the
instruction the bot follows each time, and the schedule. Nothing is set up until the owner presses OK on
the card (apply): then the bot gets those services and the automation is made (automations.py runs it).

"Whenever X arrives" is a "when" automation (triggers.py) where Stackee can watch for it: a Gmail email
(checked each minute), a Calendar event, a message to the owner's Telegram bot. Anything else is a check on a
schedule. Either way the instruction keeps a list of the items it handled in the bot's own folder, so a run
never does the same item twice.
"""

import json
import re
import threading
import time
import uuid
from datetime import datetime

from sqlmodel import Session, select

from . import automations, connectors, service_signin, triggers
from .config import settings
from .db import Automation, Connector, Project, engine

TOOLS_FILE = settings.data_dir / "connector-tools.json"
STALE = 24 * 3600  # seconds before a service's tool list is looked at again
DRIVE_BRIDGE = "upload_file (Stackee's Drive bridge: uploads a file from the bot's own folder)"
GMAIL_BRIDGE = ("save_attachments (Stackee's Gmail bridge: saves a message's attachments, like PDF receipts, "
                "into the bot's own folder)")
BRIDGES = {"drivemcp.googleapis.com": DRIVE_BRIDGE, "gmailmcp.googleapis.com": GMAIL_BRIDGE}
RETRY = 3600  # seconds before a service whose tools couldn't be listed is tried again
_looking: set[str] = set()
_tried: dict[str, float] = {}
_saving = threading.Lock()


# ---------- what is connected ----------

# What a connector's keys are, in the owner's words (the Connections page asks for them by these names).
KEY_WORDS = {"EMAIL_ADDRESS": "its email address", "EMAIL_PASSWORD": "its app password",
             "TELEGRAM_BOT_TOKEN": "its bot token", "KAKAO_ACCESS_TOKEN": "a Kakao sign-in"}


def _key_words(keys: list[str]) -> str:
    words = list(dict.fromkeys(KEY_WORDS.get(k, "a key") for k in keys))
    return words[0] if len(words) == 1 else ", ".join(words[:-1]) + " and " + words[-1]


def readiness(c: Connector) -> str:
    """"ready", or what the owner still has to do for it, in plain words."""
    from . import kakao_app

    lacking = [k for k in connectors.keys_of(c) if not connectors.values_of(c).get(k)]
    if lacking:
        return f"needs {_key_words(lacking)} on the Connections page"
    if service_signin.needs_token(c):
        return "needs a token on the Connections page"
    # Remote services that sign in, and Stackee's own KakaoTalk service (a local one that signs in with Kakao).
    signs_in = c.transport != "stdio" or kakao_app.is_kakao(c)
    if signs_in and service_signin.can_sign_in(c) and not service_signin.status(c)["signed_in"]:
        return "not signed in yet (Connections page)"
    return "ready"


def _first_word(command: str) -> str:
    return (command or "").strip().split(" ", 1)[0]


def remember_tools(connector_id: str, names: list[str]) -> None:
    """Kept across restarts, so the Chief knows a service's tools without connecting to it each time."""
    with _saving:
        try:
            data = json.loads(TOOLS_FILE.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            data = {}
        data = data if isinstance(data, dict) else {}
        data[connector_id] = {"tools": names[:80], "at": int(time.time())}
        TOOLS_FILE.parent.mkdir(parents=True, exist_ok=True)
        part = TOOLS_FILE.with_suffix(".part")
        part.write_text(json.dumps(data), encoding="utf-8")
        part.replace(TOOLS_FILE)


def _look_later(connector_id: str) -> None:
    """Lists a remote service's tools in the background (the Chief's answer doesn't wait for it)."""
    if connector_id in _looking or time.time() - _tried.get(connector_id, 0) < RETRY:
        return
    _looking.add(connector_id)
    _tried[connector_id] = time.time()

    def go() -> None:
        from . import connector_tools

        try:
            connector_tools.look(connector_id, fresh=True)
        finally:
            _looking.discard(connector_id)

    threading.Thread(target=go, daemon=True).start()


def known_tools(c: Connector, ready: bool) -> list[str] | None:
    first = _first_word(c.command)
    if c.transport == "stdio" and first == "stackee-email":
        from . import email_mcp
        return [t["name"] for t in email_mcp.TOOLS]
    if c.transport == "stdio" and first == "stackee-telegram":
        from . import telegram_mcp
        return [t["name"] for t in telegram_mcp.TOOLS]
    if c.transport == "stdio" and first == "stackee-kakao":
        from . import kakao_mcp
        return [t["name"] for t in kakao_mcp.TOOLS]
    try:
        saved = json.loads(TOOLS_FILE.read_text(encoding="utf-8")).get(c.id) or {}
    except (OSError, ValueError, AttributeError):
        saved = {}
    names = saved.get("tools") if isinstance(saved.get("tools"), list) else None
    if ready and c.transport != "stdio" and (names is None or time.time() - saved.get("at", 0) > STALE):
        _look_later(c.id)  # a local command may download its package: only when the owner asks
    bridge = next((b for host, b in BRIDGES.items() if host in (c.url or "")), None)
    if bridge:  # Stackee's own step, there even before Google's tools are listed
        names = [*(names if names is not None else ["Google's own tools (not listed yet)"]), bridge]
    return names


def services_text(session: Session) -> str:
    lines = []
    for c in session.exec(select(Connector).order_by(Connector.name)).all():
        state = readiness(c)
        tools = known_tools(c, state == "ready")
        what = f"Tools: {', '.join(tools[:40])}." if tools else "Tools: not listed yet."
        lines.append(f"- {c.id}: {c.name} ({state}). {what}")
    return "\n".join(lines) or "(none connected yet)"


# ---------- the card ----------

DAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")


def local_zone() -> str:
    """The owner's time zone, as this computer has it (an IANA name automations can use)."""
    offset = datetime.now().astimezone().utcoffset()
    hours = int(offset.total_seconds() // 3600) if offset is not None else 0
    if offset is not None and offset.total_seconds() % 3600:
        return "UTC"
    return {9: "Asia/Seoul", 0: "UTC"}.get(hours, f"Etc/GMT{'-' if hours > 0 else '+'}{abs(hours)}")


def schedule_of(action: dict) -> dict | None:
    """The schedule an action asks for, checked as the Automations page checks it; None when unclear."""
    repeat = str(action.get("repeat") or "").strip()
    at_time = str(action.get("at_time") or "09:00").strip()
    if len(at_time) == 4 and at_time[1] == ":":
        at_time = "0" + at_time
    out = {"repeat": repeat, "at_time": at_time, "days": [], "every_hours": 1, "month_day": 1, "on_date": "",
           "tz": str(action.get("tz") or "") or local_zone()}
    if repeat not in automations.REPEATS or not automations.TIME.match(at_time):
        return None
    try:
        if repeat == "hours":
            out["every_hours"] = int(action.get("every_hours") or 0)
            if out["every_hours"] not in automations.EVERY_HOURS:
                return None
        elif repeat == "weekly":
            out["days"] = sorted({int(d) for d in action.get("days") or [] if 0 <= int(d) <= 6})
            if not out["days"]:
                return None
        elif repeat == "monthly":
            out["month_day"] = int(action.get("month_day") or 0)
            if not 1 <= out["month_day"] <= 28:
                return None
        elif repeat == "once":
            out["on_date"] = str(action.get("on_date") or "")
            if not automations.DATE.match(out["on_date"]):
                return None
            today = datetime.now(automations._zone(out["tz"])).date().isoformat()
            if out["on_date"] < today:
                return None
    except (TypeError, ValueError):
        return None
    out["tz"] = str(automations._zone(out["tz"]))
    return out


def when_text(s: dict, trigger: dict | None = None, names: dict | None = None) -> str:
    if s["repeat"] == "when":
        return triggers.describe(trigger or {}, names)
    at = s["at_time"]
    return {
        "hours": f"every {s['every_hours']} hour{'s' if s['every_hours'] > 1 else ''}",
        "daily": f"every day at {at}",
        "weekdays": f"every weekday at {at}",
        "weekly": "every " + ", ".join(DAYS[d] for d in s["days"]) + f" at {at}",
        "monthly": f"on day {s['month_day']} of every month at {at}",
        "once": f"once, on {s['on_date']} at {at}",
    }[s["repeat"]] + f" ({s['tz']})"


def card(session: Session, action: dict, askable: list[dict]) -> dict | None:
    """The automation the Chief offers; None when the bot, the job or the schedule is unclear."""
    from . import project_keys

    name = re.sub(r"\s+", " ", str(action.get("name") or "")).strip()[:80]
    instruction = str(action.get("instruction") or "").strip()[:4000]
    schedule = schedule_of(action)
    if not name or not instruction or not schedule:
        return None
    trigger = None
    if schedule["repeat"] == "when":
        try:
            trigger = triggers.clean(session, action.get("trigger"))
        except ValueError:
            return None
    if project_keys.looks_secret(instruction) or project_keys.looks_secret(name):
        return None
    wanted = [str(i) for i in action.get("services") or [] if isinstance(i, str)][:8]
    # The accounts it watches are services its bot uses too (to open the email or the event).
    wanted = list(dict.fromkeys([*wanted, *((trigger or {}).get("connectors") or [])]))[:12]
    services = []
    for i in wanted:
        c = session.get(Connector, i)
        services.append({"id": c.id, "name": c.name, "state": readiness(c)} if c else
                        {"id": i, "name": "A service", "state": "isn't connected (Connections page)"})
    when = when_text(schedule, trigger, triggers.account_names(session))
    out = {"type": "automation", "status": "waiting", "name": name, "instruction": instruction,
           "schedule": schedule, "when": when, "services": services, "trigger": trigger,
           "label": f'Set up "{name}" ({when})', "web": action.get("web") is True}
    if str(action.get("bot") or "") == "new":
        new = action.get("new_bot") if isinstance(action.get("new_bot"), dict) else {}
        bot_name = re.sub(r"\s+", " ", str(new.get("name") or name)).strip()[:60]
        out.update(bot="new", bot_name=bot_name, does=str(new.get("does") or "").strip()[:300] or name,
                   color="#0f766e", character="", project=None, web=out["web"] or new.get("web") is True)
        return out
    bot = next((b for b in askable if b["id"] == str(action.get("bot") or "")), None)
    if not bot:
        return None
    out.update(bot=bot["id"], bot_name=bot["name"], does=bot["does"], color=bot["color"],
               character=bot["character"], project=bot["project"])
    return out


# ---------- the owner pressed OK ----------

class NotReady(ValueError):
    pass


def _bot_project(session: Session, c: dict, project: str | None) -> Project:
    """The bot's own workspace: the one it has, the one the page just opened, or a new one."""
    from . import bot_catalog, main

    if c["bot"] == "new":
        made = main._solo_project(main.SoloBot(
            bot_id="auto-" + uuid.uuid4().hex[:10], name=c["bot_name"], does=c["does"][:300], color=c["color"],
            icon="clock", notes=("You run on a schedule for the owner. Each time, do exactly what the message asks, "
                                 "only for new items, and keep the list of what you handled in your own folder."),
            tools={"files": True}), session)
        return session.get(Project, made["project_id"])
    home = session.get(Project, project or c.get("project") or "")
    if home and home.solo_bot == c["bot"]:
        return home
    saved = next((b for b in bot_catalog.library() if b["id"] == c["bot"]), None)
    if not saved:
        raise NotReady(f"{c['bot_name']} isn't in your Bots any more.")
    made = main._solo_project(main.SoloBot(bot_id=saved["id"], name=saved["name"], does=saved.get("does") or ""), session)
    return session.get(Project, made["project_id"])


def _attach(session: Session, project: Project, key: str, ids: list[str], web: bool) -> None:
    data = json.loads(project.team_config or "{}")
    view = data.setdefault("view", {})
    if web:  # the job reads websites: shown on the card the owner said yes to
        tools = view.setdefault("tools", {})
        tools[key] = {**(tools.get(key) if isinstance(tools.get(key), dict) else {}), "web": True}
    attached = view.setdefault("connectors", {})
    now = [i for i in attached.get(key) or [] if isinstance(i, str)]
    attached[key] = [*now, *[i for i in ids if i not in now]]
    project.team_config = json.dumps(data)
    session.add(project)
    session.commit()


def _passed(fields: dict) -> bool:
    """A one-time job whose date and time are already past."""
    probe = Automation(project_id="probe", bot="probe", name="", instruction="", repeat="once",
                       at_time=fields["at_time"], on_date=fields["on_date"], tz=str(automations._zone(fields["tz"])))
    return automations.next_time(probe, automations.utcnow()) is None


async def apply(c: dict, project: str | None, run_now: bool) -> str:
    """Sets it up: the bot (made when new), its services, the automation. Returns what the card says."""
    from . import main

    with Session(engine) as session:
        problems = []
        for s in c.get("services") or []:
            row = session.get(Connector, s["id"])
            if not row:
                problems.append(f"{s['name']} isn't connected")
            elif readiness(row) != "ready":
                problems.append(f"{row.name} {readiness(row)}")
        if problems:
            raise NotReady("Not set up yet: " + "; ".join(problems) + ". Then press it again.")
        if len(session.exec(select(Automation.id)).all()) >= automations.MAX_AUTOMATIONS:
            raise NotReady(f"You have {automations.MAX_AUTOMATIONS} routines already: remove one first.")
        s = c["schedule"]
        fields = dict(bot=main.SOLO_KEY, name=c["name"], instruction=c["instruction"], repeat=s["repeat"],
                      at_time=s["at_time"], days=s["days"], every_hours=s["every_hours"], month_day=s["month_day"],
                      on_date=s["on_date"], tz=s["tz"], trigger=c.get("trigger"))
        try:
            automations.AutomationBody(project_id="check", **fields)
        except ValueError as exc:
            raise NotReady(f"The routine isn't valid: {exc}") from exc
        if s["repeat"] == "once" and _passed(fields):
            if not run_now:
                raise NotReady("Its time has passed. Say \"do it now\" (or press Set up and test it now) to run it "
                               "right away, or tell the Chief a new time.")
            fields["enabled"] = False  # a one-time job whose time has passed, run now: it runs this once, no schedule
        home = _bot_project(session, c, project)
        if c["bot"] == "new":  # made now: pressing again uses this one, never another
            c.update(bot=home.solo_bot, project=home.id)
        _attach(session, home, main.SOLO_KEY, [s["id"] for s in c.get("services") or []], bool(c.get("web")))
        body = automations.AutomationBody(project_id=home.id, **fields)
        automations._check(session, body)
        row = Automation(project_id=home.id, bot=main.SOLO_KEY, name="", instruction="")
        automations._apply(row, body)
        session.add(row)
        session.commit()
        made = {"id": row.id, "next_at": automations._aware(row.next_at).isoformat() if row.enabled and row.next_at else None}
        home_id = home.id
    c.update(project=home_id, automation=made["id"])
    said = f'Set up: {c["bot_name"]} does "{c["name"]}" {c["when"]}.'
    if run_now:
        from fastapi import HTTPException

        try:
            with Session(engine) as session:
                ran = await automations.run_automation(made["id"], session)
        except HTTPException as exc:
            return said + f" Its first run couldn't start: {exc.detail}"
        if ran.get("status") == "skipped":
            return said + f" Its test run didn't start: {ran.get('note')}. Press Run now on the Routines page when it's free."
        return said + " Its first run has started: its answer shows in its chat."
    nxt = made.get("next_at")
    if nxt:
        moment = datetime.fromisoformat(nxt).astimezone(automations._zone(s["tz"]))
        said += f" First run: {moment.strftime('%b %d, %H:%M')}."
    return said + " You can run it now, change or pause it on the Routines page."
