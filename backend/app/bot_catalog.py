"""The bots the owner could add to a project's team, for the lead to suggest with an "add_bot" card.

Three kinds, each with an id the chat knows how to add (TeamBoard's addItem):
- "bot:<key>": a bot already in this project but not wired to the team (not on the lead's roster).
- "ready:<template>:<id>": one of Stackee's ready-made bots (the developer, GitHub and image teams).
- "saved:<id>": a bot the owner saved to their library. The library lives in the browser
  (web/src/components/team/library.ts); the page sends its names here (PUT /api/library/bots) so the
  lead can name them. Only who each bot is goes: its name, its job, whether it makes images.

Nothing here is secret, and the lead only ever suggests: the owner adds the bot with one tap.
"""

import json
import re

from fastapi import APIRouter
from pydantic import BaseModel

from .config import settings
from .db import Project

router = APIRouter()

LIBRARY_FILE = settings.data_dir / "library_bots.json"
MAX_LIBRARY = 200
MAX_LISTED = 40  # in the lead's roster


def _clean(value, limit: int) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()[:limit]


def library() -> list[dict]:
    try:
        data = json.loads(LIBRARY_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    return [b for b in data if isinstance(b, dict) and b.get("id") and b.get("name")] if isinstance(data, list) else []


class LibraryBot(BaseModel):
    id: str
    name: str
    does: str = ""
    images: bool = False


class LibraryBody(BaseModel):
    bots: list[LibraryBot]


@router.put("/api/library/bots")
def save_library(body: LibraryBody):
    """The owner's saved bots (from the browser), by name and job only, for the lead's suggestions."""
    bots = [{"id": _clean(b.id, 80), "name": _clean(b.name, 80), "does": _clean(b.does, 300), "images": bool(b.images)}
            for b in body.bots[:MAX_LIBRARY] if _clean(b.id, 80) and _clean(b.name, 80)]
    LIBRARY_FILE.parent.mkdir(parents=True, exist_ok=True)
    LIBRARY_FILE.write_text(json.dumps(bots, ensure_ascii=False, indent=1), encoding="utf-8")
    return {"saved": len(bots)}


def _ready() -> list[dict]:
    """Stackee's ready-made bots: each bot of the built-in teams once, with the team that carries its settings."""
    from . import main  # loaded by then (the app runs from it); imported late to keep lead.py free of it

    seen: dict[str, dict] = {}
    for template_id, make in main.BUILT_IN_TEMPLATES.items():
        try:
            team = json.loads(make().team_config or "{}")
        except ValueError:
            continue
        view = team.get("view") if isinstance(team.get("view"), dict) else {}
        tools = view.get("tools") or {}
        for c in view.get("custom") or []:
            if isinstance(c, dict) and c.get("id") and c["id"] not in seen:
                seen[c["id"]] = {"id": f"ready:{template_id}:{c['id']}", "key": c["id"], "name": c.get("name") or c["id"],
                                 "does": c.get("does") or "", "from": "ready-made",
                                 "images": bool((tools.get(c["id"]) or {}).get("images")),
                                 "color": c.get("color") or "", "character": c.get("character") or ""}
    return list(seen.values())


def available(project: Project | None, wired: set[str]) -> list[dict]:
    """Every bot the owner could add, in the order the lead should think of them: this project's unwired
    bots, then Stackee's ready-made ones, then the owner's saved ones. Each {id, name, does, from, images}."""
    from . import custom_bots, lead

    out: list[dict] = []
    custom = [c for c in ((lead.view(project) if project else None) or {}).get("custom") or [] if isinstance(c, dict)]
    here = {c.get("id") for c in custom}
    names = {_clean(c.get("name"), 80).lower() for c in custom}
    if project:
        listed = set()
        for b in lead.config(project)["bots"]:
            if b["key"] not in wired:
                listed.add(b["key"])
                out.append({"id": f"bot:{b['key']}", "name": b.get("name") or b["key"], "does": b.get("does") or "",
                            "from": "in this team, not wired",
                            "images": b["key"] in here and custom_bots.tools(project, b["key"])["images"]})
        for c in custom:
            if c.get("id") and c["id"] not in wired and c["id"] not in listed:
                out.append({"id": f"bot:{c['id']}", "name": c.get("name") or c["id"], "does": c.get("does") or "",
                            "from": "in this team, not wired", "images": custom_bots.tools(project, c["id"])["images"]})
    out += [{k: v for k, v in r.items() if k != "key"} for r in _ready() if r["key"] not in here]
    out += [{"id": f"saved:{b['id']}", "name": b["name"], "does": b.get("does") or "", "from": "the owner's saved bots",
             "images": bool(b.get("images"))}
            for b in library() if _clean(b["name"], 80).lower() not in names]
    return out


def roster_part(project: Project | None, wired: set[str]) -> list[str]:
    """The lead's CLAUDE.md section on bots it can suggest adding (empty when there are none)."""
    bots = available(project, wired)[:MAX_LISTED]
    if not bots:
        return []
    out = ["", "## Bots the owner can add",
           "Not on your team, so you can't hand them work. When a request needs a job none of your bots does and "
           "one of these does it, suggest adding it with an \"add_bot\" card (its id below) and say why in a "
           "sentence; the owner adds it with one tap. Suggest at most one at a time, and never one the owner "
           "turned down in this chat."]
    for b in bots:
        out.append(f"- `{b['id']}`: {b['name']}. {b['does'] or 'No description.'} ({b['from']}"
                   + (", makes images with OpenAI" if b.get("images") else "") + ")")
    return out
