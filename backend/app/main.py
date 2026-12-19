import asyncio
import hashlib
import json
import mimetypes
import os
import re
from dataclasses import asdict
import shutil
import subprocess
import sys
import threading
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

from fastapi import Depends, FastAPI, File, Form, HTTPException, Response, UploadFile
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field as PydanticField
from sqlmodel import Session, select
from sse_starlette.sse import EventSourceResponse

from . import pull_requests  # noqa: E402
from . import from_bot, hub_link, hub_trust  # noqa: E402
from . import checkin, dreaming, erp, gateway, google_app, kakao_app, owner_chrome, owner_inbox, owner_rules, repo_branches, send_gate, server_bot, vault  # noqa: E402
from . import automations, bot_catalog, bot_mcp, bot_skills, connector_tools, connectors, custom_bots, image_tool, local_access, memory, references, service_signin, skill_library, source_repo, work_view
from . import access, api_server, build_team, bughunter, chat_files, chief, chat_tools, claude_accounts, claude_signin, instruction_helper, lead, openai_accounts, errors, flow_video, stitch, data_browser, patterns, project_keys, data_import, db_connect, deploy_runner, design_kit, github, link_reader, profiler, samples, schema_sql, secrets_store, simple_site, site_runner, source_db, sources, vercel, workspace
from .config import settings
from .db import ApiServer, ChiefSettings, ClaudeAccount, Connector, OpenAIAccount, DatabaseConnection, Deployment, GitHubConnection, LeadTask, MemoryNote, Message, Project, PullRequest, Run, SendRequest, SourceDatabase, SourceRepo, StageState, Template, VercelConnection, engine, get_session, init_db, utcnow
from .runner import RunHandle, RunResult, claude_binary, runs, stage_prompt_file
from .schema_model import validate_schema
from .scope import Details, validate_scope
from .stages import (DESIGN_STRATEGIST, MOTION_DIRECTOR, PATTERN_RESEARCH, PROJECT_RESEARCH, STAGES, STAGES_BY_KEY,
                     landing_stage, quick_stage)

SCOPE_JSON = "docs/01-scope.json"
SCOPE_MD = "docs/01-scope.md"
SCHEMA_JSON = "docs/02-schema.json"
SCHEMA_PRISMA = "docs/02-schema.prisma"
DATABASE_MD = "docs/02-database.md"
PROFILE_MD = "docs/02-data-profile.md"
PROFILE_JSON = "docs/02-data-profile.json"
DATA_STAGE = "02-database"
DESIGN_STAGE = "03-design"
BUILD_STAGE = "04-build"
DEPLOY_STAGE = "05-deploy"
DESIGN_JSON = "docs/03-design/design.json"
DIRECTIONS_JSON = "docs/03-design/directions.json"
TOKENS_JSON = "docs/03-design/tokens.json"
COMPONENTS_JSON = "docs/03-design/components.json"
DESIGN_MD = "docs/03-design.md"
# Written when the owner skips UI Design to build a landing page (Stage 4 designs it itself).
DESIGN_SKIP_JSON = "docs/03-design-skipped.json"
# Folders the browser may load through the preview route (mockups and the owner's images).
PREVIEW_ROOTS = ("docs/03-design/", "docs/04-screens/", "docs/proof/", "brand/", ".design-refs/")
mimetypes.add_type("model/gltf-binary", ".glb")  # the owner's 3D model, loaded by mockups


@asynccontextmanager
async def lifespan(_: FastAPI):
    # One backend per data folder: a second copy would answer the Chief twice and cut off running work.
    from . import single
    single.take_or_exit(settings.data_dir)
    errors.setup_logging()
    errors.catch_background_errors(asyncio.get_running_loop())
    lead.LOOP = asyncio.get_running_loop()  # work Stackee hands to bots from other threads
    init_db()
    connectors.migrate()  # services older teams kept on each bot become connectors
    settings.workspaces_dir.mkdir(parents=True, exist_ok=True)
    with Session(engine) as session:  # projects kept in a folder the owner picked on this computer
        for project in session.exec(select(Project).where(Project.folder != None)):  # noqa: E711
            workspace.set_folder(project.id, project.folder)
    threading.Thread(target=workspace.purge_removed, daemon=True).start()  # leftovers of removed projects
    # Runs live in memory; anything still "running" was cut off by a restart.
    with Session(engine) as session:
        for run in session.exec(select(Run).where(Run.status == "running")):
            run.status, run.error, run.finished_at = "failed", "Server restarted during the run", utcnow()
            session.add(run)
            if run.stage_key in STAGES_BY_KEY or custom_bots.is_custom(run.project_id, run.stage_key):  # say so in that stage's chat, instead of a silent missing reply
                session.add(Message(project_id=run.project_id, stage_key=run.stage_key, role="error", run_id=run.id,
                                    content="Stackee restarted before this could finish. Anything already changed is "
                                            "kept. Send your message again to carry on."))
        # The lead's tasks in progress stopped with it: back to To do, for the lead to pick up again.
        paused: list[tuple[str, str, str]] = []
        for task in session.exec(select(LeadTask).where(LeadTask.status == "doing")):
            task.status, task.note = "todo", lead.RESTART_PAUSED
            session.add(task)
            paused.append((task.project_id, task.bot, task.title))
        for row in session.exec(select(Deployment).where(Deployment.status == "running")):
            steps = json.loads(row.steps or "[]")
            for step in steps:
                if step.get("status") == "running":
                    step["status"], step["detail"] = "failed", "Interrupted"
            row.steps = json.dumps(steps)
            row.status, row.finished_at = "failed", utcnow()
            row.error = "Stackee restarted while your website was going online. Nothing is lost: try again."
            session.add(row)
        session.commit()
    # Work waiting on the owner that a newer request already overtook: the owner hears what's next.
    lead.supersede_waiting()
    # Each team whose work the restart cut off: it carries on by itself, and the owner hears so.
    lead.after_restart(paused)
    # The owner's messages the lead hadn't taken in yet: back in its inbox, and it starts on them.
    lead.requeue()
    # Tasks the lead planned that hadn't started yet: it carries on with them.
    lead.resume_planned()
    # The owner's message to the Chief that a restart cut off before it answered: it answers now.
    chief.resume()
    # The owner's messages that waited for a bot when the restart came: they go to it now.
    asyncio.create_task(resume_queued())
    # APIs on owners' servers: follow their tunnel's address when it changes (server restarts).
    api_server.watch_tunnels()
    # Bots' browsers ("Use a browser") left idle: closed after a while.
    reaper = asyncio.create_task(custom_bots.reap_browsers())
    # Now and then: look at what the bots keep doing, for playbooks to suggest.
    watcher = asyncio.create_task(skill_library.watch_forever())
    # Bots on a schedule: due automations go to their bots.
    scheduler = asyncio.create_task(automations.watch_forever())
    # Routines started by what happens: Gmail and Calendar checked each minute (Telegram comes in at once).
    from . import triggers
    happenings = asyncio.create_task(triggers.watch_forever())
    # What reaches the owner: the urgent at once in the Chief's chat, the rest in a daily brief.
    inbox = asyncio.create_task(owner_inbox.watch_forever())
    # The Chief's check-in: now and then, in the owner's hours, what went wrong quietly (checkin.py).
    heartbeat = asyncio.create_task(checkin.watch_forever())
    # Once a day after 03:00: the memories tidied from what the owner said (dreaming.py).
    dreamer = asyncio.create_task(dreaming.watch_forever())
    # Messages from the owner's phone (Telegram) into the Chief's inbox; answers and alerts back out.
    phone = asyncio.create_task(gateway.watch_forever())
    # The Server bot's commands: asks to the phone, and asks no bot waits for any more closed.
    server_bot.after_restart()
    servers = asyncio.create_task(server_bot.watch_forever())
    # Messages that wait for the owner's OK before they go out: to the phone too, with Send and Don't send.
    send_gate.after_restart()
    outgoing = asyncio.create_task(send_gate.watch_forever())
    # A project's ERP whose setup was cut off by this restart says so (Try again picks it up).
    erp.resume_after_restart()
    # This PC on the owner's hub account (Settings, Use from anywhere): its connector runs while paired.
    hub_link.begin()
    # Stopping (Ctrl-C reaches the bots' own processes too): a run cut off by it isn't the bot's failure.
    lead.watch_shutdown()
    yield
    lead.STOPPING = True
    inbox.cancel()
    heartbeat.cancel()
    dreamer.cancel()
    phone.cancel()
    servers.cancel()
    outgoing.cancel()
    reaper.cancel()
    watcher.cancel()
    scheduler.cancel()
    happenings.cancel()
    site_runner.previews.stop_all()  # no website previews left running after the platform stops
    hub_link.end()


