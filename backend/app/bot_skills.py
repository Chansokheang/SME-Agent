"""The skills on a bot, as the owner set them on the team canvas.

Some stages come with built-in skills: prompt files Stackee adds by default (gpt-taste's motion, the
compact enterprise scale, enterprise product screens, apple-design's feel). The owner can turn each off for a bot, and add their
own SKILL.md skills. Both travel in the project's team settings (team_config: each bot's
`skills_off` and `skills`), and `apply` turns them into the stage a run uses.
"""

import hashlib
import json
from dataclasses import replace

from .db import Project
from .stages import Stage

# Stage key -> built-in skill id -> its prompt files (as listed in the stage's prompt_files).
BUILT_IN: dict[str, dict[str, list[str]]] = {
    "01-scope": {
        "what-can-go-wrong": ["skills/what-can-go-wrong.md"],
        "personal-data": ["skills/personal-data.md"],
    },
    "02-database": {
        "design-review": ["skills/design-review.md"],
        "protect-personal-data": ["skills/protect-personal-data.md"],
    },
    "03-design": {
        "gpt-taste": ["gpt-taste.md"],
        "enterprise-scale": ["scale.md"],
        "accessible-ui": ["skills/accessible-ui.md"],
        "enterprise-product-ui": ["skills/enterprise-product-ui.md"],
        "human-craft": ["skills/human-craft.md"],
    },
    "04-build": {
        "gpt-taste": ["../03-design/gpt-taste.md", "gpt-taste-build.md"],
        "enterprise-scale": ["../03-design/scale.md"],
        "apple-design": ["apple-design.md"],
        "accessible-ui": ["../03-design/skills/accessible-ui.md"],
        "enterprise-product-ui": ["../03-design/skills/enterprise-product-ui.md"],
        "human-craft": ["../03-design/skills/human-craft.md"],
        "secure-by-default": ["skills/secure-by-default.md"],
        "fix-reported-bugs": ["skills/fix-reported-bugs.md"],
    },
    "05-deploy": {
        "launch-checklist": ["skills/launch-checklist.md"],
        "safe-recovery": ["skills/safe-recovery.md"],
    },
}
# A bot the owner (or the Chief) made: its built-in skill when it may change code (custom_bots.stage adds it).
CUSTOM_BUILT_IN: dict[str, list[str]] = {
    "secure-coding": ["../../agents/engineering/secure-coding.md"],
}
MAX_OWN = 12  # owner skills per bot
MAX_BODY = 20_000  # characters per SKILL.md


def _bot(project: Project, key: str) -> dict:
    try:
        bots = json.loads(project.team_config or "{}").get("bots") or []
    except ValueError:
        return {}
    return next((b for b in bots if isinstance(b, dict) and b.get("key") == key), {})


def _own(bot: dict) -> list[dict]:
    skills = []
    for item in bot.get("skills") or []:
        if not isinstance(item, dict):
            continue
        name, body = str(item.get("name") or "").strip(), str(item.get("body") or "").strip()
        if name and body:
            skills.append({"name": name[:64], "body": body[:MAX_BODY]})
    return skills[:MAX_OWN]


def names(project: Project | None, key: str) -> list[str]:
    """The names of a bot's own skills that are on (its settings list them in the team view)."""
    if project is None:
        return []
    try:
        view = json.loads(project.team_config or "{}").get("view") or {}
    except ValueError:
        return []
    listed = (view.get("skills") or {}).get(key) or []
    return [str(s.get("name")) for s in listed
            if isinstance(s, dict) and s.get("name") and s.get("enabled", True) is not False]


def add_own(project: Project, key: str, skills: list[dict]) -> list[str]:
    """Adds skills ({name, description, body, source}) to a bot's own, as its settings would: in the team
    view's list (switched on) and in what its runs read. Skips names it already has; returns the names
    added. The caller saves the project."""
    import uuid

    config = json.loads(project.team_config or "{}")
    bot = next((b for b in config.get("bots") or [] if isinstance(b, dict) and b.get("key") == key), None)
    if bot is None:
        return []
    listed = config.setdefault("view", {}).setdefault("skills", {}).setdefault(key, [])
    have = {str(s.get("name")) for s in listed if isinstance(s, dict)} | {s["name"] for s in _own(bot)}
    added = []
    for skill in skills:
        name, body = str(skill.get("name") or "").strip()[:64], str(skill.get("body") or "").strip()[:MAX_BODY]
        if not name or not body or name in have or len(listed) >= MAX_OWN:
            continue
        have.add(name)
        listed.append({"id": f"skill-{uuid.uuid4().hex[:8]}", "name": name,
                       "description": str(skill.get("description") or "")[:1000], "body": body, "enabled": True})
        bot.setdefault("skills", []).append({"name": name, "body": body})
        added.append(name)
    if added:
        project.team_config = json.dumps(config)
    return added


