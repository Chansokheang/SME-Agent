"""Automations: bots on a schedule, or started when something happens (repeat "when": triggers.py).

An automation says: at these times, give this bot this instruction. When one comes due, Stackee
writes the instruction in the project's lead chat with the bot @mentioned, exactly as the owner
would, so the bot works as it does for any request (its connectors, skills, browser and approvals),
and its reply lands in that chat for the owner to read.

- A bot still busy with earlier work is skipped that time rather than handed a pile of the same
  task; the next time comes as planned. A one-time routine tries again every few minutes instead (until
  GRACE has passed), so a busy bot doesn't lose it.
- Each run's outcome (working, done, waiting for the owner, failed) is read from the task the lead made
  for it, so the Routines page shows how a run ended, not only that it started.
- A time missed while Stackee was off (more than GRACE late) is skipped, not run late.
- Times are kept in the owner's time zone ("every weekday at 09:00" stays 09:00 across a summer
  time change) and stored as the next UTC moment.
"""

import asyncio
import json
import re
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlmodel import Session, select

from . import errors, project_keys, triggers
from .db import Automation, LeadTask, Project, engine, get_session, utcnow

router = APIRouter()

REPEATS = ("hours", "daily", "weekdays", "weekly", "monthly", "once", "when")
EVERY_HOURS = (1, 2, 3, 4, 6, 8, 12)
MAX_AUTOMATIONS = 100
MAX_HISTORY = 12
TICK = 20  # seconds between looks at what's due
GRACE = timedelta(hours=1)  # later than this (Stackee was off): skipped, not run late
RETRY = timedelta(minutes=5)  # a one-time routine whose bot was busy: tried again after this
TIME = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
OPEN = ("todo", "doing", "waiting")


# ---------- times ----------

def _zone(name: str) -> ZoneInfo:
    try:
        return ZoneInfo(name or "UTC")
    except (ZoneInfoNotFoundError, ValueError):
        return ZoneInfo("UTC")


def _utc(moment: datetime) -> datetime:
    """In UTC, with its zone (the database's datetime columns take only zone-aware values)."""
    return _aware(moment).astimezone(timezone.utc)


def _aware(moment: datetime | None) -> datetime | None:
    if moment is None:
        return None
    return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)


def _days(a: Automation) -> list[int]:
    try:
        return sorted({int(d) for d in json.loads(a.days or "[]") if 0 <= int(d) <= 6})
    except (ValueError, TypeError):
        return []


