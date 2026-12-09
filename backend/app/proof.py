"""Before-and-after pictures of a change to the website, so the owner can judge it without reading code.

When the lead gives the Build team a task on a website that already has finished pages, Stackee first
takes pictures of the views the change touches (the lead picks them from the task), BEFORE the team
starts: they show the website as it really was, whatever the team does next. When the team is done,
Stackee takes the same views again, with the same steps, plus any page the task added, and the chat
shows the pairs side by side under a "Before and after" card.

The pictures are taken by the workspace's proof_shot.py (the website's own server, a real browser,
the test accounts for pages behind a sign-in) into docs/proof/<id>/: plan.json (what to show),
proof.json (what happened, picture by picture), before/ and after/.
"""

import json
import logging
import re
import shutil
import subprocess
import sys
from datetime import datetime

from . import workspace

log = logging.getLogger(__name__)

BUILD = "04-build"
PROOF_DIR = "docs/proof"
SCRIPT = ".claude/hooks/proof_shot.py"
MAX_VIEWS = 4  # picked by the lead; pages the task adds come on top (up to the tool's 6)
KEEP = 30  # proof folders kept per project, newest first
ENABLED = False  # before/after pictures are switched off for now: set True to bring them back
ID = re.compile(r"^[a-z0-9-]{4,40}$")

PICK_PROMPT = """You are the Stackee lead. The Build team is about to change the owner's website. Before it
starts, Stackee takes pictures of the parts of the website this task changes, and takes them again when
it's done, so the owner sees before and after side by side. Pick what to photograph.

The task:
{task}

The website's pages (address, name; open a page at its "open at" address):
{pages}

Test accounts you can view a page as (by role): {roles}

Answer with JSON only:
{{"change": "<the change in one short plain sentence, as the owner would say it>",
  "views": [{{"path": "<an address from the list's open-at column>", "as": "<a role from the list, or empty for a visitor who isn't signed in>",
             "device": "phone | desktop", "look_at": "<what to compare, in a few plain words>",
             "steps": [<optional, only with words you are sure are on the page: {{"click": "<a button's or link's words>"}}, {{"scroll_to": "<words on the page>"}}>]}}]}}

Rules:
- 1 to {max_views} views: the pages the task changes, as the people who use them see them. Prefer the
  phone for what visitors use (booking, the home page) and desktop for staff and admin screens; show a
  visitor page on both only when the task is about layout.
- A page the task adds doesn't exist yet: leave it out (Stackee adds new pages by itself afterwards).
- Steps only when the change sits behind a click or far down a long page; usually none.
- When the task changes nothing anyone can see (a database or background job only), answer
  {{"change": "...", "views": []}}."""


def wanted(project_id: str, key: str) -> bool:
    """Pictures make sense: a Build team task on a website that already has finished pages to compare."""
    if not ENABLED or key != BUILD:
        return False
    root = workspace.workspace_path(project_id)
    if not (root / SCRIPT).exists() or not (root / "site" / "node_modules").is_dir():
        return False
    return bool(_done_pages(project_id))


