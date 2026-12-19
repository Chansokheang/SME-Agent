"""The nightly memory tidy-up ("dreaming"): once a day, after HOUR in the owner's time zone, a short look
back over what the owner said, to keep the memories right.

- Each project that had owner messages (or memory changes) since the last pass: its notes (memory.py)
  are merged where they repeat, fixed or removed where the owner's newer words changed them, and what the
  owner settled for good but nobody noted is added.
- The Chief's own notes (ChiefNote): the owner's lasting preferences that hold for every project (their
  language, how they like to be told, the team they start with), from the Chief chat and all projects.

One single-turn Sonnet answer each, no tools. Never keys, tokens or passwords (memory._clean). What
changed is logged in ChiefSettings.dreamt ("log", newest last) so a removed note can be put back. Projects
listed in its "skip" are never read or changed.
"""

from __future__ import annotations

import asyncio
import json
from datetime import datetime, timedelta, timezone

from sqlmodel import Session, select

from . import errors, memory
from .db import ChiefMessage, ChiefNote, ChiefSettings, MemoryNote, Message, Project, engine, utcnow

HOUR = 3  # local time; Stackee off then: the first look after it
EVERY = 10 * 60  # seconds between looks at the clock
FIRST_SINCE = timedelta(days=7)  # the first pass reads back this far
MOST_SAID = 40  # owner messages read for one memory
SAID_CHARS = 600  # of each
MOST_CHIEF_CHANGES = 6
KEEP_LOG = 100

PROJECT_PROMPT = """You keep the shared memory of a software project's team tidy. Once a day you read the memory and
what the owner (the business owner the team builds for) said since the last look, and fix the memory.

Project: {name}

The memory now (id in brackets):
{notes}

What the owner said since the last look (oldest first):
{said}

Fix the memory, changing only what needs it:
- Two notes that say the same thing: update one to hold both, remove the other.
- A note the owner's newer words changed or ended: update it, or remove it.
- A lasting choice, business fact or standing wish of the owner's above that the memory lacks: add it,
  one short line, in their own sense. Only what a bot couldn't see by opening the project's files: a
  text, colour, layout or feature the team already made is in the files, so it is not for the memory.
  Never progress or status, questions still open, guesses, greetings, one-off requests ("change this
  button's text"), keys, tokens or passwords.
- Kinds: decision, fact, preference.

Answer with JSON only:
{{"remember": [<at most {most} changes, usually none: {{"op": "add", "kind": "...", "text": "<one short line>", "by": "Owner"}}, {{"op": "update", "id": <number>, "text": "<the new line>"}}, {{"op": "remove", "id": <number>}}>]}}"""

CHIEF_PROMPT = """You keep the notes of the Chief, the assistant a business owner talks to about all their software
projects. Its notes hold only what holds for EVERY project: the owner's lasting preferences and facts
about them (their language, how and when they like to be told, what they always want asked first, the
way they like to work). A single project's choices are not for these notes.

The notes now (id in brackets):
{notes}

What the owner said since the last look, to the Chief and in their projects (oldest first):
{said}

Fix the notes, changing only what needs it: merge repeats, update or remove what the owner's newer words
changed, and add a lasting preference that shows in more than one project or that they stated as a rule
for everything ("always", "from now on", "in every project"). Never one-off requests, a single project's
details or rules (a test project's "keep it local" is that project's, not a general wish), keys, tokens
or passwords. Unsure whether it holds everywhere: leave it out.

Answer with JSON only:
{{"notes": [<at most {most} changes, usually none: {{"op": "add", "text": "<one short line>"}}, {{"op": "update", "id": <number>, "text": "<the new line>"}}, {{"op": "remove", "id": <number>}}>]}}"""


# ---------- when ----------

def _state(session: Session) -> dict:
    row = session.get(ChiefSettings, 1)
    try:
        data = json.loads(row.dreamt or "{}") if row else {}
    except ValueError:
        data = {}
    return data if isinstance(data, dict) else {}