# Skills for the screens of a software product (dashboards, boards, editors), only on a site that has them:
# on a shop's, a cafe's or a studio's site their calm, compact rules would win over the look it needs.
PRODUCT_ONLY = {"enterprise-product-ui"}
# Page kinds people work in, and the kinds of website that are software (the plan's `pages[].type` and
# `site_category`).
WORK_PAGES = {"dashboard", "admin", "board", "editor", "calendar", "inbox"}
SOFTWARE = {"saas-tool", "enterprise-internal", "docs-knowledge", "personal-tool", "crm", "todo-tasks",
            "project-board", "notes-docs", "finance-banking"}


def _doc(project_id: str, name: str) -> dict:
    from . import workspace

    try:
        data = json.loads(workspace.read_text(project_id, name) or "{}")
    except ValueError:
        return {}
    return data if isinstance(data, dict) else {}


def front_page(project_id: str) -> bool:
    """A site that is one page selling the business: set up as a landing page, or planned as a single
    page with no database (a shop's or a studio's one-page site)."""
    if _doc(project_id, "docs/04-setup.json").get("setup") == "landing":
        return True
    scope = _doc(project_id, "docs/01-scope.json")
    pages = scope.get("pages")
    storage = scope.get("data_storage") if isinstance(scope.get("data_storage"), dict) else {}
    return isinstance(pages, list) and len(pages) == 1 and storage.get("needs_database") is False


def product_site(project_id: str) -> bool:
    """A software product: its plan has screens people work in, or it is a software kind of website.
    Before there is a plan nothing is known, and the skill stays."""
    scope = _doc(project_id, "docs/01-scope.json")
    pages = scope.get("pages")
    if not isinstance(pages, list) or front_page(project_id):
        return not scope
    kinds = {str(scope.get("site_category") or "")} | {str(k) for k in scope.get("site_categories") or []}
    return bool(kinds & SOFTWARE) or any(isinstance(p, dict) and p.get("type") in WORK_PAGES for p in pages)


def apply(stage: Stage, project: Project | None) -> Stage:
    """The stage with the bot's turned-off built-in skills left out and its own skills added."""
    from . import skill_library

    if project is None:
        return stage
    bot = _bot(project, stage.key)
    built_in = BUILT_IN.get(stage.key) or (CUSTOM_BUILT_IN if stage.prompt_dir == "custom" else {})
    own = _own(bot)
    # A copy of a built-in skill among its own (the Chief attaches secure-coding to a bot it designs):
    # the built-in one is left out, so it never reads the same skill twice.
    copies = {skill["name"] for skill in own} & set(built_in)
    product = (PRODUCT_ONLY & set(built_in)) if built_in and not product_site(project.id) else set()
    off = sorted((set(bot.get("skills_off") or []) & set(built_in)) | copies | product)
    library = skill_library.prompt_part(project, stage.key)  # the owner's library, for every bot
    if not off and not own and not library:
        return stage
    drop = {name for skill in off for name in built_in[skill]}
    extra = ""
    if own:
        extra = "\n\n".join(
            ["# Skills the owner added to you\nUse each one when the work calls for it."]
            + [f'<skill name="{s["name"]}">\n{s["body"]}\n</skill>' for s in own])
    extra = "\n\n".join(part for part in (extra, library) if part)
    # A separate combined prompt file per set of choices, so projects never share one by mistake.
    tag = hashlib.sha1(json.dumps([off, own, library]).encode("utf-8")).hexdigest()[:10]
    extra = "\n\n".join(part for part in (stage.extra_prompt, extra) if part)  # a custom bot's own prompt stays
    return replace(stage, prompt_files=[f for f in stage.prompt_files if f not in drop], extra_prompt=extra,
                   variant="-".join(part for part in (stage.variant, tag) if part))