app = FastAPI(title="Stackee API", lifespan=lifespan)
app.include_router(access.router)
app.include_router(custom_bots.router)  # bots the owner made: their saved output
app.include_router(bot_catalog.router)  # the owner's saved bots, by name, for the lead to suggest
app.include_router(skill_library.router)
app.include_router(connectors.router)
app.include_router(connector_tools.router)  # a connector's tools, listed on the Connections page
app.include_router(service_signin.router)  # signing in to a service (OAuth)  # skills installed once for every bot, and suggested playbooks
app.include_router(google_app.router)  # the owner's Google app, for Google's own services
app.include_router(kakao_app.router)  # KakaoTalk: the friend invite link and who can get messages
app.include_router(automations.router)  # bots on a schedule
from . import hub  # noqa: E402
app.include_router(hub.router)  # the sidebar's Activity and Files
app.include_router(owner_inbox.router)  # the daily brief and what can't wait
app.include_router(checkin.router)  # the Chief's check-in now and then
app.include_router(owner_rules.router)
app.include_router(send_gate.router)  # messages that wait for the owner's OK before they're sent
app.include_router(server_bot.router)  # the owner's servers and the Server bot's commands
app.include_router(erp.router)  # a project's ERP (ERPNext) and the drafts waiting for the owner's OK
app.include_router(gateway.router)  # the owner's phone: pairing Telegram, what reaches it  # what bots do alone, ask first, never do
app.include_router(source_repo.router)  # the GitHub repository those bots work on
app.include_router(repo_branches.router)  # its branches and recent saves, for the branch chip
app.include_router(vault.router)  # the owner's saved sign-ins, which bots use without seeing
app.include_router(owner_chrome.router)  # the owner's own Chrome, through the Stackee Chief extension
app.include_router(pull_requests.router)  # pull requests the owner merges from the team chat
app.include_router(hub_link.router)  # Settings, Use from anywhere: this PC on the owner's hub account
# Added first so it sits inside CORS: an unexpected error still reaches the browser as a readable answer.
app.add_middleware(errors.CatchAll)
# Behind the hub (HUB_SECRET set): only requests the hub signed, or from this computer. Off without it.
app.middleware("http")(hub_trust.middleware)
# A bot can't press the owner's buttons: no changes from a program Stackee started for one.
app.middleware("http")(from_bot.middleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------- helpers ----------

def get_project(session: Session, project_id: str) -> Project:
    project = session.get(Project, project_id)
    if not project:
        raise HTTPException(404, "Team not found")
    return project


def get_stage_state(session: Session, project_id: str, stage_key: str) -> StageState:
    state = session.exec(
        select(StageState).where(StageState.project_id == project_id, StageState.stage_key == stage_key)
    ).first()
    if not state:
        if not custom_bots.is_custom(project_id, stage_key):
            raise HTTPException(404, "Stage not found")
        # A bot the owner made: its stage opens the first time it's needed.
        state = StageState(project_id=project_id, stage_key=stage_key, status="active")
        session.add(state)
        session.commit()
        session.refresh(state)
    return state


def active_run(session: Session, project_id: str, stage_key: str | None = None) -> Run | None:
    """A run in progress on this project (on that one bot's stage, when given: different bots can
    work at the same time when the lead runs them side by side)."""
    query = select(Run).where(Run.project_id == project_id, Run.status == "running")
    if stage_key:
        query = query.where(Run.stage_key == stage_key)
    return session.exec(query).first()


def active_runs(session: Session, project_id: str) -> list[Run]:
    return list(session.exec(select(Run).where(Run.project_id == project_id, Run.status == "running")).all())


def sync_pipeline_file(session: Session, project_id: str) -> None:
    states = session.exec(select(StageState).where(StageState.project_id == project_id)).all()
    connection = session.get(DatabaseConnection, project_id)
    workspace.write_pipeline_state(
        project_id,
        {
            s.stage_key: {
                "status": s.status,
                "approved_at": s.approved_at.isoformat() if s.approved_at else None,
                "artifact_hash": s.artifact_hash,
            }
            for s in states
        },
        # Later stages learn *that* a database is connected and its kind, never how to reach it.
        {"connected": True, "provider": connection.provider, "engine": "postgresql"} if connection else {"connected": False},
    )


def read_json_artifact(project_id: str, relative: str, validator) -> tuple[str | None, dict | None, list[str]]:
    raw = workspace.read_text(project_id, relative)
    if raw is None:
        return None, None, []
    try:
        data = json.loads(raw)
    except json.JSONDecodeError as exc:
        return raw, None, [f"Not valid JSON: {exc}"]
    _, errors = validator(data)
    return raw, data, errors


def scope_business_name(data: dict) -> str:
    """The business name: from the plan, or what the owner typed in their details."""
    business = data.get("business") if isinstance(data.get("business"), dict) else {}
    details = data.get("details") if isinstance(data.get("details"), dict) else {}
    return (business.get("name") or details.get("legal_name") or "").strip()


def owners_answers(data: dict) -> list[dict]:
    """The two questions that set how the system is built, which only the owner answers (never a bot):
    does it keep information in a database, and do other programs reach it through a separate API.
    The plan can't be approved until both are the owner's answers."""
    rows = []
    for key, field, flag, label in (("database", "data_storage", "needs_database",
                                     "your answer: should it keep information (a database)?"),
                                    ("api", "program_access", "needed",
                                     "your answer: should other programs reach it (an API)?")):
        part = data.get(field) if isinstance(data.get(field), dict) else {}
        said = str(part.get("owner_said") or "").strip()
        rows.append({"key": key, "label": label, "done": isinstance(part.get(flag), bool) and bool(said)})
    return rows


def scope_artifact(project_id: str) -> dict:
    raw, data, errors = read_json_artifact(project_id, SCOPE_JSON, validate_scope)
    data = data or {}
    # Nothing the owner has to provide blocks approval: only that Claude has drafted pages and
    # features. Open questions, content to send, details (even the business name) can follow later.
    required = [
        {"key": "pages", "label": "at least one page", "done": bool(data.get("pages"))},
        {"key": "features", "label": "at least one feature", "done": bool(data.get("features"))},
    ]
    if data.get("site_category") != "landing":  # a landing page keeps nothing: its brief says so
        required += owners_answers(data)
    return {
        "exists": raw is not None,
        "data": data if raw is not None and data else None,
        "markdown": workspace.read_text(project_id, SCOPE_MD),
        "errors": errors,
        # Claude considers the plan complete.
        "ready": bool(data) and not errors and data.get("status") == "ready",
        "required": required,
        "approvable": bool(data) and not errors and all(r["done"] for r in required),
    }


def database_artifact(project_id: str) -> dict:
    raw, data, errors = read_json_artifact(project_id, SCHEMA_JSON, validate_schema)
    profile_raw = workspace.read_text(project_id, PROFILE_JSON)
    return {
        "exists": raw is not None,
        "data": data,
        "markdown": workspace.read_text(project_id, DATABASE_MD),
        "prisma": workspace.read_text(project_id, SCHEMA_PRISMA),
        "profile": json.loads(profile_raw) if profile_raw else [],
        "errors": errors,
        "ready": data is not None and not errors and data.get("status") == "ready",
        # The owner may approve a complete, valid design without waiting for Stackee to mark it ready.
        "approvable": data is not None and not errors and (
            data.get("mode") == "none"
            or (bool(data.get("tables")) and workspace.read_text(project_id, SCHEMA_PRISMA) is not None)),
    }


def read_json(project_id: str, relative: str):
    raw = workspace.read_text(project_id, relative)
    if raw is None:
        return None, None
    try:
        return json.loads(raw), None
    except json.JSONDecodeError as exc:
        return None, f"{relative} is not valid JSON: {exc}"


def page_slug(path: str) -> str:
    return path.strip("/").replace("/", "-") or "home"


def bare_slug(slug: str) -> str:
    """'papers-[id]' and 'papers-id' name the same page: designs have used both."""
    return slug.replace("[", "").replace("]", "")


# For library entries without a group: (words in the id, group), first match wins.
GROUP_HINTS = [
    (("color", "colour", "typography", "font", "spacing", "radius", "token"), "Foundations"),
    (("header", "footer", "nav", "menu-bar", "tab", "breadcrumb", "lang"), "Navigation"),
    (("button", "btn", "link", "cta"), "Buttons"),
    (("form", "input", "field", "select", "date", "time", "checkbox", "radio", "toggle", "switch", "stepper", "editor", "login"), "Forms"),
    (("badge", "toast", "alert", "empty", "success", "error", "status", "notice"), "Feedback"),
    (("card", "photo", "image", "tile", "item"), "Cards"),
]


def guess_group(component_id: str) -> str:
    text = component_id.lower()
    for words, group in GROUP_HINTS:
        if any(word in text for word in words):
            return group
    return "Sections"


ADMIN_PAGE = re.compile(r"admin|login|log-in|sign-in|dashboard|account|관리|로그인", re.IGNORECASE)


def design_version(root: Path) -> int:
    """Newest change to any preview the app shows (styles, key pages, library, photos)."""
    newest = 0.0
    for pattern in ("directions/*.html", "pages/*.html", "components.html", "imagery/*"):
        for file in root.glob(pattern):
            newest = max(newest, file.stat().st_mtime)
    return int(newest * 1000)


STITCH_IMAGE = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp"}


def stitch_files(root: Path, direction_id) -> list[Path]:
    """Stitch's saved files for one style (docs/03-design/stitch/style-<id>-*)."""
    folder = root / "stitch"
    if direction_id is None or not folder.is_dir():
        return []
    return sorted(f for f in folder.glob(f"style-{direction_id}-*") if f.is_file())


def stitch_payload(file: Path) -> tuple[bytes, str] | None:
    """A Stitch file's content and type. Older runs saved Google's download wrapper
    ({"dataString": ...}) as it was; it is unpacked here, never rewritten on disk."""
    import base64

    raw = file.read_bytes()
    suffix = file.suffix.lower()
    if suffix in STITCH_IMAGE:
        return raw, STITCH_IMAGE[suffix]
    if raw[:1] == b"{":
        try:
            data = json.loads(raw.decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            return None
        text = data.get("dataString") if isinstance(data, dict) else None
        if not isinstance(text, str):
            return None
        mime = str((data.get("imageMetadata") or {}).get("mimeType") or "")
        if mime or not text.lstrip().startswith("<"):
            try:
                body = base64.b64decode(text, validate=False)
            except ValueError:
                return None
            kind = "jpeg" if "jp" in mime else "webp" if "webp" in mime else "png"
            return body, f"image/{kind}"
        return text.encode("utf-8"), "text/html"
    if suffix == ".html":
        return raw, "text/html"
    return None


def stitch_originals(root: Path, direction_id) -> dict | None:
    """Which of Stitch's own screens (picture, page) were saved for this style."""
    found: dict[str, str] = {}
    for file in stitch_files(root, direction_id):
        payload = stitch_payload(file)
        if not payload:
            continue
        kind = "image" if payload[1].startswith("image/") else "html"
        found.setdefault(kind, file.name)
    return found or None


def design_artifact(project_id: str) -> dict:
    design, design_error = read_json(project_id, DESIGN_JSON)
    directions, directions_error = read_json(project_id, DIRECTIONS_JSON)
    tokens, tokens_error = read_json(project_id, TOKENS_JSON)
    errors = [e for e in (design_error, directions_error, tokens_error) if e]
    root = workspace.workspace_path(project_id) / "docs" / "03-design"
    scope, _ = read_json(project_id, SCOPE_JSON)
    schema, _ = read_json(project_id, SCHEMA_JSON)
    no_database = isinstance(schema, dict) and schema.get("mode") == "none"
    # The page list comes from the scope, so missing mockups are visible even before Claude lists them.
    # Without a database there are no admin or login pages to design.
    pages = []
    for page in (scope or {}).get("pages", []):
        if no_database and ADMIN_PAGE.search(f"{page.get('path', '')} {page.get('name', '')}"):
            continue
        slug = page_slug(page.get("path", ""))
        # Use whichever spelling the design actually saved ("papers-[id]" or "papers-id").
        if not (root / "pages" / f"{slug}.html").exists() and (root / "pages" / f"{bare_slug(slug)}.html").exists():
            slug = bare_slug(slug)
        pages.append({
            "slug": slug,
            "name": page.get("name", slug),
            "path": page.get("path", ""),
            "file": f"pages/{slug}.html",
            "exists": (root / "pages" / f"{slug}.html").exists(),
        })
    # Only the key pages are drawn here; Stage 4 builds the rest from the component library.
    key_pages = (design or {}).get("key_pages")
    all_pages = pages
    if isinstance(key_pages, list) and key_pages:
        wanted = {bare_slug(str(k)) for k in key_pages}
        pages = [p for p in pages if bare_slug(p["slug"]) in wanted]
    components, components_error = read_json(project_id, COMPONENTS_JSON)
    if components_error:
        errors.append(components_error)
    # Tolerate entries Claude left incomplete, so the library always renders.
    components = [
        {"description": "", "used_on": [], **c, "name": c.get("name") or c["id"], "group": c.get("group") or guess_group(c["id"])}
        for c in (components if isinstance(components, list) else [])
        if isinstance(c, dict) and c.get("id")
    ]
    library_ready = bool(components) and (root / "components.html").exists()
    status = (design or {}).get("status")
    ready = status == "ready" and not errors and tokens is not None and library_ready and all(p["exists"] for p in pages)
    return {
        "exists": design is not None,
        "status": status,
        # The design plan (written before any style): once there is one, the design has started.
        "has_plan": (workspace.workspace_path(project_id) / BLUEPRINT_JSON).exists(),
        "chosen_direction": (design or {}).get("chosen_direction"),
        "open_questions": (design or {}).get("open_questions", []),
        "directions": [
            {**d, "file": f"directions/{d.get('id')}.html",
             "exists": (root / "directions" / f"{d.get('id')}.html").exists(),
             "stitch_original": stitch_originals(root, d.get("id")) if d.get("made_with") == "stitch" else None}
            for d in (directions or [])
        ],
        "tokens": tokens,
        "components": components,
        "components_file": "components.html" if library_ready else None,
        "pages": pages,
        # Pages built straight in Stage 4 (not drawn here).
        "later_pages": [{"name": p["name"], "path": p["path"]} for p in all_pages if p not in pages],
        "markdown": workspace.read_text(project_id, DESIGN_MD),
        "errors": errors,
        "ready": ready,
        # The owner skipped UI Design to build a landing page; Stage 4 designs it itself.
        "skipped": (workspace.workspace_path(project_id) / DESIGN_SKIP_JSON).exists(),
        # Changes only when a preview file changes, so the app reloads previews only then.
        "version": design_version(root),
    }


def build_artifact(project_id: str) -> dict:
    """Stage 4: the build checklist, the owner's summary, screenshots and the live preview."""
    raw = workspace.read_text(project_id, site_runner.BUILD_JSON)
    build, errors = None, []
    if raw:
        try:
            build = json.loads(raw)
        except json.JSONDecodeError as exc:
            errors.append(f"{site_runner.BUILD_JSON} is not valid JSON: {exc}")
    screens = workspace.workspace_path(project_id) / site_runner.SCREENS_DIR
    pages = []
    for page in (build or {}).get("pages", []):
        if not isinstance(page, dict) or not page.get("path"):
            continue
        shot = screens / f"{site_runner.page_slug(page['path'])}.jpg"
        pages.append({
            "path": page["path"],
            "name": page.get("name") or page["path"],
            "status": page.get("status", "todo"),
            "preview": page.get("preview") or page["path"],
            "screenshot": f"{site_runner.SCREENS_DIR}/{shot.name}" if shot.exists() else None,
            "screenshot_at": int(shot.stat().st_mtime) if shot.exists() else None,
        })
    status = (build or {}).get("status")
    check = site_runner.read_check(project_id)
    return {
        "exists": build is not None,
        "check": {"ok": check.get("ok", False), "checked_at": check.get("checked_at"), "final": bool(check.get("final")),
                  "api": check.get("api", 0), "problems": check.get("problems", [])}
        if check else None,
        "features": site_runner.read_features(project_id),
        "status": status,
        "pages": pages,
        "test_accounts": (build or {}).get("test_accounts", []),
        # The build split into small pieces, each checked before it passes (04-build "Build in small pieces").
        "pieces": [{"id": str(p.get("id", "")), "feature": str(p.get("feature") or ""), "title": str(p.get("title") or ""),
                    "passes": p.get("passes") is True}
                   for p in (build or {}).get("pieces") or [] if isinstance(p, dict) and p.get("id")],
        "open_questions": (build or {}).get("open_questions", []),
        "markdown": workspace.read_text(project_id, site_runner.BUILD_MD),
        "site_exists": (site_runner.site_path(project_id) / "package.json").exists(),
        "installed": (site_runner.site_path(project_id) / "node_modules").is_dir(),
        "preview": site_runner.previews.info(project_id),
        "errors": errors,
        "ready": status == "ready" and not errors and bool(pages) and all(p["status"] == "done" for p in pages),
    }


async def after_build(project_id: str, message: str) -> None:
    """After each successful build turn: start the preview for the owner and run the self-test
    unless the end-of-turn check just did (it also refreshes the page screenshots). The code goes
    to GitHub when the owner approves the work, as a pull request (pull_requests.save_website)."""
    try:
        if (site_runner.site_path(project_id) / "node_modules").is_dir():
            site_runner.previews.start(project_id)
            for _ in range(80):
                if site_runner.previews.info(project_id)["status"] in ("running", "failed", "stopped"):
                    break
                await asyncio.sleep(1.5)
            check = site_runner.read_check(project_id)
            # A quick check (a few pages) doesn't count: the screenshots and report must cover the whole site.
            if not check or "quick" in check or time.time() - float(check.get("checked_at") or 0) > 300:
                await asyncio.to_thread(site_runner.run_check, project_id)
    except Exception:  # the self-test is a help here, never a reason to fail the turn
        pass


async def save_to_github(project_id: str, message: str) -> dict | None:
    with Session(engine) as session:
        connection = session.get(GitHubConnection, project_id)
        if not connection:
            return None
        repo, token = connection.repo, secrets_store.decrypt(connection.encrypted_token)
    try:
        pushed = await asyncio.to_thread(github.push, site_runner.site_path(project_id), repo, token, message)
        error = None
    except github.GitHubError as exc:
        pushed, error = None, str(exc)
    with Session(engine) as session:
        connection = session.get(GitHubConnection, project_id)
        if connection:
            if pushed:
                connection.last_push_at, connection.last_commit = utcnow(), pushed["commit"]
            connection.last_error = error
            session.add(connection)
            session.commit()
    if error:
        raise github.GitHubError(error)
    return pushed


def deploy_artifact(project_id: str) -> dict:
    """Stage 5: what going online needs (from docs/05-deploy.json), the connections, and the last attempt."""
    raw = workspace.read_text(project_id, deploy_runner.DEPLOY_JSON)
    plan, errors = None, []
    if raw:
        try:
            plan = json.loads(raw)
        except json.JSONDecodeError as exc:
            errors.append(f"{deploy_runner.DEPLOY_JSON} is not valid JSON: {exc}")
    project_keys.fill_from_connections(project_id)  # e.g. SUPABASE_URL from the connected database
    with Session(engine) as session:
        row = session.get(Deployment, project_id)
        saved = json.loads(secrets_store.decrypt(row.encrypted_settings)) if row and row.encrypted_settings else {}
        deployment = {
            "status": row.status if row else "idle",
            "steps": json.loads(row.steps) if row else [],
            "url": row.url if row else None,
            "error": row.error if row else None,
            "has_log": bool(row and row.build_log),
            "started_at": row.started_at if row else None,
            "live_at": row.live_at if row else None,
            "first_account_email": row.first_account_email if row else None,
            "vercel_project": row.vercel_project_name if row else None,
            "offline_at": row.offline_at if row else None,
            # Live, and nothing new since: "Put my changes online" has nothing to do.
            "changes_waiting": deploy_runner.changes_waiting(project_id) if row and row.status == "live" else True,
        }
    settings_list = []
    for item in (plan or {}).get("env", []):
        if isinstance(item, dict) and item.get("name") and item.get("source") == "owner":
            # Settings are saved by name, so one the API and the website both read (listed once per
            # part) is one value: show it once, required if either part needs it.
            same = next((s for s in settings_list if s["name"] == item["name"]), None)
            if same:
                same["required"] = same["required"] or bool(item.get("required"))
                continue
            settings_list.append({
                "name": item["name"],
                "label": item.get("label") or item["name"],
                "purpose": item.get("purpose", ""),
                "help": item.get("help", ""),
                "required": bool(item.get("required")),
                "filled": bool(saved.get(item["name"])),
                "problem": None,
            })
    if any(s["filled"] for s in settings_list):
        # A saved value is tested against its service: "saved" should mean "works".
        problems = project_keys.service_problems(project_id)
        for s in settings_list:
            if s["filled"]:
                s["problem"] = problems.get(s["name"])
    status = (plan or {}).get("status")
    first_plan = (plan or {}).get("first_account") or {}
    made = project_keys.first_login(project_id)
    return {
        "exists": plan is not None,
        "status": status,
        "settings": settings_list,
        "first_account": bool(((plan or {}).get("first_account") or {}).get("needed")) and deploy_runner.uses_logins(project_id),
        # Stackee makes the live site's first login itself and keeps it (encrypted) to show the owner.
        "first_login": {
            "email": made["email"] if made else project_keys.planned_login_email(project_id, first_plan.get("role")),
            "created": bool(made and deployment["first_account_email"]),
            "kept": bool(made),
        },
        "has_database": deploy_runner.has_database(project_id),
        "markdown": workspace.read_text(project_id, deploy_runner.DEPLOY_MD),
        "deployment": deployment,
        "errors": errors,
        "ready": deployment["status"] == "live" and not errors,
    }


# Per implemented stage: how to read its output, and which file's hash approval records.
ARTIFACTS = {
    "01-scope": (scope_artifact, SCOPE_JSON),
    DATA_STAGE: (database_artifact, SCHEMA_JSON),
    DESIGN_STAGE: (design_artifact, TOKENS_JSON),
    BUILD_STAGE: (build_artifact, site_runner.BUILD_JSON),
    DEPLOY_STAGE: (deploy_artifact, deploy_runner.DEPLOY_JSON),
}


def _unapproved_work(session: Session, project_id: str, key: str) -> bool:
    """The bot is working, or finished work after its last approval that the owner hasn't approved."""
    state = get_stage_state(session, project_id, key)
    if state.status == "approved":
        return False
    runs = session.exec(select(Run).where(Run.project_id == project_id, Run.stage_key == key,
                                          Run.status.in_(("running", "succeeded")))).all()
    since = state.approved_at
    return any(r.status == "running" or since is None or (r.finished_at or r.started_at) > since for r in runs)


def require_earlier_approved(session: Session, project_id: str, stage_key: str) -> None:
    """A later stage waits while an earlier one is reopened: it builds on that stage's outputs.
    On a team the owner wired, "earlier" means the bots wired into this one (directly or through
    others); bots with no line between them don't wait for each other."""
    wired = lead.upstream(session.get(Project, project_id), stage_key)
    for key in sorted((wired or set()) - set(STAGES_BY_KEY)):
        # A bot the owner made waits only for work there is: a bot before it that never ran, or whose
        # latest work is approved, holds nothing back (a Bug fixer asked for a small change goes ahead).
        if custom_bots.is_custom(project_id, key) and _unapproved_work(session, project_id, key):
            name = (custom_bots.look(session.get(Project, project_id), key) or {}).get("name") or "A bot before it"
            raise HTTPException(409, f"{name}'s work isn't approved yet. Approve it first: this bot builds on it.")
    if stage_key not in STAGES_BY_KEY:  # a bot the owner made: only the wiring says what it waits for
        if wired:
            for key in sorted(wired & set(STAGES_BY_KEY)):
                if get_stage_state(session, project_id, key).status != "approved":
                    raise HTTPException(409, f"{STAGES_BY_KEY[key].title} isn't approved yet. Approve it first: this bot builds on it.")
        return
    order = STAGES_BY_KEY[stage_key].order
    # A static UI has no database of its own: Database Design can stay open while it is built.
    # A landing page needs no database either.
    skip = ({"02-database"} if order >= STAGES_BY_KEY[BUILD_STAGE].order
            and read_setup(project_id)["setup"] in ("static_external", "landing") else set())
    for earlier in STAGES:
        if earlier.key in skip or earlier.key == stage_key:
            continue
        before = earlier.key in wired if wired is not None else earlier.order < order
        if before and get_stage_state(session, project_id, earlier.key).status != "approved":
            raise HTTPException(409, f"{earlier.title} was reopened. Finish and approve it first: this step builds on it.")


def open_for_lead(session: Session, project_id: str, stage_key: str) -> None:
    """The lead gives a bot a task: its stage opens. A finished one reopens, since the owner asked
    for a change to it (its approval comes again when the bot is done)."""
    state = get_stage_state(session, project_id, stage_key)
    if state.status == "active":
        return
    if stage_key == DESIGN_STAGE and (workspace.workspace_path(project_id) / DESIGN_SKIP_JSON).exists():
        raise HTTPException(409, "UI design was skipped for this landing page, so there's nothing to design.")
    state.status, state.approved_at = "active", None
    session.add(state)
    session.commit()
    sync_pipeline_file(session, project_id)


def require_setup_database(session: Session, project_id: str) -> None:
    info = setup_info(session, project_id)
    if info["needs_database"] and not info["database_ready"]:
        raise HTTPException(409, "This setup needs a database. Finish Database Design with a database first.")
    if info["needs_service"]:
        raise HTTPException(409, "Add the address of the API your pages should call first.")


def implemented_stage(stage_key: str, project_id: str | None = None):
    if project_id and stage_key not in STAGES_BY_KEY:
        custom = custom_bots.stage(project_id, stage_key)  # a bot the owner made, from its settings
        if custom:
            return custom
    stage = STAGES_BY_KEY.get(stage_key)
    if not stage or not stage.implemented or stage_key not in ARTIFACTS:
        raise HTTPException(400, "This stage is not available yet")
    return stage


def artifact_reader(project_id: str, stage_key: str):
    """(read the bot's output, the file its approval is recorded against): Stackee's own bots' from
    ARTIFACTS, a custom bot's from its folder."""
    return ARTIFACTS[stage_key] if stage_key in ARTIFACTS else custom_bots.reader(stage_key)


# ---------- routes ----------

class LanguageBody(BaseModel):
    language: str


@app.get("/api/language")
def get_language():
    """The language the owner uses Stackee in: "en" or "ko" (owner_lang.py)."""
    from . import owner_lang

    return {"language": owner_lang.get()}


@app.put("/api/language")
def put_language(body: LanguageBody):
    from . import owner_lang

    try:
        return {"language": owner_lang.set_(body.language)}
    except ValueError as exc:
        raise HTTPException(400, str(exc))


@app.get("/api/ping")
def ping():
    """Whether the server answers at all (the app's reconnecting notice checks this every few seconds)."""
    return {"ok": True}


@app.get("/api/busy")
def busy_now():
    """What would be cut off by restarting the server now: bots mid-task, a lead deciding, the Chief
    answering, a command on the owner's server. scripts/restart-backend.ps1 waits until it's empty."""
    from .db import ServerCommand

    busy: list[str] = []
    with Session(engine) as s:
        names = {p.id: p.name for p in s.exec(select(Project)).all()}
        for run in s.exec(select(Run).where(Run.status == "running")).all():
            busy.append(f"{names.get(run.project_id, run.project_id)}: {run.stage_key} is working")
        for project_id in names:
            if lead.busy(project_id):
                busy.append(f"{names[project_id]}: the lead is deciding")
        if s.exec(select(ServerCommand).where(ServerCommand.status == "running")).first():
            busy.append("A command is running on your server")
    if chief.busy():
        busy.append("The Chief is answering")
    return {"idle": not busy, "busy": busy}


@app.get("/api/health")
def health():
    try:
        binary = claude_binary()
        version = subprocess.run([binary, "--version"], capture_output=True, text=True, timeout=20).stdout.strip()
        return {"ok": True, "claude": binary, "version": version}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


# ---------- Google Stitch: an optional second designer for UI Design ----------

class StitchKey(BaseModel):
    key: str = PydanticField(min_length=1, max_length=500)


@app.get("/api/stitch")
def get_stitch():
    return stitch.status()


@app.put("/api/stitch")
async def connect_stitch(body: StitchKey):
    """Checks the key with Stitch itself before keeping it (encrypted, never shown again)."""
    try:
        return await asyncio.to_thread(stitch.connect, body.key)
    except stitch.StitchError as exc:
        raise HTTPException(400, str(exc)) from None


@app.delete("/api/stitch")
def disconnect_stitch():
    return stitch.disconnect()


# ---------- which Claude account the AI runs use ----------

def pasted_token(text: str) -> str:
    """The token from what was pasted: from "sk-ant-" on, joined with the following lines while they
    only continue it (the terminal wraps it); a blank line or ordinary words end it."""
    start = text.find("sk-ant-")
    if start < 0:
        return ""
    lines = text[start:].splitlines()
    token = lines[0].strip().split()[0] if lines[0].strip() else ""
    for line in lines[1:]:
        piece = line.strip()
        if not piece or not re.fullmatch(r"[A-Za-z0-9_\-]+", piece):
            break
        token += piece
    return token


class AddClaudeAccount(BaseModel):
    name: str = PydanticField(min_length=1, max_length=120)
    # Generous: a paste from the terminal can carry line breaks or the text around the token.
    token: str = PydanticField(min_length=1, max_length=5000)


class ChooseClaudeAccount(BaseModel):
    id: str | None = None  # None: this computer's own Claude Code login


@app.get("/api/claude/accounts")
def get_claude_accounts(session: Session = Depends(get_session)):
    return claude_accounts.overview(session)


@app.post("/api/claude/accounts")
async def add_claude_account(body: AddClaudeAccount, session: Session = Depends(get_session)):
    name = body.name.strip()
    # The terminal wraps the long token over several lines: join them, then take the token itself
    # (whatever else was copied with it).
    found = re.search(r"sk-ant-[A-Za-z0-9_\-]{20,}", pasted_token(body.token))
    if not name:
        raise HTTPException(400, "Give the account a name, e.g. your email.")
    if not found and openai_accounts.KEY.search("".join(body.token.split())):
        raise HTTPException(400, "That's an OpenAI key. Add it under OpenAI accounts instead.")
    if not found:
        raise HTTPException(400, "That doesn't look like a Claude token or API key. Paste the token `claude setup-token` prints, "
                                 "or an API key from console.anthropic.com (both start with sk-ant-).")
    token = found.group(0)
    if any(a.name.lower() == name.lower() for a in session.exec(select(ClaudeAccount)).all()):
        raise HTTPException(409, f"There is already an account called {name}.")
    problem = await asyncio.to_thread(claude_accounts.check_token, token)
    if problem:
        raise HTTPException(400, problem)
    session.add(ClaudeAccount(name=name, encrypted_token=secrets_store.encrypt(token), hint=token[-4:],
                              kind=claude_accounts.kind_of(token)))
    session.commit()
    return claude_accounts.overview(session)


class ClaudeSignInCode(BaseModel):
    code: str = PydanticField(min_length=1, max_length=2000)


@app.post("/api/claude/signin")
async def start_claude_signin():
    """Sign in to a Claude subscription without a terminal (app/claude_signin.py): returns the claude.ai link."""
    try:
        return await asyncio.to_thread(claude_signin.start)
    except RuntimeError as e:
        raise HTTPException(400, str(e))


@app.post("/api/claude/signin/{signin_id}")
async def finish_claude_signin(signin_id: str, body: ClaudeSignInCode, session: Session = Depends(get_session)):
    """The code claude.ai showed: the account is saved (encrypted) and, when none is picked yet, used."""
    try:
        token = await asyncio.to_thread(claude_signin.finish, signin_id, body.code)
    except LookupError as e:
        raise HTTPException(404, str(e))
    except ValueError as e:
        raise HTTPException(400, str(e))
    accounts = session.exec(select(ClaudeAccount)).all()
    names = {a.name.lower() for a in accounts}
    name = next(n for n in (f"My Claude account{f' {i}' if i > 1 else ''}" for i in range(1, 100)) if n.lower() not in names)
    session.add(ClaudeAccount(name=name, encrypted_token=secrets_store.encrypt(token), hint=token[-4:], kind="token",
                              active=not any(a.active for a in accounts)))
    session.commit()
    return claude_accounts.overview(session)


@app.delete("/api/claude/signin/{signin_id}")
def cancel_claude_signin(signin_id: str):
    claude_signin.cancel(signin_id)
    return {"ok": True}


@app.put("/api/claude/accounts/active")
def choose_claude_account(body: ChooseClaudeAccount, session: Session = Depends(get_session)):
    accounts = session.exec(select(ClaudeAccount)).all()
    if body.id and not any(a.id == body.id for a in accounts):
        raise HTTPException(404, "That account no longer exists")
    for account in accounts:
        account.active = account.id == body.id
        session.add(account)
    session.commit()
    return claude_accounts.overview(session)


@app.delete("/api/claude/accounts/{account_id}")
def remove_claude_account(account_id: str, session: Session = Depends(get_session)):
    account = session.get(ClaudeAccount, account_id)
    if not account:
        raise HTTPException(404, "That account no longer exists")
    session.delete(account)  # if it was the active one, runs go back to this computer's login
    session.commit()
    return claude_accounts.overview(session)


# ---------- which account each bot runs on ----------

class ChooseBotAccount(BaseModel):
    bot: str = PydanticField(min_length=1, max_length=64)
    # A Claude account's id, "computer" (this computer's login), "openai:codex" (this computer's Codex
    # login), "openai:<id>" (an OpenAI account), or None: the active Claude account.
    account_id: str | None = None


@app.get("/api/projects/{project_id}/bot-accounts")
def get_bot_accounts(project_id: str, session: Session = Depends(get_session)):
    project = session.get(Project, project_id)
    if not project:
        raise HTTPException(404, "Team not found")
    return {"accounts": claude_accounts.bot_accounts(project), "limited": _limited_accounts(session)}


def _limited_accounts(session: Session) -> dict[str, str]:
    """Accounts at their usage limit right now: account id -> when it lifts ("" unknown)."""
    by_name = claude_accounts.limited()
    if not by_name:
        return {}
    ids = ["computer", openai_accounts.COMPUTER_ID]
    ids += [a.id for a in session.exec(select(ClaudeAccount)).all()]
    ids += [openai_accounts.PREFIX + a.id for a in session.exec(select(OpenAIAccount)).all()]
    out = {}
    for account_id in ids:
        name = claude_accounts.label_of(account_id)
        if name in by_name:
            out[account_id] = by_name[name]
    return out


def _check_account(session: Session, account_id: str | None) -> None:
    if openai_accounts.is_openai(account_id):
        if account_id != openai_accounts.COMPUTER_ID and not session.get(OpenAIAccount, account_id[len(openai_accounts.PREFIX):]):
            raise HTTPException(404, "That account no longer exists")
    elif account_id not in (None, "computer") and not session.get(ClaudeAccount, account_id):
        raise HTTPException(404, "That account no longer exists")


class SwitchBotAccount(BaseModel):
    bot: str = PydanticField(min_length=1, max_length=64)
    to: str = PydanticField(min_length=1, max_length=80)


@app.post("/api/projects/{project_id}/bot-accounts/switch")
def switch_bot_account(project_id: str, body: SwitchBotAccount, session: Session = Depends(get_session)):
    """Move a bot off the account it runs on (one at its limit, say) to `to`, and with it every bot of
    the project on that same account: the lead when the bot follows it (and so the whole team that
    follows the lead), and the bots set to that account themselves."""
    project = session.get(Project, project_id)
    if not project:
        raise HTTPException(404, "Team not found")
    _check_account(session, body.to)
    default = claude_accounts.default_id()
    accounts = claude_accounts.bot_accounts(project)
    lead_now = accounts.get(claude_accounts.LEAD) or default
    stuck = claude_accounts.effective(project, body.bot) or default
    if stuck == body.to:
        return {"accounts": accounts, "moved": []}
    moved = []
    if lead_now == stuck:
        accounts[claude_accounts.LEAD] = body.to
        moved.append(claude_accounts.LEAD)
    lead_after = accounts.get(claude_accounts.LEAD) or default
    for key, account_id in list(accounts.items()):
        if key != claude_accounts.LEAD and account_id == stuck:
            if lead_after == body.to:
                accounts.pop(key)  # back to following the lead, which is on the new account now
            else:
                accounts[key] = body.to
            moved.append(key)
    project.bot_accounts = json.dumps(accounts) if accounts else None
    session.add(project)
    session.commit()
    return {"accounts": accounts, "moved": moved}


@app.put("/api/projects/{project_id}/bot-accounts")
def choose_bot_account(project_id: str, body: ChooseBotAccount, session: Session = Depends(get_session)):
    project = session.get(Project, project_id)
    if not project:
        raise HTTPException(404, "Team not found")
    account_id = body.account_id
    _check_account(session, account_id)
    accounts = claude_accounts.bot_accounts(project)
    if body.account_id:
        accounts[body.bot] = body.account_id
    else:
        accounts.pop(body.bot, None)
    project.bot_accounts = json.dumps(accounts) if accounts else None
    session.add(project)
    session.commit()
    return {"accounts": accounts}


class EnhanceInstructions(BaseModel):
    name: str = PydanticField(min_length=1, max_length=120)
    does: str = PydanticField(default="", max_length=300)
    brief: str = PydanticField(min_length=3, max_length=4000)
    bot: str = PydanticField(default="", max_length=64)


@app.post("/api/projects/{project_id}/enhance-instructions")
async def enhance_instructions(project_id: str, body: EnhanceInstructions, session: Session = Depends(get_session)):
    """A bot's extra instructions written out from the owner's brief idea (a suggestion: the owner
    keeps, edits or discards it)."""
    project = session.get(Project, project_id)
    if not project:
        raise HTTPException(404, "Team not found")
    account = claude_accounts.effective(project, body.bot) if body.bot else None
    try:
        text = await asyncio.to_thread(instruction_helper.enhance, body.name, body.does, body.brief,
                                       project.name, account)
    except instruction_helper.HelperError as exc:
        raise HTTPException(502, str(exc))
    return {"instructions": text}


# ---------- the lead: the owner talks to it, it runs the team ----------

class TeamSkill(BaseModel):
    """A SKILL.md the owner added to a bot (only the ones switched on are sent)."""
    name: str = PydanticField(min_length=1, max_length=64)
    body: str = PydanticField(min_length=1, max_length=20_000)


class TeamBot(BaseModel):
    key: str = PydanticField(min_length=1, max_length=64)
    name: str = PydanticField(default="", max_length=120)
    does: str = PydanticField(default="", max_length=300)
    wave: int = 0  # its step in the wiring (1 = first after the lead); 0 = not connected
    connected: bool = False
    # The bots wired into this one on the canvas (it starts after them). None: not sent (an older page).
    needs: list[str] | None = PydanticField(default=None, max_length=40)
    approval: Literal["ask", "auto"] = "ask"
    notes: str = PydanticField(default="", max_length=8000)
    # Built-in skills the owner turned off for this bot (bot_skills.BUILT_IN ids), and their own skills.
    skills_off: list[str] = PydanticField(default_factory=list, max_length=20)
    skills: list[TeamSkill] = PydanticField(default_factory=list, max_length=12)


class TeamConfig(BaseModel):
    mode: Literal["sequence", "lead", "both"] = "both"
    bots: list[TeamBot] = PydanticField(default_factory=list, max_length=40)
    # The team view as the owner laid it out (canvas, wiring, bot settings: names of keys only, never
    # their values), kept here so every browser shows the same team. None: not sent (keep what's saved).
    view: dict | None = None


TEAM_VIEW_MAX = 400_000  # bytes of JSON


class LeadMessage(BaseModel):
    content: str = PydanticField(min_length=1, max_length=8000)
    # Files uploaded first with POST /chat-files: passed on with the lead's first handoff.
    attachments: list[str] = PydanticField(default_factory=list, max_length=10)


@app.put("/api/projects/{project_id}/team")
async def set_team(project_id: str, body: TeamConfig, session: Session = Depends(get_session)):
    """The team as the owner wired it on the canvas, so the lead can run it."""
    project = get_project(session, project_id)
    data = body.model_dump()
    if data["view"] is None:
        data["view"] = lead.view(project)
    elif len(json.dumps(data["view"])) > TEAM_VIEW_MAX:
        raise HTTPException(413, "The team layout is too large to save")
    # The bots' names as they were, so a bot taken off the team is still named in the lead's note.
    known = {b["key"]: b.get("name") or b["key"] for b in lead.config(project)["bots"]}
    project.team_config = json.dumps(data)
    session.add(project)
    session.commit()
    lead.team_changed(project_id, known)
    return lead.info(project_id)


@app.get("/api/projects/{project_id}/team")
def get_team(project_id: str, session: Session = Depends(get_session)):
    """The team as saved: what the lead runs, and the layout every browser opens the team view with."""
    project = get_project(session, project_id)
    return {**lead.config(project), "view": lead.view(project)}


# ---------- Templates: one project's pipeline, saved to start others with ----------

class SaveTemplate(BaseModel):
    project_id: str = PydanticField(min_length=1, max_length=32)
    name: str = PydanticField(min_length=1, max_length=120)
    description: str = PydanticField(default="", max_length=500)


class EditTemplate(BaseModel):
    name: str | None = PydanticField(default=None, min_length=1, max_length=120)
    description: str | None = PydanticField(default=None, max_length=500)


class WorkflowSkill(BaseModel):
    name: str = PydanticField(min_length=1, max_length=120)
    description: str = PydanticField(default="", max_length=1000)
    body: str = PydanticField(min_length=1, max_length=100_000)


class WorkflowBot(BaseModel):
    """One bot of a workflow made on the Workflows page: its look, instructions, tools and skills."""
    # Kept when the bot comes from a developer team (agent-github hangs off the lead there too).
    id: str = PydanticField(default="", max_length=60, pattern=r"^(agent-[a-z0-9-]+)?$")
    name: str = PydanticField(min_length=1, max_length=80)
    does: str = PydanticField(default="", max_length=300)
    color: str = PydanticField(default="#7c5cf0", max_length=16, pattern=r"^#[0-9a-fA-F]{3,8}$")
    icon: str = PydanticField(default="sparkle", max_length=32)
    character: str = PydanticField(default="", max_length=24)
    notes: str = PydanticField(default="", max_length=20_000)
    tools: dict[str, bool] = PydanticField(default_factory=dict)
    skills: list[WorkflowSkill] = PydanticField(default_factory=list, max_length=20)
    approval: Literal["ask", "auto"] = "ask"


class NewWorkflow(BaseModel):
    name: str = PydanticField(min_length=1, max_length=120)
    description: str = PydanticField(default="", max_length=500)
    bots: list[WorkflowBot] = PydanticField(min_length=1, max_length=12)


# Stackee's own pipeline, always listed first: the five built-in bots, one after another, each
# waiting for the owner's approval. It isn't stored, so it can't be renamed or deleted.
BUILT_IN_TEMPLATE = "gagesite"
BUILT_IN_BOTS = [
    ("01-scope", "Scope analyst", "agrees what to build"),
    ("02-database", "Data architect", "designs the database"),
    ("03-design", "UI designer", "designs every page"),
    ("04-build", "Build team", "builds the website"),
    ("05-deploy", "Ship Bot", "puts it online"),
]


def _website_team(keys: list[str]) -> str:
    """The team config for Stackee's website bots `keys`, in a row, each waiting for the one before."""
    names = {key: (name, does) for key, name, does in BUILT_IN_BOTS}
    bots = [{"key": key, "name": names[key][0], "does": names[key][1], "wave": i + 1, "connected": True,
             "needs": keys[max(0, i - 1):i], "approval": "ask", "notes": "", "skills_off": [], "skills": []}
            for i, key in enumerate(keys)]
    # Laid out as the team view's "usual team": the lead on top, the bots in a row below it.
    middle = (len(keys) - 1) / 2
    canvas = {"nodes": {"lead": {"x": 0, "y": 0}, **{key: {"x": round((i - middle) * 290), "y": 260} for i, key in enumerate(keys)}},
              "edges": [{"from": "lead" if i == 0 else keys[i - 1], "to": key} for i, key in enumerate(keys)]}
    return json.dumps({"mode": "both", "bots": bots, "view": {"canvas": canvas}})


def built_in_template() -> Template:
    return Template(
        id=BUILT_IN_TEMPLATE, name="Website builder",
        description="Five bots build your website step by step: plan, database, design, build and put it online. "
                    "Each step waits for your OK.",
        created_at=utcnow(), source_name=None, start="{}",
        team_config=_website_team([key for key, _, _ in BUILT_IN_BOTS]))


QUICK_TEMPLATE = "quick-build"


def quick_template() -> Template:
    """A small website or app built in one go (docs/plans/fast-path.md): the plan, then the Build team
    designs the data and a clean look itself, then Ship Bot. No Database Design or UI Design steps."""
    return Template(
        id=QUICK_TEMPLATE, name="Quick build",
        description="For a small website or app: three bots agree the plan with you, build it in one go and put it "
                    "online. Much faster and cheaper than the full team; add UI Design later for a standout look.",
        created_at=utcnow(), source_name=None, start="{}",
        team_config=_website_team(["01-scope", "04-build", "05-deploy"]))


# Built-in pipelines of bots the owner could make themselves (custom bots), ready to use.
_GITHUB = {"id": "agent-github", "name": "GitHub bot", "color": "#0f766e", "icon": "github", "character": "pebble",
           "does": "copies your repository in, and saves changes back to GitHub with your OK"}
_REVIEWER = {"id": "agent-reviewer", "name": "Code reviewer", "color": "#e2533c", "icon": "bug", "character": "bolt",
             "does": "analyses the features and reports the bugs"}
_FIXER = {"id": "agent-fixer", "name": "Bug fixer", "color": "#5b6cff", "icon": "code", "character": "sprout",
          "does": "fixes the bugs on the reviewer's task board"}
GITHUB_NOTES = 'You look after the owner\'s GitHub repository. Stackee copies it into repo/ and does all git work; the note in your message says what it just did.\n\nOn a task to bring the code in or update it: read repo/ and write your report: what the project is, its languages and frameworks, how it\'s organised (the main folders and what they hold), how to run and test it (from its README and config files), and its state (branch, latest commit). Your task board lists the project\'s main parts, one item each (kind "area", status "done", with the folder in file).\n\nOn a task to save changes to GitHub: describe the changes listed in your message in your report, and write push.json with a clear one-line commit message and a short summary for the owner. The owner\'s approval of your work saves them the way the owner set for the repository: a pull request from a new branch by default, a push straight to the branch, or not at all (clone only: then don\'t write push.json). Never save changes your task didn\'t ask for, and never change the code yourself.'
REVIEW_NOTES = 'Review the code in repo/. Read the GitHub bot\'s overview first when it has written one (its report.md under docs/bots/).\n\n1. Feature analysis: what the project does, feature by feature: what each one is for, how it works, where its code lives, and how complete it is. Each feature is an item on your board, kind "feature" (status "done" when it works, "open" when it\'s unfinished or broken).\n2. Bug report: read the code carefully for bugs and risks: wrong logic, crashes and unhandled errors, security problems (secrets in the code, injection, missing permission checks), data loss, broken edge cases. Your secure-coding skill is the checklist for security and error handling: go through every section of it for the code that handles sign-in, permissions, input, errors, secrets and sensitive data. Each one is an item, kind "bug" or "risk", with a priority (high: breaks something or is unsafe; medium; low), the file and line, what\'s wrong, how to see it happen, and the fix you suggest.\n\nReport only what you can point to in the code, and say how sure you are when you can\'t be certain. Never change the code. Your report starts with a short summary: the project in two lines, how many features, and the bugs by priority.'
FIX_NOTES = 'Fix the open bugs and risks on the Code reviewer\'s task board (its output.json), most important first. For each one: read the code around it, make the smallest correct fix in repo/, and add an item to your board with the same title, source set to the reviewer\'s item id, status "done" and a note on what you changed, or "wont_do" with the reason when the fix needs the owner\'s decision or is too risky. Change nothing else. Never save to GitHub yourself: when the owner wants the fixes saved, the GitHub bot does it, with their OK.'


ENGINEERING_SKILLS = settings.pipeline_dir / "agents" / "engineering"


def _skill(name: str) -> dict:
    """One of the engineering skills (pipeline/agents/engineering/<name>.md), as a bot's own skill. A name with a
    folder ("erp/erpnext-setup") is read from that folder of pipeline/agents instead."""
    path = (settings.pipeline_dir / "agents" / f"{name}.md") if "/" in name else (ENGINEERING_SKILLS / f"{name}.md")
    body = path.read_text(encoding="utf-8")
    name = name.rsplit("/", 1)[-1]
    found = re.search(r"^description:\s*(.+)$", body, re.MULTILINE)
    return {"id": f"skill-{name}", "name": name, "description": found.group(1).strip() if found else "",
            "body": body, "enabled": True}


def _makes_images(tools: dict) -> bool:
    return bool(tools.get("images")) and not tools.get("code")


def _custom_template(template_id: str, name: str, description: str, chain: list[tuple],
                     on_lead: tuple[str, ...] = ()) -> Template:
    """A pipeline of custom bots, one after another: (look, instructions, switches, approval) each, and
    optionally the names of the skills it comes with (pipeline/agents/engineering).

    A GitHub bot at the start hangs off the lead on its own, beside the chain rather than in front of
    it: the lead calls it whenever it's needed (copy the code in, bring it up to date, save the fixes as
    a pull request), and the chain never waits for it. Stackee copies the code in before any bot with
    the GitHub switch runs, so nothing depends on the GitHub bot going first. The bots in `on_lead` hang
    off the lead the same way: helpers the lead calls when a request needs them, outside the chain."""
    keys = [look["id"] for look, *_ in chain]
    alone = ({keys[0]} if len(keys) > 1 and keys[0] == _GITHUB["id"] else set()) | set(on_lead)
    line = [k for k in keys if k not in alone]  # the chain, in order

    def before(key: str) -> list[str]:
        if key in alone:
            return []
        i = line.index(key)
        return [line[i - 1]] if i else []

    skills = {link[0]["id"]: [_skill(n) for n in link[4]] for link in chain if len(link) > 4 and link[4]}
    bots = [{"key": key, "name": look["name"], "does": look["does"],
             "wave": 1 if key in alone else line.index(key) + 1, "connected": True,
             "needs": before(key), "approval": approval, "notes": notes, "skills_off": [],
             "skills": [{"name": k["name"], "body": k["body"]} for k in skills.get(key, [])]}
            for key, (look, notes, _tools, approval, *_) in zip(keys, chain)]
    view = {
        "custom": [{**look, "after": (before(look["id"]) or [""])[0]} for look, *_ in chain],
        "notes": {look["id"]: notes for look, notes, *_ in chain},
        "tools": {look["id"]: tools for look, _n, tools, *_ in chain},
        "approval": {look["id"]: approval for look, _n, _t, approval, *_ in chain},
        "skills": skills,
        # Reading and fixing code takes the careful model and room to work; the GitHub bot only describes,
        # and an image bot mostly writes prompts.
        "models": {look["id"]: "sonnet" if look["id"] == "agent-github" or _makes_images(tools) else "opus"
                   for look, _n, tools, *_ in chain},
        "turns": {look["id"]: 30 if look["id"] == "agent-github" else 60 if _makes_images(tools) else 150
                  for look, _n, tools, *_ in chain},
        # An image bot always makes its images with OpenAI's newest image model, through the API.
        "imageModels": {look["id"]: image_tool.MODELS[0] for look, _n, tools, *_ in chain if _makes_images(tools)},
        "canvas": {"nodes": {"lead": {"x": 0, "y": 0}, **{key: {"x": (i - (len(keys) - 1) / 2) * 290, "y": 260}
                                                          for i, key in enumerate(keys)}},
                   "edges": [{"from": (before(key) or ["lead"])[0], "to": key} for key in keys]},
    }
    return Template(id=template_id, name=name, description=description, created_at=utcnow(), source_name=None,
                    start="{}", team_config=json.dumps({"mode": "both", "bots": bots, "view": view}))


def github_review_template() -> Template:
    return _custom_template(
        "github-review", "GitHub code review",
        "Connect a GitHub repository: the GitHub bot copies it in, and the Code reviewer writes a feature "
        "analysis and a bug report, with a task board you can download.",
        [(_GITHUB, GITHUB_NOTES, {"github": True, "code": False}, "auto"),
         (_REVIEWER, REVIEW_NOTES, {"github": True, "code": False}, "ask", ["secure-coding"])])


def github_fix_template() -> Template:
    return _custom_template(
        "github-fix", "GitHub review and fix",
        "The code review, then the Bug fixer fixes the bugs it found. The GitHub bot saves the fixes back "
        "to GitHub when you say so, after your OK.",
        [(_GITHUB, GITHUB_NOTES, {"github": True, "code": False}, "auto"),
         (_REVIEWER, REVIEW_NOTES, {"github": True, "code": False}, "ask", ["secure-coding"]),
         (_FIXER, FIX_NOTES, {"github": True, "code": True}, "ask")])


# The engineering team: map the system, reproduce, change, verify. Each step proves its work.
_MAPPER = {"id": "agent-mapper", "name": "System mapper", "color": "#0c8a8a", "icon": "map", "character": "wisp",
           "does": "maps the code, its data, APIs, screens and the contracts between them"}
_REPRODUCER = {"id": "agent-reproducer", "name": "Bug reproducer", "color": "#e2533c", "icon": "bug", "character": "fuzz",
               "does": "turns a bug report into a failing test and finds the likely cause"}
_ENGINEER = {"id": "agent-engineer", "name": "Change engineer", "color": "#5b6cff", "icon": "wrench", "character": "sprout",
             "does": "fixes the root cause or makes changes across database, API and screens"}
_VERIFIER = {"id": "agent-verifier", "name": "Change verifier", "color": "#7c5cf0", "icon": "verified", "character": "bolt",
             "does": "re-runs the checks and says Verified or Not verified, with proof"}
_CHECKS_NOTE = ('With your computer (your `run` tool), run the tests, type check, lint and build yourself, and quote '
                'the results. The commands listed under your "Use a computer" switch are the checks to run before '
                'you report; when none are listed, find them in the "How to run and check it" part of '
                'docs/system-map.md and say in your report which ones the owner should add. Without a computer, '
                'run only the listed commands, and do the rest of your work by reading.')
MAPPER_NOTES = ('Build the shared system map of the code in repo/, following your system-map skill, in '
                'docs/system-map.md. Read the GitHub bot\'s overview first when it has written one (its report.md under docs/bots/). The other bots read your map before '
                'they change anything, so be exact and mark what you are unsure of. In your report, list the '
                'commands the owner should put under "Run checks" for the other bots (test, type check, lint, '
                'build), each with the folder it runs from. Never change the code.')
REPRODUCER_NOTES = ('Reproduce the bug in the owner\'s message (or, without one, the open bugs on the task boards), '
                    'following your reproduce-first skill. Read docs/system-map.md first. You may only add test '
                    'files in repo/: never change the application code, its configuration or existing tests. '
                    'End with a root-cause hypothesis and the evidence for it. ' + _CHECKS_NOTE)
ENGINEER_NOTES = ('Make the change the owner asks for, or fix the bugs the Bug reproducer reproduced, most important '
                  'first. Read docs/system-map.md and the reproducer\'s board first. For a bug, follow your '
                  'root-cause-fix skill; for a change that crosses database, API and screens, follow your '
                  'cross-layer-change skill and write the impact analysis and rollback plan before editing. Keep '
                  'each change small, keep types and contracts in sync, and update the map. Never drop data or '
                  'remove an API others use without the owner\'s OK, and never save to GitHub yourself: the GitHub '
                  'bot does it with the owner\'s OK. ' + _CHECKS_NOTE)
VERIFIER_NOTES = ('Check the changes the bots before you made, following your verify-with-evidence skill: read the '
                  'diff, re-run the reproduction, run every check, look at the neighbours the map lists and the '
                  'affected screens. When nothing was changed (after a review, say), test the project as it is: run '
                  'every check, try the main screens, and confirm or rule out each bug the reviewer reported. Trust '
                  'no claim you did not check yourself. Never change the code. End your report with Verified or '
                  'Not verified and the evidence. ' + _CHECKS_NOTE)


_DOCKER = {"id": "agent-docker", "name": "Docker builder", "color": "#2563eb", "icon": "package", "character": "mochi",
           "does": "reads the code and prepares its Dockerfiles, compose file and .gitignore"}
DOCKER_NOTES = ('Prepare the project in repo/ to run in Docker, following your containerize skill: read it as it is '
                '(the system map first when there is one), then write or improve a Dockerfile for each service, '
                'docker-compose.yml with the services it depends on, .dockerignore, .env.example (names only) and the '
                '.gitignore. Base every choice on the project\'s own files and name them in your report. Never change '
                'the application code, never open or copy a .env file\'s values, and never save to GitHub yourself: '
                'the GitHub bot does it with the owner\'s OK. ' + _CHECKS_NOTE)

_IMAGER = {"id": "agent-imager", "name": "Image maker", "color": "#d9468f", "icon": "image", "character": "mochi",
           "does": "makes pictures with OpenAI's image model: illustrations, product shots, banners, icons"}
IMAGER_NOTES = ('Make the images the owner or the lead asks for with your generate_images tool, which uses OpenAI\'s '
                'image model. Before you make anything, read what the project already has (docs/, the design or '
                'brand notes, the pages the images are for) so the images fit its style, colours and audience. Write '
                'each prompt in full: the subject, the setting, the style, the composition, the light and the mood, '
                'and any text that must appear, spelled exactly. Pick the size for where it goes (1536x1024 for '
                'banners and heroes, 1024x1536 for tall posters, 1024x1024 otherwise) and make one image first; make '
                'more only when asked for choices. Look at each image you make and make it again when it is wrong. '
                'Never copy a real brand\'s logo or a living artist\'s style, and never make pictures of real people. '
                'Facts only the owner knows (the brand, the product, who it is for) come from the owner: ask. In '
                'report.md, list every image with its prompt and where it is meant to go.')

# Two bots for a website team (the Chief puts them in every website team with a UI designer): the Design
# researcher before the UI designer, the Image maker after it, before the Build team.
_DESIGN_RESEARCH = {"id": "agent-design-research", "name": "Design researcher", "color": "#7c3aed", "icon": "sparkle",
                    "character": "mochi",
                    "does": "finds 4-5 popular human-made designs for this kind of website on Dribbble, for the design to follow"}
DESIGN_RESEARCH_NOTES = (
    'Find the human-made designs this website should learn from, before anything is designed. Read the plan '
    '(docs/01-scope.json: the business, the kind of website, its pages) and docs/memory.md when it exists.\n'
    '1. The real product first. When the website is a software product or tool modelled on a real product (the '
    'owner named one, as in "like Overleaf", or the plan names the product it follows), open that product in your '
    'browser and screenshot its real working screens: the main one, plus one or two that matter for this plan. Most '
    'of these sit behind a sign-in. Then never settle for its help pages, blog posts or marketing pictures: call '
    'hand_to_owner and ask the owner in plain words to sign in to their own account in your browser so you can see '
    'the real screens (they type their own details; you never type a password, create an account or accept terms '
    'for them), and carry on once they have. When the owner has no account, says no or doesn\'t answer, say so in '
    'references.md and use the public pages that show the real interface largest, each marked "public page, not '
    'the real screen".\n'
    '2. In your browser, open Dribbble\'s most popular web designs for this kind of business, for example '
    'https://dribbble.com/search/shots/popular/web-design?q=flower-shop-website and a second wording ("florist '
    'landing page"). Close pop-ups and cookie banners (pick "Reject all" or "Necessary only"). Don\'t sign in to '
    'design galleries, and never try to get past a bot check or CAPTCHA: if Dribbble shows one, use '
    'https://www.awwwards.com, https://land-book.com or https://godly.website instead, the same way. Pinterest '
    'needs a sign-in: skip it. For a software product, also look beyond its own category at well-designed products '
    'its users already like for the same kind of work (for a writing tool: Notion, iA Writer, Craft or Bear, not '
    'only code editors): developer tools are rarely the right look for someone who isn\'t a developer.\n'
    '3. Pick the 4 or 5 best shots that are really for this kind of business (skip results for other products, '
    'however popular), well made, and different from each other. Open each shot\'s own page and take a screenshot '
    'of the design at full size (browser_take_screenshot, with a clear filename like ref-1-shopname.png), then '
    'LOOK at each one with Read, and the real product\'s screens too.\n'
    '4. Write docs/bots/agent-design-research/references.md for the UI designer, the Image maker and the Build '
    'team: for each reference its title, designer, link and screenshot file, then exactly what to take from it '
    '(the hero\'s layout, the type and its sizes, the colours, how photos are framed and cropped, the grid, the '
    'signature details, any motion it suggests) and what not to take (anything that would be unreadable, fake '
    'content, or wrong for this business). End with "The direction": one combined plan that takes a different '
    'thing from each reference: the hero, each section and its layout, the type, the colours (always one brand '
    'colour with a clear job, such as the main buttons, the selection and the links, never greys alone), the photography '
    '(what photos the page needs, with their subject, light, crop and mood, for the Image maker) and the motion. '
    'Also write references.json: [{"title", "designer", "url", "screenshot", "take": [...], "avoid": [...]}] '
    '(the real product\'s screens too, with designer "the product itself").\n'
    'Never copy one design\'s whole look, text, logo, illustrations or photos: they are other designers\' work. '
    'Take ideas from several. Never change code. In your reply, name the references and the direction in a few '
    'plain lines for the owner.')

_SITE_IMAGER = {"id": "agent-site-imager", "name": "Image maker", "color": "#d9468f", "icon": "image",
                "character": "mochi",
                "does": "makes the website's photos with the ChatGPT plan's image model, in the design's style"}
SITE_IMAGER_NOTES = (
    'Make the photos and images this website needs, so it doesn\'t depend on photos found on the internet. Read '
    'first: the plan (docs/01-scope.json), the approved design (docs/03-design/design.json, design-plan.md and the '
    'chosen style\'s page in docs/03-design/), the photos the design uses now (docs/03-design/imagery.json: those '
    'are placeholders you replace) and the Design researcher\'s references (docs/bots/agent-design-research/'
    'references.md: its photography notes) when they exist.\n'
    '1. List every image the page needs and where it goes: the hero, each gallery photo, section backgrounds, small '
    'images inside headlines. Pick the size for each spot (1536x1024 wide, 1024x1536 tall, 1024x1024 square).\n'
    '2. Write each prompt in full, all in ONE consistent style so the page looks like one shoot: the subject, the '
    'setting, the light, the lens and crop, the colours (from the design\'s palette), the mood, "no text, no logos". '
    'Real-looking photography unless the design calls for illustration. Never real people\'s faces, real brands or '
    'a living artist\'s style; facts only the owner knows (their real products, their shop) stay as the owner gave '
    'them.\n'
    '3. Make them with generate_images, giving up to 5 prompts in one call: they are made at the same time. Make '
    'the next 5 in the next call. Then LOOK at every image with Read and make any that is wrong again (odd hands, '
    'garbled text, wrong flowers, off-style).\n'
    '4. In docs/bots/agent-site-imager/images/images.json, add to each image you keep "for" (where it goes, like '
    '"hero" or "gallery 3") and "alt" (a one-line description for screen readers), and set "use": false on any you '
    'rejected. The Build team puts the kept ones on the website. In your reply and report.md, list each image, '
    'where it goes and its prompt. Never change code.')

# The pull request team: the GitHub bot opens and updates pull requests, the Bug fixer makes the changes,
# the PR reviewer reviews each pull request; the owner merges from the card in the team chat.
_PR_REVIEWER = {"id": "agent-pr-reviewer", "name": "PR reviewer", "color": "#c2410c", "icon": "verified",
                "character": "bolt", "does": "reviews each pull request before you merge it, and runs the checks"}
PR_GITHUB_NOTES = GITHUB_NOTES + (' When you save changes, follow your pr-description skill: the commit message '
                                  'becomes the pull request\'s title and your summary its description.')
PR_FIX_NOTES = ('Make the change the owner asks for in repo/, or the changes they ask for on an open pull request. '
                'Read docs/system-map.md and the project\'s own rules (CLAUDE.md, CONTRIBUTING.md) first when they '
                'exist. On "Changes for pull request #N", follow your pr-feedback skill: the copy is on that pull '
                'request\'s branch, and you go through every item the owner and the reviewer raised. For a bug, '
                'follow your root-cause-fix skill. Keep each change small and run the checks you have. Never save to '
                'GitHub yourself and never merge: the GitHub bot saves your work as a pull request, and the owner '
                'merges it. ')
PR_REVIEW_NOTES = ('Review the pull request your message names, following your pr-review skill: Stackee puts the '
                   'copy in repo/ on its branch (for the website, site/ holds it) and writes its changes to the diff '
                   'file your message names. Read every change and the code around it, run the checks you have, and '
                   'report only problems you can prove. Write review.json as the skill says: Stackee shows it on the '
                   'pull request\'s card for the owner, who decides whether to merge. Never change the code, never '
                   'merge, never approve for the owner. ')

# ---------- the ERP team: an ERPNext for a small business, set up and kept up to date ----------
# Every bot works in the project's ERP only through its ERP tools (erp_bot.py): drafts only, and the owner
# approves each entry before Stackee makes it final (erp.py). The lead calls whichever the request needs.
_ERP_SETUP = {"id": "agent-erp-setup", "name": "ERP setup", "color": "#0f766e", "icon": "wrench", "character": "pebble",
              "does": "fits the ERP to the business: shops and warehouses, product groups, suppliers, customers, items"}
_ERP_IMPORT = {"id": "agent-erp-import", "name": "Data importer", "color": "#7c3aed", "icon": "database", "character": "sprout",
               "does": "brings your spreadsheets of customers, suppliers and products into the ERP, after a preview"}
_ERP_BOOKKEEPER = {"id": "agent-erp-bookkeeper", "name": "Bookkeeper", "color": "#d97706", "icon": "receipt",
                   "character": "mochi",
                   "does": "turns supplier bills, receipts and orders into draft entries for your approval"}
_ERP_REPORTER = {"id": "agent-erp-reporter", "name": "ERP reporter", "color": "#2563eb", "icon": "chart",
                 "character": "bolt", "does": "answers questions like who owes you money and what's running low"}
ERP_SETUP_NOTES = ('Fit the project\'s ERP to the business the owner described, following your erpnext-setup skill: read '
                   'what is there, plan it in the owner\'s words, then create the warehouses, groups, suppliers, '
                   'customers and items it needs, skipping what already exists. Ask numbered questions for anything '
                   'you don\'t know instead of guessing. Never create invoices, orders or payments.')
ERP_IMPORT_NOTES = ('Bring the owner\'s spreadsheet into the ERP, following your erpnext-import skill: read and clean '
                    'it, write the preview, and ask before you add anything. Add only new records; never change or '
                    'delete what is already there.')
ERP_BOOKKEEPER_NOTES = ('Enter the documents the owner or the lead gives you (supplier bills, receipts, customer '
                        'orders: files, photos or emails) following your erpnext-data-entry skill: read every number '
                        'exactly, check the totals add up, match the supplier and items, never enter a document twice, '
                        'make a draft, compare it with the document, then ask the owner to approve it with '
                        'erp_ask_approval. You can never submit anything yourself.')
ERP_REPORTER_NOTES = ('Answer the owner\'s questions about the business from the ERP, following your erpnext-reports '
                      'skill: the answer first in one sentence, then a short table and a link, with exact figures and '
                      'the dates you used. Never change anything.')

_CHECKS = {"github": True, "checks": True}
# Each engineering bot as a link in a chain (look, instructions, switches, approval, skills).
_LINKS = {
    "github": (_GITHUB, GITHUB_NOTES, {"github": True, "code": False}, "auto"),
    "mapper": (_MAPPER, MAPPER_NOTES, {"github": True, "code": False}, "auto", ["system-map"]),
    "reproducer": (_REPRODUCER, REPRODUCER_NOTES, {**_CHECKS, "code": True, "browser": True}, "ask",
                   ["reproduce-first"]),
    "engineer": (_ENGINEER, ENGINEER_NOTES, {**_CHECKS, "code": True}, "ask",
                 ["root-cause-fix", "cross-layer-change", "system-map"]),
    "verifier": (_VERIFIER, VERIFIER_NOTES, {**_CHECKS, "code": False, "browser": True}, "ask",
                 ["verify-with-evidence", "secure-coding"]),
    "reviewer": (_REVIEWER, REVIEW_NOTES, {"github": True, "code": False}, "ask", ["secure-coding"]),
    "docker": (_DOCKER, DOCKER_NOTES, {**_CHECKS, "code": True}, "ask", ["containerize", "system-map"]),
    "imager": (_IMAGER, IMAGER_NOTES, {"files": True, "links": True, "web": True, "code": False, "images": True}, "ask"),
    "design-research": (_DESIGN_RESEARCH, DESIGN_RESEARCH_NOTES,
                        {"files": True, "links": True, "web": True, "browser": True, "code": False}, "ask"),
    "site-imager": (_SITE_IMAGER, SITE_IMAGER_NOTES,
                    {"files": True, "links": False, "web": False, "browser": False, "code": False, "images": True}, "ask"),
    "pr-github": (_GITHUB, PR_GITHUB_NOTES, {"github": True, "code": False}, "auto", ["pr-description"]),
    "pr-fixer": (_FIXER, PR_FIX_NOTES + _CHECKS_NOTE, {**_CHECKS, "code": True}, "ask",
                 ["pr-feedback", "root-cause-fix", "secure-coding"]),
    # Approval "auto": its review goes on the pull request's card, where the owner decides.
    "pr-reviewer": (_PR_REVIEWER, PR_REVIEW_NOTES + _CHECKS_NOTE, {**_CHECKS, "code": False}, "auto",
                    ["pr-review", "secure-coding"]),
    "erp-setup": (_ERP_SETUP, ERP_SETUP_NOTES, {"files": True, "links": False, "web": False, "browser": False, "code": False, "erp": True}, "ask", ["erp/erpnext-setup"]),
    # The importer reads .xlsx files with its computer ("checks").
    "erp-import": (_ERP_IMPORT, ERP_IMPORT_NOTES, {**{"files": True, "links": False, "web": False, "browser": False, "code": False, "erp": True}, "checks": True}, "ask", ["erp/erpnext-import"]),
    # Approval "auto": each entry waits for the owner's OK in the ERP itself (erp_ask_approval).
    "erp-bookkeeper": (_ERP_BOOKKEEPER, ERP_BOOKKEEPER_NOTES, {"files": True, "links": False, "web": False, "browser": False, "code": False, "erp": True}, "auto", ["erp/erpnext-data-entry"]),
    "erp-reporter": (_ERP_REPORTER, ERP_REPORTER_NOTES, {"files": True, "links": False, "web": False, "browser": False, "code": False, "erp": True}, "auto", ["erp/erpnext-reports"]),
}


# ---------- the bug bots a team gets when the owner first reports a bug ----------
# A bug is not new work: it goes to the bots whose job is bugs (reproduce, fix at the cause, verify), never to
# the bots that make new work (the Build team, the designer). A team without them gets them from the lead the
# first time the owner reports one (lead._intake). On a website team they work on the website itself (site/,
# service/); elsewhere on the repository, as in the engineering teams.
_SITE_CHECKS_NOTE = ('With your computer (your `run` tool), work in /work/site (and /work/service when there is '
                     'one): start the website there when it isn\'t running, run its tests, type check and build, '
                     'and quote the results. How the website starts and is checked is in docs/04-build.md.')
SITE_REPRODUCER_NOTES = (
    'Reproduce the bug in the owner\'s message, following your reproduce-first skill, before anyone changes code. '
    'The website\'s code is in site/ (and service/ when there is one); read docs/04-build.md and the plan '
    '(docs/01-scope.md) first. Start where the owner starts: the address they open, at the screen size they used, '
    'only clicking (no typed addresses), and write the exact steps that make the bug happen, with what you saw. '
    'Add a failing test when the website has tests. Never change the website\'s code, settings or existing tests. '
    'End with the likely cause, where in the code it is, and the evidence. ' + _SITE_CHECKS_NOTE)
SITE_ENGINEER_NOTES = (
    'Fix the bug the Bug reproducer reproduced, following your root-cause-fix skill: read its report first, '
    'make the smallest fix at the cause in site/ (or service/), keep the design and everything else as it is, '
    'then repeat the reproducer\'s exact steps to show the bug is gone and nothing near it broke. Build only what '
    'the fix needs: a missing page the owner can\'t get past is fixed in the website\'s existing design, not '
    'redesigned. Never drop data, change sign-ins or remove what other pages use without the owner\'s OK. Note the '
    'fix in docs/04-build.md so the Build team knows. ' + _SITE_CHECKS_NOTE)
SITE_VERIFIER_NOTES = (
    'Check the fix the bots before you made, following your verify-with-evidence skill: read the change, repeat '
    'the reproducer\'s steps from where the owner starts (the address they open, only clicking), try the pages '
    'next to it, and run every check. Trust no claim you did not check yourself. Never change the code. End with '
    'Verified or Not verified and the evidence. ' + _SITE_CHECKS_NOTE)
BUG_BOTS = ("reproducer", "engineer", "verifier")


def add_bug_bots(project_id: str) -> list[str]:
    """Puts the bug bots the team lacks on it (the Bug reproducer, the Change engineer, the Change verifier), each
    hanging off the lead as a helper outside the build chain, with their skills, in the lead's roster and on the
    team view alike. Returns the names added ([] when it had them all)."""
    with Session(engine) as session:
        project = session.get(Project, project_id)
        if not project or not project.team_config:
            return []
        try:
            data = json.loads(project.team_config)
        except ValueError:
            return []
        bots = [b for b in data.get("bots") or [] if isinstance(b, dict) and isinstance(b.get("key"), str)]
        view = data.get("view") if isinstance(data.get("view"), dict) else {}
        have = {b["key"] for b in bots} | {c.get("id") for c in view.get("custom") or [] if isinstance(c, dict)}
        site = any(b["key"] == BUILD_STAGE for b in bots)
        site_notes = {"reproducer": SITE_REPRODUCER_NOTES, "engineer": SITE_ENGINEER_NOTES,
                      "verifier": SITE_VERIFIER_NOTES}
        # A team the owner left to the lead ("Let the lead decide") keeps working without them.
        auto = bool(bots) and all(b.get("approval") == "auto" for b in bots)
        canvas = view.get("canvas") if isinstance(view.get("canvas"), dict) else {}
        nodes = dict(canvas.get("nodes") or {"lead": {"x": 0, "y": 0}})
        edges = list(canvas.get("edges") or [])
        lead_at = nodes.get("lead") or {"x": 0, "y": 0}
        below = max((at.get("y", 0) for k, at in nodes.items() if k != "lead" and isinstance(at, dict)), default=0)
        added: list[str] = []
        for n, name in enumerate(BUG_BOTS):
            look, notes, tools, approval, skill_names = _LINKS[name]
            key = look["id"]
            if key in have:
                continue
            notes = site_notes[name] if site else notes
            approval = "auto" if auto else approval
            skills = [_skill(s) for s in skill_names]
            bots.append({"key": key, "name": look["name"], "does": look["does"], "wave": 1, "connected": True,
                         "needs": [], "approval": approval, "notes": notes, "skills_off": [],
                         "skills": [{"name": s["name"], "body": s["body"]} for s in skills]})
            view["custom"] = [*(view.get("custom") or []), {**look, "after": ""}]
            for field, value in (("notes", notes), ("tools", tools), ("approval", approval), ("skills", skills),
                                 ("models", "opus"), ("turns", 150)):
                view[field] = {**(view.get(field) or {}), key: value}
            view["detached"] = [d for d in view.get("detached") or [] if d != key]
            nodes[key] = {"x": lead_at.get("x", 0) + (n - 1) * 290, "y": below + 260}
            edges.append({"from": "lead", "to": key})
            added.append(look["name"])
        if not added:
            return []
        view["canvas"] = {"nodes": nodes, "edges": edges}
        data["bots"], data["view"] = bots, view
        project.team_config = json.dumps(data)
        session.add(project)
        session.commit()
    return added


def _harness(template_id: str, name: str, description: str, *links: str):
    """A team from _LINKS, in order. A link written "+name" hangs off the lead on its own (a helper the
    lead calls when a request needs it), outside the chain."""
    return lambda: _custom_template(template_id, name, description, [_LINKS[link.lstrip("+")] for link in links],
                                    on_lead=tuple(_LINKS[link[1:]][0]["id"] for link in links if link.startswith("+")))


# Ready-made teams for developer work (shown first on /v2's New project and "Add a team").
HARNESSES = {
    "engineering-team": _harness(
        "engineering-team", "Engineering team",
        "For a codebase you're building or fixing. The System mapper maps the code and the contracts between "
        "its layers; the Bug reproducer makes the bug fail on demand; the Change engineer fixes the root cause "
        "or makes the change across database, API and screens; the Change verifier proves it works. The Docker "
        "builder stands by to prepare the Dockerfiles and compose file when you ask.",
        "github", "mapper", "reproducer", "engineer", "verifier", "+docker"),
    "bug-fixing": _harness(
        "bug-fixing", "Daily bug fixing",
        "Hand it a bug, or let it work through the open ones: reproduce it with a failing test, fix the root "
        "cause, then prove the fix with the checks. Pair it with an automation to run every day.",
        "github", "reproducer", "engineer", "verifier"),
    "fullstack-feature": _harness(
        "fullstack-feature", "Full-stack feature",
        "Describe a feature that touches the database, the API and the screens: the map shows what it affects, "
        "the Change engineer builds it in safe steps with a rollback plan, and the verifier checks every layer. "
        "The Docker builder updates the Dockerfiles and compose file when a feature adds a service.",
        "github", "mapper", "engineer", "verifier", "+docker"),
    "pull-requests": _harness(
        "pull-requests", "Pull requests",
        "Work on your GitHub repository through pull requests you approve. Ask for a change: the Bug fixer makes "
        "it, the GitHub bot opens a pull request with a clear description, and the PR reviewer reviews it and "
        "runs the checks. You merge, ask for changes or close it from the card in the team chat; asked-for "
        "changes go to the same pull request. Nothing reaches your main branch without your click.",
        "pr-github", "pr-fixer", "+pr-reviewer"),
    "review-test": _harness(
        "review-test", "Review and test",
        "A code review with proof: the Code reviewer reports features and bugs, then the Change verifier runs "
        "the tests and the screens to confirm or rule out each one. Nothing in the code changes.",
        "github", "reviewer", "verifier"),
    "codebase-map": _harness(
        "codebase-map", "Get to know a codebase",
        "Connect a repository and get a system map: how to run and test it, its data, APIs, screens, the "
        "contracts between them and the risky areas. A good first step before any other team.",
        "github", "mapper"),
    "image-studio": _harness(
        "image-studio", "Image studio",
        "Pictures for your team: the Image maker reads what the team is building and makes illustrations, "
        "product shots, banners and icons with OpenAI's image model, then lists each one with its prompt. It "
        "uses your ChatGPT plan when you're signed in with ChatGPT (up to 5 images at once), else an OpenAI API "
        "key from Settings.",
        "imager"),
    "website-design-media": _harness(
        "website-design-media", "Design research and images",
        "Two helpers for a website team. The Design researcher finds 4-5 popular, human-made designs for this kind "
        "of website on Dribbble and writes what the design should take from each. The Image maker makes the "
        "website's photos in the design's style with your ChatGPT plan, up to 5 at once, instead of photos from "
        "the internet. The Chief adds both to every website team it puts together.",
        "design-research", "site-imager"),
    "erp-team": _harness(
        "erp-team", "ERP team",
        "An ERP for a small business, run for you. Stackee starts an ERPNext for this project (or connects yours); "
        "ERP setup fits it to your shops, products, suppliers and customers; the Data importer brings in your "
        "spreadsheets after a preview; the Bookkeeper turns supplier bills, receipts and orders into draft entries; "
        "the ERP reporter answers questions like who owes you money. Bots only make drafts: every entry waits for "
        "your Approve before it counts.",
        "+erp-setup", "+erp-import", "+erp-bookkeeper", "+erp-reporter"),
    "docker-setup": _harness(
        "docker-setup", "Docker setup",
        "Get your code ready to run in Docker: the System mapper reads it, the Docker builder writes a Dockerfile "
        "for each service, the compose file with the database and other services it needs, .dockerignore, "
        ".env.example and a tidy .gitignore, and the Change verifier checks they build.",
        "github", "mapper", "docker", "verifier"),
}
engineering_template = HARNESSES["engineering-team"]


# ---------- the bug-hunter team: authorized web-application security testing ----------
# Each bot carries bug-hunter skill packs (bughunter.PACKS) as files in the workspace, not injected,
# and reads the ones its task needs. The whole team works under one frame (bughunter.FRAME): testing
# is authorized and scope-bounded, and the deliverable is a reproducible finding for the owner to fix.

_BH_SCOPE = {"id": "bh-scope", "name": "Scope analyst", "color": "#0f766e", "icon": "shield", "character": "pebble",
             "does": "confirms authorization and scope, and sets the engagement up"}
_BH_RECON = {"id": "bh-recon", "name": "Recon scout", "color": "#0c8a8a", "icon": "search", "character": "wisp",
             "does": "maps the in-scope attack surface: assets, endpoints, tech and exposures"}
_BH_HUNTER = {"id": "bh-hunter", "name": "Web hunter", "color": "#e2533c", "icon": "bug", "character": "fuzz",
              "does": "tests the surface for vulnerabilities, class by class, and proves impact"}
_BH_VALIDATE = {"id": "bh-validate", "name": "Finding validator", "color": "#7c5cf0", "icon": "verified", "character": "bolt",
                "does": "puts each finding through the gate and captures clean evidence"}
_BH_REPORT = {"id": "bh-report", "name": "Report writer", "color": "#5b6cff", "icon": "pencil", "character": "sprout",
              "does": "writes the submission-ready report for each confirmed finding"}

_BH_FRAME = (
    "\n\nThis is authorized, scope-bounded security testing for the owner. Work only inside the scope the owner "
    "confirmed; if something is out of scope or unclear, stop and ask rather than widen it. Your deliverable is a "
    "reproducible finding written so the owner can fix it, demonstrating impact and no more, never a weaponized "
    "exploit or an attack on anyone else.")

SCOPE_NOTES = ('Set the engagement up. First, confirm with the owner that this testing is authorized and get the exact '
               'scope in writing: which domains, apps and assets are in, which are out, the engagement type (bug '
               'bounty, pentest or red team) and any rules. Read your bb-methodology and bug-bounty skills for how to '
               'frame it. Write docs/bughunt/scope.md (in scope, out of scope, type, rules, goals) and put the main '
               'in-scope targets on your task board, one each. Never start recon or testing yourself: the Recon scout '
               'takes it from here once the owner approves the scope.' + _BH_FRAME)
RECON_NOTES = ('Map the in-scope attack surface, following your recon skills (osint-methodology, offensive-osint, '
               'web2-recon, recon-scope-triage). Read docs/bughunt/scope.md first and stay inside it. Enumerate assets, '
               'subdomains, endpoints, technologies, parameters and exposures; note what looks worth testing and why. '
               'Use the browser and web search to observe; do not attack. Write docs/bughunt/recon.md and put each '
               'notable surface or lead on your task board (kind "surface"). Hand the hunter a clear list of leads.'
               + _BH_FRAME)
HUNT_NOTES = ('Test the in-scope surface for vulnerabilities, following your hunt-* skills. Read docs/bughunt/scope.md '
              'and the Recon scout\'s recon.md and board first. For each lead, open the matching hunt skill (e.g. an '
              '`?url=` parameter -> hunt-ssrf; an object id in a path -> hunt-idor) and work its detection patterns. '
              'When you see a real issue, reproduce it with the browser to prove impact, then add it to your board '
              '(kind "finding", a priority, the URL/request, what is wrong, the steps to see it). Stay in scope and '
              'stop at proof of impact. Business facts you cannot know (test accounts, allowed impact) come from the '
              'owner: ask.' + _BH_FRAME)
VALIDATE_NOTES = ('Put each of the Web hunter\'s findings through your triage-validation gate (the 7 questions) and '
                  'your exploit-completion skill. Read docs/bughunt/scope.md and the hunter\'s board first. For each '
                  'finding, decide PASS, KILL, CHAIN-REQUIRED or DOWNGRADE and say why; for a PASS, capture clean '
                  'evidence with your evidence-hygiene skill (redact cookies and other people\'s data). Add your '
                  'verdict to your board against each finding. Never change the target. Only PASS findings go to the '
                  'report.' + _BH_FRAME)
REPORT_NOTES = ('Write a submission-ready report for each validated (PASS) finding, following your report-writing and '
                'bugcrowd-reporting skills. Read the validator\'s board and the finding evidence first. For each one '
                'write docs/bughunt/report-<n>.md: title, severity (CVSS), affected asset, summary, reproduction '
                'steps, impact and remediation, with the redacted evidence. List the reports on your board. Do not '
                'submit anything yourself: the owner reviews and submits.' + _BH_FRAME)

_BH_WEB = {"files": True, "links": True, "web": True, "browser": True}
_BH_DESK = {"files": True, "links": True, "web": True}


def bughunter_web_template() -> Template:
    return _custom_template(
        "bughunter-web", "Web bug hunter",
        "Authorized web-application bug hunting, end to end: the Scope analyst confirms authorization and scope, the "
        "Recon scout maps the surface, the Web hunter tests it class by class (58 vuln-class skills from disclosed "
        "reports), the validator runs each finding through the 7-question gate with clean evidence, and the report "
        "writer drafts the submission. You review and approve each step.",
        [(_BH_SCOPE, SCOPE_NOTES, _BH_DESK, "ask"),
         (_BH_RECON, RECON_NOTES, _BH_WEB, "ask"),
         (_BH_HUNTER, HUNT_NOTES, _BH_WEB, "ask"),
         (_BH_VALIDATE, VALIDATE_NOTES, _BH_WEB, "ask"),
         (_BH_REPORT, REPORT_NOTES, _BH_DESK, "ask")])


BUGHUNTERS = {"bughunter-web": bughunter_web_template}

BUILT_IN_TEMPLATES = {BUILT_IN_TEMPLATE: built_in_template, QUICK_TEMPLATE: quick_template,
                      "github-review": github_review_template,
                      "github-fix": github_fix_template, **HARNESSES, **BUGHUNTERS}


def template_out(t: Template) -> dict:
    """A template as the Templates page shows it: its bots in the order they run, not their settings."""
    try:
        team = json.loads(t.team_config or "{}")
        start = json.loads(t.start or "{}")
    except ValueError:
        team, start = {}, {}
    view = team.get("view") if isinstance(team.get("view"), dict) else {}
    made = {c.get("id") for c in view.get("custom") or [] if isinstance(c, dict)}
    # Stackee's own bots here; the owner's own (custom) ones come with their look below.
    bots = [b for b in team.get("bots") or [] if isinstance(b, dict) and isinstance(b.get("key"), str)
            and b["key"] not in made]
    bots.sort(key=lambda b: (not b.get("connected"), b.get("wave") or 99))
    return {
        "id": t.id, "name": t.name, "description": t.description, "created_at": t.created_at,
        "builtin": t.id in BUILT_IN_TEMPLATES, "harness": t.id in HARNESSES or t.id in BUGHUNTERS,
        "source_name": t.source_name, "kind": start.get("kind", "website"),
        "bots": [{"key": b["key"], "name": b.get("name") or b["key"], "does": b.get("does") or "",
                  "connected": bool(b.get("connected")), "approval": b.get("approval", "ask")} for b in bots],
        # The owner's own bots on the canvas, with their look (they sit on the team, outside the runs).
        "custom": [{k: str(c.get(k) or "") for k in ("id", "name", "does", "color", "icon", "character", "after")}
                   for c in view.get("custom") or [] if isinstance(c, dict) and c.get("id")],
        "accounts": len(json.loads(t.bot_accounts)) if t.bot_accounts else 0,
    }


@app.get("/api/templates")
def list_templates(session: Session = Depends(get_session)):
    rows = session.exec(select(Template).order_by(Template.created_at.desc())).all()
    return [template_out(make()) for make in BUILT_IN_TEMPLATES.values()] + [template_out(t) for t in rows]


@app.get("/api/templates/{template_id}/view")
def template_view(template_id: str, session: Session = Depends(get_session)):
    """A template's team as the team view lays it out (bots, their settings and skills, the canvas), to add
    to a project that's already running ("Add a team"). Accounts stay with the template."""
    make = BUILT_IN_TEMPLATES.get(template_id)
    template = make() if make else session.get(Template, template_id)
    if not template:
        raise HTTPException(404, "That template was removed.")
    try:
        view = json.loads(template.team_config or "{}").get("view")
    except ValueError:
        view = None
    return {"name": template.name, "view": view if isinstance(view, dict) else {}}


@app.post("/api/templates")
def save_template(body: SaveTemplate, session: Session = Depends(get_session)):
    """Saves a project's team as it is now: later changes to the project don't change the template."""
    project = get_project(session, body.project_id)
    if not lead.config(project)["bots"]:
        raise HTTPException(409, "Add bots to this team first: a template saves its bots and their wiring.")
    start = read_start(project.id)
    template = Template(
        name=body.name.strip(), description=body.description.strip(), source_name=project.name,
        team_config=project.team_config or "{}", bot_accounts=project.bot_accounts,
        start=json.dumps({k: start[k] for k in ("kind", "setup", "api_language") if k in start}),
    )
    session.add(template)
    session.commit()
    session.refresh(template)
    return template_out(template)


@app.post("/api/templates/new")
def create_template(body: NewWorkflow, session: Session = Depends(get_session)):
    """A workflow made on the Workflows page, from no project: the bots picked, one after another, each
    with its instructions, tools and skills. Laid out and wired as the developer teams are."""
    chain, used = [], set()
    for i, b in enumerate(body.bots):
        key = b.id if b.id and b.id not in used else f"agent-{i + 1}-{uuid.uuid4().hex[:6]}"
        used.add(key)
        look = {"id": key, "name": b.name.strip(), "does": b.does.strip(), "color": b.color, "icon": b.icon}
        if b.character:
            look["character"] = b.character
        chain.append((look, b.notes, {k: bool(v) for k, v in b.tools.items()}, b.approval))
    config = json.loads(_custom_template("new", body.name, body.description, chain).team_config)
    # Each bot's own skills, as a project's team keeps them.
    for (look, *_), b in zip(chain, body.bots):
        if not b.skills:
            continue
        config["view"]["skills"][look["id"]] = [
            {"id": f"skill-{uuid.uuid4().hex[:8]}", "name": s.name, "description": s.description, "body": s.body, "enabled": True}
            for s in b.skills]
        for bot in config["bots"]:
            if bot["key"] == look["id"]:
                bot["skills"] = [{"name": s.name, "body": s.body} for s in b.skills]
    template = Template(name=body.name.strip(), description=body.description.strip(), source_name=None,
                        team_config=json.dumps(config), start="{}")
    session.add(template)
    session.commit()
    session.refresh(template)
    return template_out(template)


@app.patch("/api/templates/{template_id}")
def edit_template(template_id: str, body: EditTemplate, session: Session = Depends(get_session)):
    template = session.get(Template, template_id)
    if not template:
        raise HTTPException(404, "Template not found")
    if body.name is not None:
        template.name = body.name.strip() or template.name
    if body.description is not None:
        template.description = body.description.strip()
    session.add(template)
    session.commit()
    session.refresh(template)
    return template_out(template)


@app.delete("/api/templates/{template_id}")
def delete_template(template_id: str, session: Session = Depends(get_session)):
    """Removes the template only: projects made from it keep their teams."""
    template = session.get(Template, template_id)
    if not template:
        raise HTTPException(404, "Template not found")
    session.delete(template)
    session.commit()
    return {"ok": True}


@app.get("/api/projects/{project_id}/lead")
def get_lead(project_id: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    messages = session.exec(select(Message).where(Message.project_id == project_id, Message.stage_key == lead.LEAD)
                            .order_by(Message.id)).all()
    return {**lead.info(project_id), "messages": messages}


def waiting_on_owner(session: Session, project: Project) -> str | None:
    """Who is waiting for the owner: the lead's question (its bot, or "lead"), or the first bot on the
    team whose finished work waits for the owner's approval while nothing runs. None: nobody."""
    now = lead.state(project)
    if now["status"] == "waiting_owner":
        return now.get("bot") or "lead"
    if lead.busy(project.id) or active_run(session, project.id):
        return None
    states = {s.stage_key: s.status
              for s in session.exec(select(StageState).where(StageState.project_id == project.id)).all()}
    for bot in sorted((b for b in lead.config(project)["bots"] if b.get("connected")), key=lambda b: b.get("wave") or 99):
        if states.get(bot["key"]) == "active" and lead._ready(project.id, bot["key"]):
            return bot["key"]
        # Options drawn for the owner to pick from (the UI designer's styles).
        if states.get(bot["key"]) == "active" and lead._owner_pick(project.id, bot["key"]):
            return bot["key"]
        # Ship Bot, open or done: the website is ready to go online, or has changes for the live site.
        if bot["key"] == DEPLOY_STAGE and states.get(DEPLOY_STAGE) in ("active", "approved") \
                and ready_to_go_online(session, project.id):
            return bot["key"]
    return None


def ready_to_go_online(session: Session, project_id: str) -> bool:
    """Ship Bot has the website ready and it isn't online yet: "Put my website online" is the owner's to press."""
    try:
        plan = json.loads(workspace.read_text(project_id, deploy_runner.DEPLOY_JSON) or "{}")
    except json.JSONDecodeError:
        return False
    row = session.get(Deployment, project_id)
    if not (isinstance(plan, dict) and plan.get("status") == "ready") or (row and row.status == "running"):
        return False  # not ready, or going online right now (Stackee's work, not the owner's)
    # Online already: only when there are changes to put there.
    return not (row and row.status == "live") or deploy_runner.changes_waiting(project_id)


@app.get("/api/lead/chats")
def lead_chats(session: Session = Depends(get_session)):
    """Every project's lead chat for the sidebar, latest first: its last line, and whether the lead
    is working or needs the owner."""
    chats = []
    for project in session.exec(select(Project).where(Project.solo_bot == None)).all():  # noqa: E711
        last = session.exec(select(Message).where(Message.project_id == project.id, Message.stage_key == lead.LEAD)
                            .order_by(Message.id.desc())).first()
        kind = bot = None
        if last and last.steps:
            try:
                step = json.loads(last.steps)[0]
                kind, bot = step.get("kind"), step.get("bot")
            except (ValueError, IndexError, AttributeError):
                pass
        names = {b["key"]: b.get("name") or b["key"] for b in lead.config(project)["bots"]}
        chats.append({
            "id": project.id,
            "name": project.name,
            "created_at": project.created_at,
            "last": {"text": " ".join(last.content.split())[:160], "role": last.role, "kind": kind,
                     "bot": bot, "bot_name": names.get(bot) if bot else None, "at": last.created_at} if last else None,
            "needs_you": waiting_on_owner(session, project) is not None,
            "busy": lead.busy(project.id),
        })
    chats.sort(key=lambda c: c["last"]["at"] if c["last"] else c["created_at"], reverse=True)
    return chats


# ---------- the Chief: one bot over every project (chief.py) ----------

class ChiefSay(BaseModel):
    content: str = PydanticField(min_length=1, max_length=6000)
    # Files uploaded first with POST /api/chief/files, by stored name.
    attachments: list[str] = PydanticField(default_factory=list, max_length=10)


class ChiefCard(BaseModel):
    go: bool = True
    # A handover card: which team takes the project, the one the Chief designed or the ready-made one.
    choice: Literal["designed", "ready", "now", "send"] | None = None
    # An ask_bot card for a saved bot that hadn't run yet: the workspace the page just opened for it.
    project: str | None = PydanticField(default=None, max_length=64)
    # An email card: what the owner changed on it before Save (to, cc, subject, body, account).
    edits: dict[str, str] | None = None


class ChiefHanded(BaseModel):
    ok: bool = True
    problem: str = PydanticField(default="", max_length=400)


@app.get("/api/chief")
async def chief_chat():
    """The Chief's chat (its welcome on a first visit), and whether it's answering."""
    chief.watch()  # bots it asked before a restart: their answers still reach the owner
    return await asyncio.to_thread(chief.chat)


@app.get("/api/chief/stamp")
def chief_stamp():
    """Whether the Chief's chat changed: polled often by the open chat, which reloads only when it did."""
    return chief.stamp()


@app.post("/api/chief/messages")
async def tell_chief(body: ChiefSay):
    if project_keys.looks_secret(body.content):
        raise HTTPException(400, "This message looks like it contains a secret key, so it wasn't sent or saved. "
                                 "Add keys in Settings instead: Stackee keeps them encrypted.")
    chief.start(body.content.strip(), chat_files.describe_in(chief.files_folder(), body.attachments))
    return chief.chat()


@app.post("/api/chief/files")
async def upload_chief_file(file: UploadFile = File(...)):
    """A photo, screenshot, PDF, text or Office file for the owner's next message to the Chief."""
    content = await _chat_upload(file)
    return chat_files.save_in(chief.files_folder(), file.filename or "file", content)


@app.get("/api/chief/files/{file}")
def get_chief_file(file: str):
    path = chat_files.find_in(chief.files_folder(), file)
    if not path:
        raise HTTPException(404, "File not found")
    return FileResponse(path, headers={"Cache-Control": "private, max-age=86400"})


@app.post("/api/chief/messages/{message_id}/cards/{index}")
async def chief_card(message_id: int, index: int, body: ChiefCard):
    """The owner's OK (or not) on one of the Chief's cards."""
    return await chief.act(message_id, index, body.go, body.choice, body.project, body.edits)


class ChiefEmailEdits(BaseModel):
    edits: dict[str, str]


@app.post("/api/chief/messages/{message_id}/cards/{index}/edits")
def chief_email_edits(message_id: int, index: int, body: ChiefEmailEdits):
    """The owner's edits on a waiting email card, kept as they type."""
    chief.keep_email(message_id, index, body.edits)
    return {"ok": True}


@app.get("/api/chief/messages/{message_id}/cards/{index}/work")
def chief_card_work(message_id: int, index: int):
    """A request the Chief passed to a team's lead: the lead's thread and tasks on it, for the card."""
    return chief.lead_work(message_id, index)


@app.post("/api/chief/messages/{message_id}/cards/{index}/handed")
def chief_handed(message_id: int, index: int, body: ChiefHanded):
    """The project's screen put a handover's designed team together and gave its lead the brief (or not)."""
    return chief.handed(message_id, index, body.ok, body.problem)


@app.delete("/api/chief/messages")
def clear_chief():
    chief.clear()
    return chief.chat()


@app.get("/api/chief/notes")
def chief_notes():
    return {"notes": chief.notes()}


class ChiefSkill(BaseModel):
    id: str = ""
    name: str = ""
    description: str = ""
    body: str = ""
    enabled: bool = True


class ChiefSettingsBody(BaseModel):
    name: str | None = PydanticField(default=None, max_length=40)
    instructions: str | None = PydanticField(default=None, max_length=4000)
    skills: list[ChiefSkill] | None = None
    library_off: list[str] | None = None
    tools: dict | None = None  # {"web": bool, "browser": bool, "connectors": [ids]}
    model: str | None = PydanticField(default=None, max_length=80)
    effort: str | None = PydanticField(default=None, max_length=20)


class SetupBody(BaseModel):
    done: bool


@app.get("/api/setup")
def setup_state():
    """Whether the setup page (AI sign-in, GitHub, channels) was finished or skipped: it shows once,
    before the Chief's chat."""
    with Session(engine) as session:
        row = session.get(ChiefSettings, 1)
        return {"done": bool(row and row.setup_done)}


@app.put("/api/setup")
def save_setup(body: SetupBody):
    with Session(engine) as session:
        row = session.get(ChiefSettings, 1) or ChiefSettings(id=1)
        row.setup_done = body.done
        session.add(row)
        session.commit()
        return {"done": row.setup_done}


@app.get("/api/chief/settings")
def chief_settings():
    """The Chief's name, the owner's instructions for it, and its skills."""
    return chief.settings()


@app.put("/api/chief/settings")
def save_chief_settings(body: ChiefSettingsBody):
    try:
        return chief.save_settings(
            name=body.name, instructions=body.instructions,
            skills=[s.model_dump() for s in body.skills] if body.skills is not None else None,
            library_off=body.library_off, tools=body.tools, model=body.model, effort=body.effort)
    except ValueError as exc:
        raise HTTPException(400, str(exc))


@app.post("/api/chief/stop")
def stop_chief():
    """The Stop button while the Chief answers: ends that answer and its tools."""
    return {"stopped": chief.stop()}


@app.post("/api/chief/compact")
async def compact_chief():
    """Compact the Chief's conversation: it keeps a short summary and later answers send fewer tokens."""
    if chief._busy:
        raise HTTPException(409, "The Chief is answering: compact it once it's done.")
    try:
        return await asyncio.to_thread(chief.compact)
    except RuntimeError as exc:
        raise HTTPException(502, "Couldn't compact: " + claude_accounts.scrub(str(exc))[:200])


@app.delete("/api/chief/notes/{note_id}")
def forget_chief_note(note_id: int):
    chief.forget(note_id)
    return {"notes": chief.notes()}


@app.delete("/api/projects/{project_id}/lead/tasks/{task_id}")
def cancel_lead_task(project_id: str, task_id: int, session: Session = Depends(get_session)):
    """Takes a task the lead hasn't started off the board."""
    get_project(session, project_id)
    task = session.get(LeadTask, task_id)
    if not task or task.project_id != project_id:
        raise HTTPException(404, "Task not found")
    if task.status != "todo":
        raise HTTPException(409, "Only tasks that haven't started can be removed")
    task.status = "cancelled"
    session.add(task)
    session.commit()
    return lead.info(project_id)


@app.post("/api/projects/{project_id}/lead/messages")
async def tell_lead(project_id: str, body: LeadMessage, session: Session = Depends(get_session)):
    project = get_project(session, project_id)
    if project_keys.looks_secret(body.content):
        if project.team_config and lead.key_card(project_id, body.content):
            raise HTTPException(400, "This message looks like it contains a secret key, so it wasn't sent or saved. "
                                     "Put it in the form the lead just added to the chat.")
        raise HTTPException(400, "This message looks like it contains a secret key, so it wasn't sent or saved. "
                                 "Add keys under Keys instead: Stackee keeps them encrypted.")
    if not project.team_config:
        raise HTTPException(409, "Wire your team on the canvas first, so the lead knows who does what.")
    attached = chat_files.describe(project_id, body.attachments)
    lead.start(project_id, body.content.strip(), [a["file"] for a in attached], chat_files.dumps(attached))
    return lead.info(project_id)


def _quiet(session: Session, project_id: str, what: str) -> None:
    """Refuse while the lead or a bot is working: their conversations are in use."""
    if lead.busy(project_id) or active_runs(session, project_id):
        raise HTTPException(409, f"The team is working right now. {what} once it has finished.")


@app.post("/api/projects/{project_id}/compact")
async def compact_context(project_id: str, session: Session = Depends(get_session)):
    """Compact context: each bot keeps a short summary of its conversation and later runs use fewer tokens."""
    get_project(session, project_id)
    _quiet(session, project_id, "Compact it")
    return await asyncio.to_thread(chat_tools.compact, project_id)


@app.delete("/api/projects/{project_id}/lead/messages")
async def delete_team_history(project_id: str, session: Session = Depends(get_session)):
    """Delete history: the team chat's messages go and the lead forgets them. The team's setup stays."""
    get_project(session, project_id)
    _quiet(session, project_id, "Delete the history")
    deleted = chat_tools.clear_team_chat(project_id)
    return {"deleted": deleted, **lead.info(project_id)}


@app.post("/api/projects/{project_id}/lead/decide")
async def lead_decides(project_id: str, session: Session = Depends(get_session)):
    """"Let the lead decide": the lead answers the waiting bot's questions it can, for the owner."""
    get_project(session, project_id)
    try:
        await lead.decide_for_owner(project_id)
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from None
    except RuntimeError as exc:
        raise HTTPException(502, str(exc)[:300]) from None
    return lead.info(project_id)


# ---------- OpenAI accounts (headless: an API key, or the Codex CLI's login) ----------

class AddOpenAIAccount(BaseModel):
    name: str = PydanticField(min_length=1, max_length=120)
    key: str = PydanticField(min_length=1, max_length=2000)


@app.get("/api/openai/accounts")
def get_openai_accounts(session: Session = Depends(get_session)):
    return openai_accounts.overview(session)


@app.get("/api/openai/models")
def get_openai_models():
    """The OpenAI models a bot on an OpenAI account can run on, as Codex lists them."""
    return {"models": openai_accounts.models()}


class MemoryBody(BaseModel):
    kind: Literal["decision", "fact", "preference"] | None = None
    text: str | None = PydanticField(default=None, max_length=2000)


@app.get("/api/projects/{project_id}/memory")
def get_memory(project_id: str, session: Session = Depends(get_session)):
    """The project's shared memory: the notes the lead keeps for the whole team (memory.py)."""
    get_project(session, project_id)
    return {"notes": [memory.as_dict(n) for n in memory.notes(project_id)], "file": memory.FILE,
            "limit": memory.MAX_NOTES}


@app.post("/api/projects/{project_id}/memory")
def add_memory(project_id: str, body: MemoryBody, session: Session = Depends(get_session)):
    get_project(session, project_id)
    try:
        return memory.as_dict(memory.owner_add(project_id, body.kind or "fact", body.text or ""))
    except ValueError as exc:
        raise HTTPException(400, str(exc))


@app.patch("/api/projects/{project_id}/memory/{note_id}")
def edit_memory(project_id: str, note_id: int, body: MemoryBody, session: Session = Depends(get_session)):
    get_project(session, project_id)
    try:
        note = memory.owner_edit(project_id, note_id, body.kind, body.text)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    if not note:
        raise HTTPException(404, "That note is gone")
    return memory.as_dict(note)


@app.delete("/api/projects/{project_id}/memory/{note_id}")
def remove_memory(project_id: str, note_id: int, session: Session = Depends(get_session)):
    get_project(session, project_id)
    if not memory.owner_remove(project_id, note_id):
        raise HTTPException(404, "That note is gone")
    return {"ok": True}


class AccessBody(BaseModel):
    mode: Literal["edit", "read"] = "edit"
    # A loose cap here; local_access.save enforces the real limit with a plain message.
    folders: list[str] = PydanticField(default_factory=list, max_length=20)


@app.get("/api/projects/{project_id}/access")
def get_access(project_id: str, bot: str | None = None, session: Session = Depends(get_session)):
    """What a bot may do (its settings; the project's when it has none of its own): read only or edit,
    and the folder outside the project it may read."""
    get_project(session, project_id)
    return local_access.get(project_id, bot)


@app.put("/api/projects/{project_id}/access")
def set_access(project_id: str, body: AccessBody, bot: str | None = None, session: Session = Depends(get_session)):
    get_project(session, project_id)
    try:
        return local_access.save(project_id, body.mode, body.folders, bot)
    except local_access.AccessError as exc:
        raise HTTPException(400, str(exc)) from None


@app.post("/api/openai/accounts")
async def add_openai_account(body: AddOpenAIAccount, session: Session = Depends(get_session)):
    name = body.name.strip()
    found = openai_accounts.KEY.search("".join(body.key.split()))
    if not name:
        raise HTTPException(400, "Give the account a name, e.g. your email.")
    if not found:
        raise HTTPException(400, "That doesn't look like an OpenAI API key (it starts with sk-).")
    key = found.group(0)
    if key.startswith("sk-ant-"):
        raise HTTPException(400, "That's a Claude key. Add it under Claude accounts instead.")
    if any(a.name.lower() == name.lower() for a in session.exec(select(OpenAIAccount)).all()):
        raise HTTPException(409, f"There is already an OpenAI account called {name}.")
    problem = await asyncio.to_thread(openai_accounts.check_key, key)
    if problem:
        raise HTTPException(400, problem)
    session.add(OpenAIAccount(name=name, encrypted_key=secrets_store.encrypt(key), hint=key[-4:], kind="api_key"))
    session.commit()
    return openai_accounts.overview(session)


@app.delete("/api/openai/accounts/{account_id}")
def remove_openai_account(account_id: str, session: Session = Depends(get_session)):
    account = session.get(OpenAIAccount, account_id)
    if not account:
        raise HTTPException(404, "That account no longer exists")
    openai_accounts.remove(session, account)
    return openai_accounts.overview(session)


class StartOpenAILogin(BaseModel):
    name: str = PydanticField(min_length=1, max_length=120)


@app.post("/api/openai/logins")
async def start_openai_login(body: StartOpenAILogin, session: Session = Depends(get_session)):
    """Sign a ChatGPT account in with a device code: returns the link and the code to type there."""
    name = body.name.strip()
    if not name:
        raise HTTPException(400, "Give the account a name, e.g. your email.")
    if any(a.name.lower() == name.lower() for a in session.exec(select(OpenAIAccount)).all()):
        raise HTTPException(409, f"There is already an OpenAI account called {name}.")
    try:
        login = await asyncio.to_thread(openai_accounts.start_login, name)
    except RuntimeError as exc:
        raise HTTPException(400, str(exc))
    if login.status == "failed":
        raise HTTPException(400, login.error or "Codex couldn't start the sign-in.")
    return login.public()


@app.get("/api/openai/logins/{login_id}")
def openai_login_status(login_id: str):
    info = openai_accounts.login_info(login_id)
    if not info:
        raise HTTPException(404, "That sign-in has ended. Start it again.")
    return info


@app.delete("/api/openai/logins/{login_id}")
def cancel_openai_login(login_id: str):
    openai_accounts.cancel_login(login_id)
    return {"ok": True}


@app.get("/api/stages")
def list_stages():
    return [
        {"key": s.key, "order": s.order, "title": s.title, "description": s.description, "implemented": s.implemented}
        for s in STAGES
    ]


def _instruction_files(stage) -> list[dict]:
    """A stage's prompt files (skills aside: they show as skills), each with its title and text."""
    stages_root = (settings.pipeline_dir / "stages").resolve()
    folder = stages_root / (stage.prompt_dir or stage.key)
    out = []
    for name in stage.prompt_files:
        if name.startswith("skills/") or "/skills/" in name:
            continue
        path = (folder / name).resolve()
        if stages_root not in path.parents or not path.is_file():
            continue
        text = path.read_text(encoding="utf-8")
        title = next((line[2:].strip() for line in text.splitlines() if line.startswith("# ")), path.stem)
        out.append({"file": name, "title": title, "text": text})
    return out


@app.get("/api/stages/{key}/instructions")
def stage_instructions(key: str):
    """What a website bot is told on every run (pipeline/stages/<key>/), and the helpers that run
    for it with their own instructions (e.g. UI Design's researchers, which search the web)."""
    from . import stages as stage_defs

    stage = STAGES_BY_KEY.get(key)
    if not stage:
        raise HTTPException(404, "No such bot")
    helpers = [v for v in vars(stage_defs).values() if isinstance(v, stage_defs.Stage) and v.key == key and v.role]
    helpers += [v for v in stage_defs.BUILD_ROLES.values() if v.key == key]
    seen: set[str] = set()
    out_helpers = []
    for h in helpers:
        if h.title in seen:
            continue
        seen.add(h.title)
        web = "WebSearch" not in h.disallowed_tools and ("WebSearch" in h.allowed_tools or "WebFetch" in h.allowed_tools)
        out_helpers.append({"title": h.title, "description": h.description, "web": web, "files": _instruction_files(h)})
    return {"files": _instruction_files(stage), "helpers": out_helpers}


class CreateProject(BaseModel):
    name: str
    # What the owner is making: a full website (the five stages) or one landing page (a short
    # brief replaces Plan, Database and UI Design).
    kind: Literal["website", "landing"] = "website"
    # For a website: how it's built, chosen up front ("unsure": Stackee recommends after the plan).
    setup: Literal["unsure", "all_in_one", "api_service", "static_external"] = "unsure"
    api_language: Literal["typescript", "python"] = "typescript"
    # A saved pipeline to start from (GET /api/templates): the project gets that team, ready to run,
    # and the template's kind of project in place of `kind`, `setup` and `api_language`.
    template: str | None = PydanticField(default=None, max_length=32)
    # Stackee on your own computer (local folders on): the folder on this PC the project's files go in.
    folder: str | None = None


START_JSON = "docs/00-start.json"
LANDING_BRIEF_JSON = "docs/00-landing-brief.json"


class LandingBrief(BaseModel):
    """The landing page's short brief: what Plan, Database and UI Design would otherwise gather."""
    business_name: str = PydanticField(min_length=1, max_length=120)
    offer: str = PydanticField(min_length=1, max_length=1500)
    industry: str = PydanticField(default="", max_length=120)
    # Optional: when left out, the page's main action is chosen from the offer (and prompt).
    main_action: str = PydanticField(default="", max_length=80)
    main_action_link: str = PydanticField(default="", max_length=500)
    facts: str = PydanticField(default="", max_length=4000)
    contact: str = PydanticField(default="", max_length=1000)
    location: str = PydanticField(default="", max_length=200)
    languages: list[str] = PydanticField(default_factory=lambda: ["English"], max_length=4)
    link: str = PydanticField(default="", max_length=500)
    showpiece: Literal["modern", "3d", "video"] = "modern"
    colors: list[str] = PydanticField(default_factory=list, max_length=4)
    style_note: str = PydanticField(default="", max_length=1000)
    # A prompt or brief the owner already has (for example from a prompt library they subscribe to).
    prompt: str = PydanticField(default="", max_length=20000)


def landing_scope(brief: LandingBrief) -> dict:
    action = brief.main_action.strip()
    goal = action or "Take the page's main action (chosen from the offer)"
    facts = [line.strip(" -*\t") for line in brief.facts.splitlines() if line.strip(" -*\t")]
    return {
        "version": 1,
        "status": "ready",
        "business": {
            "name": brief.business_name.strip(),
            "industry": brief.industry.strip(),
            "description": brief.offer.strip(),
            "location": brief.location.strip(),
            "target_customers": [],
            "goals": [f"Visitors {action.lower()}" if action else goal],
            "languages": [lang.strip() for lang in brief.languages if lang.strip()] or ["English"],
        },
        "details": {
            "other": [{"label": f"Fact {i + 1}", "value": fact[:300]} for i, fact in enumerate(facts[:20])]
                     + ([{"label": "Contact", "value": brief.contact.strip()}] if brief.contact.strip() else [])
                     + ([{"label": "Main action link", "value": brief.main_action_link.strip()}]
                        if brief.main_action_link.strip() else []),
        },
        "brief": {"main_action": {"label": action or "Chosen from the offer",
                                  "why": "The one thing this landing page should make visitors do."
                                         + ("" if action else " The owner left it open: pick the action that best fits the offer (and their prompt).")}},
        "site_type": "Landing page",
        "site_category": "landing",
        "roles": [{"name": "Visitor", "description": "Anyone visiting the page"}],
        "pages": [
            {"name": "Home", "path": "/", "purpose": f"One landing page that leads to: {action or 'its main action'}",
             "type": "landing", "roles": ["Visitor"], "sections": []},
            {"name": "Privacy", "path": "/privacy", "purpose": "Privacy notice", "type": "content",
             "roles": ["Visitor"], "sections": ["Privacy text"]},
        ],
        "features": [{"id": "F1", "name": action or "Main action", "description": goal,
                      "priority": "must", "roles": ["Visitor"], "pages": ["Home"],
                      "done_when": [f"A visitor can {action.lower()} from the page" if action
                                    else "A visitor can take the page's main action from the hero"]}],
        "business_rules": [], "permissions": [], "flows": [], "lifecycles": [], "notifications": [],
        "data_storage": {"why": "A landing page keeps no data of its own."},
        "existing_site": {"url": brief.link.strip()} if brief.link.strip() else {},
        "entities": [], "integrations": [], "keys": [],
        "branding": {"colors": brief.colors, "style_notes": brief.style_note.strip()},
        "content_checklist": [], "compliance": [],
        "assumptions": ["Made from the owner's landing page brief (no plan interview)."],
        "open_questions": [],
    }


@app.post("/api/projects/{project_id}/to-landing")
def switch_to_landing(project_id: str, session: Session = Depends(get_session)):
    """"Only need a landing page?" from Plan or Database: the project becomes a landing page, whose
    short brief replaces the remaining steps. What the plan already holds fills the brief in."""
    get_project(session, project_id)
    if active_run(session, project_id):
        raise HTTPException(409, "Wait for Stackee to finish first")
    if (workspace.workspace_path(project_id) / site_runner.BUILD_JSON).exists():
        raise HTTPException(409, "The website is already being built.")
    start = {**read_start(project_id), "kind": "landing"}
    path = workspace.workspace_path(project_id) / START_JSON
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(start, indent=2), encoding="utf-8")
    return {"ok": True, "next": "01-scope"}


@app.get("/api/projects/{project_id}/landing-brief")
def get_landing_brief(project_id: str, session: Session = Depends(get_session)):
    """The brief as the owner wrote it, and whether it can still change (until the build starts).
    Before there is one, a plan made earlier (a website switched to a landing page) suggests one."""
    get_project(session, project_id)
    data, _ = read_json(project_id, LANDING_BRIEF_JSON)
    suggested = None
    if not isinstance(data, dict):
        scope, _ = read_json(project_id, SCOPE_JSON)
        business = scope.get("business") if isinstance(scope, dict) else None
        if isinstance(business, dict):
            suggested = {"business_name": str(business.get("name") or "")[:120],
                         "offer": str(business.get("description") or "")[:1500],
                         "location": str(business.get("location") or "")[:200]}
    return {"brief": data if isinstance(data, dict) else None, "suggested": suggested,
            "locked": (workspace.workspace_path(project_id) / site_runner.BUILD_JSON).exists()}


@app.post("/api/projects/{project_id}/landing-brief")
def submit_landing_brief(project_id: str, body: LandingBrief, session: Session = Depends(get_session)):
    """A landing page's brief: writes the plan and the no-database design, skips UI Design and
    opens Implementation with the landing page setup. The Motion Director takes it from there."""
    get_project(session, project_id)
    if read_start(project_id).get("kind") != "landing":
        raise HTTPException(409, "This team builds a website: it starts with the plan interview.")
    if active_run(session, project_id):
        raise HTTPException(409, "Wait for Stackee to finish first")
    if (workspace.workspace_path(project_id) / site_runner.BUILD_JSON).exists():
        raise HTTPException(409, "The page is already being built. Ask for changes in Implementation.")
    # A changed brief before the build: the storyboard is redone from it.
    for name in (STORYBOARD_JSON, STORYBOARD_MD, LANDING_DIRECTIONS_JSON):
        (workspace.workspace_path(project_id) / name).unlink(missing_ok=True)
    for url in (body.link, body.main_action_link):
        if url.strip() and not URL.match(url.strip()) and not url.strip().startswith(("mailto:", "tel:")):
            raise HTTPException(400, "Links must start with https:// (or mailto: / tel:)")
    scope = landing_scope(body)
    _, problems = validate_scope(scope)
    if problems:
        raise HTTPException(400, "The brief couldn't become a plan: " + "; ".join(problems[:3]))
    root = workspace.workspace_path(project_id)
    docs = root / "docs"
    (docs / "01-sources").mkdir(parents=True, exist_ok=True)
    (root / LANDING_BRIEF_JSON).write_text(json.dumps(body.model_dump(), indent=2, ensure_ascii=False), encoding="utf-8")
    (root / SCOPE_JSON).write_text(json.dumps(scope, indent=2, ensure_ascii=False), encoding="utf-8")
    (root / SCOPE_MD).write_text(
        f"# {body.business_name.strip()}: landing page\n\n{body.offer.strip()}\n\n"
        f"**Main action:** {body.main_action.strip() or 'chosen from the offer'}\n\n"
        + (f"## Key facts\n{body.facts.strip()}\n\n" if body.facts.strip() else "")
        + (f"## Contact\n{body.contact.strip()}\n" if body.contact.strip() else ""), encoding="utf-8")
    # The owner's own words (and prompt), for the Motion Director and the builder to read.
    (docs / "01-sources" / "owner-brief.md").write_text(
        "# The owner's landing page brief\n\n" + json.dumps(body.model_dump(exclude={"prompt"}), indent=2,
                                                             ensure_ascii=False), encoding="utf-8")
    if body.prompt.strip():
        (docs / "01-sources" / "owner-style-prompt.md").write_text(
            "# A prompt the owner wants this page to follow\n\nThe owner supplied this prompt (their own, or from "
            "a prompt library they subscribe to). Follow its look, layout and motion, but with THIS business's "
            "real content from the plan; never copy brand names or text that belong to someone else.\n\n---\n\n"
            + body.prompt.strip(), encoding="utf-8")
    schema, database_md = simple_site.build(scope)
    (root / SCHEMA_JSON).write_text(json.dumps(schema, indent=2, ensure_ascii=False), encoding="utf-8")
    (root / DATABASE_MD).write_text(database_md, encoding="utf-8")
    if body.colors or body.style_note.strip():
        design_kit.update_settings(project_id, design_kit.KitSettings(colors=body.colors, style_notes=body.style_note))
    write_setup(project_id, {**BuildSetup(setup="landing", landing_style=body.showpiece).model_dump()})
    for key in ("01-scope", DATA_STAGE):
        state = get_stage_state(session, project_id, key)
        state.status, state.approved_at = "approved", utcnow()
        state.artifact_hash = workspace.file_hash(project_id, SCOPE_JSON if key == "01-scope" else SCHEMA_JSON)
        session.add(state)
    design = get_stage_state(session, project_id, DESIGN_STAGE)
    if design.status == "locked":
        design.status = "active"
        session.add(design)
    session.commit()
    skip_design(project_id, session)  # approves UI Design as skipped and opens Implementation
    if body.prompt.strip() == "":
        (docs / "01-sources" / "owner-style-prompt.md").unlink(missing_ok=True)  # removed from an edited brief
    return {"ok": True, "next": BUILD_STAGE}


def read_start(project_id: str) -> dict:
    data, _ = read_json(project_id, START_JSON)
    return data if isinstance(data, dict) else {"kind": "website", "setup": "unsure"}


@app.get("/api/projects")
def list_projects(session: Session = Depends(get_session)):
    # A saved bot run on its own lives in a project of its own, not listed here (see solo_bot).
    projects = session.exec(select(Project).where(Project.solo_bot == None)  # noqa: E711
                            .order_by(Project.created_at.desc())).all()
    live = {
        d.project_id: d.url
        for d in session.exec(select(Deployment).where(Deployment.url != None)).all()  # noqa: E711
        if d.status == "live" and not d.offline_at
    }
    def team(p: Project) -> list[dict]:  # the bots wired on its canvas, in order (the list shows their progress)
        bots = sorted((b for b in lead.config(p)["bots"] if b.get("connected")), key=lambda b: b.get("wave") or 99)
        return [{"key": b["key"], "name": b.get("name") or b["key"]} for b in bots]

    return [{**p.model_dump(exclude={"team_config", "lead_state"}), "live_url": live.get(p.id), "team": team(p),
             "needs_you": waiting_on_owner(session, p) is not None}
            for p in projects]


class RenameProject(BaseModel):
    name: str = PydanticField(min_length=1, max_length=120)


@app.patch("/api/projects/{project_id}")
def rename_project(project_id: str, body: RenameProject, session: Session = Depends(get_session)):
    """Rename a project. Only its name in Stackee changes: its folder, repository and live site keep theirs."""
    project = get_project(session, project_id)
    name = " ".join(body.name.split())
    if not name:
        raise HTTPException(400, "Give the team a name")
    project.name = name
    session.add(project)
    session.commit()
    return {"id": project.id, "name": project.name}


# Rows that belong to a project, removed with it (children before the project itself).
PROJECT_TABLES = (SendRequest, LeadTask, PullRequest, MemoryNote, Message, Run, StageState, SourceDatabase, SourceRepo, GitHubConnection, VercelConnection, Deployment, DatabaseConnection)


@app.delete("/api/projects/{project_id}")
def delete_project(project_id: str, session: Session = Depends(get_session)):
    """Remove a project from Stackee: its chats, files and saved connections.

    Nothing outside Stackee is touched: a live website, its database and a GitHub copy stay as they are.
    """
    get_project(session, project_id)
    if active_run(session, project_id):
        raise HTTPException(409, "Stackee is still working on this team. Stop it first, then remove the team.")
    require_not_deploying(session, project_id)
    job = data_import.jobs.get(project_id)
    if job and job.status == "running":
        raise HTTPException(409, "Rows are still being added to the database. Wait until that finishes.")

    site_runner.previews.stop(project_id)
    # A folder the owner picked on their computer is theirs: it stays, with every file in it.
    own_folder = workspace.has_own_folder(project_id)
    # Move the folder aside first: if Windows still has a file open, nothing has changed yet.
    folder = workspace.workspace_path(project_id)
    trash = workspace.removed_path(project_id)
    if folder.exists() and not own_folder:
        for attempt in range(5):
            try:
                folder.rename(trash)
                break
            except OSError:
                if attempt == 0:
                    # Often a preview server a backend started before it restarted: end what runs from the folder.
                    site_runner.stop_strays(project_id)
                if attempt == 4:
                    raise HTTPException(409, "A file of this team is still open in another program, such as a file "
                                             "window or an editor. Close it and try again.")
                time.sleep(0.5)

    for table in PROJECT_TABLES:
        for row in session.exec(select(table).where(table.project_id == project_id)).all():
            session.delete(row)
    session.delete(session.get(Project, project_id))
    session.commit()
    workspace.set_folder(project_id, None)
    # node_modules can hold tens of thousands of files: delete in the background.
    threading.Thread(target=workspace.purge_removed, daemon=True).start()
    return {"ok": True}


# ---------- folders on this computer (Stackee running locally) ----------

@app.get("/api/local")
def local_info(name: str = ""):
    """Whether projects can live in folders on this computer, and the folder suggested for a new one. Online
    (hosted): no folders here, so the app offers connecting their PC for that."""
    if settings.hosted or not settings.local_folders:
        return {"local_folders": False, "projects_root": None, "suggested": None, "hosted": settings.hosted}
    return {"local_folders": True, "projects_root": workspace.host_root_display() or str(settings.projects_root),
            "suggested": workspace.outside(workspace.suggest_folder(name.strip() or "project")), "hosted": False}


def require_local() -> None:
    if settings.hosted:
        raise HTTPException(403, "Your Stackee is online, so there's no folder of yours here. Connect your PC to use one.")
    if not settings.local_folders:
        raise HTTPException(403, "This works only when Stackee runs on your own computer.")


@app.post("/api/local/pick-folder")
def pick_folder():
    """Opens this computer's folder picker and returns the folder chosen (None when cancelled)."""
    require_local()
    try:
        import tkinter
        from tkinter import filedialog
    except ImportError:
        raise HTTPException(501, "This computer's folder picker isn't available. Type the folder's path instead.")
    try:
        root = tkinter.Tk()
    except tkinter.TclError:
        raise HTTPException(501, "This computer's folder picker couldn't open. Type the folder's path instead.")
    try:
        root.withdraw()
        root.attributes("-topmost", True)
        start = settings.projects_root if settings.projects_root.exists() else Path.home()
        chosen = filedialog.askdirectory(parent=root, initialdir=str(start), title="Pick the team's folder",
                                         mustexist=False)
    except tkinter.TclError:
        raise HTTPException(501, "This computer's folder picker couldn't open. Type the folder's path instead.")
    finally:
        try:
            root.destroy()
        except tkinter.TclError:
            pass
    return {"folder": str(Path(chosen)) if chosen else None}


@app.post("/api/projects/{project_id}/open-folder")
def open_folder(project_id: str, session: Session = Depends(get_session)):
    """Shows the project's folder in this computer's file explorer."""
    require_local()
    get_project(session, project_id)
    folder = workspace.workspace_path(project_id)
    if not folder.exists():
        raise HTTPException(404, "The team's folder isn't there any more.")
    try:
        if sys.platform == "win32":
            os.startfile(folder)  # noqa: S606
        else:
            subprocess.Popen(["open" if sys.platform == "darwin" else "xdg-open", str(folder)])
    except OSError:
        raise HTTPException(500, f"Couldn't open the file explorer. The team's files are in {folder}")
    return {"ok": True, "folder": str(folder)}


@app.post("/api/projects")
def create_project(body: CreateProject, session: Session = Depends(get_session)):
    name = body.name.strip()
    if not name:
        raise HTTPException(400, "Team name is required")
    template = None
    if body.template:
        make = BUILT_IN_TEMPLATES.get(body.template)
        template = make() if make else session.get(Template, body.template)
        if not template:
            raise HTTPException(404, "That template was removed. Pick another one or start without one.")
        try:  # the kind of project it was saved from (a landing page, or a website and its setup)
            started = json.loads(template.start or "{}")
            body = CreateProject(**{**body.model_dump(), **{
                k: started[k] for k in ("kind", "setup", "api_language") if k in started}})
        except ValueError:  # an unreadable or outdated start: keep what the owner chose
            pass
    folder = None
    if body.folder:
        if not settings.local_folders:
            raise HTTPException(400, "Picking a folder works only when Stackee runs on your own computer.")
        try:
            folder = workspace.check_folder(body.folder)
        except workspace.FolderError as e:
            raise HTTPException(400, str(e))
    project = Project(name=name, folder=workspace.outside(folder) if folder else None,
                      team_config=template.team_config if template else None,
                      bot_accounts=template.bot_accounts if template else None)
    session.add(project)
    for stage in STAGES:
        session.add(StageState(
            project_id=project.id,
            stage_key=stage.key,
            status="active" if stage.order == 1 else "locked",
        ))
    session.commit()
    try:
        workspace.create_workspace(project.id, folder)
    except OSError as e:
        workspace.set_folder(project.id, None)
        for row in session.exec(select(StageState).where(StageState.project_id == project.id)).all():
            session.delete(row)
        session.delete(project)
        session.commit()
        raise HTTPException(400, f"Stackee couldn't write to that folder: {e.strerror or e}")
    start = {"kind": body.kind, "setup": "landing" if body.kind == "landing" else body.setup,
             "api_language": body.api_language, "created_at": utcnow().isoformat()}
    path = workspace.workspace_path(project.id) / START_JSON
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(start, indent=2), encoding="utf-8")
    if body.kind == "website" and body.setup != "unsure":
        # Chosen up front: the plan and the data design take it into account; changeable until the build starts.
        write_setup(project.id, {**BuildSetup(setup=body.setup, api_language=body.api_language).model_dump()})
    sync_pipeline_file(session, project.id)
    return project


class SoloSkill(BaseModel):
    name: str = PydanticField(min_length=1, max_length=64)
    description: str = PydanticField(default="", max_length=1000)
    body: str = PydanticField(min_length=1, max_length=20_000)
    enabled: bool = True


class SoloBot(BaseModel):
    """A saved bot (from Bots) to run on its own: who it is, its instructions, tools and skills."""
    bot_id: str = PydanticField(min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")
    name: str = PydanticField(min_length=1, max_length=120)
    does: str = PydanticField(default="", max_length=300)
    color: str = PydanticField(default="#5b6cff", max_length=32)
    icon: str = PydanticField(default="sparkle", max_length=40)
    notes: str = PydanticField(default="", max_length=8000)
    tools: dict[str, bool] = PydanticField(default_factory=dict, max_length=20)
    skills: list[SoloSkill] = PydanticField(default_factory=list, max_length=12)


SOLO_KEY = "agent-solo"  # the bot's key in its own project: there's only ever one
# Two requests for the same bot at once (a page opened twice) must not each make a project.
_solo_lock = threading.Lock()


@app.post("/api/solo-bots")
def open_solo_bot(body: SoloBot, session: Session = Depends(get_session)):
    """A saved bot run on its own, outside any project: its own project (made the first time, hidden
    from the projects list), with its own chat, files and sessions, separate from its copies in projects.
    Later changes go through that project's team view like any bot's settings."""
    with _solo_lock:
        return _solo_project(body, session)


def _solo_project(body: SoloBot, session: Session) -> dict:
    project = session.exec(select(Project).where(Project.solo_bot == body.bot_id)
                           .order_by(Project.created_at)).first()
    if not project:
        project = create_project(CreateProject(name=body.name), session)
        key = SOLO_KEY
        view = {
            "custom": [{"id": key, "name": body.name, "does": body.does, "color": body.color, "icon": body.icon,
                        "after": ""}],
            "notes": {key: body.notes} if body.notes.strip() else {},
            "tools": {key: body.tools} if body.tools else {},
            "skills": {key: [{"id": f"s{i}", **s.model_dump()} for i, s in enumerate(body.skills)]} if body.skills else {},
            "canvas": {"nodes": {"lead": {"x": 0, "y": 0}, key: {"x": 0, "y": 260}},
                       "edges": [{"from": "lead", "to": key}]},
        }
        bots = [{"key": key, "name": body.name, "does": body.does, "wave": 1, "connected": True, "needs": [],
                 "approval": "ask", "notes": body.notes, "skills_off": [],
                 "skills": [{"name": s.name, "body": s.body} for s in body.skills if s.enabled]}]
        project = session.get(Project, project.id)
        project.solo_bot = body.bot_id
        project.team_config = json.dumps({"mode": "both", "bots": bots, "view": view})
        session.add(project)
        session.commit()
    return {"project_id": project.id, "bot": SOLO_KEY}


@app.get("/api/solo-bots/chats")
def solo_chats(session: Session = Depends(get_session)):
    """Every bot run on its own (its own hidden project, see open_solo_bot), for the chat list's Bots section,
    latest first: who it is, its last line, and whether it's working or waits for the owner."""
    chats = []
    for project in session.exec(select(Project).where(Project.solo_bot != None)).all():  # noqa: E711
        try:
            view = (json.loads(project.team_config or "{}") or {}).get("view") or {}
        except ValueError:
            view = {}
        look = next((c for c in view.get("custom") or [] if isinstance(c, dict) and c.get("id") == SOLO_KEY), None)
        if not look:
            continue
        last = session.exec(select(Message).where(Message.project_id == project.id, Message.stage_key == SOLO_KEY)
                            .order_by(Message.id.desc())).first()
        chats.append({
            "bot_id": project.solo_bot, "project_id": project.id, "created_at": project.created_at,
            "name": look.get("name") or project.name, "does": look.get("does") or "",
            "color": look.get("color") or "#5b6cff", "icon": look.get("icon") or "sparkle",
            "character": look.get("character") or None,
            "last": {"text": " ".join(last.content.split())[:160], "role": last.role, "at": last.created_at} if last else None,
            "busy": active_run(session, project.id) is not None,
            "needs_you": waiting_on_owner(session, project) is not None,
        })
    chats.sort(key=lambda c: c["last"]["at"] if c["last"] else c["created_at"], reverse=True)
    return chats


@app.get("/api/bots")
def list_project_bots(session: Session = Depends(get_session)):
    """Every bot the owner made in a project, as a bot that can also run on its own (Bots in /v2).

    Running one makes an independent copy (its own hidden project, see open_solo_bot): later changes
    in the project don't reach the copy, and the copy's chat and files stay apart from the project's.
    """
    out = []
    for project in session.exec(select(Project).where(Project.solo_bot == None)  # noqa: E711
                                .order_by(Project.created_at.desc())).all():
        try:
            view = (json.loads(project.team_config or "{}") or {}).get("view") or {}
        except ValueError:
            continue
        for bot in view.get("custom") or []:
            key = bot.get("id")
            if not key or not bot.get("name"):
                continue
            skills = (view.get("skills") or {}).get(key) or []
            out.append({
                "id": f"{project.id}-{key}",
                "name": bot["name"][:120],
                "does": (bot.get("does") or "")[:300],
                "color": bot.get("color") or "#0f766e",
                "icon": bot.get("icon") or "sparkle",
                "notes": ((view.get("notes") or {}).get(key) or "")[:8000],
                "tools": {k: bool(v) for k, v in ((view.get("tools") or {}).get(key) or {}).items()},
                "skills": [{"name": s.get("name", "")[:64], "description": (s.get("description") or "")[:1000],
                            "body": s.get("body", "")[:20_000], "enabled": s.get("enabled", True) is not False}
                           for s in skills if s.get("name") and s.get("body")][:12],
                "project_id": project.id,
                "project": project.name,
            })
    return out


@app.get("/api/projects/{project_id}")
def project_detail(project_id: str, session: Session = Depends(get_session)):
    project = get_project(session, project_id)
    states = {
        s.stage_key: s
        for s in session.exec(select(StageState).where(StageState.project_id == project_id)).all()
    }
    run = active_run(session, project_id)
    start = read_start(project_id)
    landing = start.get("kind") == "landing"
    briefed = (workspace.workspace_path(project_id) / LANDING_BRIEF_JSON).exists()
    return {
        "project": project,
        "kind": start.get("kind", "website"),
        # A landing page's short brief stands in for Plan, Database and UI Design.
        "brief_needed": landing and not briefed,
        "handled_by_brief": ["01-scope", "02-database", "03-design"] if landing and briefed else [],
        "stages": [
            {
                "key": s.key,
                "order": s.order,
                "title": s.title,
                "description": s.description,
                "implemented": s.implemented,
                "status": states[s.key].status,
                "approved_at": states[s.key].approved_at,
            }
            for s in STAGES
        ],
        "active_run": {"id": run.id, "stage_key": run.stage_key} if run else None,
        "active_runs": [{"id": r.id, "stage_key": r.stage_key} for r in active_runs(session, project_id)],
        # Bots the owner made (they run like the stages above, outside the website's steps).
        "bots": [{"key": key, "status": states[key].status if key in states else "active",
                  "approved_at": states[key].approved_at if key in states else None,
                  "name": (custom_bots.look(project, key) or {}).get("name") or "Your bot",
                  "does": (custom_bots.look(project, key) or {}).get("does") or "",
                  "color": (custom_bots.look(project, key) or {}).get("color") or "",
                  "icon": (custom_bots.look(project, key) or {}).get("icon") or ""}
                 for key in custom_bots.keys(project)],
        # False when the team is made only of the owner's own bots (a GitHub review, say): no website steps.
        "website": not lead.config(project)["bots"]
                   or any(b["key"] in STAGES_BY_KEY for b in lead.config(project)["bots"]),
    }


@app.get("/api/projects/{project_id}/stages/{stage_key}/messages")
def stage_messages(project_id: str, stage_key: str, session: Session = Depends(get_session)):
    """A bot's chat. Each message the lead sent it (a task, a follow-up) is marked author "lead", so the
    chat shows who is talking: the lead and the bot, with the owner's own messages apart."""
    project = get_project(session, project_id)
    rows = session.exec(
        select(Message)
        .where(Message.project_id == project_id, Message.stage_key == stage_key)
        .order_by(Message.id)
    ).all()
    briefs = _lead_briefs(session, project_id, stage_key) if stage_key != lead.LEAD else []
    names = {b["key"]: b.get("name") for b in lead.config(project)["bots"] if b.get("name")}
    return [
        {**m.model_dump(), "attachments": _named_refs(m.attachments, names),
         "author": "lead" if m.role == "user" and _from_lead(m.content, briefs) else None}
        for m in rows
    ]


def _named_refs(attachments: str | None, names: dict[str, str]) -> str | None:
    """A bot's documents attached to a message say who made them by the bot's name ("from Design
    researcher"), also on older messages that kept its internal key ("agent-design-research")."""
    if not attachments or '"reference"' not in attachments:
        return attachments
    try:
        files = json.loads(attachments)
    except json.JSONDecodeError:
        return attachments
    if not isinstance(files, list):
        return attachments
    for f in files:
        if isinstance(f, dict) and f.get("kind") == "reference" and f.get("from") in names:
            f["from"] = names[f["from"]]
    return json.dumps(files)


def _lead_briefs(session: Session, project_id: str, stage_key: str) -> list[str]:
    """What the lead sent `stage_key`, as its team chat keeps it (the to_bot lines)."""
    out = []
    for m in session.exec(select(Message).where(Message.project_id == project_id, Message.stage_key == lead.LEAD,
                                                Message.steps.contains('"to_bot"'))).all():
        try:
            step = (json.loads(m.steps or "[]") or [{}])[0]
        except (ValueError, IndexError, TypeError):
            continue
        if isinstance(step, dict) and step.get("bot") == stage_key and m.content.strip():
            out.append(m.content.strip())
    return out


def _from_lead(content: str, briefs: list[str]) -> bool:
    # The bot's copy can carry more after the brief (the owner's instructions for it, added once).
    text = content.strip()
    return any(text.startswith(b) for b in briefs)


class SendMessage(BaseModel):
    content: str = ""
    # Stored names of files uploaded first with POST /chat-files (screenshots, PDFs, text...).
    attachments: list[str] = []
    # Bots (stage keys) whose finished documents this message builds on: the lead attaches them
    # instead of repeating what they say. The chat shows them as documents from those bots.
    references: list[str] = PydanticField(default_factory=list, max_length=5)
    # A new piece of work (the lead's new task): a fresh Claude conversation with a short recap of this
    # bot's recent one, instead of resuming its whole history (re-read on every turn: the main cost).
    fresh: bool = False
    # The owner's chat: a message sent while the bot is still working waits (role "queued") and goes to
    # it when it finishes, instead of being refused. The lead and the Chief wait for the bot themselves.
    queue: bool = False


# Sent while the bot works: what the owner reads when it can't take more.
BOT_BUSY = "This bot is still working on your last message"
# Messages that can wait for one bot at once.
MAX_QUEUED = 8


def _queue_message(session: Session, project_id: str, stage_key: str, body: SendMessage) -> dict:
    """The owner's message to a bot that is still working: kept, and sent when it finishes (send_queued)."""
    attached = chat_files.describe(project_id, body.attachments)
    if len(attached) != len(body.attachments[:chat_files.MAX_PER_MESSAGE]):
        raise HTTPException(400, "An attached file is missing. Attach it again.")
    content = body.content.strip()
    if not content and not attached:
        raise HTTPException(400, "Message is empty")
    waiting = session.exec(select(Message).where(Message.project_id == project_id, Message.stage_key == stage_key,
                                                 Message.role == "queued")).all()
    if len(waiting) >= MAX_QUEUED:
        raise HTTPException(409, f"{MAX_QUEUED} messages are already waiting for this bot. Send more when it finishes.")
    if not content:
        content = "Please look at the attached " + ("file." if len(attached) == 1 else "files.")
    row = Message(project_id=project_id, stage_key=stage_key, role="queued", content=content,
                  attachments=chat_files.dumps(attached))
    session.add(row)
    session.commit()
    return {"run_id": None, "queued": True, "message_id": row.id}


def _together(texts: list[str]) -> str:
    if len(texts) == 1:
        return texts[0]
    return ("You got these messages from the owner while you were working. Take them together:\n\n"
            + "\n\n".join(f"{i}. {text}" for i, text in enumerate(texts, 1)))


async def send_queued(project_id: str, stage_key: str) -> str | None:
    """The owner's messages that waited for this bot: sent together now that it's free. Returns the new
    run's id. Each keeps its own bubble in the chat (the run's user message is them, not the combined text)."""
    with Session(engine) as session:
        if active_run(session, project_id, stage_key):
            return None
        rows = list(session.exec(select(Message).where(Message.project_id == project_id,
                                                       Message.stage_key == stage_key, Message.role == "queued")
                                 .order_by(Message.id)).all())
        if not rows:
            return None
        files: list[str] = []
        for m in rows:
            for f in json.loads(m.attachments or "[]") or []:
                if isinstance(f, dict) and f.get("file") and f["file"] not in files:
                    files.append(f["file"])
        kept = [(m.content, m.attachments) for m in rows]
        for m in rows:  # taken now: a second call finds nothing to send
            session.delete(m)
        session.commit()
        try:
            result = await send_message(project_id, stage_key,
                                        SendMessage(content=_together([c for c, _ in kept]),
                                                    attachments=files[:chat_files.MAX_PER_MESSAGE]), session)
        except HTTPException as exc:
            # Still the owner's words: shown as sent, with why the bot couldn't take them.
            for content, attachments in kept:
                session.add(Message(project_id=project_id, stage_key=stage_key, role="user", content=content,
                                    attachments=attachments))
            session.add(Message(project_id=project_id, stage_key=stage_key, role="error",
                                content=f"Your waiting message couldn't be sent: {exc.detail}"))
            session.commit()
            return None
        run_id = result.get("run_id")
        if not run_id:
            return None
        for m in session.exec(select(Message).where(Message.run_id == run_id, Message.role == "user")).all():
            session.delete(m)
        for content, attachments in kept:
            session.add(Message(project_id=project_id, stage_key=stage_key, role="user", content=content,
                                attachments=attachments, run_id=run_id))
        session.commit()
        return run_id


async def resume_queued() -> None:
    """After a restart: messages that waited for a bot whose run the restart cut off go to it now."""
    with Session(engine) as session:
        pairs = {(m.project_id, m.stage_key) for m in session.exec(select(Message).where(Message.role == "queued"))}
    for project_id, stage_key in sorted(pairs):
        try:
            await send_queued(project_id, stage_key)
        except Exception:
            errors.log.exception("Sending the waiting messages to %s in %s failed", stage_key, project_id)


@app.delete("/api/projects/{project_id}/stages/{stage_key}/messages/{message_id}")
def unqueue_message(project_id: str, stage_key: str, message_id: int, session: Session = Depends(get_session)):
    """Take back a message still waiting for the bot."""
    row = session.get(Message, message_id)
    if not row or row.project_id != project_id or row.stage_key != stage_key or row.role != "queued":
        raise HTTPException(404, "That message was already sent")
    session.delete(row)
    session.commit()
    return {"ok": True}


# A fresh conversation's recap of the bot's recent one (characters): enough to know where things stand.
FRESH_RECAP = 8000


# The start of the note for a run that used up its turns: the lead looks for it to carry the bot on.
TURN_LIMIT = "Stackee paused after a long round of work."


def friendly_run_error(error: str | None, stage_key: str) -> str:
    """What the owner reads when a turn ends badly: plain words, never the tool's own name or output."""
    text = (error or "").lower()
    if "stopped by the owner" in text:
        return "Stopped. Send a message when you want Stackee to carry on."
    if "max_turns" in text or "maximum number of turns" in text:
        return TURN_LIMIT + (
            " Say \"Keep building\" to continue where it stopped."
            if stage_key == BUILD_STAGE
            else " Send a message to continue."
        )
    if claude_accounts.limit_hit(error):
        when = claude_accounts.reset_phrase(error)
        return ("This bot's account has reached its usage limit" + (f", which resets {when}" if when else "")
                + ". Switch it to another account, or try again after the reset.")
    if "usage limit" in text or "rate limit" in text or "overloaded" in text:
        return "Stackee is busy right now. Please try again in a few minutes."
    if "server restarted" in text:
        return "Stackee was interrupted by a restart. Send a message to continue."
    return (
        "Stackee stopped before finishing this reply. Send a message to continue"
        + (", or use Start over to build again from the beginning." if stage_key == BUILD_STAGE else ".")
    )


@app.post("/api/projects/{project_id}/stages/{stage_key}/messages")
async def send_message(project_id: str, stage_key: str, body: SendMessage, session: Session = Depends(get_session)):
    get_project(session, project_id)
    # Before anything else: a message that looks like it holds a secret never reaches the AI or the history.
    if project_keys.looks_secret(body.content):
        raise HTTPException(
            400,
            "This message looks like it contains a secret key, so it wasn't sent or saved. Add keys under "
            "Keys & settings instead: Stackee keeps them encrypted and the AI never sees them.",
        )
    stage = implemented_stage(stage_key, project_id)
    state = get_stage_state(session, project_id, stage_key)
    if state.status == "locked":
        raise HTTPException(409, "Approve the previous stage first")
    if state.status == "approved":
        raise HTTPException(409, "This stage is approved. Reopen it to make changes.")
    require_earlier_approved(session, project_id, stage_key)
    if stage_key == BUILD_STAGE:
        settle_setup(session, project_id)  # nobody picked one: Stackee's recommendation, not a silent default
        require_setup_database(session, project_id)
    team_build = stage_key == BUILD_STAGE and build_team.load_board(project_id) is not None
    # During a team build a message is queued for the Advisor even while an agent is mid-task;
    # anything else waits for the run in progress.
    if active_run(session, project_id, stage_key) and not (team_build and build_team.is_running(project_id)):
        if body.queue:
            return _queue_message(session, project_id, stage_key, body)
        raise HTTPException(409, BOT_BUSY)
    require_not_deploying(session, project_id)  # the code mustn't change while it's being uploaded
    extra_env: dict[str, str] = {}
    if stage_key == DESIGN_STAGE and design_kit.load(project_id).design_engine == "stitch":
        # Google Stitch draws the style options too: its tools, and its key from Stackee's settings.
        stitch_key = stitch.key()
        if not stitch_key:
            raise HTTPException(409, "This team uses Google Stitch, but Stitch isn't connected. Connect it under "
                                     "'Who designs' in the design kit, or switch back to Stackee's designer.")
        stage, extra_env = stitch.design_stage(stage), {stitch.ENV: stitch_key}
    # A landing page is storyboarded first: until the owner approves the storyboard, messages go to
    # the Motion Director (its own conversation each time, carried by the recap), not the builder.
    director_phase = stage_key == BUILD_STAGE and read_setup(project_id)["setup"] == "landing" \
        and storyboard_status(project_id) != "approved" \
        and not (workspace.workspace_path(project_id) / site_runner.BUILD_JSON).exists()
    if director_phase:
        stage = MOTION_DIRECTOR
    elif stage_key == BUILD_STAGE and read_setup(project_id)["setup"] == "landing":
        stage = landing_stage(stage)
    elif stage_key == BUILD_STAGE and site_runner.is_quick(project_id):
        stage = quick_stage(stage)  # no UI Design before it: quick.md says how to pick the look
    # The bot's skills as the owner set them: built-in ones turned off, their own added.
    stage = bot_skills.apply(stage, session.get(Project, project_id))
    stage = bughunter.apply(stage, session.get(Project, project_id))  # a hunter bot's skill-pack index
    stage = lead.with_models(session.get(Project, project_id), stage_key, stage)
    # The bot's permissions from its settings: read only, and a folder outside the project it may read.
    stage, access_note = local_access.apply(stage, project_id, stage_key)
    # The message is checked first: a run that can't start leaves the preview as it was.
    attached = chat_files.describe(project_id, body.attachments)
    if len(attached) != len(body.attachments[:chat_files.MAX_PER_MESSAGE]):
        raise HTTPException(400, "An attached file is missing. Attach it again.")
    content = body.content.strip()
    if not content and not attached:
        raise HTTPException(400, "Message is empty")
    if stage_key == BUILD_STAGE and not director_phase and (site_runner.site_path(project_id) / "node_modules").is_dir():
        # The preview starts with the run (as below), early enough that its address goes in the browser note.
        site_runner.previews.set_working(project_id, True)
    # Its own browser ("Use a browser"): the design bot looks at real sites in the owner's field.
    stage = lead.with_browser(project_id, stage_key, stage)
    # Its own Linux computer ("Use a computer"): the Build team runs tests and checks there.
    stage = lead.with_computer(project_id, stage_key, stage)
    # The MCP servers the owner connected to this bot in its settings (tokens travel in the environment).
    stage, mcp_env, mcp_note = bot_mcp.apply(stage, session.get(Project, project_id), project_id, stage_key)
    extra_env.update(mcp_env)
    if lead.TASK_OPENING.match(body.content or "") or (body.content or "").startswith("The owner wrote to you directly"):
        # One task from the lead (a fix, a change): proven by its own test, not the whole site's every turn.
        extra_env["GAGESITE_LEAD_TASK"] = "1"
    if not content:
        content = "Please look at the attached " + ("file." if len(attached) == 1 else "files.")
    refs = references.describe(project_id, body.references,
                               {b["key"]: b.get("name") for b in lead.config(session.get(Project, project_id))["bots"]})
    files_note = chat_files.prompt_block(project_id, attached) + references.prompt_block(refs)  # where they are, for the AI
    files_json = references.merge(chat_files.dumps(attached), refs)
    if team_build:
        # A team build: the Advisor turns the message into tasks before the next task starts.
        session.add(Message(project_id=project_id, stage_key=stage_key, role="user", content=content,
                            attachments=files_json))
        session.commit()
        build_team.tell_owner_message(project_id, content + files_note)
        if not build_team.is_running(project_id):
            info = build_team.info(project_id) or {}
            patterns.sync(project_id)
            project_keys.write_manifest(project_id)
            build_team.start(project_id, team_after_dev, retry_blocked=info.get("state") == "blocked")
        return {"run_id": None, "queued": True}
    # Bots without a browser: links in a message (the owner's, or the lead's task) are opened here first,
    # in a real browser, so pages built with JavaScript show too: their text and screenshots. A bot with
    # its own browser opens them itself, where the owner can watch.
    if stage_key not in STAGES_BY_KEY and custom_bots.has_browser(project_id, stage_key) and link_reader.find_urls(content):
        prompt = content + "\n\n[Open the links in this message with your own browser (the `browser_*` tools).]" + files_note
    else:
        prompt = content + await read_links_for(project_id, content) + files_note
    if stage_key not in STAGES_BY_KEY:
        prompt += await custom_bots.prepare(project_id, stage_key)
    prompt += mcp_note + access_note

    # A new design: research products like this one and write the design plan first, then the
    # designer draws the styles on it, all in this one run (no separate approval of the plan).
    plan_phase = stage_key == DESIGN_STAGE and design_plan_missing(project_id)
    fresh_start = False
    if director_phase:
        # The Director's own short conversation; the builder's conversation starts after approval.
        resume, run_session = False, str(uuid.uuid4())
        write_other_looks(session, project_id)
    else:
        # The first message starts a new Claude session; later ones resume it. A new task from the lead
        # starts a fresh one: what the bot needs is in the brief, the project's files and a short recap.
        if body.fresh and state.session_id is not None:
            state.session_id = None
            fresh_start = True
        resume = state.session_id is not None
        if not resume:
            state.session_id = str(uuid.uuid4())
            session.add(state)
        # A resumed session keeps the instructions it started with (--append-system-prompt-file is
        # ignored on resume). When they have changed since, pass the current ones along once.
        instructions = stage_prompt_file(stage).read_text(encoding="utf-8")
        current_hash = hashlib.sha256(instructions.encode("utf-8")).hexdigest()
        if resume and state.prompt_hash != current_hash:
            prompt = (
                "<updated-instructions>\nStackee's instructions for this step were updated since this conversation "
                "started. These replace your earlier instructions wherever they differ; follow them from now on. "
                "Do not mention this update to the owner.\n\n" + instructions + "\n</updated-instructions>\n\n" + prompt
            )
        state.prompt_hash = current_hash
        session.add(state)
        run_session = state.session_id

    run = Run(project_id=project_id, stage_key=stage_key, session_id=run_session)
    session.add(run)
    session.add(Message(project_id=project_id, stage_key=stage_key, role="user", content=content, run_id=run.id,
                        attachments=files_json))
    session.commit()
    workspace.refresh_platform_files(project_id)
    bughunter.sync(project_id)  # a bug-hunter team's skill packs, as files the bots read on demand
    project_keys.write_manifest(project_id)  # names only: the AI never sees a value
    pre = []
    if stage_key in (DESIGN_STAGE, BUILD_STAGE):
        index = patterns.sync(project_id)  # the page and site guides this plan needs
        research = patterns.to_research(index) if stage_key == DESIGN_STAGE else []
        if research:
            # Guides nobody has written yet: first study the leading real products of that kind
            # (the only run with web access), add the guides to the library, then design with them.
            folder, research_prompt = patterns.prepare_research(project_id, research)

            def after_research(_result, folder=folder, items=research) -> None:
                patterns.adopt_research(folder, items)
                patterns.sync(project_id)

            pre.append((PATTERN_RESEARCH, folder, research_prompt, after_research))
        if plan_phase and patterns.needs_project_research(project_id):
            # Every project: research products like THIS one (other layouts, how parts combine).
            project_folder, project_prompt = patterns.prepare_project_research(project_id)

            def after_project_research(_result, folder=project_folder) -> None:
                patterns.adopt_project_research(folder, project_id)

            pre.append((PROJECT_RESEARCH, project_folder, project_prompt, after_project_research))
        if plan_phase:
            # The Design Strategist writes docs/03-design/blueprint.json; the styles are drawn on it next.
            strategist_prompt = (
                content + files_note + "\n\n<gagesite-note>Write the design plan now. The three styles are drawn "
                "on it right after you, in the same turn, so do not ask the owner to approve it: finish with one "
                "short sentence on what the plan follows.</gagesite-note>"
            )

            def after_plan(_result) -> None:
                if read_blueprint(project_id):
                    _set_plan_status(project_id, "approved")

            pre.append((DESIGN_STRATEGIST, workspace.workspace_path(project_id), strategist_prompt, after_plan))
    if stage_key == BUILD_STAGE and not director_phase:
        site_runner.ensure_site(project_id)  # the starter template, on the first build
        # While Stackee changes the site, the preview runs in development mode (changes show at once).
        site_runner.previews.set_working(project_id, True)

    read_artifact, _ = artifact_reader(project_id, stage_key)
    run_id, started_session, state_id = run.id, run_session, state.id
    began = time.time()  # images the bot saves from now on show under its reply

    def recap(limit: int = 24000) -> str:
        """The conversation so far in plain text, for when it has to continue in a fresh Claude
        conversation (e.g. after switching Claude accounts, or a new task: `limit` characters)."""
        with Session(engine) as s:
            rows = s.exec(
                select(Message)
                .where(Message.project_id == project_id, Message.stage_key == stage_key,
                       Message.role.in_(("user", "assistant")), Message.run_id != run_id)
                .order_by(Message.created_at.desc())
                .limit(40)
            ).all()
        lines, size = [], 0
        for m in rows:  # newest first, so the most recent part survives the size limit
            line = f"{'Owner' if m.role == 'user' else 'Stackee'}: {m.content.strip()}"
            if size + len(line) > limit:
                break
            lines.append(line)
            size += len(line)
        return "\n\n".join(reversed(lines))

    async def on_finish(handle: RunHandle, result: RunResult) -> None:
        await saved(handle, result)
        # Messages the owner sent while it worked go to it now; the chat follows the new run.
        try:
            nxt = await send_queued(project_id, stage_key)
        except Exception:
            errors.log.exception("Sending the waiting messages to %s in %s failed", stage_key, project_id)
            nxt = None
        if nxt:
            handle.publish({"type": "next", "run_id": nxt})

    async def saved(handle: RunHandle, result: RunResult) -> None:
        with Session(engine) as s:
            finished = s.get(Run, run_id)
            finished.status = "failed" if result.is_error else "succeeded"
            finished.error, finished.cost_usd, finished.finished_at = result.error, result.cost_usd, utcnow()
            if result.session_id and result.session_id != started_session and not plan_phase and not director_phase:
                # Carried on in a fresh Claude conversation: the next message continues that one.
                finished.session_id = result.session_id
                stage_state = s.get(StageState, state_id)
                if stage_state:
                    stage_state.session_id = result.session_id
                    s.add(stage_state)
            s.add(finished)
            if result.assistant_text:
                steps = list(result.steps or [])
                # The images it made (or replaced) in this run: shown under its answer, here and in the team chat.
                made = image_tool.made_since(workspace.workspace_path(project_id), stage_key, began)
                if made:
                    steps.append({"t": "images", "bot": stage_key, "files": made})
                s.add(Message(project_id=project_id, stage_key=stage_key, role="assistant",
                              content=result.assistant_text, run_id=run.id,
                              steps=json.dumps(steps) if steps else None))
            if result.is_error:
                # The run keeps the technical detail; the owner gets plain words.
                s.add(Message(project_id=project_id, stage_key=stage_key, role="error",
                              content=friendly_run_error(result.error, stage_key), run_id=run.id))
            s.commit()
        artifact = read_artifact(project_id)
        handle.publish({"type": "artifact", "ready": artifact["ready"], "errors": artifact["errors"]})
        if director_phase:
            handle.publish({"type": "storyboard"})
            return
        if stage_key == pull_requests.REVIEWER:  # its verdict goes on the pull request's card
            await asyncio.to_thread(pull_requests.after_run, project_id, stage_key, result.is_error)
        if stage_key == BUILD_STAGE:
            # Done: a finished website is previewed as its production build (what goes online).
            site_runner.previews.set_working(project_id, False)
        if stage_key == BUILD_STAGE and not result.is_error:
            asyncio.create_task(after_build(project_id, f"Stackee: {content[:60]}"))
            # An API running on the owner's server gets the change (when set to update by itself).
            api_server.after_change(project_id)

    if plan_phase or director_phase:
        earlier = recap()
        prompt = (f"<earlier-conversation>\n{earlier}\n</earlier-conversation>\n\n" if earlier else "") \
            + "The owner's message:\n" + prompt
    elif fresh_start:
        earlier = recap(FRESH_RECAP)
        prompt = ((f"<your-recent-work>\nThe end of your earlier conversation on this project, for context (the "
                   f"project's files hold the rest):\n{earlier}\n</your-recent-work>\n\n" if earlier else "")
                  + prompt)

    runs.start(
        run_id=run.id,
        stage=lead.with_web(project_id, stage_key, stage),  # the bot's web search switch
        workspace=workspace.workspace_path(project_id),
        prompt=prompt,
        session_id=run_session,
        resume=resume,
        on_finish=on_finish,
        recap_for=recap,
        extra_env=extra_env,
        pre=pre,
    )
    return {"run_id": run.id}


# ---------- Stage 3: the design plan (Design Strategist), approved before styles are drawn ----------

BLUEPRINT_JSON = "docs/03-design/blueprint.json"


def read_blueprint(project_id: str) -> dict | None:
    raw = workspace.read_text(project_id, BLUEPRINT_JSON)
    try:
        data = json.loads(raw) if raw else None
    except json.JSONDecodeError:
        return None
    return data if isinstance(data, dict) else None


def design_plan_needed(project_id: str) -> bool:
    """The owner no longer approves the plan on its own: it is written right before the styles are
    drawn, in the same run, and shown beside them. Kept for the API ("needed" is always False)."""
    return False


def design_plan_missing(project_id: str) -> bool:
    """A new design without a plan yet: the Design Strategist writes one before the styles are drawn.
    Designs whose styles were drawn before plans existed carry on as they were."""
    root = workspace.workspace_path(project_id) / "docs" / "03-design"
    return not (root / "directions.json").exists() and read_blueprint(project_id) is None


@app.get("/api/projects/{project_id}/design/plan")
def get_design_plan(project_id: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    index_raw = workspace.read_text(project_id, "docs/03-patterns/index.json")
    try:
        index = json.loads(index_raw) if index_raw else {}
    except json.JSONDecodeError:
        index = {}
    return {
        "plan": read_blueprint(project_id),
        "needed": design_plan_needed(project_id),
        "candidates": patterns.project_candidates(project_id),
        "guides": index.get("studied") or {},
    }


def _set_plan_status(project_id: str, status: str) -> dict:
    plan = read_blueprint(project_id)
    if not plan:
        raise HTTPException(409, "There is no design plan yet")
    plan["status"] = status
    if status == "approved":
        plan["approved_at"] = utcnow().isoformat()
    else:
        plan.pop("approved_at", None)
    path = workspace.workspace_path(project_id) / BLUEPRINT_JSON
    path.write_text(json.dumps(plan, indent=2, ensure_ascii=False), encoding="utf-8")
    return plan


@app.post("/api/projects/{project_id}/design/plan/approve")
def approve_design_plan(project_id: str, session: Session = Depends(get_session)):
    """The owner approves the design plan; the next message draws the three styles on it."""
    get_project(session, project_id)
    if get_stage_state(session, project_id, DESIGN_STAGE).status != "active":
        raise HTTPException(409, "Open UI Design to change its plan")
    if active_run(session, project_id):
        raise HTTPException(409, "Stackee is still working on this team")
    return {"plan": _set_plan_status(project_id, "approved")}


@app.post("/api/projects/{project_id}/design/plan/reopen")
def reopen_design_plan(project_id: str, session: Session = Depends(get_session)):
    """Back to the plan (only before any style is drawn)."""
    get_project(session, project_id)
    if (workspace.workspace_path(project_id) / "docs" / "03-design" / "directions.json").exists():
        raise HTTPException(409, "The styles are already drawn on this plan. Ask for changes in the chat instead.")
    if active_run(session, project_id):
        raise HTTPException(409, "Stackee is still working on this team")
    return {"plan": _set_plan_status(project_id, "draft")}


# ---------- Stage 4 as an agent team (docs/plans/stage4-agent-team.md) ----------

async def team_after_dev(project_id: str, message: str) -> None:
    """After each Developer task: show the owner the preview. QA runs the self-test; the code goes to
    GitHub as a pull request once the owner approves the Build team's work."""
    try:
        if (site_runner.site_path(project_id) / "node_modules").is_dir():
            site_runner.previews.start(project_id)
    except Exception:
        pass


# ---------- Stage 4: how the website is built ----------

SETUP_JSON = "docs/04-setup.json"
# 1. UI + API together (Next.js + Prisma), 2. UI + a dedicated API service,
# 3. static UI that calls another service's existing API (no backend or database of our own).
# 4. a landing page: one commercial, modern page, designed by Stage 4 itself (UI Design can be skipped).
SETUPS = ("all_in_one", "api_service", "static_external", "landing")
SETUP_LANGUAGES = ("typescript", "python")
AVAILABLE_SETUPS = ("all_in_one", "api_service", "static_external", "landing")
URL = re.compile(r"^https?://[^\s/$.?#][^\s]*$", re.IGNORECASE)
# The landing page's hero video (made by the owner, e.g. in Google Flow), served by the site itself.
LANDING_VIDEO_TYPES = {"video/mp4": ".mp4", "video/webm": ".webm"}
LANDING_VIDEO_MAX = 60 * 1024 * 1024


class BuildSetup(BaseModel):
    setup: Literal["all_in_one", "api_service", "static_external", "landing"] = "all_in_one"
    api_language: Literal["typescript", "python"] = "typescript"
    # Option 4: the landing page's showpiece. "modern" = motion and layered visuals, "3d" = a
    # three.js scene, "video" = a full-screen video hero (the owner makes it in Google Flow).
    landing_style: Literal["modern", "3d", "video"] = "modern"
    # Option 3: the other service's API the static pages call.
    api_base_url: str = ""
    api_docs_url: str = ""
    api_auth: Literal["none", "public_key"] = "none"
    api_notes: str = ""


def read_setup(project_id: str) -> dict:
    raw = workspace.read_text(project_id, SETUP_JSON)
    try:
        data = json.loads(raw) if raw else {}
    except json.JSONDecodeError:
        data = {}
    try:
        setup = BuildSetup.model_validate({k: v for k, v in data.items() if k in BuildSetup.model_fields})
    except Exception:
        setup = BuildSetup()
    return setup.model_dump()


def setup_info(session: Session, project_id: str) -> dict:
    setup = read_setup(project_id)
    schema, _ = read_json(project_id, SCHEMA_JSON)
    db_state = get_stage_state(session, project_id, DATA_STAGE).status
    return {
        **setup,
        "available": list(AVAILABLE_SETUPS),
        # Only a dedicated API service insists on a database of its own.
        "needs_database": setup["setup"] == "api_service",
        "database_ready": db_state == "approved" and isinstance(schema, dict) and schema.get("mode") != "none",
        # Option 3 may be built before the service is known (it can be given later): never blocks.
        "needs_service": False,
        "locked": (workspace.workspace_path(project_id) / site_runner.BUILD_JSON).exists(),
        "design_skipped": (workspace.workspace_path(project_id) / DESIGN_SKIP_JSON).exists(),
        # Chosen when the project was created, or left to Stackee's recommendation.
        "chosen_at_start": read_start(project_id).get("setup") not in (None, "unsure"),
        "recommended": recommended_setup(project_id),
        "recommended_why": recommended_setup(project_id, why=True),
        "landing_video": landing_video(project_id),
        "landing_video_portrait": landing_video(project_id, "hero-portrait"),
        "video_prompts": landing_prompts(project_id),
        # The owner's secret keys: they need a server to be used, which a static UI doesn't have.
        "server_keys": [k["name"] for k in project_keys.overview(project_id)
                        if k.get("source") == "owner" and k.get("secret")],
    }


@app.get("/api/projects/{project_id}/build/setup")
def get_build_setup(project_id: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    return setup_info(session, project_id)


@app.put("/api/projects/{project_id}/build/setup")
def put_build_setup(project_id: str, body: BuildSetup, session: Session = Depends(get_session)):
    """Choose how the website is built, before the build starts."""
    get_project(session, project_id)
    if get_stage_state(session, project_id, BUILD_STAGE).status == "approved":
        raise HTTPException(409, "This stage is approved. Reopen it to make changes.")
    if (workspace.workspace_path(project_id) / site_runner.BUILD_JSON).exists():
        raise HTTPException(409, "The build has started with its setup. Use Start over to choose another.")
    if body.setup not in AVAILABLE_SETUPS:
        raise HTTPException(400, "This setup is not available yet")
    for label, value in (("API address", body.api_base_url), ("Docs link", body.api_docs_url)):
        if value.strip() and not URL.match(value.strip()):
            raise HTTPException(400, f"{label} must start with https:// (or http://)")
    data = body.model_dump()
    data.update(api_base_url=body.api_base_url.strip(), api_docs_url=body.api_docs_url.strip(),
                api_notes=body.api_notes.strip()[:500])
    if (workspace.workspace_path(project_id) / DESIGN_SKIP_JSON).exists() and body.setup != "landing":
        raise HTTPException(409, "UI Design was skipped, so only a landing page can be built. "
                                 "Reopen UI Design to design a full website.")
    write_setup(project_id, data)
    return setup_info(session, project_id)


def recommended_setup(project_id: str, why: bool = False) -> str:
    """Stackee's pick for this plan: a dedicated API when other programs must use the data,
    a landing page for a landing project, otherwise the pages and API together."""
    if read_start(project_id).get("kind") == "landing":
        return "A single landing page." if why else "landing"
    scope, _ = read_json(project_id, SCOPE_JSON)
    if not isinstance(scope, dict):
        return ""  # no plan yet: nothing to base a recommendation on
    access = scope.get("program_access")
    if isinstance(access, dict) and access.get("needed"):
        return ("Your plan says other programs (an app, partners) will use your data, so a separate API "
                "suits it best." if why else "api_service")
    return ("Your plan is a website with its own data, so the pages and API together are simplest."
            if why else "all_in_one")


SETUP_NAMES = {"all_in_one": "the pages and their API together", "api_service": "the pages plus a separate API service",
               "landing": "a single landing page"}
# The same, as the owner hears it in the team chat (no "API"): the note when Stackee settles it for them.
SETUP_SAID = {"all_in_one": "I'm building it as one website, since no other program needs to reach it.",
              "api_service": "I'm building the website with a separate service other programs can reach, as your "
                             "plan asks.",
              "landing": "I'm building it as a single page."}


def settle_setup(session: Session, project_id: str) -> str | None:
    """The first build is starting and nobody picked how the website is built (left to Stackee at the start, or
    a team the lead runs on its own): Stackee's recommendation for the plan is written down and used, never a
    silent fallback to the pages and API together, and the owner hears which one. Returns the pick, or None
    when a setup was already chosen or the build has begun."""
    root = workspace.workspace_path(project_id)
    if ((root / SETUP_JSON).exists() or (root / site_runner.BUILD_JSON).exists()
            or (site_runner.site_path(project_id) / "package.json").exists()):
        return None
    pick, why = recommended_setup(project_id), recommended_setup(project_id, why=True)
    if pick not in SETUP_NAMES:
        return None
    if pick == "api_service":
        schema, _ = read_json(project_id, SCHEMA_JSON)
        if not (get_stage_state(session, project_id, DATA_STAGE).status == "approved"
                and isinstance(schema, dict) and schema.get("mode") != "none"):
            # A separate API keeps its own database: without one designed, the pages and API go together.
            pick, why = "all_in_one", ("Your plan has other programs using it, which suits a separate API, but no "
                                       "database was designed for one, so the pages and API go together.")
    write_setup(project_id, BuildSetup(setup=pick, api_language=read_start(project_id).get("api_language")
                                       or "typescript").model_dump())
    said = SETUP_SAID[pick] if pick == recommended_setup(project_id) else (
        "Your plan has other programs reaching it, but no database was designed for that yet, so I'm building it "
        "as one website for now.")
    lead.say(project_id, said, kind="note")
    return pick


def write_setup(project_id: str, data: dict) -> None:
    path = workspace.workspace_path(project_id) / SETUP_JSON
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")


def landing_video_dir(project_id: str) -> Path:
    return site_runner.site_path(project_id) / "public" / "media"


def landing_video(project_id: str, name: str = "hero") -> dict | None:
    folder = landing_video_dir(project_id)
    for ext in LANDING_VIDEO_TYPES.values():
        path = folder / f"{name}{ext}"
        if path.exists():
            return {"file": f"/media/{name}{ext}", "size": path.stat().st_size}
    return None


@app.post("/api/projects/{project_id}/build/landing-video")
async def upload_landing_video(project_id: str, file: UploadFile, session: Session = Depends(get_session)):
    """The landing page's hero video (e.g. made in Google Flow). Saved where the site serves it."""
    get_project(session, project_id)
    if get_stage_state(session, project_id, BUILD_STAGE).status == "approved":
        raise HTTPException(409, "This stage is approved. Reopen it to make changes.")
    require_not_deploying(session, project_id)
    ext = LANDING_VIDEO_TYPES.get((file.content_type or "").lower())
    if not ext:
        raise HTTPException(400, "Upload an MP4 or WebM video.")
    data = await file.read(LANDING_VIDEO_MAX + 1)
    if len(data) > LANDING_VIDEO_MAX:
        raise HTTPException(400, "The video is over 60 MB. Export it shorter or smaller (1080p, 8-15 seconds is plenty).")
    site_runner.ensure_site(project_id)
    folder = landing_video_dir(project_id)
    folder.mkdir(parents=True, exist_ok=True)
    for other in LANDING_VIDEO_TYPES.values():
        (folder / f"hero{other}").unlink(missing_ok=True)
    (folder / f"hero{ext}").write_bytes(data)
    # Also as a frame sequence, so the page can play it with the scroll.
    await asyncio.to_thread(flow_video.make_scroll_frames, folder / f"hero{ext}")
    return setup_info(session, project_id)


STORYBOARD_JSON = "docs/04-storyboard.json"
STORYBOARD_MD = "docs/04-storyboard.md"
# Before the storyboard, the Director offers 2 or 3 different looks; the owner picks one.
LANDING_DIRECTIONS_JSON = "docs/04-directions.json"
OTHER_LOOKS_MD = "docs/01-sources/other-looks.md"


def read_directions(project_id: str) -> dict | None:
    data, _ = read_json(project_id, LANDING_DIRECTIONS_JSON)
    return data if isinstance(data, dict) and isinstance(data.get("directions"), list) else None


def project_look(project_id: str) -> dict | None:
    """The look a landing page settled on: its chosen direction, else its storyboard's mood."""
    directions = read_directions(project_id)
    if directions and directions.get("status") == "chosen":
        chosen = next((d for d in directions["directions"]
                       if isinstance(d, dict) and d.get("id") == directions.get("chosen")), None)
        if chosen:
            return {"display": (chosen.get("type") or {}).get("display", ""), "palette": chosen.get("palette", []),
                    "motion": chosen.get("signature_motion", ""), "layout": chosen.get("layout", ""),
                    "name": chosen.get("name", "")}
    board = read_storyboard(project_id)
    if board and isinstance(board.get("mood"), dict):
        mood = board["mood"]
        return {"display": mood.get("type", ""), "palette": mood.get("palette", []), "motion": "",
                "layout": "", "name": board.get("concept", "")}
    return None


def write_other_looks(session: Session, project_id: str) -> None:
    """What Stackee's other landing pages already look like, so a new one doesn't repeat them."""
    lines = []
    for other in session.exec(select(Project).order_by(Project.created_at.desc())).all():
        if other.id == project_id or len(lines) >= 12:
            continue
        look = project_look(other.id)
        if not look:
            continue
        palette = ", ".join(str(c) for c in (look.get("palette") or [])[:6])
        parts = [f"display type: {look['display']}" if look.get("display") else "",
                 f"palette: {palette}" if palette else "",
                 f"layout: {look['layout']}" if look.get("layout") else "",
                 f"signature motion: {look['motion']}" if look.get("motion") else ""]
        lines.append(f"- {look.get('name') or 'A landing page'}: " + "; ".join(p for p in parts if p))
    path = workspace.workspace_path(project_id) / OTHER_LOOKS_MD
    path.parent.mkdir(parents=True, exist_ok=True)
    if lines:
        path.write_text("# Looks Stackee's other landing pages already use\n\n"
                        "Don't reuse their display font, palette or signature motion.\n\n" + "\n".join(lines) + "\n",
                        encoding="utf-8")
    else:
        path.unlink(missing_ok=True)


class ChooseDirection(BaseModel):
    id: str = PydanticField(min_length=1, max_length=8)
    note: str = PydanticField(default="", max_length=1000)


@app.post("/api/projects/{project_id}/build/directions/choose")
def choose_direction(project_id: str, body: ChooseDirection, session: Session = Depends(get_session)):
    """The owner picks one of the Director's looks (with an optional note); the storyboard follows it."""
    get_project(session, project_id)
    if active_run(session, project_id):
        raise HTTPException(409, "Wait for Stackee to finish first")
    data = read_directions(project_id)
    if not data or not any(isinstance(d, dict) and d.get("id") == body.id for d in data["directions"]):
        raise HTTPException(404, "That direction isn't offered")
    if (workspace.workspace_path(project_id) / site_runner.BUILD_JSON).exists():
        raise HTTPException(409, "The page is already being built. Ask for changes in Implementation.")
    data.update(status="chosen", chosen=body.id, owner_note=body.note.strip(), chosen_at=utcnow().isoformat())
    root = workspace.workspace_path(project_id)
    (root / LANDING_DIRECTIONS_JSON).write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    # A storyboard made for another direction is made again.
    for name in (STORYBOARD_JSON, STORYBOARD_MD):
        (root / name).unlink(missing_ok=True)
    return get_storyboard(project_id, session)


def read_storyboard(project_id: str) -> dict | None:
    data, _ = read_json(project_id, STORYBOARD_JSON)
    return data if isinstance(data, dict) else None


def storyboard_status(project_id: str) -> str | None:
    board = read_storyboard(project_id)
    return board.get("status") if board else None


@app.get("/api/projects/{project_id}/build/storyboard")
def get_storyboard(project_id: str, session: Session = Depends(get_session)):
    """The landing page's scroll storyboard (the Motion Director's), for the owner to review."""
    get_project(session, project_id)
    board = read_storyboard(project_id)
    return {
        "storyboard": board,
        "directions": read_directions(project_id),
        "markdown": workspace.read_text(project_id, STORYBOARD_MD),
        "approved": bool(board) and board.get("status") == "approved",
        "build_started": (workspace.workspace_path(project_id) / site_runner.BUILD_JSON).exists(),
    }


@app.post("/api/projects/{project_id}/build/storyboard/approve")
def approve_storyboard(project_id: str, session: Session = Depends(get_session)):
    """The owner is happy with the storyboard: the builder builds from it next."""
    get_project(session, project_id)
    if active_run(session, project_id):
        raise HTTPException(409, "Wait for Stackee to finish the storyboard first")
    board = read_storyboard(project_id)
    if not board or not board.get("sections"):
        raise HTTPException(409, "There is no storyboard yet")
    board["status"] = "approved"
    board["approved_at"] = utcnow().isoformat()
    (workspace.workspace_path(project_id) / STORYBOARD_JSON).write_text(
        json.dumps(board, indent=2, ensure_ascii=False), encoding="utf-8")
    return get_storyboard(project_id, session)


LANDING_PROMPTS_JSON = "docs/04-landing-video.json"


def landing_prompts(project_id: str) -> list[dict]:
    """The Google Flow prompts the builder wrote for this landing page's hero video."""
    data, _ = read_json(project_id, LANDING_PROMPTS_JSON)
    prompts = (data or {}).get("prompts") if isinstance(data, dict) else None
    return [
        {"title": str(p.get("title") or f"Version {i + 1}")[:80], "prompt": str(p["prompt"])[:2000],
         "aspect": p.get("aspect") if p.get("aspect") in flow_video.ASPECTS else "16:9",
         # Hero loops are 6 to 10 seconds (longer costs more credits and loads slower).
         "seconds": min(10, max(6, int(p.get("seconds") or 8))) if str(p.get("seconds") or "8").isdigit() else 8}
        for i, p in enumerate(prompts or []) if isinstance(p, dict) and str(p.get("prompt") or "").strip()
    ][:6]


@app.get("/api/flow")
def flow_status():
    """Stackee's own Google Flow sign-in, used to make landing page videos in the background."""
    return flow_video.worker.status()


@app.post("/api/flow/sign-in")
def flow_sign_in():
    """Opens a normal Chrome window on Stackee's Flow profile; the owner signs in there by hand."""
    try:
        flow_video.worker.open_sign_in()
    except flow_video.FlowError as exc:
        raise HTTPException(409, str(exc)) from None
    return flow_video.worker.status()


@app.post("/api/flow/check")
async def flow_check():
    try:
        return await asyncio.to_thread(flow_video.worker.check)
    except flow_video.FlowError as exc:
        raise HTTPException(409, str(exc)) from None


class FlowVideoRequest(BaseModel):
    prompt: str = PydanticField(min_length=1, max_length=2000)
    aspect: Literal["16:9", "9:16"] = "16:9"
    seconds: int = PydanticField(default=8, ge=6, le=10)


@app.post("/api/projects/{project_id}/build/landing-video/generate")
def generate_landing_video(project_id: str, body: FlowVideoRequest, session: Session = Depends(get_session)):
    """Make the hero video with Google Flow in the background (one generation, the owner's credits)."""
    get_project(session, project_id)
    if get_stage_state(session, project_id, BUILD_STAGE).status == "approved":
        raise HTTPException(409, "This stage is approved. Reopen it to make changes.")
    require_not_deploying(session, project_id)
    site_runner.ensure_site(project_id)
    name = "hero" if body.aspect == "16:9" else "hero-portrait"
    try:
        job = flow_video.worker.submit(project_id, body.prompt, body.aspect,
                                       landing_video_dir(project_id) / f"{name}.mp4", body.seconds)
    except flow_video.FlowError as exc:
        raise HTTPException(409, str(exc)) from None
    return flow_video._job_view(job)


@app.get("/api/projects/{project_id}/build/landing-video/jobs")
def landing_video_jobs(project_id: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    return flow_video.worker.project_jobs(project_id)


@app.delete("/api/projects/{project_id}/build/landing-video")
def delete_landing_video(project_id: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    if get_stage_state(session, project_id, BUILD_STAGE).status == "approved":
        raise HTTPException(409, "This stage is approved. Reopen it to make changes.")
    require_not_deploying(session, project_id)
    for name in ("hero", "hero-portrait"):
        for ext in LANDING_VIDEO_TYPES.values():
            (landing_video_dir(project_id) / f"{name}{ext}").unlink(missing_ok=True)
        shutil.rmtree(landing_video_dir(project_id) / f"{name}-frames", ignore_errors=True)
    return setup_info(session, project_id)


@app.post("/api/projects/{project_id}/design/skip")
def skip_design(project_id: str, session: Session = Depends(get_session)):
    """Skip UI Design to build a landing page: Stage 4's landing designer does the look itself."""
    get_project(session, project_id)
    state = get_stage_state(session, project_id, DESIGN_STAGE)
    if state.status == "approved":
        return {"ok": True, "already": True}
    if state.status != "active":
        raise HTTPException(409, "Finish the earlier stages first")
    if active_run(session, project_id):
        raise HTTPException(409, "Wait for Stackee to finish first")
    require_earlier_approved(session, project_id, DESIGN_STAGE)
    root = workspace.workspace_path(project_id)
    if not (root / site_runner.BUILD_JSON).exists():
        setup = read_setup(project_id)
        setup["setup"] = "landing"
        write_setup(project_id, setup)
    elif read_setup(project_id)["setup"] != "landing":
        raise HTTPException(409, "The build has already started as a full website. Use Start over in "
                                 "Implementation first.")
    skip_file = root / DESIGN_SKIP_JSON
    skip_file.parent.mkdir(parents=True, exist_ok=True)
    skip_file.write_text(json.dumps({"skipped": True, "for": "landing", "at": utcnow().isoformat()}, indent=2),
                         encoding="utf-8")
    state.status, state.approved_at, state.artifact_hash = "approved", utcnow(), None
    session.add(state)
    nxt = get_stage_state(session, project_id, BUILD_STAGE)
    if nxt.status == "locked":
        nxt.status = "active"
        session.add(nxt)
    session.commit()
    sync_pipeline_file(session, project_id)
    return {"ok": True}


@app.get("/api/projects/{project_id}/build/team")
def team_info(project_id: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    return build_team.info(project_id)


class TeamStart(BaseModel):
    retry_blocked: bool = False


@app.post("/api/projects/{project_id}/build/team/start")
async def team_start(project_id: str, body: TeamStart | None = None, session: Session = Depends(get_session)):
    """Start (or resume) the team build: Advisor plans, Developer builds, QA tests each task."""
    get_project(session, project_id)
    state = get_stage_state(session, project_id, BUILD_STAGE)
    if state.status != "active":
        raise HTTPException(409, "Approve the design first" if state.status == "locked" else "This stage is approved. Reopen it to make changes.")
    require_earlier_approved(session, project_id, BUILD_STAGE)
    settle_setup(session, project_id)
    require_setup_database(session, project_id)
    if read_setup(project_id)["setup"] == "landing" and build_team.load_board(project_id) is None:
        raise HTTPException(409, "A landing page is built by one builder, not a team. Use 'Build my landing page'.")
    if active_run(session, project_id):
        raise HTTPException(409, "Stackee is still working on this team")
    require_not_deploying(session, project_id)
    site_runner.ensure_site(project_id)
    patterns.sync(project_id)
    project_keys.write_manifest(project_id)
    build_team.start(project_id, team_after_dev, retry_blocked=bool(body and body.retry_blocked))
    return build_team.info(project_id) or {"state": "running", "message": "", "current": {}, "tasks": [], "inbox": 0,
                                           "max_attempts": build_team.MAX_ATTEMPTS}


@app.post("/api/projects/{project_id}/build/team/pause")
def team_pause(project_id: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    build_team.pause(project_id)
    return build_team.info(project_id)


@app.post("/api/runs/{run_id}/stop")
def stop_run(run_id: str):
    """The owner pressed Stop: end this run now. What was already written is kept."""
    if not runs.stop(run_id):
        raise HTTPException(404, "Nothing is running")
    return {"ok": True}


@app.get("/api/runs/{run_id}/events")
async def run_events(run_id: str):
    handle = runs.get(run_id)
    if not handle:
        raise HTTPException(404, "Run not found (it may have finished before a server restart)")

    async def stream():
        async for event in handle.subscribe():
            yield {"event": "message", "data": json.dumps(event)}

    return EventSourceResponse(stream())


@app.get("/api/runs/{run_id}/file/{path:path}")
def run_file(run_id: str, path: str):
    """An image or PDF a running bot opened, for the live view of its work. Only from its own folder,
    only images and PDFs, never a file that looks like it holds secrets."""
    handle = runs.get(run_id)
    media = work_view.media_type(path)
    if not handle or not handle.root or not media or work_view.secret(path):
        raise HTTPException(404, "Not found")
    root = Path(handle.root).resolve()
    target = (root / path).resolve()
    if not target.is_relative_to(root) or not target.is_file():
        raise HTTPException(404, "Not found")
    headers = {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}
    if media == "image/svg+xml":
        headers["Content-Security-Policy"] = "sandbox"  # an SVG could carry script: only ever a picture
    return FileResponse(target, media_type=media, headers=headers)


@app.get("/api/projects/{project_id}/stages/{stage_key}/artifact")
def get_artifact(project_id: str, stage_key: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    implemented_stage(stage_key, project_id)
    read_artifact, _ = artifact_reader(project_id, stage_key)
    return read_artifact(project_id)


def editable_scope(session: Session, project_id: str) -> dict:
    """The plan file, for a change the owner makes directly (not through Claude)."""
    get_project(session, project_id)
    if active_run(session, project_id):
        raise HTTPException(409, "Wait for Stackee to finish first")
    if get_stage_state(session, project_id, "01-scope").status == "approved":
        raise HTTPException(409, "The plan is approved. Reopen it to make changes.")
    raw = workspace.read_text(project_id, SCOPE_JSON)
    if raw is None:
        raise HTTPException(409, "There is no plan yet")
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        raise HTTPException(409, "The plan file is being rewritten; try again in a moment")


def write_scope(project_id: str, data: dict) -> dict:
    (workspace.workspace_path(project_id) / SCOPE_JSON).write_text(
        json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return scope_artifact(project_id)


# ---------- Stage 1: the workflow flowchart, generated on request once the requirements are in ----------

FLOWCHART_JSON = "docs/01-flowchart.json"
FLOWCHART_RUN = "01-flowchart"  # its runs' stage key: kept out of the plan's chat


def flowchart_info(session: Session, project_id: str) -> dict:
    root = workspace.workspace_path(project_id)
    chart_path, scope_path = root / FLOWCHART_JSON, root / SCOPE_JSON
    chart, error = None, None
    if chart_path.exists():
        try:
            chart = json.loads(chart_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            error = "The flowchart file is damaged. Generate it again."
    run = session.exec(
        select(Run).where(Run.project_id == project_id, Run.stage_key == FLOWCHART_RUN).order_by(Run.started_at.desc())
    ).first()
    state = get_stage_state(session, project_id, "01-scope")
    artifact = scope_artifact(project_id)
    open_questions = len((artifact.get("data") or {}).get("open_questions") or [])
    # Generate only once the requirements are gathered: the plan is marked ready, or approved.
    ready = artifact["ready"] or state.status == "approved"
    busy = active_run(session, project_id)
    if busy and busy.stage_key != FLOWCHART_RUN:
        reason = "Stackee is working on this team. Try again when it finishes."
    elif not ready:
        reason = (f"Stackee is still gathering your requirements ({open_questions} open "
                  f"{'question' if open_questions == 1 else 'questions'}). The flowchart can be made once the plan is ready."
                  if open_questions else "Stackee is still gathering your requirements. The flowchart can be made once the plan is ready.")
    else:
        reason = ""
    return {
        "chart": chart,
        "error": error,
        "generated_at": chart_path.stat().st_mtime if chart else None,
        # The plan changed after the flowchart was made: offer to make it again.
        "stale": bool(chart) and scope_path.exists() and scope_path.stat().st_mtime > chart_path.stat().st_mtime + 1,
        "running": bool(run and run.status == "running"),
        "failed": bool(run and run.status == "failed"),
        "can_generate": ready and not busy,
        "reason": reason,
    }


@app.get("/api/projects/{project_id}/scope/flowchart")
def get_flowchart(project_id: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    return flowchart_info(session, project_id)


@app.post("/api/projects/{project_id}/scope/flowchart")
async def generate_flowchart(project_id: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    info = flowchart_info(session, project_id)
    if not info["can_generate"]:
        raise HTTPException(409, info["reason"] or "The flowchart can't be made right now.")
    from .stages import SCOPE_FLOWCHART

    run = Run(project_id=project_id, stage_key=FLOWCHART_RUN, session_id=str(uuid.uuid4()))
    session.add(run)
    session.commit()
    run_id = run.id
    workspace.refresh_platform_files(project_id)

    async def on_finish(handle: RunHandle, result: RunResult) -> None:
        with Session(engine) as s:
            finished = s.get(Run, run_id)
            finished.status = "failed" if result.is_error else "succeeded"
            finished.error, finished.cost_usd, finished.finished_at = result.error, result.cost_usd, utcnow()
            s.add(finished)
            s.commit()

    runs.start(
        run_id=run_id,
        stage=SCOPE_FLOWCHART,
        workspace=workspace.workspace_path(project_id),
        prompt="Analyse the gathered requirements and write the website's workflow flowchart (docs/01-flowchart.json).",
        session_id=run.session_id,
        resume=False,
        on_finish=on_finish,
        extra_env={"GAGESITE_RUN_STARTED": str(time.time())},
    )
    return flowchart_info(session, project_id)


def content_item(data: dict, index: int, name: str) -> dict:
    """One item of the plan's content checklist; `name` guards against the list having changed."""
    items = data.get("content_checklist") or []
    if not 0 <= index < len(items) or not isinstance(items[index], dict) or items[index].get("item") != name:
        raise HTTPException(409, "The plan changed; reload and try again")
    return items[index]


# ---------- Files attached to a chat message (any stage) ----------

@app.post("/api/projects/{project_id}/chat-files")
async def upload_chat_file(project_id: str, file: UploadFile = File(...), session: Session = Depends(get_session)):
    """A screenshot, PDF, text or Office file for the next message. Sent with the message by its stored name."""
    get_project(session, project_id)
    return chat_files.add(project_id, file.filename or "file", await _chat_upload(file))


async def _chat_upload(file: UploadFile) -> bytes:
    """An attached file's bytes, once it's a kind the AI can read, not empty, not too big, and no secret."""
    if not chat_files.allowed(file.filename or ""):
        raise HTTPException(400, "Attach an image or screenshot, a PDF, a text file (.txt, .md, .json, .log), "
                                 "an Excel or CSV spreadsheet (.xlsx, .xls, .csv), or a Word or PowerPoint file")
    content = await file.read()
    if not content:
        raise HTTPException(400, "This file is empty")
    if len(content) > chat_files.MAX_BYTES:
        raise HTTPException(413, "Files must be 20 MB or smaller")
    if Path(file.filename or "").suffix.lower() in chat_files.TEXT_KINDS and             project_keys.looks_secret(content.decode("utf-8", errors="replace")):
        raise HTTPException(400, "This file looks like it contains a secret key, so it wasn't attached. Add keys under "
                                 "Keys & settings instead: Stackee keeps them encrypted and the AI never sees them.")
    return content


@app.get("/api/projects/{project_id}/chat-files/{file}")
def get_chat_file(project_id: str, file: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    path = chat_files.find(project_id, file)
    if not path:
        raise HTTPException(404, "File not found")
    return FileResponse(path, headers={"Cache-Control": "private, max-age=86400"})


# ---------- Stage 1: the owner's own documents (menu, price list, brochure...) ----------

@app.get("/api/projects/{project_id}/sources")
def list_sources(project_id: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    return sources.list_sources(project_id)


@app.post("/api/projects/{project_id}/sources")
async def upload_source(project_id: str, file: UploadFile = File(...), session: Session = Depends(get_session)):
    """A document Claude reads to fill in the plan. Only while the plan is open."""
    get_project(session, project_id)
    if get_stage_state(session, project_id, "01-scope").status == "approved":
        raise HTTPException(409, "The plan is approved. Reopen it to add documents.")
    if active_run(session, project_id):
        raise HTTPException(409, "Wait for Stackee to finish first")
    if Path(file.filename or "").suffix.lower() not in sources.KINDS:
        raise HTTPException(400, "Add a PDF, Word (.docx), PowerPoint (.pptx), image or text file")
    content = await file.read()
    if len(content) > sources.MAX_BYTES:
        raise HTTPException(413, "Documents must be 20 MB or smaller")
    return sources.add(project_id, file.filename or "document", content)


class LinkBody(BaseModel):
    url: str


@app.post("/api/projects/{project_id}/sources/link")
async def add_source_link(project_id: str, body: LinkBody, session: Session = Depends(get_session)):
    """Opens a website the owner linked (theirs or one they like) and saves its text and a screenshot."""
    get_project(session, project_id)
    if get_stage_state(session, project_id, "01-scope").status == "approved":
        raise HTTPException(409, "The plan is approved. Reopen it to add a website.")
    try:
        return await asyncio.to_thread(sources.add_link, project_id, body.url)
    except link_reader.LinkError as exc:
        raise HTTPException(400, str(exc)) from None


async def read_links_for(project_id: str, content: str) -> str:
    """Links in a message to a bot: read any not read yet, and tell the AI where each one is saved
    (it can't run a browser). Returns the note to add to the prompt."""
    known = sources.linked_urls(project_id)
    notes = []
    for url in link_reader.find_urls(content):
        name = known.get(url)
        if not name:
            try:
                name = (await asyncio.to_thread(sources.add_link, project_id, url))["name"]
            except link_reader.LinkError as exc:
                notes.append(f"Stackee could not open {url}: {exc} Ask the owner for a screenshot or a short description instead.")
                continue
        notes.append(
            f"Stackee opened {url} for you in a real browser and saved it as `{sources.SOURCES_DIR}/{name}.md` (text of the "
            f"page and a few pages from its menu, and the list of its screenshots) and `{sources.SOURCES_DIR}/{name}.jpg` "
            f"(the first screen; `{name}-screen-N.jpg` go down the page). Read them before answering, and look at the "
            f"screenshots: they show the design."
        )
    return ("\n\n[" + " ".join(notes) + "]") if notes else ""


@app.delete("/api/projects/{project_id}/sources/{filename}")
def delete_source(project_id: str, filename: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    if active_run(session, project_id):
        raise HTTPException(409, "Wait for Stackee to finish first")
    sources.remove(project_id, filename)
    return sources.list_sources(project_id)


@app.put("/api/projects/{project_id}/stages/01-scope/details")
def save_scope_details(project_id: str, details: Details, session: Session = Depends(get_session)):
    """The owner types their business details (phone, email, hours...) straight into the plan.
    Only the `details` part of docs/01-scope.json changes; Claude keeps it on its next turn."""
    data = editable_scope(session, project_id)
    data["details"] = details.model_dump()
    return write_scope(project_id, data)


# Words in a checklist item that say which photo slot an upload fills (design kit photo tags).
PHOTO_TAG_HINTS = {"menu": ("menu", "drink", "food", "dish", "product", "메뉴"), "about": ("interior", "exterior", "team", "story", "about", "매장"),
                   "hero": ("hero", "main", "cover", "대표"), "gallery": ("gallery", "갤러리")}


@app.post("/api/projects/{project_id}/stages/01-scope/content/{index}/files")
async def upload_content_files(
    project_id: str,
    index: int,
    item: str = Form(...),
    files: list[UploadFile] = File(...),
    session: Session = Depends(get_session),
):
    """The owner uploads their own images for an image item of the checklist (logo, photos).
    They go into brand/ through the design kit, so the design stage uses the same files."""
    data = editable_scope(session, project_id)
    entry = content_item(data, index, item)
    text = f"{entry.get('item', '')} {entry.get('detail', '')}".lower()
    is_logo = "logo" in text or "로고" in text
    tag = next((t for t, words in PHOTO_TAG_HINTS.items() if any(w in text for w in words)), "other")
    names = list(entry.get("files") or [])
    for upload in files[:1] if is_logo else files[:20]:
        if Path(upload.filename or "").suffix.lower() not in design_kit.IMAGE_EXTENSIONS:
            raise HTTPException(400, "Upload images: PNG, JPG, WEBP, SVG or GIF")
        content = await upload.read()
        if len(content) > design_kit.MAX_IMAGE_BYTES:
            raise HTTPException(413, "Images must be 10 MB or smaller")
        kit = design_kit.add_file(project_id, "logo" if is_logo else "photo", upload.filename or "image", content, tag)
        name = kit.logo if is_logo else kit.photos[-1].file
        names = [name] if is_logo else [n for n in names if n != name] + [name]
    entry.update(files=names, status="provided", kind="image")
    return write_scope(project_id, data)


class ContentChoice(BaseModel):
    item: str
    status: Literal["needed", "placeholder"]


@app.put("/api/projects/{project_id}/stages/01-scope/content/{index}")
def choose_content(project_id: str, index: int, choice: ContentChoice, session: Session = Depends(get_session)):
    """The owner picks sample images for an item for now ("placeholder"), or undoes it ("needed")."""
    data = editable_scope(session, project_id)
    entry = content_item(data, index, choice.item)
    entry["status"] = "provided" if entry.get("files") and choice.status == "needed" else choice.status
    text = f"{entry.get('item', '')} {entry.get('detail', '')}".lower()
    if choice.status == "placeholder" and "logo" not in text and "로고" not in text:
        # Photos: find sample photos now and keep their links, so the design shows exactly these.
        entry["kind"] = "image"
        entry["samples"] = samples.find_samples(entry.get("sample_keywords") or f"{data.get('business', {}).get('industry', '')} {entry.get('item', '')}")
    else:
        entry["samples"] = []
    return write_scope(project_id, data)


@app.post("/api/projects/{project_id}/stages/{stage_key}/approve")
async def approve_stage_route(project_id: str, stage_key: str, session: Session = Depends(get_session)):
    """The owner approves a bot's work; the lead then hands the next part on (when it follows the wiring)."""
    # The button, the owner's words in the Chief chat and the lead can approve the same work at once: one
    # approval (the lead's own guard), the others find it under way and do nothing.
    if (project_id, stage_key) in lead._approving:
        return {"ok": True, "already": True}
    lead._approving.add((project_id, stage_key))
    try:
        # Approving can save changes to GitHub (a custom bot's work), which takes a while: off the event loop.
        result = await asyncio.to_thread(approve_stage, project_id, stage_key, session)
    finally:
        lead._approving.discard((project_id, stage_key))
    if not result.get("already"):
        lead.after_owner_approved(project_id, stage_key)
    return result


def approve_stage(project_id: str, stage_key: str, session: Session) -> dict:
    get_project(session, project_id)
    implemented_stage(stage_key, project_id)
    # Approving twice (a second tab, or a page that hadn't refreshed yet) just confirms it.
    if get_stage_state(session, project_id, stage_key).status == "approved":
        return {"ok": True, "already": True}
    if active_run(session, project_id, stage_key) or (stage_key == BUILD_STAGE and build_team.is_running(project_id)):
        raise HTTPException(409, "Wait for this bot to finish first")
    require_earlier_approved(session, project_id, stage_key)
    read_artifact, artifact_file = artifact_reader(project_id, stage_key)
    artifact = read_artifact(project_id)
    # The plan only needs its essentials; other stages still wait for Claude to mark them ready.
    if not artifact.get("approvable", artifact["ready"]):
        missing = [r["label"] for r in artifact.get("required", []) if not r["done"]]
        yours = [m.split(": ", 1)[1] for m in missing if m.startswith("your answer: ")]
        if yours and not artifact["errors"]:  # the owner's call: the lead never answers it for them
            raise HTTPException(409, "Waiting for the owner's answer: " + " ".join(yours)
                                + " Answer in the plan chat; no bot decides this.")
        reason = "; ".join(artifact["errors"]) or (f"add {', '.join(missing)}" if missing else "still a draft")
        raise HTTPException(409, "Not ready yet: " + reason)
    if stage_key not in STAGES_BY_KEY:
        custom_bots.before_approve(project_id, stage_key)  # its save to GitHub, when one waits
        from . import checkpoints

        if (checkpoints.waiting(project_id) or {}).get("bot") == stage_key:
            checkpoints.drop(project_id)  # its website changes are approved too
    if stage_key == "01-scope":
        # A plan approved before Claude finished: record that, so the next stages fill gaps with defaults.
        data = json.loads(workspace.read_text(project_id, SCOPE_JSON) or "{}")
        business = data.setdefault("business", {})
        if not business.get("name"):
            business["name"] = scope_business_name(data)
        if not business["name"]:
            # No name yet: a plain stand-in the owner replaces later, so nothing invents one.
            business["name"] = "Your business"
            data.setdefault("assumptions", []).append(
                'The business name is not given yet; "Your business" stands in until the owner adds it.'
            )
        if data.get("status") != "ready":
            data["status"] = "ready"
            data.setdefault("assumptions", []).append(
                "Approved by the owner before every question was answered; later steps use sensible defaults for open questions."
            )
        (workspace.workspace_path(project_id) / SCOPE_JSON).write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")

    state = get_stage_state(session, project_id, stage_key)
    state.status, state.approved_at = "approved", utcnow()
    state.artifact_hash = workspace.file_hash(project_id, artifact_file)
    session.add(state)
    next_stage = next((s for s in STAGES if stage_key in STAGES_BY_KEY and s.order == STAGES_BY_KEY[stage_key].order + 1), None)
    # A project run by the lead has no fixed order: each bot does its own task, and the lead opens a
    # bot's stage when it hands it one. Only a project without a team unlocks the next step here.
    if next_stage and not lead.config(get_project(session, project_id))["bots"]:
        nxt = get_stage_state(session, project_id, next_stage.key)
        if nxt.status == "locked":
            nxt.status = "active"
            session.add(nxt)
    session.commit()
    sync_pipeline_file(session, project_id)
    if stage_key == BUILD_STAGE and session.get(GitHubConnection, project_id):
        _save_website(project_id)
    return {"ok": True}


def _save_website(project_id: str) -> None:
    """The Build team's approved work goes to GitHub as a pull request. A failure doesn't undo the
    approval: the owner reads why in the team chat and saves again from the GitHub panel."""
    title = "Website changes from Stackee"
    with Session(engine) as session:
        task = session.exec(select(LeadTask).where(LeadTask.project_id == project_id,
                                                        LeadTask.bot == BUILD_STAGE)
                            .order_by(LeadTask.id.desc())).first()
        if task and task.title:
            title = task.title[:200]
    try:
        said = pull_requests.save_website(project_id, title)
    except github.GitHubError as exc:
        lead.say(project_id, f"I couldn't save the website to GitHub: {exc}", kind="note", bot=BUILD_STAGE)
        return
    if said:
        lead.say(project_id, said, kind="note", bot=BUILD_STAGE)


@app.post("/api/projects/{project_id}/stages/{stage_key}/reopen")
def reopen_stage(project_id: str, stage_key: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    state = get_stage_state(session, project_id, stage_key)
    if state.status != "approved":
        raise HTTPException(409, "Stage is not approved")
    state.status, state.approved_at = "active", None
    session.add(state)
    session.commit()
    if stage_key == DESIGN_STAGE:
        # Reopening a skipped UI Design means "design it here after all".
        (workspace.workspace_path(project_id) / DESIGN_SKIP_JSON).unlink(missing_ok=True)
    sync_pipeline_file(session, project_id)
    return {"ok": True}


# What "start over" clears for each stage (only stages that offer it).
RESET_FILES = {
    # The plan, its summary and its flowchart; the owner's uploads (docs/01-sources/) stay.
    "01-scope": (SCOPE_JSON, SCOPE_MD, FLOWCHART_JSON),
    DATA_STAGE: (SCHEMA_JSON, SCHEMA_PRISMA, DATABASE_MD),
    # The styles, components and key pages; the owner's design kit and brand files stay.
    DESIGN_STAGE: (DESIGN_MD,),
    BUILD_STAGE: (site_runner.BUILD_JSON, site_runner.BUILD_MD, build_team.BOARD, "docs/04-setup.json",
                  "docs/04-storyboard.json", "docs/04-storyboard.md", "docs/04-directions.json"),
}
# Folders a reset empties. site/ keeps its .git history, so saving to GitHub after a fresh
# build is just the next version instead of a clash with what's already there.
RESET_DIRS = {
    DESIGN_STAGE: ("docs/03-design",),
    BUILD_STAGE: ("site", site_runner.SCREENS_DIR, build_team.RUNS_DIR, build_team.QA_DIR, "docs/04-motion"),
}


def empty_folder(folder: Path, keep: tuple[str, ...] = (".git",)) -> None:
    if not folder.is_dir():
        return
    for child in folder.iterdir():
        if child.name in keep:
            continue
        if child.is_dir():
            shutil.rmtree(child, ignore_errors=True)
        else:
            child.unlink(missing_ok=True)


@app.post("/api/projects/{project_id}/stages/{stage_key}/reset")
def reset_stage(project_id: str, stage_key: str, session: Session = Depends(get_session)):
    """Start a stage over (e.g. after picking the wrong starting point): its outputs and its
    conversation are cleared and the next message starts a fresh one. Uploaded files are kept."""
    get_project(session, project_id)
    if stage_key not in RESET_FILES:
        raise HTTPException(400, "This step can't be started over")
    if active_run(session, project_id) or build_team.is_running(project_id):
        raise HTTPException(409, "Wait for Stackee to finish first")
    state = get_stage_state(session, project_id, stage_key)
    if state.status == "locked":
        raise HTTPException(409, "This step isn't open yet.")
    if state.status == "approved":  # starting an approved step over reopens it first
        state.status, state.approved_at = "active", None
    root = workspace.workspace_path(project_id)
    if stage_key == BUILD_STAGE:
        site_runner.previews.stop(project_id)  # the dev server holds files open
    for relative in RESET_FILES[stage_key]:
        (root / relative).unlink(missing_ok=True)
    for relative in RESET_DIRS.get(stage_key, ()):
        empty_folder(root / relative)
    for message in session.exec(select(Message).where(Message.project_id == project_id, Message.stage_key == stage_key)):
        session.delete(message)
    state.session_id = None  # a new conversation, with no memory of the old one
    session.add(state)
    session.commit()
    sync_pipeline_file(session, project_id)  # later stages see this one is open again
    return {"ok": True}


@app.post("/api/projects/{project_id}/stages/02-database/simple")
def choose_simple_site(project_id: str, session: Session = Depends(get_session)):
    """No database: nothing to design, so the simple-site design is written from the plan and the
    step is approved at once. Reopening it and starting over brings the choices back."""
    get_project(session, project_id)
    if active_run(session, project_id):
        raise HTTPException(409, "Wait for Stackee to finish first")
    state = get_stage_state(session, project_id, DATA_STAGE)
    if state.status != "active":
        raise HTTPException(409, "This step isn't open right now")
    scope, _ = read_json(project_id, SCOPE_JSON)
    schema, markdown = simple_site.build(scope if isinstance(scope, dict) else {})
    root = workspace.workspace_path(project_id)
    (root / SCHEMA_PRISMA).unlink(missing_ok=True)
    (root / SCHEMA_JSON).write_text(json.dumps(schema, ensure_ascii=False, indent=2), encoding="utf-8")
    (root / DATABASE_MD).write_text(markdown, encoding="utf-8")
    # Any earlier conversation was about a database design that no longer applies.
    for message in session.exec(select(Message).where(Message.project_id == project_id, Message.stage_key == DATA_STAGE)):
        session.delete(message)
    state.session_id = None
    session.add(state)
    session.commit()
    return approve_stage(project_id, DATA_STAGE, session)


# ---------- Stage 2 uploads ----------

# The connected source database's profile (structure, counts, masked samples), kept with the
# private uploads so it is never shipped. Only its summary reaches docs/02-data-profile.*.
SOURCE_PROFILE = ".source-database.json"


def rebuild_profile(project_id: str) -> list[dict]:
    """Re-profile every upload (plus a connected source database) and rewrite
    docs/02-data-profile.* (removed when there is nothing)."""
    folder = workspace.uploads_path(project_id)
    files = sorted(p for p in folder.iterdir() if p.is_file() and p.suffix.lower() in profiler.ALLOWED_EXTENSIONS)
    root = workspace.workspace_path(project_id)
    profiles = [profiler.profile_file(path) for path in files]
    if (folder / SOURCE_PROFILE).exists():
        profiles.append(profiler.profile_from_dict(json.loads((folder / SOURCE_PROFILE).read_text(encoding="utf-8"))))
    if not profiles:
        for relative in (PROFILE_MD, PROFILE_JSON):
            (root / relative).unlink(missing_ok=True)
        return []
    (root / PROFILE_MD).write_text(profiler.profile_to_markdown(profiles), encoding="utf-8")
    (root / PROFILE_JSON).write_text(profiler.profiles_to_json(profiles), encoding="utf-8")
    return json.loads(profiler.profiles_to_json(profiles))


@app.get("/api/projects/{project_id}/uploads")
def list_uploads(project_id: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    raw = workspace.read_text(project_id, PROFILE_JSON)
    return json.loads(raw) if raw else []


@app.post("/api/projects/{project_id}/uploads")
async def upload_file(project_id: str, file: UploadFile = File(...), session: Session = Depends(get_session)):
    get_project(session, project_id)
    if get_stage_state(session, project_id, DATA_STAGE).status != "active":
        raise HTTPException(409, "Uploads are only possible while database design is in progress")
    name = Path(file.filename or "").name
    if Path(name).suffix.lower() not in profiler.ALLOWED_EXTENSIONS:
        raise HTTPException(400, "Upload an Excel (.xlsx, .xls), CSV or SQL file")
    content = await file.read()
    if len(content) > profiler.MAX_UPLOAD_BYTES:
        raise HTTPException(413, "Files must be 20 MB or smaller")
    (workspace.uploads_path(project_id) / name).write_bytes(content)
    return rebuild_profile(project_id)


@app.delete("/api/projects/{project_id}/uploads/{filename}")
def delete_upload(project_id: str, filename: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    if get_stage_state(session, project_id, DATA_STAGE).status != "active":
        raise HTTPException(409, "Uploads can only change while database design is in progress")
    (workspace.uploads_path(project_id) / Path(filename).name).unlink(missing_ok=True)
    return rebuild_profile(project_id)


@app.post("/api/projects/{project_id}/uploads/purge")
def purge_uploads(project_id: str, session: Session = Depends(get_session)):
    """Deletes the raw uploaded files. The Stage 5 import calls this once rows are in the owner's database.
    The masked profile stays, so the design screens still show what was uploaded."""
    get_project(session, project_id)
    return {"deleted": workspace.purge_uploads(project_id)}


# ---------- Where the website's data lives (owner's own database) ----------

class ConnectionBody(BaseModel):
    provider: str
    url: str


# ---------- Stage 2: an existing database to design around (read only) ----------

def source_info(source: SourceDatabase | None) -> dict | None:
    if not source:
        return None
    return {
        "provider": source.provider,
        "label": source_db.label(source.provider),
        "host": source.host,
        "database": source.database,
        "table_count": source.table_count,
        "connected_at": source.connected_at,
    }


@app.get("/api/projects/{project_id}/source-database")
def get_source_database(project_id: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    return source_info(session.get(SourceDatabase, project_id))


@app.put("/api/projects/{project_id}/source-database")
def connect_source_database(project_id: str, body: ConnectionBody, session: Session = Depends(get_session)):
    """Connects the owner's existing database read-only and profiles it like an upload:
    structure, row counts and masked samples only. The connection string is stored encrypted."""
    get_project(session, project_id)
    check_provider(body.provider)
    if get_stage_state(session, project_id, DATA_STAGE).status != "active":
        raise HTTPException(409, "You can connect a database only while database design is in progress")
    result = db_connect.test(body.url)
    if not result.ok:
        raise HTTPException(400, " ".join(part for part in (result.error, result.hint) if part))
    try:
        found = source_db.profile(body.url, body.provider)
    except Exception as exc:
        raise HTTPException(400, db_connect._friendly(exc, db_connect.parse(body.url))[0])
    if found.error:
        raise HTTPException(400, found.error)
    source = session.get(SourceDatabase, project_id) or SourceDatabase(project_id=project_id, provider=body.provider, encrypted_url="", host="", database="", table_count=0)
    source.provider, source.encrypted_url = body.provider, secrets_store.encrypt(db_connect.normalize(body.url))
    source.host, source.database = result.host or "", result.database or ""
    source.table_count, source.connected_at = len(found.sheets), utcnow()
    session.add(source)
    session.commit()
    (workspace.uploads_path(project_id) / SOURCE_PROFILE).write_text(json.dumps(asdict(found), ensure_ascii=False), encoding="utf-8")
    return {"source": source_info(source), "uploads": rebuild_profile(project_id)}


@app.delete("/api/projects/{project_id}/source-database")
def disconnect_source_database(project_id: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    if get_stage_state(session, project_id, DATA_STAGE).status == "approved":
        raise HTTPException(409, "The design is approved. Reopen it first.")
    source = session.get(SourceDatabase, project_id)
    if source:
        session.delete(source)
        session.commit()
    (workspace.uploads_path(project_id) / SOURCE_PROFILE).unlink(missing_ok=True)
    return {"source": None, "uploads": rebuild_profile(project_id)}


def connection_view(connection: DatabaseConnection | None) -> dict | None:
    # Everything except the connection string itself.
    if not connection:
        return None
    return {
        "provider": connection.provider,
        "host": connection.host,
        "database": connection.database,
        "username": connection.username,
        "server_version": connection.server_version,
        "table_count": connection.table_count,
        "tested_at": connection.tested_at,
    }


def require_design_approved(session: Session, project_id: str) -> None:
    if get_stage_state(session, project_id, DATA_STAGE).status != "approved":
        raise HTTPException(409, "Approve the database design first")


def check_provider(provider: str) -> None:
    if provider not in db_connect.PROVIDERS:
        raise HTTPException(400, "Unknown database provider")


@app.get("/api/projects/{project_id}/database-connection")
def get_connection(project_id: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    return connection_view(session.get(DatabaseConnection, project_id))


@app.post("/api/projects/{project_id}/database-connection/test")
def test_connection(project_id: str, body: ConnectionBody, session: Session = Depends(get_session)):
    """Tries the pasted string without saving it."""
    get_project(session, project_id)
    check_provider(body.provider)
    return db_connect.test(body.url).to_dict()


@app.post("/api/projects/{project_id}/database-connection/retest")
def retest_connection(project_id: str, session: Session = Depends(get_session)):
    """Tries the saved string again (the browser never has it)."""
    get_project(session, project_id)
    connection = session.get(DatabaseConnection, project_id)
    if not connection:
        raise HTTPException(404, "No database connected")
    result = db_connect.test(secrets_store.decrypt(connection.encrypted_url))
    if result.ok:
        connection.server_version, connection.table_count = result.server_version, result.table_count
        connection.tested_at = utcnow()
        session.add(connection)
        session.commit()
    return result.to_dict()


def require_not_deploying(session: Session, project_id: str) -> None:
    row = session.get(Deployment, project_id)
    if row and row.status == "running":
        raise HTTPException(409, "Wait until your website has finished going online")


def forget_first_account(session: Session, project_id: str) -> None:
    """A different live database has none of the owner's accounts: ask for the first one again."""
    row = session.get(Deployment, project_id)
    if row and row.first_account_email:
        row.first_account_email = None
        session.add(row)


@app.put("/api/projects/{project_id}/database-connection")
def save_connection(project_id: str, body: ConnectionBody, session: Session = Depends(get_session)):
    get_project(session, project_id)
    require_not_deploying(session, project_id)
    require_design_approved(session, project_id)
    check_provider(body.provider)
    result = db_connect.test(body.url)
    if not result.ok:
        raise HTTPException(400, result.error or "Connection failed")
    if not result.can_create:
        raise HTTPException(400, "This user can't create tables in the database. Use the main database user.")
    connection = session.get(DatabaseConnection, project_id) or DatabaseConnection(project_id=project_id, provider=body.provider,
                                                                                   encrypted_url="", host="", database="",
                                                                                   username="", server_version="", table_count=0)
    if (connection.host, connection.database) != (result.host, result.database):
        forget_first_account(session, project_id)
    connection.provider = body.provider
    # Store the encoded form, so symbols in the password work when Stage 5 connects.
    connection.encrypted_url = secrets_store.encrypt(db_connect.normalize(body.url))
    connection.host, connection.database, connection.username = result.host, result.database, result.username
    connection.server_version, connection.table_count = result.server_version, result.table_count
    connection.tested_at = utcnow()
    session.add(connection)
    session.commit()
    sync_pipeline_file(session, project_id)
    return connection_view(connection)


def saved_connection(session: Session, project_id: str) -> DatabaseConnection:
    connection = session.get(DatabaseConnection, project_id)
    if not connection:
        raise HTTPException(404, "No database connected")
    return connection


def approved_prisma(session: Session, project_id: str) -> str:
    require_design_approved(session, project_id)
    text = workspace.read_text(project_id, SCHEMA_PRISMA)
    if not text:
        raise HTTPException(409, "The approved design has no Prisma schema")
    return text


def supabase_ref(connection: DatabaseConnection) -> str | None:
    """Project ref for linking to the Supabase dashboard (pooler user 'postgres.<ref>' or host 'db.<ref>.supabase.co')."""
    if connection.username.startswith("postgres."):
        return connection.username.split(".", 1)[1]
    if connection.host.startswith("db.") and connection.host.endswith(".supabase.co"):
        return connection.host.split(".")[1]
    return None


# ---------- Stage 2 Data tab: the owner's rows, from their database or their uploaded files ----------

def data_design(project_id: str) -> tuple[dict, dict[str, str]]:
    """The design's tables (as Claude described them) and model name -> real table name."""
    raw = workspace.read_text(project_id, SCHEMA_JSON)
    try:
        schema = json.loads(raw) if raw else {}
    except json.JSONDecodeError:
        schema = {}
    return schema, data_browser.model_tables(workspace.read_text(project_id, SCHEMA_PRISMA) or "")


def upload_file_path(project_id: str, file: str) -> Path | None:
    path = workspace.uploads_path(project_id) / Path(file).name
    return path if path.is_file() else None


@app.get("/api/projects/{project_id}/data")
def data_overview(project_id: str, session: Session = Depends(get_session)):
    """Per design table: how many rows the owner's database has, and which uploaded sheets feed it."""
    get_project(session, project_id)
    schema, real_names = data_design(project_id)
    tables = [t for t in schema.get("tables", []) if isinstance(t, dict) and t.get("name")]
    profile = json.loads(workspace.read_text(project_id, PROFILE_JSON) or "[]")
    sheet_rows = {(f["file"], s["name"]): s.get("rows") for f in profile for s in f.get("sheets", [])}

    connection = session.get(DatabaseConnection, project_id)
    database: dict = {"connected": connection is not None, "provider": connection.provider if connection else None}
    counts: dict[str, int | None] = {}
    if connection:
        try:
            counts = data_browser.db_counts(
                secrets_store.decrypt(connection.encrypted_url), [real_names.get(t["name"], t["name"]) for t in tables]
            )
        except Exception as exc:  # unreachable database: still show the files
            database["error"] = db_connect._friendly(exc, db_connect.parse(secrets_store.decrypt(connection.encrypted_url)))[0]

    # Rows can also come from the owner's existing database (connected read-only as a source).
    source = session.get(SourceDatabase, project_id)
    source_label = source_db.label(source.provider) if source else None

    def sources_for(name: str | None) -> list[dict]:
        return [
            {
                "file": s["file"],
                "sheet": s.get("sheet", ""),
                "rows": sheet_rows.get((s["file"], s.get("sheet", "")), s.get("rows")),
                "available": upload_file_path(project_id, s["file"]) is not None or s["file"] == source_label,
                "notes": s.get("notes", ""),
            }
            for s in schema.get("data_sources", [])
            if isinstance(s, dict) and s.get("maps_to") == name
        ]

    return {
        "database": database,
        "tables": [
            {
                "name": t["name"],
                "label": t.get("label") or t["name"],
                "description": t.get("description", ""),
                "db_rows": counts.get(real_names.get(t["name"], t["name"])),
                "sources": sources_for(t["name"]),
            }
            for t in tables
        ],
        "not_imported": sources_for(None),
        "issues": [i for i in schema.get("data_issues", []) if isinstance(i, dict)],
    }


@app.get("/api/projects/{project_id}/data/rows")
def data_rows(
    project_id: str,
    table: str,
    source: Literal["db", "file"] = "db",
    file: str = "",
    sheet: str = "",
    offset: int = 0,
    limit: int = 100,
    session: Session = Depends(get_session),
):
    """One page of rows (at most 200). Read-only; the database connection never writes."""
    get_project(session, project_id)
    schema, real_names = data_design(project_id)
    if table not in {t.get("name") for t in schema.get("tables", []) if isinstance(t, dict)}:
        raise HTTPException(404, "Unknown table")
    offset, limit = max(0, offset), min(max(1, limit), data_browser.PAGE_MAX)
    if source == "db":
        connection = saved_connection(session, project_id)
        url = secrets_store.decrypt(connection.encrypted_url)
        try:
            return data_browser.db_page(url, real_names.get(table, table), offset, limit)
        except Exception as exc:
            raise HTTPException(502, db_connect._friendly(exc, db_connect.parse(url))[0])
    feeds = [s for s in schema.get("data_sources", []) if isinstance(s, dict) and s.get("maps_to") == table]
    if not any(s.get("file") == file and s.get("sheet", "") == sheet for s in feeds):
        raise HTTPException(404, "That sheet does not feed this table")
    source = session.get(SourceDatabase, project_id)
    if source and file == source_db.label(source.provider):
        # A table of the owner's existing database: read-only, one page at a time.
        url = secrets_store.decrypt(source.encrypted_url)
        try:
            return data_browser.db_page(url, sheet, offset, limit)
        except Exception as exc:
            raise HTTPException(502, db_connect._friendly(exc, db_connect.parse(url))[0])
    path = upload_file_path(project_id, file)
    if not path:
        raise HTTPException(410, "The uploaded file has been deleted")
    try:
        return data_browser.sheet_page(path, sheet, offset, limit)
    except Exception as exc:
        raise HTTPException(422, f"Could not read the file: {str(exc)[:200]}")


# ---------------------------------------------------------------- importing rows (Data tab)

class ImportSourceBody(BaseModel):
    kind: Literal["file", "upload", "db"]  # file: uploaded for import; upload: a design upload; db: existing database
    file: str = ""
    sheet: str = ""


class ImportPlanBody(BaseModel):
    table: str
    source: ImportSourceBody


class ImportMapping(BaseModel):
    model_config = {"populate_by_name": True}
    column: str
    from_: str | None = PydanticField(default=None, alias="from")
    value: str | None = None
    match: str | None = None


class ImportCheckBody(ImportPlanBody):
    mapping: list[ImportMapping]


def import_frame(session: Session, project_id: str, source: ImportSourceBody):
    """The rows of the chosen source, as a table (read-only)."""
    if source.kind == "db":
        existing = session.get(SourceDatabase, project_id)
        if not existing:
            raise HTTPException(404, "Your existing database isn't connected")
        url = secrets_store.decrypt(existing.encrypted_url)
        try:
            return data_import.read_source_table(url, source.sheet)
        except Exception as exc:
            raise HTTPException(502, db_connect._friendly(exc, db_connect.parse(url))[0])
    if source.kind == "file":
        path = data_import.import_dir(workspace.uploads_path(project_id)) / Path(source.file).name
    else:
        path = upload_file_path(project_id, source.file)
    if not path or not path.is_file():
        raise HTTPException(410, "That file isn't here any more. Upload it again.")
    try:
        return data_import.read_file(path, source.sheet)
    except Exception as exc:
        raise HTTPException(422, f"Couldn't read the file: {str(exc)[:200]}")


def import_target(session: Session, project_id: str, table: str):
    """(design table, real table name, database url, enums, column hints) for a table of the design."""
    schema, real_names = data_design(project_id)
    design_table = next((t for t in schema.get("tables", []) if isinstance(t, dict) and t.get("name") == table), None)
    if not design_table:
        raise HTTPException(404, "Unknown table")
    connection = saved_connection(session, project_id)
    enums = {e.get("name"): [str(v) for v in e.get("values", [])] for e in schema.get("enums", []) if isinstance(e, dict)}
    hints = {}
    for column in design_table.get("columns", []):
        if isinstance(column, dict) and column.get("source"):
            hints[column["name"]] = str(column["source"]).split(">")[-1].strip()
    enums = data_import.prisma_choices(workspace.read_text(project_id, SCHEMA_PRISMA) or "", table, enums) or {}, enums
    return design_table, real_names.get(table, table), secrets_store.decrypt(connection.encrypted_url), enums, hints


@app.get("/api/projects/{project_id}/data/import/sources")
def import_sources(project_id: str, session: Session = Depends(get_session)):
    """Where rows can come from: a new spreadsheet, files uploaded for the design, the owner's existing database."""
    get_project(session, project_id)
    schema, _ = data_design(project_id)
    uploads = []
    for name in sorted({s.get("file") for s in schema.get("data_sources", []) if isinstance(s, dict) and s.get("file")}):
        path = upload_file_path(project_id, name)
        if path and path.suffix.lower() in data_import.FILE_TYPES:
            try:
                uploads.append({"id": name, "name": name, "sheets": data_import.file_sheets(path)})
            except Exception:
                continue
    existing = session.get(SourceDatabase, project_id)
    tables = None
    if existing:
        try:
            tables = data_import.source_tables(secrets_store.decrypt(existing.encrypted_url))
        except Exception:
            tables = None
    return {
        "uploads": uploads,
        "existing": {"label": source_db.label(existing.provider), "tables": tables} if existing else None,
        "job": data_import.job_info(project_id),
    }


@app.post("/api/projects/{project_id}/data/import/file")
async def import_upload(project_id: str, file: UploadFile = File(...), session: Session = Depends(get_session)):
    """Keeps a spreadsheet privately for importing (never shown to Stackee); removed when the owner closes the import."""
    get_project(session, project_id)
    content = await file.read()
    folder = data_import.import_dir(workspace.uploads_path(project_id))
    for old in folder.iterdir():  # forgotten imports are never kept longer than a day
        if old.is_file() and time.time() - old.stat().st_mtime > 86400:
            old.unlink(missing_ok=True)
    try:
        return await asyncio.to_thread(data_import.save_upload, workspace.uploads_path(project_id),
                                       file.filename or "data.csv", content)
    except data_import.ImportError_ as exc:
        raise HTTPException(400, str(exc)) from None


@app.delete("/api/projects/{project_id}/data/import/file/{file_id}")
def import_forget(project_id: str, file_id: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    (data_import.import_dir(workspace.uploads_path(project_id)) / Path(file_id).name).unlink(missing_ok=True)
    return None


@app.post("/api/projects/{project_id}/data/import/plan")
async def import_plan(project_id: str, body: ImportPlanBody, session: Session = Depends(get_session)):
    """The table's fields, the source's columns with a few values, and a first guess at the matching."""
    get_project(session, project_id)
    design_table, real, url, enums, hints = import_target(session, project_id, body.table)
    frame = await asyncio.to_thread(import_frame, session, project_id, body.source)

    def work():
        with data_import.connect_write(url) as conn:
            columns = data_import.target_columns(conn, real, design_table, enums[1], enums[0])
            info = []
            for column in columns:
                item = data_import.column_info(column)
                if column.references:
                    item["references"]["match_options"] = data_import.link_columns(conn, column.references[0])
                info.append(item)
            return columns, info

    try:
        columns, info = await asyncio.to_thread(work)
    except data_import.ImportError_ as exc:
        raise HTTPException(409, str(exc)) from None
    except Exception as exc:
        raise HTTPException(502, db_connect._friendly(exc, db_connect.parse(url))[0])
    samples = {}
    for name in frame.columns:
        values = [data_browser._cell(v) for v in frame[name].tolist()[:200] if not data_import._empty(v)]
        samples[str(name)] = list(dict.fromkeys(values))[:3]
    return {
        "table": {"name": body.table, "label": design_table.get("label") or body.table},
        "columns": info,
        "source_columns": [str(c) for c in frame.columns],
        "samples": samples,
        "rows": len(frame),
        "mapping": data_import.suggest(columns, [str(c) for c in frame.columns], hints),
    }


async def checked_import(session: Session, project_id: str, body: ImportCheckBody):
    design_table, real, url, enums, _ = import_target(session, project_id, body.table)
    frame = await asyncio.to_thread(import_frame, session, project_id, body.source)
    mapping = [{"column": m.column, "from": m.from_, "value": m.value, "match": m.match} for m in body.mapping]

    def work():
        with data_import.connect_write(url) as conn:
            columns = data_import.target_columns(conn, real, design_table, enums[1], enums[0])
            return data_import.check(conn, real, columns, frame, mapping, first_row=1 if body.source.kind == "db" else 2)

    try:
        return await asyncio.to_thread(work), url, design_table
    except data_import.ImportError_ as exc:
        raise HTTPException(409, str(exc)) from None
    except Exception as exc:
        raise HTTPException(502, db_connect._friendly(exc, db_connect.parse(url))[0])


@app.post("/api/projects/{project_id}/data/import/check")
async def import_check(project_id: str, body: ImportCheckBody, session: Session = Depends(get_session)):
    """Checks every row and says what would happen. Nothing is written."""
    get_project(session, project_id)
    checked, _, _ = await checked_import(session, project_id, body)
    return data_import.checked_summary(checked)


@app.post("/api/projects/{project_id}/data/import/run")
async def import_run(project_id: str, body: ImportCheckBody, session: Session = Depends(get_session)):
    """Adds the rows that passed the check, all in one go: if anything fails, nothing is added."""
    get_project(session, project_id)
    require_not_deploying(session, project_id)
    if data_import.running(project_id):
        raise HTTPException(409, "An import is already running")
    checked, url, design_table = await checked_import(session, project_id, body)
    if not checked.rows:
        raise HTTPException(409, "There are no new rows to add")
    try:
        data_import.start(project_id, url, checked, design_table.get("label") or body.table)
    except data_import.ImportError_ as exc:
        raise HTTPException(409, str(exc)) from None
    return data_import.job_info(project_id)


@app.get("/api/projects/{project_id}/data/import/status")
def import_status(project_id: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    return data_import.job_info(project_id)


@app.get("/api/projects/{project_id}/database-connection/tables")
def connection_tables(project_id: str, session: Session = Depends(get_session)):
    """Which of the approved design's tables already exist in the owner's database."""
    get_project(session, project_id)
    connection = saved_connection(session, project_id)
    design = schema_sql.design_tables(approved_prisma(session, project_id))
    try:
        present = schema_sql.existing_tables(secrets_store.decrypt(connection.encrypted_url))
    except Exception:
        raise HTTPException(502, "Couldn't reach your database to check its tables") from None
    return {
        "design": design,
        "existing": [t for t in design if t in present],
        "other_tables": len(present - set(design)),
        "supabase_ref": supabase_ref(connection) if connection.provider == "supabase" else None,
    }


@app.get("/api/projects/{project_id}/database-connection/sql-preview")
def sql_preview(project_id: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    try:
        return {"sql": schema_sql.postgres_sql(approved_prisma(session, project_id))}
    except schema_sql.SchemaSqlError as exc:
        raise HTTPException(500, f"Couldn't generate the SQL: {exc}") from None


@app.post("/api/projects/{project_id}/database-connection/create-tables")
def create_tables(project_id: str, session: Session = Depends(get_session)):
    """Creates the approved design's tables in the owner's database. All-or-nothing, never drops anything."""
    get_project(session, project_id)
    connection = saved_connection(session, project_id)
    if active_run(session, project_id):
        raise HTTPException(409, "Wait for Stackee to finish first")
    prisma_text = approved_prisma(session, project_id)
    tables = schema_sql.design_tables(prisma_text)
    try:
        sql = schema_sql.postgres_sql(prisma_text)
        schema_sql.create_tables(secrets_store.decrypt(connection.encrypted_url), sql, tables)
    except schema_sql.TablesExist as exc:
        raise HTTPException(409, "These tables already exist, so nothing was changed: " + ", ".join(exc.tables)) from None
    except schema_sql.SchemaSqlError as exc:
        raise HTTPException(500, f"Couldn't generate the SQL: {exc}") from None
    except Exception as exc:  # the transaction rolled back; report the database's reason
        raise HTTPException(502, f"Your database refused the change, so nothing was created: {str(exc).splitlines()[0][:300]}") from None
    connection.table_count += len(tables)
    session.add(connection)
    session.commit()
    return {"created": tables}


@app.delete("/api/projects/{project_id}/database-connection")
def delete_connection(project_id: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    require_not_deploying(session, project_id)
    connection = session.get(DatabaseConnection, project_id)
    if connection:
        forget_first_account(session, project_id)
        session.delete(connection)
        session.commit()
        sync_pipeline_file(session, project_id)
    return {"ok": True}


# ---------- Stage 3: design kit and previews ----------

def require_design_active(session: Session, project_id: str) -> None:
    if get_stage_state(session, project_id, DESIGN_STAGE).status == "active":
        return
    # A landing page skips UI Design: its logo, colours and photos can still change until it's built.
    if (workspace.workspace_path(project_id) / DESIGN_SKIP_JSON).exists() \
            and get_stage_state(session, project_id, BUILD_STAGE).status != "approved":
        return
    raise HTTPException(409, "The design kit can only change while UI design is in progress")


@app.get("/api/projects/{project_id}/design-kit")
def get_design_kit(project_id: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    return design_kit.load(project_id)


@app.put("/api/projects/{project_id}/design-kit")
def put_design_kit(project_id: str, body: design_kit.KitSettings, session: Session = Depends(get_session)):
    get_project(session, project_id)
    require_design_active(session, project_id)
    return design_kit.update_settings(project_id, body)


@app.post("/api/projects/{project_id}/design-kit/files")
async def upload_design_file(
    project_id: str,
    kind: str = Form(...),
    tag: str = Form("other"),
    file: UploadFile = File(...),
    session: Session = Depends(get_session),
):
    get_project(session, project_id)
    require_design_active(session, project_id)
    if kind not in ("logo", "photo", "reference", "model"):
        raise HTTPException(400, "Unknown file kind")
    suffix = Path(file.filename or "").suffix.lower()
    if kind == "model":
        if suffix not in design_kit.MODEL_EXTENSIONS:
            raise HTTPException(400, "Upload the 3D model as one .glb file (export it as GLB from Blender, Spline and similar apps)")
        content = await file.read()
        if len(content) > design_kit.MAX_MODEL_BYTES:
            raise HTTPException(413, "3D models must be 25 MB or smaller. Export with compressed textures to make it smaller.")
        if not design_kit.is_glb(content):
            raise HTTPException(400, "This file isn't a valid GLB 3D model. Export it again as GLB (glTF binary).")
        return design_kit.add_file(project_id, kind, file.filename or "model.glb", content)
    if suffix not in design_kit.IMAGE_EXTENSIONS:
        raise HTTPException(400, "Upload an image: PNG, JPG, WEBP, SVG or GIF")
    content = await file.read()
    if len(content) > design_kit.MAX_IMAGE_BYTES:
        raise HTTPException(413, "Images must be 10 MB or smaller")
    return design_kit.add_file(project_id, kind, file.filename or "image", content, tag)


class PhotoTag(BaseModel):
    tag: str


@app.patch("/api/projects/{project_id}/design-kit/photos/{filename}")
def tag_design_photo(project_id: str, filename: str, body: PhotoTag, session: Session = Depends(get_session)):
    get_project(session, project_id)
    require_design_active(session, project_id)
    return design_kit.tag_photo(project_id, filename, body.tag)


@app.delete("/api/projects/{project_id}/design-kit/files/{kind}/{filename}")
def delete_design_file(project_id: str, kind: str, filename: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    require_design_active(session, project_id)
    return design_kit.remove_file(project_id, kind, filename)


PICKER_JS = (Path(__file__).parent / "picker.js").read_text(encoding="utf-8")

# Lays the whole component library out as a gallery of cards (one card per component section).
# The app sends the order, groups and wide/narrow layout; clicking a card tells the app which one.
GALLERY_JS = (Path(__file__).parent / "gallery.js").read_text(encoding="utf-8")


# Shows one section of a page (one component of the library) at a time, alone on a stage.
# The page loads once; the app switches sections by postMessage, so switching is instant.
ISOLATE_JS = """(function () {
  window.__gsFinePick = true; // the picker (if loaded) picks parts of the component, not the block
  var style = document.createElement("style");
  style.textContent = "body.gs-iso > *:not(.gs-stage){display:none!important}";
  document.head.appendChild(style);
  var stage = document.createElement("div");
  stage.className = "gs-stage";
  stage.style.cssText = "box-sizing:border-box;padding:28px;display:flex;justify-content:center";
  var inner = document.createElement("div");
  inner.className = "gs-inner";
  inner.style.cssText = "width:100%;max-width:1120px";
  stage.appendChild(inner);
  document.body.appendChild(stage);
  document.body.classList.add("gs-iso");
  document.documentElement.style.minHeight = document.body.style.minHeight = "0";
  // Report the content height so the app can size the preview to fit the component.
  function report() {
    parent.postMessage({ type: "gs-size", height: Math.ceil(stage.getBoundingClientRect().height) }, "*");
  }
  new ResizeObserver(report).observe(stage);
  var current = null, marker = null;
  function show(id) {
    var el = id && document.getElementById(id);
    if (!el || el === current) return;
    if (current && marker) { marker.parentNode.insertBefore(current, marker); marker.remove(); }
    marker = document.createComment("gs-section");
    el.parentNode.insertBefore(marker, el);
    inner.appendChild(el);
    current = el;
    window.scrollTo(0, 0);
    report();
    window.dispatchEvent(new Event("resize")); // the picker redraws comment pins at the new spot
  }
  show(decodeURIComponent(location.hash.slice(1)));
  // A component is a specimen: buttons and toggles still respond, but links and forms never
  // leave the preview (the page's own click handlers still run; only navigation is stopped).
  document.addEventListener("click", function (e) {
    var link = e.target.closest && e.target.closest("a[href]");
    if (link) e.preventDefault();
  }, true);
  document.addEventListener("submit", function (e) { e.preventDefault(); }, true);
  window.addEventListener("message", function (e) {
    if (e.source !== parent || !e.data) return;
    if (e.data.type === "gs-show") show(e.data.id);
    if (e.data.type === "gs-bg") document.documentElement.style.background = document.body.style.background = e.data.value || "";
  });
  parent.postMessage({ type: "gs-ready" }, "*");
})();"""


@app.get("/api/projects/{project_id}/design/stitch/{name}")
def stitch_original(project_id: str, name: str, session: Session = Depends(get_session)):
    """One of Google Stitch's own screens for a style, as Stitch drew it (UI Design shows it next to
    Stackee's version). A page is served sandboxed: it runs on its own, away from Stackee."""
    get_project(session, project_id)
    if not re.fullmatch(r"style-[A-Za-z0-9_-]+\.[a-z]{2,5}", name):
        raise HTTPException(404, "Not found")
    file = workspace.workspace_path(project_id) / "docs" / "03-design" / "stitch" / name
    payload = stitch_payload(file) if file.is_file() else None
    if not payload:
        raise HTTPException(404, "Not found")
    body, media = payload
    headers = {"Cache-Control": "no-store"}
    if media == "text/html":
        media = "text/html; charset=utf-8"
        headers["Content-Security-Policy"] = "sandbox allow-scripts"
    return Response(body, media_type=media, headers=headers)


@app.get("/api/projects/{project_id}/preview/{path:path}")
def preview_file(
    project_id: str,
    path: str,
    pick: bool = False,
    isolate: bool = False,
    gallery: bool = False,
    session: Session = Depends(get_session),
):
    """Serves mockups and the owner's images. The UI shows mockups in a sandboxed iframe.
    With ?pick=1 a mockup gets the point-and-comment picker; with ?isolate=1 it shows one section
    at a time (a component of the library). The file on disk is never changed."""
    get_project(session, project_id)
    if not path.startswith(PREVIEW_ROOTS):
        raise HTTPException(404, "Not found")
    root = workspace.workspace_path(project_id).resolve()
    target = (root / path).resolve()
    if not target.is_relative_to(root) or not target.is_file():
        raise HTTPException(404, "Not found")
    if (pick or isolate or gallery) and target.suffix == ".html":
        html = target.read_text(encoding="utf-8", errors="replace")
        scripts = ""
        if gallery:
            scripts += f"<script>{GALLERY_JS}</script>"
        elif isolate:
            scripts += f"<script>{ISOLATE_JS}</script>"
        if pick:
            scripts += f"<script>{PICKER_JS}</script>"
        html = html.replace("</body>", scripts + "</body>", 1) if "</body>" in html else html + scripts
        return HTMLResponse(html, headers={"Cache-Control": "no-store"})
    return FileResponse(target, headers={"Cache-Control": "no-store"})


# ---------- Stage 4: the live preview and GitHub ----------

def build_open(session: Session, project_id: str) -> None:
    get_project(session, project_id)
    if get_stage_state(session, project_id, BUILD_STAGE).status == "locked":
        raise HTTPException(409, "Approve the design first")


@app.get("/api/projects/{project_id}/build/preview")
def preview_info(project_id: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    return site_runner.previews.info(project_id)


@app.post("/api/projects/{project_id}/build/preview/start")
def preview_start(project_id: str, session: Session = Depends(get_session)):
    build_open(session, project_id)
    if not (site_runner.site_path(project_id) / "package.json").exists():
        raise HTTPException(409, "There is no website to preview yet. Ask Stackee to start building.")
    return site_runner.previews.start(project_id)


@app.post("/api/projects/{project_id}/build/preview/stop")
def preview_stop(project_id: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    site_runner.previews.stop(project_id)
    return site_runner.previews.info(project_id)


@app.post("/api/projects/{project_id}/build/screens")
async def build_screens(project_id: str, session: Session = Depends(get_session)):
    build_open(session, project_id)
    if not (site_runner.site_path(project_id) / "node_modules").is_dir():
        raise HTTPException(409, "The website isn't set up yet")
    return {"check": await asyncio.to_thread(site_runner.run_check, project_id)}


def github_info(connection: GitHubConnection | None) -> dict | None:
    if not connection:
        return None
    return {
        "repo": connection.repo,
        "url": connection.url,
        "connected_at": connection.connected_at,
        "last_push_at": connection.last_push_at,
        "last_commit": connection.last_commit,
        "last_error": connection.last_error,
    }


class GitHubBody(BaseModel):
    repo: str
    token: str = ""
    # Instead of a token: use the GitHub account already connected to this other project.
    from_project: str | None = None
    # Instead of a token: the owner's GitHub account (from setup, else the newest project's).
    from_account: bool = False
    # The owner asked for a new repository: one that already exists is refused instead of reused.
    new: bool = False


def reused_token(session: Session, table, from_project: str | None, project_id: str) -> str:
    """The token of an account connected to another project, for connecting it here too."""
    if not from_project or from_project == project_id:
        return ""
    other = session.get(table, from_project)
    return secrets_store.decrypt(other.encrypted_token) if other else ""


def account_token(session: Session) -> tuple[str, str | None]:
    """The owner's GitHub account for connecting a project: the GitHub service from setup (its token, or
    its sign-in), else the account the newest project connected. (token, project id it came from or None)."""
    for c in session.exec(select(Connector).where(Connector.brand == "github")).all():
        found = connectors.values_of(c).get("GITHUB_TOKEN") or service_signin.token(c)
        if found:
            return found, None
    row = session.exec(select(GitHubConnection).order_by(GitHubConnection.connected_at.desc())).first()
    return (secrets_store.decrypt(row.encrypted_token), row.project_id) if row else ("", None)


@app.get("/api/github/account")
async def github_account(session: Session = Depends(get_session)):
    """The owner's GitHub account and the repositories it can save to, so a project picks one or makes a
    new one without pasting a token again. The token never leaves the server."""
    token, from_project = account_token(session)
    if not token:
        return {"connected": False}
    project = session.get(Project, from_project) if from_project else None
    try:
        found = await asyncio.to_thread(github.account, token)
    except github.GitHubError as exc:
        return {"connected": False, "error": str(exc)}
    return {"connected": True, **found, "from_project": project.name if project else None}


class GitHubAccountBody(BaseModel):
    token: str = PydanticField(min_length=1, max_length=400)


@app.put("/api/github/account")
async def save_github_account(body: GitHubAccountBody, session: Session = Depends(get_session)):
    """Setup: checks a pasted token with GitHub first, then keeps it (encrypted) on the GitHub service, so
    bots get GitHub's tools and every project can use the account. The token never comes back."""
    token = body.token.strip()
    try:
        found = await asyncio.to_thread(github.account, token)
    except github.GitHubError as exc:
        raise HTTPException(400, str(exc)) from None
    c = session.exec(select(Connector).where(Connector.brand == "github").order_by(Connector.created_at)).first()
    if not c:
        c = Connector(id=uuid.uuid4().hex[:12], name="GitHub", brand="github", transport="http",
                      url="https://api.githubcopilot.com/mcp/")
    keys = connectors.keys_of(c)
    if "GITHUB_TOKEN" not in keys:  # a service added before its key was known lists none
        c.keys = json.dumps([*keys, "GITHUB_TOKEN"])
    held = connectors.values_of(c)
    held["GITHUB_TOKEN"] = token
    c.encrypted_values = secrets_store.encrypt(json.dumps(held))
    c.updated_at = utcnow()
    session.add(c)
    session.commit()
    return {"connected": True, **found, "from_project": None}


@app.get("/api/connectors")
def connected_accounts(session: Session = Depends(get_session)):
    """GitHub and Vercel accounts already connected to a project, so another project can use them in one
    click. The newest connection of each account; tokens never leave the server."""
    names = {p.id: p.name for p in session.exec(select(Project)).all()}
    github_rows = session.exec(select(GitHubConnection).order_by(GitHubConnection.connected_at.desc())).all()
    vercel_rows = session.exec(select(VercelConnection).order_by(VercelConnection.connected_at.desc())).all()
    seen: set[str] = set()
    github_accounts = []
    for row in github_rows:
        owner = row.repo.split("/")[0]
        if owner.lower() not in seen and row.project_id in names:
            seen.add(owner.lower())
            github_accounts.append({"login": owner, "project_id": row.project_id, "project_name": names[row.project_id]})
    seen.clear()
    vercel_accounts = []
    for row in vercel_rows:
        if row.username.lower() not in seen and row.project_id in names:
            seen.add(row.username.lower())
            vercel_accounts.append({"username": row.username, "project_id": row.project_id, "project_name": names[row.project_id]})
    return {"github": github_accounts, "vercel": vercel_accounts}


@app.get("/api/projects/{project_id}/github")
def get_github(project_id: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    return github_info(session.get(GitHubConnection, project_id))


@app.put("/api/projects/{project_id}/github")
async def connect_github(project_id: str, body: GitHubBody, session: Session = Depends(get_session)):
    """Checks the token can write to the repository (creating it, private, when it's missing) and keeps it encrypted."""
    get_project(session, project_id)
    require_not_deploying(session, project_id)
    token = body.token.strip() or reused_token(session, GitHubConnection, body.from_project, project_id)
    if not token and body.from_account:
        token = account_token(session)[0]
    if not token:
        raise HTTPException(400, "Paste a GitHub token")
    try:
        found = await asyncio.to_thread(github.connect, body.repo, token, body.new)
    except github.GitHubError as exc:
        raise HTTPException(400, str(exc)) from None
    connection = session.get(GitHubConnection, project_id) or GitHubConnection(
        project_id=project_id, repo="", url="", encrypted_token=""
    )
    connection.repo, connection.url = found["repo"], found["url"]
    connection.encrypted_token = secrets_store.encrypt(token)
    connection.connected_at, connection.last_error = utcnow(), None
    session.add(connection)
    session.commit()
    session.refresh(connection)
    return github_info(connection)


@app.delete("/api/projects/{project_id}/github")
def disconnect_github(project_id: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    require_not_deploying(session, project_id)
    connection = session.get(GitHubConnection, project_id)
    if connection:
        session.delete(connection)
        session.commit()
    return None


@app.post("/api/projects/{project_id}/github/push")
async def push_github(project_id: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    if not session.get(GitHubConnection, project_id):
        raise HTTPException(409, "Connect GitHub first")
    if active_run(session, project_id):
        raise HTTPException(409, "Wait for Stackee to finish first")
    try:
        said = await asyncio.to_thread(pull_requests.save_website, project_id, "Website changes from Stackee")
    except github.GitHubError as exc:
        raise HTTPException(400, str(exc)) from None
    if said:
        lead.say(project_id, said, kind="note", bot=BUILD_STAGE)
    session.expire_all()
    return github_info(session.get(GitHubConnection, project_id))


# ---------- Stage 5: the owner's Vercel account and going online ----------

class VercelBody(BaseModel):
    token: str = ""
    # Instead of a token: use the Vercel account already connected to this other project.
    from_project: str | None = None


def vercel_info(connection: VercelConnection | None) -> dict | None:
    return {"username": connection.username, "connected_at": connection.connected_at} if connection else None


@app.get("/api/projects/{project_id}/vercel")
def get_vercel(project_id: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    return vercel_info(session.get(VercelConnection, project_id))


@app.put("/api/projects/{project_id}/vercel")
async def connect_vercel(project_id: str, body: VercelBody, session: Session = Depends(get_session)):
    """Checks the owner's Vercel token and keeps it encrypted."""
    get_project(session, project_id)
    require_not_deploying(session, project_id)
    token = body.token.strip() or reused_token(session, VercelConnection, body.from_project, project_id)
    if not token:
        raise HTTPException(400, "Paste a Vercel token")
    try:
        found = await asyncio.to_thread(vercel.connect, token)
    except vercel.VercelError as exc:
        raise HTTPException(400, str(exc)) from None
    connection = session.get(VercelConnection, project_id) or VercelConnection(project_id=project_id, username="",
                                                                               encrypted_token="")
    connection.username, connection.encrypted_token = found["username"], secrets_store.encrypt(token)
    connection.connected_at = utcnow()
    session.add(connection)
    session.commit()
    session.refresh(connection)
    return vercel_info(connection)


@app.delete("/api/projects/{project_id}/vercel")
def disconnect_vercel(project_id: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    require_not_deploying(session, project_id)
    connection = session.get(VercelConnection, project_id)
    if connection:
        session.delete(connection)
        session.commit()
    return None


class DeploySettingsBody(BaseModel):
    values: dict[str, str]


@app.put("/api/projects/{project_id}/deploy/settings")
def save_deploy_settings(project_id: str, body: DeploySettingsBody, session: Session = Depends(get_session)):
    """The settings the owner fills in for the live website (e.g. an email service key), kept encrypted."""
    get_project(session, project_id)
    allowed = {s["name"] for s in deploy_artifact(project_id)["settings"]}
    row = session.get(Deployment, project_id) or Deployment(project_id=project_id)
    saved = json.loads(secrets_store.decrypt(row.encrypted_settings)) if row.encrypted_settings else {}
    for name, value in body.values.items():
        if name not in allowed:
            raise HTTPException(400, f"{name} isn't one of this website's settings")
        if problem := project_keys.value_problem(name, value):
            raise HTTPException(400, f"{name}: {problem}")
        if value.strip():
            saved[name] = value.strip()
        else:
            saved.pop(name, None)
    row.encrypted_settings = secrets_store.encrypt(json.dumps(saved))
    session.add(row)
    session.commit()
    project_keys.write_manifest(project_id)
    return deploy_artifact(project_id)


# ---------- Keys & settings: the website's API keys and settings (values never reach the AI) ----------

class KeyValues(BaseModel):
    # NAME -> value; an empty value clears it.
    values: dict[str, str]


class NewKey(BaseModel):
    name: str = PydanticField(min_length=2, max_length=64)
    purpose: str = PydanticField(default="", max_length=200)
    secret: bool = True
    value: str = PydanticField(default="", max_length=8000)


class EditKey(BaseModel):
    name: str = PydanticField(min_length=2, max_length=64)
    purpose: str = PydanticField(default="", max_length=200)
    secret: bool = True


def keys_info(project_id: str) -> dict:
    return {"keys": project_keys.overview(project_id), "suggestions": project_keys.suggestions(project_id)}


def valid_key_name(raw: str, secret: bool) -> str:
    name = raw.strip().upper()
    if not project_keys.NAME.match(name):
        raise HTTPException(400, "Use capital letters, digits and _ only, starting with a letter (e.g. MODEL_API_KEY).")
    if name in project_keys.RESERVED:
        raise HTTPException(400, f"{name} is set by Stackee itself.")
    if name.startswith("NEXT_PUBLIC_") and secret:
        raise HTTPException(400, "Names starting with NEXT_PUBLIC_ are shown to every visitor, so they can't hold a secret.")
    return name


@app.patch("/api/projects/{project_id}/keys/{name}")
def edit_key(project_id: str, name: str, body: EditKey, session: Session = Depends(get_session)):
    """Rename or describe one of the owner's keys (its value moves with it)."""
    get_project(session, project_id)
    if not any(k["name"] == name for k in project_keys.owner_keys(project_id)):
        raise HTTPException(400, "Only keys you added can be renamed; the others are named by the website's code.")
    new_name = valid_key_name(body.name, body.secret)
    if new_name != name and any(k["name"] == new_name for k in project_keys.declared(project_id)):
        raise HTTPException(409, f"There is already a key called {new_name}.")
    project_keys.edit_owner_key(project_id, name, new_name, body.purpose.strip(), body.secret)
    project_keys.write_manifest(project_id)
    site_runner.previews.restart_if_running(project_id)
    return keys_info(project_id)


@app.get("/api/projects/{project_id}/keys")
def get_keys(project_id: str, session: Session = Depends(get_session)):
    get_project(session, project_id)
    return keys_info(project_id)


@app.put("/api/projects/{project_id}/keys")
def set_keys(project_id: str, body: KeyValues, session: Session = Depends(get_session)):
    get_project(session, project_id)
    declared = {k["name"] for k in project_keys.declared(project_id)}
    for name in body.values:
        if name not in declared:
            raise HTTPException(400, f"{name} isn't one of this website's keys. Add it first.")
    for name, value in body.values.items():
        if problem := project_keys.value_problem(name, value or ""):
            raise HTTPException(400, f"{name}: {problem}")
    project_keys.save_values(project_id, dict(body.values))
    project_keys.write_manifest(project_id)
    site_runner.previews.restart_if_running(project_id)  # the preview picks the new values up
    return keys_info(project_id)


@app.post("/api/projects/{project_id}/keys")
def add_key(project_id: str, body: NewKey, session: Session = Depends(get_session)):
    get_project(session, project_id)
    name = valid_key_name(body.name, body.secret)
    if any(k["name"] == name for k in project_keys.declared(project_id)):
        raise HTTPException(409, f"There is already a key called {name}.")
    project_keys.add_owner_key(project_id, name, body.purpose.strip(), body.secret)
    if body.value.strip():
        if problem := project_keys.value_problem(name, body.value):
            raise HTTPException(400, f"{name}: {problem}")
        project_keys.save_values(project_id, {name: body.value})
    project_keys.write_manifest(project_id)
    if body.value.strip():
        site_runner.previews.restart_if_running(project_id)
    return keys_info(project_id)


@app.delete("/api/projects/{project_id}/keys/{name}")
def remove_key(project_id: str, name: str, session: Session = Depends(get_session)):
    """Clears a key's value; a key the owner added is removed altogether (plan keys stay listed)."""
    get_project(session, project_id)
    project_keys.save_values(project_id, {name: None})
    project_keys.remove_owner_key(project_id, name)
    project_keys.write_manifest(project_id)
    site_runner.previews.restart_if_running(project_id)
    return keys_info(project_id)


# ---------- keys across every project (the dashboard's Keys page) ----------

class SharedKeyValue(BaseModel):
    value: str = PydanticField(default="", max_length=8000)
    # The projects to set it in; None = every project that has this key.
    projects: list[str] | None = None


class SharedNewKey(NewKey):
    projects: list[str] = PydanticField(min_length=1)


def all_keys(session: Session) -> dict:
    """Every key name used in any project: what it's for and, per project, whether it is set
    (and its last 4 characters). Never a value."""
    keys: dict[str, dict] = {}
    projects = session.exec(select(Project).order_by(Project.created_at.desc())).all()
    for project in projects:
        try:
            rows = project_keys.overview(project.id)
        except Exception:
            continue
        for row in rows:
            key = keys.setdefault(row["name"], {"name": row["name"], "purpose": row["purpose"], "secret": False,
                                                "projects": []})
            key["purpose"] = key["purpose"] or row["purpose"]
            key["secret"] = key["secret"] or row["secret"]
            key["projects"].append({"id": project.id, "name": project.name, "set": row["set"], "hint": row["hint"],
                                    "source": row["source"]})
    return {"keys": sorted(keys.values(), key=lambda k: k["name"]),
            "projects": [{"id": p.id, "name": p.name} for p in projects]}


def _projects_with(session: Session, name: str) -> list[str]:
    return [p["id"] for k in all_keys(session)["keys"] if k["name"] == name for p in k["projects"]]


def _after_key_change(project_id: str) -> None:
    project_keys.write_manifest(project_id)
    site_runner.previews.restart_if_running(project_id)


@app.get("/api/keys")
def list_all_keys(session: Session = Depends(get_session)):
    return all_keys(session)


@app.post("/api/keys")
def add_shared_key(body: SharedNewKey, session: Session = Depends(get_session)):
    """Add a key to several projects at once (with the same value, if one is given)."""
    name = valid_key_name(body.name, body.secret)
    if body.value.strip() and (problem := project_keys.value_problem(name, body.value)):
        raise HTTPException(400, f"{name}: {problem}")
    for project_id in body.projects:
        get_project(session, project_id)
    for project_id in body.projects:
        if not any(k["name"] == name for k in project_keys.declared(project_id)):
            project_keys.add_owner_key(project_id, name, body.purpose.strip(), body.secret)
        if body.value.strip():
            project_keys.save_values(project_id, {name: body.value})
        _after_key_change(project_id)
    return all_keys(session)


@app.put("/api/keys/{name}")
def set_shared_key(name: str, body: SharedKeyValue, session: Session = Depends(get_session)):
    """Set (or clear, with an empty value) one key in every project that has it, or the ones listed."""
    if body.value.strip() and (problem := project_keys.value_problem(name, body.value)):
        raise HTTPException(400, f"{name}: {problem}")
    have = _projects_with(session, name)
    targets = body.projects if body.projects is not None else have
    if not targets:
        raise HTTPException(404, f"No team has a key called {name}.")
    if any(project_id not in have for project_id in targets):
        raise HTTPException(400, f"{name} isn't one of that team's keys. Add it there first.")
    for project_id in targets:
        project_keys.save_values(project_id, {name: body.value or None})
        _after_key_change(project_id)
    return all_keys(session)


@app.delete("/api/keys/{name}")
def remove_shared_key(name: str, project: str | None = None, session: Session = Depends(get_session)):
    """Remove a key from one project (?project=) or from all of them: its value is cleared, and a key
    the owner added is removed (keys the website's code needs stay listed, empty)."""
    have = _projects_with(session, name)
    for project_id in [p for p in ([project] if project else have) if p in have]:
        project_keys.save_values(project_id, {name: None})
        project_keys.remove_owner_key(project_id, name)
        _after_key_change(project_id)
    return all_keys(session)


class OwnerAccount(BaseModel):
    email: str
    name: str = ""
    password: str


class GoOnlineBody(BaseModel):
    owner: OwnerAccount | None = None


@app.get("/api/projects/{project_id}/deploy/first-login")
def first_login(project_id: str, session: Session = Depends(get_session)):
    """The live site's first login, for the owner's eyes (the Deployment panel shows it on request)."""
    get_project(session, project_id)
    login = project_keys.first_login(project_id)
    if not login:
        raise HTTPException(404, "Stackee didn't make a login for this website")
    return {"email": login["email"], "password": login["password"]}


def deploy_blocker(session: Session, project_id: str, artifact: dict) -> str | None:
    """What still stands between the website and going online, or None: one press puts it online."""
    if artifact["status"] != "ready":
        return "Stackee hasn't finished getting your website ready yet"
    if not session.get(GitHubConnection, project_id):
        return "Save your code to GitHub first"
    if not session.get(VercelConnection, project_id):
        return "Connect your Vercel account first"
    if artifact["has_database"] and not session.get(DatabaseConnection, project_id):
        return "Connect the database your website will use first"
    missing = [s["label"] for s in artifact["settings"] if s["required"] and not s["filled"]]
    if missing:
        return "Fill in: " + ", ".join(missing)
    broken = [f'{s["label"]}: {s["problem"]}' for s in artifact["settings"] if s.get("problem")]
    if broken:
        return "Fix this setting first. " + " ".join(broken)
    return None


@app.get("/api/projects/{project_id}/deploy/quick")
def deploy_quick(project_id: str, session: Session = Depends(get_session)):
    """For the lead's chat: whether one press puts the website online (nothing left to fill in or
    connect, and no first login whose email the owner should see first), and whether it's going now."""
    get_project(session, project_id)
    artifact = deploy_artifact(project_id)
    deployment = artifact["deployment"]
    blocker = deploy_blocker(session, project_id, artifact)
    if not blocker and artifact["first_account"] and not deployment["first_account_email"]:
        blocker = "Check the email for your website's first login"
    # An account still to connect: the chat's card connects it right there, without opening Ship Bot.
    need = None
    if blocker and artifact["status"] == "ready":
        if not session.get(GitHubConnection, project_id) or not session.get(VercelConnection, project_id):
            need = "accounts"
        elif artifact["has_database"] and not session.get(DatabaseConnection, project_id):
            need = "accounts"
    return {
        "ready": artifact["status"] == "ready",
        "status": deployment["status"],
        "url": deployment["url"],
        "blocker": blocker,
        "need": need,
        # Online already, with changes made since that aren't online yet.
        "changes": deployment["status"] == "live" and deployment["changes_waiting"],
    }


@app.post("/api/projects/{project_id}/deploy")
def go_online(project_id: str, body: GoOnlineBody, session: Session = Depends(get_session)):
    """Starts putting the website online; the owner's screen follows the steps in the artifact."""
    get_project(session, project_id)
    if get_stage_state(session, project_id, DEPLOY_STAGE).status == "locked":
        raise HTTPException(409, "Approve the website first")
    if active_run(session, project_id):
        raise HTTPException(409, "Wait for Stackee to finish first")
    artifact = deploy_artifact(project_id)
    if artifact["deployment"]["status"] == "running":
        raise HTTPException(409, "Your website is already going online")
    blocker = deploy_blocker(session, project_id, artifact)
    if blocker:
        raise HTTPException(409, blocker)
    owner = body.owner.model_dump() if body.owner else None
    if owner and owner.get("email", "").strip():
        owner["email"] = owner["email"].strip()
        if "@" not in owner["email"]:
            raise HTTPException(400, "Give a valid email for your login")
        if owner.get("password") and len(owner["password"]) < 8:
            raise HTTPException(400, "The password needs at least 8 characters")
    else:
        owner = None
    if artifact["first_account"] and not artifact["deployment"]["first_account_email"]:
        # Stackee makes the first login (a strong password unless the owner chose one) and keeps it,
        # so it can show it in Deployment afterwards.
        owner = owner or {"email": artifact["first_login"]["email"], "name": "Owner", "password": ""}
        owner["password"] = owner.get("password") or project_keys.new_password()
        owner["name"] = owner.get("name") or "Owner"
        project_keys.save_first_login(project_id, owner)
    if not deploy_runner.start(project_id, owner):
        raise HTTPException(409, "Your website is already going online")
    return {"ok": True}


def paused_site(session: Session, project_id: str) -> tuple[Deployment, str]:
    """The live website's record and the owner's Vercel token, for taking it offline or back online."""
    get_project(session, project_id)
    require_not_deploying(session, project_id)
    row = session.get(Deployment, project_id)
    if not row or not row.vercel_project_id or row.status != "live":
        raise HTTPException(409, "Your website isn't online yet")
    connection = session.get(VercelConnection, project_id)
    if not connection:
        raise HTTPException(409, "Connect your Vercel account first: Stackee needs it to do this")
    return row, secrets_store.decrypt(connection.encrypted_token)


@app.post("/api/projects/{project_id}/deploy/offline")
async def take_offline(project_id: str, session: Session = Depends(get_session)):
    """Pauses the website on Vercel: visitors see a "paused" page; code, data and address are kept."""
    row, token = paused_site(session, project_id)
    if not row.offline_at:
        try:
            await asyncio.to_thread(vercel.pause, token, row.vercel_project_id)
        except vercel.VercelError as exc:
            raise HTTPException(400, str(exc)) from None
        row.offline_at = utcnow()
        session.add(row)
        session.commit()
    return deploy_artifact(project_id)


@app.post("/api/projects/{project_id}/deploy/back-online")
async def back_online(project_id: str, session: Session = Depends(get_session)):
    """Puts a website taken offline back online, exactly as it was."""
    row, token = paused_site(session, project_id)
    if row.offline_at:
        try:
            await asyncio.to_thread(vercel.unpause, token, row.vercel_project_id)
        except vercel.VercelError as exc:
            raise HTTPException(400, str(exc)) from None
        row.offline_at = None
        session.add(row)
        session.commit()
    return deploy_artifact(project_id)


class ApiServerBody(BaseModel):
    target: str | None = None
    ssh_host: str | None = None
    ssh_port: int | None = None
    ssh_user: str | None = None
    port: int | None = None
    auto_update: bool | None = None


def require_api_service(session: Session, project_id: str) -> None:
    get_project(session, project_id)
    if get_stage_state(session, project_id, DEPLOY_STAGE).status == "locked":
        raise HTTPException(409, "Approve the website first")
    if not deploy_runner.service_setup(project_id):
        raise HTTPException(409, "This website has no API of its own")


@app.get("/api/projects/{project_id}/api-server")
def get_api_server(project_id: str, session: Session = Depends(get_session)):
    """The API on the owner's own server (Docker): where, how the last attempt went, whether it's up to date."""
    get_project(session, project_id)
    return api_server.view(project_id)


@app.put("/api/projects/{project_id}/api-server")
def save_api_server(project_id: str, body: ApiServerBody, session: Session = Depends(get_session)):
    require_api_service(session, project_id)
    if api_server.is_running(project_id):
        raise HTTPException(409, "Wait until your API has finished going online")
    row = session.get(ApiServer, project_id) or ApiServer(project_id=project_id)
    if body.target is not None:
        if body.target not in api_server.TARGETS:
            raise HTTPException(400, "Unknown place for your API")
        if body.target != row.target:
            if row.status == "live":
                raise HTTPException(409, "Stop your API where it runs now first, then move it")
            row.target, row.url, row.files_hash = body.target, None, None
            if body.port is None:
                row.port = api_server.DEFAULT_PORT[body.target]
    if body.port is not None:
        if not 1024 <= body.port <= 65535:
            raise HTTPException(400, "Pick a port between 1024 and 65535")
        if body.port != row.port and row.status == "live":
            raise HTTPException(409, "Stop your API first, then change its port")
        row.port = body.port
    if body.auto_update is not None:
        row.auto_update = body.auto_update
    if body.ssh_host is not None:
        if not re.fullmatch(r"[A-Za-z0-9.-]{1,253}", body.ssh_host.strip()):
            raise HTTPException(400, "Give the server's address, e.g. 203.0.113.10 or server.example.com")
        row.ssh_host = body.ssh_host.strip()
    if body.ssh_port is not None:
        if not 1 <= body.ssh_port <= 65535:
            raise HTTPException(400, "Give the server's SSH port, e.g. 22")
        row.ssh_port = body.ssh_port
    if body.ssh_user is not None:
        if not re.fullmatch(r"[a-z_][a-z0-9_-]{0,31}", body.ssh_user.strip()):
            raise HTTPException(400, "Give the server's user name, e.g. ubuntu")
        row.ssh_user = body.ssh_user.strip()
    session.add(row)
    session.commit()
    return api_server.view(project_id)


@app.post("/api/projects/{project_id}/api-server/ssh-key")
def api_server_ssh_key(project_id: str, session: Session = Depends(get_session)):
    """Stackee's SSH key for the owner's server (made once): only the public half, to add on the server."""
    require_api_service(session, project_id)
    return {"public_key": api_server.ensure_ssh_key(project_id)}


@app.post("/api/projects/{project_id}/api-server/deploy")
def deploy_api_server(project_id: str, session: Session = Depends(get_session)):
    """Puts the API, as it is now, on the owner's server (only the API: the website is untouched)."""
    require_api_service(session, project_id)
    if active_run(session, project_id):
        raise HTTPException(409, "Wait for Stackee to finish first")
    if not session.get(DatabaseConnection, project_id):
        raise HTTPException(409, "Connect your database in Stage 2 first: your API keeps its data there")
    if not session.get(ApiServer, project_id):
        session.add(ApiServer(project_id=project_id))
        session.commit()
    if not api_server.start(project_id, "owner"):
        raise HTTPException(409, "Your API is already going online")
    return api_server.view(project_id)


@app.post("/api/projects/{project_id}/api-server/stop")
async def stop_api_server(project_id: str, session: Session = Depends(get_session)):
    """Stops the API on the server. Its data stays in the database; Put online starts it again."""
    require_api_service(session, project_id)
    if api_server.is_running(project_id):
        raise HTTPException(409, "Wait until your API has finished going online")
    row = session.get(ApiServer, project_id)
    if not row:
        raise HTTPException(409, "Your API isn't on a server yet")
    await asyncio.to_thread(api_server.stop, project_id)
    row.status, row.error = "stopped", None
    session.add(row)
    session.commit()
    return api_server.view(project_id)


@app.get("/api/projects/{project_id}/download")
def download(project_id: str, session: Session = Depends(get_session)):
    project = get_project(session, project_id)
    if not workspace.has_code(project_id):
        raise HTTPException(409, "There is no website code to download yet")
    filename = "".join(c if c.isalnum() or c in "-_" else "-" for c in project.name) or project.id
    return Response(
        workspace.zip_code(project_id),
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{filename}.zip"'},
    )