def _save(session: Session, data: dict) -> None:
    row = session.get(ChiefSettings, 1) or ChiefSettings(id=1)
    data["log"] = (data.get("log") or [])[-KEEP_LOG:]
    row.dreamt = json.dumps(data)
    session.add(row)
    session.commit()


def _local(now: datetime) -> datetime:
    from . import owner_inbox

    with Session(engine) as session:
        tz = owner_inbox._load(owner_inbox._row(session)).get("tz") or ""
    return owner_inbox._aware(now).astimezone(owner_inbox._zone(tz))


def due(now: datetime | None = None) -> bool:
    local = _local(now or utcnow())
    with Session(engine) as session:
        day = _state(session).get("day")
    return local.hour >= HOUR and day != local.date().isoformat()


# ---------- what was said ----------

def _utc(moment: datetime) -> datetime:
    return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)


def _said(rows: list[tuple[datetime, str]]) -> str:
    rows = sorted(rows)[-MOST_SAID:]
    return "\n".join(f"- {at:%Y-%m-%d} {' '.join(text.split())[:SAID_CHARS]}" for at, text in rows)


def _owner_messages(session: Session, project_id: str, since: datetime) -> list[tuple[datetime, str]]:
    rows = session.exec(select(Message).where(Message.project_id == project_id, Message.role == "user",
                                              Message.created_at > since)).all()
    return [(m.created_at, m.content) for m in rows if (m.content or "").strip()]


def _changed_since(session: Session, project_id: str, since: datetime) -> bool:
    return session.exec(select(MemoryNote.id).where(MemoryNote.project_id == project_id,
                                                    MemoryNote.updated_at > since)).first() is not None


def _json(text: str) -> dict:
    from .chief import _json as parse

    data = parse(text)
    return data if isinstance(data, dict) else {}


# ---------- the passes ----------

def tidy_project(project: Project, since: datetime, log: list) -> int:
    with Session(engine) as session:
        said = _owner_messages(session, project.id, since)
        if not said and not _changed_since(session, project.id, since):
            return 0
        notes = memory.for_prompt(project.id)
    if not said and notes == "(empty)":
        return 0
    from .chief import _brain

    before = {n.id: n.text for n in memory.notes(project.id)}
    answer = _json(_brain(PROJECT_PROMPT.format(name=project.name, notes=notes, said=_said(said) or "(nothing)",
                                                most=memory.MAX_OPS)))
    changes = answer.get("remember")
    changed = memory.apply(project.id, changes, by="Owner")
    if changed and isinstance(changes, list):
        after = {n.id: n.text for n in memory.notes(project.id)}
        for c in changes[:memory.MAX_OPS]:
            if not isinstance(c, dict):
                continue
            note = c.get("id")
            old = before.get(note) if isinstance(note, int) else None
            if c.get("op") == "remove" and old is not None and note not in after:
                log.append({"project": project.id, "op": "remove", "before": old})
            elif c.get("op") == "update" and old is not None and after.get(note) not in (None, old):
                log.append({"project": project.id, "op": "update", "before": old, "after": after[note]})
            elif c.get("op") == "add" and memory._clean(c.get("text")) in after.values():
                log.append({"project": project.id, "op": "add", "after": memory._clean(c.get("text"))})
    return changed


def apply_chief(changes: object, log: list) -> int:
    """The Chief's notes: add, update or remove, at most MOST_CHIEF_CHANGES, nothing secret-looking."""
    from .chief import MAX_NOTE, MAX_NOTES

    if not isinstance(changes, list):
        return 0
    done = 0
    with Session(engine) as session:
        have = list(session.exec(select(ChiefNote)).all())
        for c in changes[:MOST_CHIEF_CHANGES]:
            if not isinstance(c, dict):
                continue
            text = memory._clean(c.get("text"))[:MAX_NOTE]
            if c.get("op") == "add":
                if text and len(have) < MAX_NOTES and not any(n.text.lower() == text.lower() for n in have):
                    note = ChiefNote(text=text)
                    session.add(note)
                    have.append(note)
                    log.append({"project": "chief", "op": "add", "after": text})
                    done += 1
                continue
            try:
                note = session.get(ChiefNote, int(c.get("id")))
            except (TypeError, ValueError):
                continue
            if not note:
                continue
            if c.get("op") == "remove":
                log.append({"project": "chief", "op": "remove", "before": note.text})
                session.delete(note)
                have = [n for n in have if n.id != note.id]
                done += 1
            elif c.get("op") == "update" and text and text != note.text:
                log.append({"project": "chief", "op": "update", "before": note.text, "after": text})
                note.text = text
                session.add(note)
                done += 1
        session.commit()
    return done


