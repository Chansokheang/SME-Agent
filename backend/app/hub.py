"""The sidebar's cross-team pages: Activity (what happened lately, in two halves: the teams' projects, and the
assistant: the Chief itself and the owner's own bots, whose routines the Chief sets up) and Files (everything attached or made: the Chief's files and each team's chat files).

Read-only views over what is already stored; nothing here changes anything.
"""

import json
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter
from sqlmodel import Session, select

from . import chat_files, sources, workspace
from .db import Automation, ChiefMessage, LeadTask, Project, Run, engine, utcnow

router = APIRouter()

DAYS = 14  # Activity looks back this far
MAX_ITEMS = 80
MAX_FILES = 300


def _iso(at: datetime | None) -> str:
    if not at:
        return ""
    return (at if at.tzinfo else at.replace(tzinfo=timezone.utc)).isoformat()


def _when(text: str) -> datetime | None:
    try:
        at = datetime.fromisoformat(str(text).replace("Z", "+00:00"))
    except ValueError:
        return None
    return at if at.tzinfo else at.replace(tzinfo=timezone.utc)


# What the Chief's updates in its chat are, by their card's mode (owner_inbox.py, checkin.py).
UPDATES = {"daily": "Sent your daily brief", "now": "Told you something needs you", "checkin": "Checked in with you"}


def _chief(session: Session, since: datetime) -> list[dict]:
    """What the Chief itself did: the files it made (PDF, Word) and the updates it sent the owner."""
    items = []
    rows = session.exec(select(ChiefMessage).where(ChiefMessage.role.in_(("chief", "update")),
                                                   ChiefMessage.created_at >= since)).all()
    for m in rows:
        base = {"project_id": None, "project": "Chief", "side": "assistant", "at": _iso(m.created_at), "detail": ""}
        try:
            made = json.loads(m.files) if m.files else []
            cards = json.loads(m.cards) if m.cards else []
        except ValueError:
            made, cards = [], []
        if m.role == "chief":
            for f in made if isinstance(made, list) else []:
                if isinstance(f, dict) and f.get("name"):
                    items.append({**base, "kind": "made_file", "title": f"Made {f['name']}"})
            continue
        for card in cards if isinstance(cards, list) else []:
            if isinstance(card, dict) and card.get("type") == "brief":
                items.append({**base, "kind": "update", "title": UPDATES.get(str(card.get("mode")), "Sent you an update")})
    return items


def activity(session: Session) -> list[dict]:
    """Latest first: finished and failed tasks, routine runs, bots that stopped with an error, and what the
    Chief did. Each says its side: "team" (a team's project) or "assistant" (the Chief, the owner's own bots)."""
    since = utcnow() - timedelta(days=DAYS)
    projects = list(session.exec(select(Project)))
    names = {p.id: p.name for p in projects}
    side = {p.id: "assistant" if p.solo_bot else "team" for p in projects}
    # One of the owner's own bots runs in a hidden project of its own: its page is /v2/bot/<bot id>, not the project.
    bots = {p.id: p.solo_bot for p in projects if p.solo_bot}
    items: list[dict] = _chief(session, since)
    tasks = session.exec(select(LeadTask).where(LeadTask.finished_at != None, LeadTask.finished_at >= since)  # noqa: E711
                         .where(LeadTask.status.in_(("done", "failed")))).all()
    for task in tasks:
        if task.project_id not in names:
            continue
        items.append({"kind": "task_done" if task.status == "done" else "task_failed", "title": task.title,
                      "detail": (task.note or "")[:200] if task.status == "failed" else "",
                      "project_id": task.project_id, "project": names[task.project_id], "side": side[task.project_id],
                      "at": _iso(task.finished_at)})
    cutoff = since.replace(tzinfo=timezone.utc) if not since.tzinfo else since
    for a in session.exec(select(Automation)):
        if a.project_id not in names:
            continue
        try:
            history = json.loads(a.history or "[]")
        except ValueError:
            history = []
        for h in history[:10] if isinstance(history, list) else []:
            at = _when(h.get("at", "")) if isinstance(h, dict) else None
            if not at or at < cutoff:
                continue
            status = str(h.get("status") or "")
            # "skipped": its bot was still busy, so it didn't run (not "Routine ran").
            items.append({"kind": "routine_failed" if status in ("failed", "missed", "skipped") else "routine", "title": a.name,
                          "detail": str(h.get("note") or "")[:200], "status": status,
                          "project_id": a.project_id, "project": names[a.project_id], "side": side[a.project_id],
                      "at": at.isoformat()})
    runs = session.exec(select(Run).where(Run.status == "failed", Run.finished_at != None, Run.finished_at >= since)).all()  # noqa: E711
    for run in runs:
        if run.project_id not in names or (run.error or "").startswith("Server restarted"):
            continue
        items.append({"kind": "run_failed", "title": run.stage_key, "detail": (run.error or "")[:200],
                      "project_id": run.project_id, "project": names[run.project_id], "side": side[run.project_id],
                      "at": _iso(run.finished_at)})
    for item in items:
        if item.get("project_id") in bots:
            item["bot_id"] = bots[item["project_id"]]
    items.sort(key=lambda i: i["at"], reverse=True)
    return items[:MAX_ITEMS]


def _listing(where, source: dict) -> list[dict]:
    out = []
    try:
        paths = list(where.iterdir()) if where.is_dir() else []
    except OSError:
        return out
    for path in paths:
        if not path.is_file() or path.name.endswith(sources.TEXT_SUFFIX) or "-" not in path.name:
            continue
        try:
            stat = path.stat()
        except OSError:
            continue
        out.append({"file": path.name, "name": path.name.split("-", 1)[1],
                    "kind": chat_files.KINDS.get(path.suffix.lower(), "other"), "size": stat.st_size,
                    "at": datetime.fromtimestamp(stat.st_mtime, timezone.utc).isoformat(), **source})
    return out


def files(session: Session) -> list[dict]:
    """Latest first: the Chief's files (what the owner attached, the PDFs and Word files it made) and each
    team's chat files."""
    from . import chief

    found = _listing(chief.FILES, {"source": "chief", "project_id": None, "project": "Chief"})
    # A file the owner gave the Chief that it passed on to a team is copied there under the same stored name:
    # one row for it ("also in" that team), not the same file twice.
    given = {(f["file"], f["size"]): f for f in found}
    for p in session.exec(select(Project)):
        try:
            where = workspace.workspace_path(p.id) / chat_files.DIR
        except Exception:  # a team whose folder is gone
            continue
        source = {"source": "team", "project_id": p.id, "project": p.name}
        if p.solo_bot:  # one of the owner's own bots: its page is the bot's, not the hidden project's
            source["bot_id"] = p.solo_bot
        for f in _listing(where, source):
            same = given.get((f["file"], f["size"]))
            if same:
                same.setdefault("also", []).append({"project_id": p.id, "project": p.name})
                same["at"] = max(same["at"], f["at"])  # passed on lately: it sorts as recent
            else:
                found.append(f)
    found.sort(key=lambda f: f["at"], reverse=True)
    return found[:MAX_FILES]


@router.get("/api/activity")
def get_activity():
    with Session(engine) as session:
        return {"items": activity(session), "days": DAYS}


@router.get("/api/files")
def get_files():
    with Session(engine) as session:
        return {"files": files(session)}