def _build(project_id: str) -> dict:
    try:
        return json.loads((workspace.workspace_path(project_id) / "docs" / "04-build.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def _done_pages(project_id: str) -> list[dict]:
    return [p for p in _build(project_id).get("pages") or [] if isinstance(p, dict) and p.get("status") == "done"
            and isinstance(p.get("path"), str)]


def _open_at(page: dict) -> str | None:
    """Where a page opens: its "preview" address when its own has an id in it (/clinics/[clinic])."""
    target = str(page.get("preview") or page.get("path") or "")
    return target if target.startswith("/") and "[" not in target else None


def _new_id(task: int) -> str:
    return f"{datetime.now():%Y%m%d-%H%M%S}-{task}"


def plan(project, project_id: str, task: int, title: str, detail: str) -> str | None:
    """The lead picks the views this task changes; returns the proof's id (None: nothing to photograph)."""
    from . import lead

    pages = _done_pages(project_id)
    listed = "\n".join(f"- {p['path']} ({p.get('name') or ''}) open at {_open_at(p)}" for p in pages if _open_at(p))
    roles = ", ".join(str(a.get("role")) for a in _build(project_id).get("test_accounts") or []
                      if isinstance(a, dict) and a.get("role")) or "(none)"
    answer = lead._json(lead._brain(project, PICK_PROMPT.format(
        task=f"{title}\n{detail}".strip()[:3000], pages=listed[:8000], roles=roles, max_views=MAX_VIEWS)))
    allowed = {_open_at(p) for p in pages} - {None}
    roles_ok = {r.strip().lower() for r in roles.split(",")}
    views = []
    for view in answer.get("views") or []:
        if not isinstance(view, dict) or view.get("path") not in allowed:
            continue
        who = str(view.get("as") or "").strip()
        views.append({"path": view["path"], "as": who if who.lower() in roles_ok else "",
                      "device": view.get("device") if view.get("device") in ("phone", "desktop") else "desktop",
                      "look_at": str(view.get("look_at") or "")[:300],
                      "steps": [s for s in view.get("steps") or [] if isinstance(s, dict)][:4]})
    if not views:
        return None
    proof_id = _new_id(task)
    folder = workspace.workspace_path(project_id) / PROOF_DIR / proof_id
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "plan.json").write_text(json.dumps({
        "change": str(answer.get("change") or title)[:600], "views": views[:MAX_VIEWS],
        "done_before": [p["path"] for p in pages]}, ensure_ascii=False, indent=2), encoding="utf-8")
    _tidy(project_id)
    return proof_id


def take(project_id: str, proof_id: str, side: str) -> bool:
    """Runs the picture tool (blocking: call it in a thread). True when proof.json has this side's pictures."""
    if side not in ("before", "after") or not ID.match(proof_id):
        return False
    root = workspace.workspace_path(project_id)
    try:
        done = subprocess.run([sys.executable, str(root / SCRIPT), side, proof_id], cwd=root, capture_output=True,
                              text=True, encoding="utf-8", errors="replace", timeout=900)
    except (OSError, subprocess.TimeoutExpired) as exc:
        log.warning("proof %s %s: %s", proof_id, side, exc)
        return False
    if done.returncode != 0:
        log.warning("proof %s %s failed: %s", proof_id, side, (done.stdout or done.stderr)[-500:])
        return False
    record = read(project_id, proof_id) or {}
    return any((v.get(side) or {}).get("file") for v in record.get("views") or [])


def add_new_pages(project_id: str, proof_id: str) -> None:
    """Pages the task added (done now, not before): shown "after" only."""
    folder = workspace.workspace_path(project_id) / PROOF_DIR / proof_id
    try:
        before = set(json.loads((folder / "plan.json").read_text(encoding="utf-8")).get("done_before") or [])
        record = json.loads((folder / "proof.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return
    views = record.get("views") or []
    for page in _done_pages(project_id):
        target = _open_at(page)
        if page["path"] in before or not target or len(views) >= 6:
            continue
        views.append({"path": target, "as": "", "device": "desktop", "new": True,
                      "look_at": f"New page: {page.get('name') or page['path']}", "steps": []})
    record["views"] = views
    (folder / "proof.json").write_text(json.dumps(record, ensure_ascii=False, indent=2), encoding="utf-8")


def read(project_id: str, proof_id: str) -> dict | None:
    if not ID.match(proof_id):
        return None
    try:
        return json.loads((workspace.workspace_path(project_id) / PROOF_DIR / proof_id / "proof.json")
                          .read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def note(record: dict) -> str:
    """The lead's words above the card."""
    views = record.get("views") or []
    shown = sum(1 for v in views if (v.get("after") or {}).get("file"))
    same = record.get("before_code") and record.get("before_code") == record.get("after_code")
    text = (f"Before and after: {shown} view{'s' if shown != 1 else ''} of your website, taken by Stackee before the "
            "Build team started and again once it finished.")
    if same:
        text += " The website's code didn't change, so they should look the same."
    return text


def _tidy(project_id: str) -> None:
    root = workspace.workspace_path(project_id) / PROOF_DIR
    folders = sorted((p for p in root.iterdir() if p.is_dir()), key=lambda p: p.name, reverse=True) if root.is_dir() else []
    for old in folders[KEEP:]:
        shutil.rmtree(old, ignore_errors=True)