def tidy_chief(since: datetime, log: list) -> int:
    with Session(engine) as session:
        said = [(m.created_at, m.content) for m in session.exec(
            select(ChiefMessage).where(ChiefMessage.role == "user", ChiefMessage.created_at > since)).all()
            if (m.content or "").strip()]
        names = {p.id: p.name for p in session.exec(select(Project)).all()}
        for project_id, name in names.items():
            said += [(at, f"(in {name}) {text}") for at, text in _owner_messages(session, project_id, since)]
        rows = session.exec(select(ChiefNote).order_by(ChiefNote.id)).all()
        notes = "\n".join(f"- [{n.id}] {n.text}" for n in rows) or "(nothing yet)"
    if not said:
        return 0
    from .chief import _brain

    answer = _json(_brain(CHIEF_PROMPT.format(notes=notes, said=_said(said), most=MOST_CHIEF_CHANGES)))
    return apply_chief(answer.get("notes"), log)


def dream(now: datetime | None = None) -> dict:
    """One pass over every project and the Chief. Returns {"day", "at", "changed": {project id: n}}."""
    now = utcnow() if now is None else now
    with Session(engine) as session:
        state = _state(session)
        projects = list(session.exec(select(Project)).all())
    try:
        since = _utc(datetime.fromisoformat(state["at"]))
    except (KeyError, TypeError, ValueError):
        since = _utc(now) - FIRST_SINCE
    log, changed = [], {}
    # A project (or the Chief) whose tidy-up failed last time reads back from where that one started, so a
    # failed night doesn't lose what was said in it.
    before = state.get("behind") if isinstance(state.get("behind"), dict) else {}
    behind: dict[str, str] = {}

    def start(key: str) -> datetime:
        try:
            return min(since, _utc(datetime.fromisoformat(before[key])))
        except (KeyError, TypeError, ValueError):
            return since

    skip = set(state.get("skip") or [])  # projects the owner keeps out of the tidy-up
    for project in projects:
        if project.id in skip:
            continue
        try:
            n = tidy_project(project, start(project.id), log)
        except Exception:
            errors.log.exception("Nightly tidy-up: project %s failed", project.id)
            behind[project.id] = start(project.id).isoformat()
            continue
        if n:
            changed[project.id] = n
    try:
        n = tidy_chief(start("chief"), log)
        if n:
            changed["chief"] = n
    except Exception:
        errors.log.exception("Nightly tidy-up: the Chief's notes failed")
        behind["chief"] = start("chief").isoformat()
    with Session(engine) as session:
        state = _state(session)
        stamp = [{**entry, "at": _utc(now).isoformat()} for entry in log]
        state.update(day=_local(now).date().isoformat(), at=_utc(now).isoformat(), changed=changed,
                     behind=behind, log=(state.get("log") or []) + stamp)
        _save(session, state)
    return {"day": state["day"], "at": state["at"], "changed": changed}


async def watch_forever() -> None:
    """Started with the app: once a day after HOUR, the tidy-up (in a thread: it waits on the model)."""
    while True:
        try:
            if await asyncio.to_thread(due):
                result = await asyncio.to_thread(dream)
                errors.log.info("Nightly tidy-up: %s", result)
        except Exception:
            errors.log.exception("Nightly tidy-up failed")
        await asyncio.sleep(EVERY)
