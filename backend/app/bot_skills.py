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
    off = sorted((set(bot.get("skills_off") or []) & set(built_in)) | copies)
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
