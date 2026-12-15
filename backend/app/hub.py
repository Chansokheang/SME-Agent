"""The sidebar's cross-team pages: Activity (what happened lately, across every team, the Chief's routines
included) and Files (everything attached or made: the Chief's files and each team's chat files).

Read-only views over what is already stored; nothing here changes anything.
"""

import json
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter
from sqlmodel import Session, select

from . import chat_files, sources, workspace
from .db import Automation, LeadTask, Project, Run, engine, utcnow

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


def activity(session: Session) -> list[dict]:
    """Latest first: finished and failed tasks, routine runs, and bots that stopped with an error."""
    since = utcnow() - timedelta(days=DAYS)
    names = {p.id: p.name for p in session.exec(select(Project))}
    items: list[dict] = []
    tasks = session.exec(select(LeadTask).where(LeadTask.finished_at != None, LeadTask.finished_at >= since)  # noqa: E711
                         .where(LeadTask.status.in_(("done", "failed")))).all()
    for task in tasks:
        if task.project_id not in names:
            continue
        items.append({"kind": "task_done" if task.status == "done" else "task_failed", "title": task.title,
                      "detail": (task.note or "")[:200] if task.status == "failed" else "",
                      "project_id": task.project_id, "project": names[task.project_id], "at": _iso(task.finished_at)})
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
            items.append({"kind": "routine_failed" if status in ("failed", "missed") else "routine", "title": a.name,
                          "detail": str(h.get("note") or "")[:200], "status": status,
                          "project_id": a.project_id, "project": names[a.project_id], "at": at.isoformat()})
    runs = session.exec(select(Run).where(Run.status == "failed", Run.finished_at != None, Run.finished_at >= since)).all()  # noqa: E711
    for run in runs:
        if run.project_id not in names or (run.error or "").startswith("Server restarted"):
            continue
        items.append({"kind": "run_failed", "title": run.stage_key, "detail": (run.error or "")[:200],
                      "project_id": run.project_id, "project": names[run.project_id], "at": _iso(run.finished_at)})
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
    for p in session.exec(select(Project)):
        try:
            where = workspace.workspace_path(p.id) / chat_files.DIR
        except Exception:  # a team whose folder is gone
            continue
        found += _listing(where, {"source": "team", "project_id": p.id, "project": p.name})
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
