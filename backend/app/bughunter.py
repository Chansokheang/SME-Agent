"""Bug-hunter skill packs: the Claude-BugHunter Agent Skills, carried by a bug-hunter team's bots.

Unlike the owner's own skills (bot_skills.py), which are pasted into a bot's prompt whole, these are
too many and too big for that (58 hunt-* classes plus recon, validation and reporting; several over
20 KB). So Stackee writes the packs a team uses into the project workspace's `.claude/skills/` as
real SKILL.md files, and gives each bot only a short index of the skills it carries (name, one-line
description, path). The bot opens a skill in full with the Read tool when its task calls for it, the
way the toolkit itself loads skills by topic. Nothing offensive runs here: the skills are read.

The frame every bug-hunter team works under, stated in the skills and repeated to each bot: testing is
authorized and scope-bounded; the deliverable is a reproducible finding written so the owner can fix
it, not a weaponized exploit; remediation is the point.
"""

import json
import re
import shutil
from functools import lru_cache
from pathlib import Path

from . import workspace
from .config import settings

SRC = settings.pipeline_dir / "agents" / "bughunter" / "skills"
SKILLS_DIR = ".claude/skills"  # inside the workspace, where a bot's Claude Code and its Read tool find them
MANIFEST = ".claude/skills/.bughunter.json"  # the dirs this module manages, so stale ones are removed

# A pack is a named set of skills; a bot carries one or more. "hunt-web" is every per-class hunt skill.
_HUNT_WEB = sorted(d.name for d in SRC.iterdir() if d.is_dir() and d.name.startswith("hunt-")) if SRC.exists() else []
PACKS: dict[str, list[str]] = {
    "think": ["bb-methodology", "bug-bounty"],
    "recon": ["osint-methodology", "offensive-osint", "recon-scope-triage", "web2-recon", "regression-hunting"],
    "hunt-web": _HUNT_WEB + ["security-arsenal"],
    "validate": ["triage-validation", "exploit-completion", "evidence-hygiene", "regression-hunting"],
    "report": ["report-writing", "bugcrowd-reporting", "evidence-hygiene"],
}

# Which packs each bug-hunter bot carries, keyed by its fixed bot id (main._BH_*). Kept here, not in the
# team view, so editing the team on the canvas can never strip it: a bot carries its packs by identity.
BOT_PACKS: dict[str, list[str]] = {
    "bh-scope": ["think"],
    "bh-recon": ["recon"],
    "bh-hunter": ["hunt-web"],
    "bh-validate": ["validate"],
    "bh-report": ["report"],
}

FRAME = (
    "You are part of a Stackee bug-hunter team doing authorized, scope-bounded security testing for the owner. "
    "Stay strictly inside the scope the owner confirmed. Your deliverable is a reproducible finding written so "
    "the owner can fix it, demonstrating impact and no further, never a weaponized exploit or live attack on a "
    "third party. If a target or action falls outside the agreed scope, stop and tell the owner instead of widening it."
)


def _front(text: str) -> tuple[str, str]:
    """A SKILL.md's name and description from its YAML frontmatter."""
    name = desc = ""
    m = re.match(r"^---\s*\n(.*?)\n---\s*\n", text, re.DOTALL)
    block = m.group(1) if m else ""
    for key in ("name", "description"):
        found = re.search(rf"^{key}:\s*(.+?)\s*$", block, re.MULTILINE)
        if found:
            value = found.group(1).strip().strip('"\'')
            if key == "name":
                name = value
            else:
                desc = value
    return name, desc


@lru_cache(maxsize=256)
def _meta(skill: str) -> tuple[str, str] | None:
    """(name, description) for a skill directory, read from its SKILL.md once."""
    path = SRC / skill / "SKILL.md"
    if not path.is_file():
        return None
    name, desc = _front(path.read_text(encoding="utf-8", errors="replace"))
    return (name or skill, desc)


def _packs_of(project) -> dict[str, list[str]]:
    """Each bug-hunter bot on the team and the packs it carries (by bot id, BOT_PACKS)."""
    if project is None:
        return {}
    try:
        bots = json.loads(project.team_config or "{}").get("bots") or []
    except ValueError:
        return {}
    return {b["key"]: BOT_PACKS[b["key"]] for b in bots
            if isinstance(b, dict) and b.get("key") in BOT_PACKS}


def _skills_of(pack_ids: list[str]) -> list[str]:
    """The skill directories a set of packs resolves to, in a stable order, no duplicates."""
    seen: dict[str, None] = {}
    for pid in pack_ids:
        for skill in PACKS.get(pid, []):
            if (SRC / skill).is_dir():
                seen.setdefault(skill, None)
    return list(seen)


def index_for(project, key: str) -> str:
    """The prompt part for a bot that carries packs: the engagement frame and an index of its skills
    (name, path, one-line description) to Read on demand. Empty when the bot carries none."""
    skills = _skills_of(_packs_of(project).get(key, []))
    if not skills:
        return ""
    lines = []
    for skill in skills:
        meta = _meta(skill)
        if not meta:
            continue
        name, desc = meta
        lines.append(f"- **{name}** (`{SKILLS_DIR}/{skill}/SKILL.md`): {desc}")
    return (
        f"# Your bug-hunting skills\n\n{FRAME}\n\n"
        "You carry the skills below as files in this project. Each line is a skill, where it lives, and when it "
        "applies. Before you work a vulnerability class, a platform or a step that one of them covers, open its "
        "SKILL.md with the Read tool and follow it: they hold the detection patterns, payloads, bypass tables, "
        "validation gates and reporting shapes. Load only the ones the task needs; don't read them all up front.\n\n"
        + "\n".join(lines)
    )


def apply(stage, project):
    """Add the bot's skills index to its run, when it carries packs (like bot_skills.apply does for
    the owner's own skills). The files themselves are put in place by sync()."""
    from dataclasses import replace

    if project is None:
        return stage
    index = index_for(project, stage.key)
    if not index:
        return stage
    extra = "\n\n".join(part for part in (stage.extra_prompt, index) if part)
    tag = str(abs(hash(index)) % (10**10))
    return replace(stage, extra_prompt=extra, variant="-".join(p for p in (stage.variant, tag) if p))


def sync(project_id: str) -> None:
    """Write every skill any bot on the team carries into the workspace's .claude/skills/, and remove
    any this module wrote before that are no longer used. A no-op when no bot carries a pack."""
    from . import lead
    from .db import Project, engine
    from sqlmodel import Session

    with Session(engine) as session:
        project = session.get(Project, project_id)
    want = sorted(set().union(*[set(_skills_of(ids)) for ids in _packs_of(project).values()])) if project else []
    root = workspace.workspace_path(project_id)
    managed_file = root / MANIFEST
    try:
        had = set(json.loads(managed_file.read_text(encoding="utf-8"))) if managed_file.is_file() else set()
    except (ValueError, OSError):
        had = set()
    if not want and not had:
        return
    skills_root = root / SKILLS_DIR
    for stale in had - set(want):
        shutil.rmtree(skills_root / stale, ignore_errors=True)
    for skill in want:
        src = SRC / skill
        dest = skills_root / skill
        if src.is_dir():
            shutil.rmtree(dest, ignore_errors=True)
            shutil.copytree(src, dest)
    if want:
        skills_root.mkdir(parents=True, exist_ok=True)
        managed_file.write_text(json.dumps(sorted(want)), encoding="utf-8")
    elif managed_file.is_file():
        managed_file.unlink()