def next_time(a: Automation, after: datetime) -> datetime | None:
    """The first time this automation runs after `after` (UTC), or None (a one-off that has passed, or one
    started by what happens, not a clock)."""
    if a.repeat == "when":
        return None
    zone = _zone(a.tz)
    local = _aware(after).astimezone(zone)
    hour, minute = (int(x) for x in a.at_time.split(":"))
    at = time(hour, minute)

    if a.repeat == "hours":
        step = timedelta(hours=a.every_hours if a.every_hours in EVERY_HOURS else 1)
        # Lined up on at_time each day: 09:00 every 6 hours is 03:00, 09:00, 15:00, 21:00.
        first = (hour * 60 + minute) % int(step.total_seconds() // 60)
        moment = datetime.combine(local.date(), time(0), tzinfo=zone) + timedelta(minutes=first)
        while moment <= local:
            moment += step
        return moment.astimezone(timezone.utc)

    if a.repeat == "once":
        try:
            moment = datetime.combine(date.fromisoformat(a.on_date), at, tzinfo=zone)
        except ValueError:
            return None
        return moment.astimezone(timezone.utc) if moment > local else None

    days = _days(a)
    for offset in range(0, 400):
        day = local.date() + timedelta(days=offset)
        moment = datetime.combine(day, at, tzinfo=zone)
        if moment <= local:
            continue
        if a.repeat == "weekdays" and day.weekday() > 4:
            continue
        if a.repeat == "weekly" and day.weekday() not in (days or [0]):
            continue
        if a.repeat == "monthly" and day.day != max(1, min(a.month_day, 28)):
            continue
        return moment.astimezone(timezone.utc)
    return None


# ---------- running one ----------

def _team(project: Project) -> list[dict]:
    from . import lead
    return [b for b in lead.config(project)["bots"] if b.get("connected")]


def _note(a: Automation, status: str, note: str) -> None:
    try:
        past = json.loads(a.history or "[]")
    except ValueError:
        past = []
    entry = {"at": utcnow().isoformat(), "status": status, "note": note}
    if status == "sent":  # who it asked, with which words: how its outcome finds its own task later (_outcomes)
        entry.update(asked=_words(a.instruction), project_id=a.project_id, bot=a.bot)
    past.insert(0, entry)
    a.history = json.dumps(past[:MAX_HISTORY])


def _words(text: str) -> str:
    return " ".join((text or "").split())[:40]


def _run(session: Session, a: Automation, happened: str = "") -> tuple[str, str]:
    """Hand the instruction to the bot now (with what started it, for a "when" routine). Returns (status,
    note): sent, skipped or failed."""
    from . import lead
    project = session.get(Project, a.project_id)
    if not project:
        return "failed", "The team was removed"
    bot = next((b for b in _team(project) if b["key"] == a.bot), None)
    if not bot:
        return "failed", "This bot isn't on the team, or isn't wired to the lead"
    open_task = session.exec(select(LeadTask).where(LeadTask.project_id == a.project_id, LeadTask.bot == a.bot,
                                                    LeadTask.status.in_(OPEN))).first()
    if open_task:
        if open_task.status == "waiting":
            return "skipped", f"{bot.get('name') or a.bot} was waiting for your answer on earlier work"
        return "skipped", f"{bot.get('name') or a.bot} was still on earlier work"
    name = bot.get("name") or a.bot
    lead.say(a.project_id, f"Routine \"{a.name}\": asking {name}.", kind="note")
    lead.start(a.project_id, f"@{name} {a.instruction}{happened}")
    return "sent", f"Asked {name}"


def _retrying_since(a: Automation) -> datetime | None:
    """A one-time routine trying again after a busy bot: the time it was planned for. Kept in trigger_state,
    which a clock routine doesn't otherwise use (saving the routine clears it)."""
    if a.repeat != "once":
        return None
    try:
        found = json.loads(a.trigger_state or "{}").get("retry_from")
        return _aware(datetime.fromisoformat(found)) if found else None
    except (ValueError, TypeError, AttributeError):
        return None


def _settle(session: Session, a: Automation, status: str, note: str, now: datetime) -> None:
    if a.repeat == "once" and status == "skipped":
        planned = _retrying_since(a) or _aware(a.next_at)
        if planned and now + RETRY - planned <= GRACE:
            # A one-time job must not be lost to a busy bot: it tries again in a few minutes (noted once).
            if not _retrying_since(a):
                _note(a, status, note + f"; trying again every {int(RETRY.total_seconds() // 60)} minutes")
                a.trigger_state = json.dumps({"retry_from": planned.isoformat()})
            a.next_at = _utc(now + RETRY)
            a.updated_at = utcnow()
            session.add(a)
            session.commit()
            return
    if a.repeat == "once":
        if status == "skipped" and _retrying_since(a):
            note += " for an hour, so it didn't run"
        a.trigger_state = "{}"
    _note(a, status, note)
    upcoming = next_time(a, now)
    a.next_at = _utc(upcoming) if upcoming else None
    if a.repeat == "once" and status in ("sent", "missed"):
        a.enabled = False
    if upcoming is None:
        a.enabled = False
    a.updated_at = utcnow()
    session.add(a)
    session.commit()


def _tick() -> None:
    now = utcnow()
    with Session(engine) as session:
        due = session.exec(select(Automation).where(Automation.enabled == True,  # noqa: E712
                                                    Automation.next_at != None,  # noqa: E711
                                                    Automation.next_at <= _utc(now))).all()
        for a in due:
            if not session.get(Project, a.project_id):
                session.delete(a)  # its project is gone
                session.commit()
                continue
            # A one-time routine trying again after a busy bot counts from the time it was planned for.
            late = now - (_retrying_since(a) or _aware(a.next_at))
            if late > GRACE:
                planned = (_retrying_since(a) or _aware(a.next_at)).astimezone(_zone(a.tz)).strftime("%b %d, %H:%M")
                _settle(session, a, "missed", f"Stackee was off at {planned}", now)
                continue
            try:
                status, note = _run(session, a)
            except Exception as exc:  # one bad automation must not stop the others
                errors.log.exception("Automation %s failed", a.id)
                status, note = "failed", str(exc)[:200]
            _settle(session, a, status, note, now)


async def watch_forever() -> None:
    """Started with the app: every few seconds, hand due automations to their bots."""
    while True:
        try:
            _tick()
        except Exception:
            errors.log.exception("Automations: the check failed")
        await asyncio.sleep(TICK)


# ---------- API ----------

def _names(session: Session) -> dict[str, tuple[Project, dict[str, str]]]:
    out = {}
    for project in session.exec(select(Project)).all():
        out[project.id] = (project, {b["key"]: b.get("name") or b["key"] for b in _team(project)})
    return out


OUTCOME = {"todo": "working", "doing": "working", "waiting": "waiting", "done": "done", "failed": "failed",
           "cancelled": "stopped"}


def _outcomes(session: Session, a: Automation, history: list[dict]) -> None:
    """How each run that reached the bot ended, from the task the lead made for it: {state, note} on the run
    (state: working, waiting for the owner, done, failed or stopped). A run's task is the task of the bot it
    asked (kept on the run: the routine may have moved to another bot since), made after it and before the
    next run, with the words it asked."""
    sent = []
    for h in history:
        try:
            at = _aware(datetime.fromisoformat(str(h.get("at"))))
        except (ValueError, TypeError):
            continue
        if isinstance(h, dict) and h.get("status") == "sent":
            sent.append((at, h))
    if not sent:
        return
    sent.sort(key=lambda x: x[0])
    asked = {(str(h.get("project_id") or a.project_id), str(h.get("bot") or a.bot)) for _, h in sent}
    tasks = [t for pid, bot in asked
             for t in session.exec(select(LeadTask).where(LeadTask.project_id == pid, LeadTask.bot == bot,
                                                          LeadTask.created_at >= _utc(sent[0][0] - timedelta(seconds=1)))
                                   .order_by(LeadTask.created_at)).all()]
    tasks.sort(key=lambda t: _aware(t.created_at))
    for i, (at, h) in enumerate(sent):
        until = sent[i + 1][0] if i + 1 < len(sent) else None
        who = (str(h.get("project_id") or a.project_id), str(h.get("bot") or a.bot))
        between = [t for t in tasks if (t.project_id, t.bot) == who and _aware(t.created_at) >= at - timedelta(seconds=1)
                   and (until is None or _aware(t.created_at) < until)]
        words = str(h.get("asked") or "")
        if words:  # the task asked with the words this run used (the owner may have given it other work too)
            task = next((t for t in between if words in " ".join((t.request or "").split())), None)
        else:  # runs noted before the words were kept: the bot's first task after it
            task = between[0] if between else None
        if task:
            h["result"] = {"state": OUTCOME.get(task.status, "working"),
                           "note": (task.note or "")[:200] if task.status in ("failed", "cancelled") else ""}


def _out(a: Automation, names: dict, accounts: dict | None = None, session: Session | None = None) -> dict:
    project, bots = names.get(a.project_id, (None, {}))
    try:
        history = json.loads(a.history or "[]")
    except ValueError:
        history = []
    history = [h for h in history if isinstance(h, dict)]
    if session is not None:
        _outcomes(session, a, history)
    return {
        "id": a.id, "project_id": a.project_id, "project": project.name if project else None,
        "solo": bool(project and project.solo_bot), "bot": a.bot, "bot_name": bots.get(a.bot),
        "name": a.name, "instruction": a.instruction, "repeat": a.repeat, "at_time": a.at_time,
        "days": _days(a), "every_hours": a.every_hours, "month_day": a.month_day, "on_date": a.on_date,
        "tz": a.tz, "enabled": a.enabled,
        "trigger": triggers.config(a) if a.repeat == "when" else None,
        "trigger_text": triggers.describe(triggers.config(a), accounts) if a.repeat == "when" else "",
        "trigger_problem": (triggers.state(a).get("problem") or "") if a.repeat == "when" else "",
        "next_at": _aware(a.next_at).isoformat() if a.enabled and a.next_at else None,
        "history": history, "updated_at": _aware(a.updated_at).isoformat(),
    }


def _all(session: Session, project_id: str | None = None) -> dict:
    names = _names(session)
    query = select(Automation).order_by(Automation.created_at)
    if project_id:
        query = query.where(Automation.project_id == project_id)
    accounts = triggers.account_names(session)
    automations = [_out(a, names, accounts, session) for a in session.exec(query).all() if a.project_id in names]
    targets = [{"project_id": pid, "project": project.name, "solo": bool(project.solo_bot),
                "bots": [{"key": k, "name": n} for k, n in bots.items()]}
               for pid, (project, bots) in names.items() if bots]
    targets.sort(key=lambda t: (t["solo"], t["project"].lower()))
    return {"automations": automations, "targets": targets}


class AutomationBody(BaseModel):
    project_id: str = Field(min_length=1, max_length=64)
    bot: str = Field(min_length=1, max_length=120)
    name: str = Field(min_length=1, max_length=80)
    instruction: str = Field(min_length=1, max_length=4000)
    repeat: str = "daily"
    at_time: str = "09:00"
    days: list[int] = []
    every_hours: int = 1
    month_day: int = 1
    on_date: str = ""
    tz: str = "UTC"
    enabled: bool = True
    trigger: dict | None = None  # repeat "when": what starts it (triggers.clean)


def _check(session: Session, body: AutomationBody, current: Automation | None = None) -> None:
    project = session.get(Project, body.project_id)
    if not project:
        raise HTTPException(404, "Team not found")
    if not body.name.strip():
        raise HTTPException(400, "Give it a name")
    if not body.instruction.strip():
        raise HTTPException(400, "Say what the bot should do")
    # A routine whose bot left the team can still be paused (its switch), just not turned on or moved to it.
    same_bot = current is not None and (current.project_id, current.bot) == (body.project_id, body.bot)
    if body.bot not in {b["key"] for b in _team(project)} and not (same_bot and not body.enabled):
        raise HTTPException(400, "Pick a bot on that team (wired to the lead)")
    if body.repeat not in REPEATS:
        raise HTTPException(400, "Pick how often it runs")
    if not TIME.match(body.at_time):
        raise HTTPException(400, "Give the time as HH:MM")
    if body.repeat == "hours" and body.every_hours not in EVERY_HOURS:
        raise HTTPException(400, "Pick every 1, 2, 3, 4, 6, 8 or 12 hours")
    if body.repeat == "weekly" and not [d for d in body.days if 0 <= d <= 6]:
        raise HTTPException(400, "Pick at least one day")
    if body.repeat == "monthly" and not 1 <= body.month_day <= 28:
        raise HTTPException(400, "Pick a day from 1 to 28")
    if body.repeat == "once" and not DATE.match(body.on_date):
        raise HTTPException(400, "Pick the date it runs")
    if body.repeat == "when":
        try:
            body.trigger = triggers.clean(session, body.trigger)
        except ValueError as exc:
            if not (current is not None and current.repeat == "when" and not body.enabled):
                raise HTTPException(400, str(exc)) from exc
            body.trigger = triggers.config(current)  # an account it watched was removed: it can still be paused
    _zone(body.tz)
    if project_keys.looks_secret(body.instruction) or project_keys.looks_secret(body.name):
        raise HTTPException(400, "This looks like it contains a secret key, so it wasn't saved. Keep keys under "
                                 "Keys or on the Connections page: Stackee keeps them encrypted.")


def _apply(a: Automation, body: AutomationBody) -> None:
    a.project_id, a.bot = body.project_id, body.bot
    a.name, a.instruction = body.name.strip(), body.instruction.strip()
    a.repeat, a.at_time = body.repeat, body.at_time
    a.days = json.dumps(sorted({d for d in body.days if 0 <= d <= 6}))
    a.every_hours, a.month_day, a.on_date = body.every_hours, body.month_day, body.on_date
    a.tz = str(_zone(body.tz))
    if body.repeat == "when":
        if json.dumps(body.trigger, sort_keys=True) != json.dumps(triggers.config(a), sort_keys=True):
            a.trigger_state = "{}"  # watching something else: it starts again from what comes next
        a.trigger = json.dumps(body.trigger)
        a.enabled, a.next_at, a.updated_at = body.enabled, None, utcnow()
        return
    a.trigger, a.trigger_state = "", "{}"
    upcoming = next_time(a, utcnow())
    if body.repeat == "once" and upcoming is None and body.enabled:
        raise HTTPException(400, "That date and time has passed")
    a.enabled = body.enabled and upcoming is not None
    a.next_at = _utc(upcoming) if upcoming else None
    a.updated_at = utcnow()


def _get(session: Session, automation_id: str) -> Automation:
    a = session.get(Automation, automation_id)
    if not a:
        raise HTTPException(404, "Routine not found")
    return a


@router.get("/api/automations")
def list_automations(project_id: str | None = None, session: Session = Depends(get_session)):
    """Every automation (or one project's), and the bots one can be given to."""
    return _all(session, project_id)


@router.post("/api/automations")
def add_automation(body: AutomationBody, session: Session = Depends(get_session)):
    if len(session.exec(select(Automation.id)).all()) >= MAX_AUTOMATIONS:
        raise HTTPException(400, f"You can have up to {MAX_AUTOMATIONS} routines")
    _check(session, body)
    a = Automation(project_id=body.project_id, bot=body.bot, name="", instruction="")
    _apply(a, body)
    session.add(a)
    session.commit()
    return _all(session)


@router.put("/api/automations/{automation_id}")
def change_automation(automation_id: str, body: AutomationBody, session: Session = Depends(get_session)):
    a = _get(session, automation_id)
    _check(session, body, a)
    _apply(a, body)
    session.add(a)
    session.commit()
    return _all(session)


@router.delete("/api/automations/{automation_id}")
def remove_automation(automation_id: str, session: Session = Depends(get_session)):
    session.delete(_get(session, automation_id))
    session.commit()
    return _all(session)


@router.post("/api/automations/{automation_id}/run")
async def run_automation(automation_id: str, session: Session = Depends(get_session)):
    """Run it now, once (its schedule doesn't change)."""
    a = _get(session, automation_id)
    status, note = _run(session, a)
    if status != "skipped":  # a busy bot: the owner is told now; the routine's last result stays as it was
        _note(a, status, ("Run by hand. " if status == "sent" else "") + note)
        a.updated_at = utcnow()
        session.add(a)
        session.commit()
    if status == "failed":
        raise HTTPException(409, note)
    return {**_all(session), "status": status, "note": note}
