"""Housekeeping for a project's conversations, from the team panel.

Compact: each bot's own conversation (its Claude session, resumed run after run) is summarised by
Claude Code's /compact, so the bot keeps a short summary and later runs send fewer tokens. Bots on
an OpenAI account (Codex) keep their own threads and are left as they are.

Delete history: the team chat's messages go and the lead forgets them (it reads its recent chat from
those messages). The team, its wiring and settings, the tasks, the bots' own chats and their work stay.
"""

import os
import subprocess

from sqlalchemy import delete
from sqlmodel import Session, select

from . import child_env, claude_accounts, openai_accounts, workspace
from .db import Message, StageState, engine

LEAD_KEY = "00-lead"  # the team chat's stage key in the Message table (lead.LEAD)
COMPACT_TIMEOUT = 300  # seconds per bot: /compact is one summarising call


def _compact_one(project_id: str, stage_key: str, session_id: str) -> bool:
    """Run /compact on one bot's conversation, on the account that bot runs on."""
    from .runner import NESTED_SESSION_VARS, claude_binary

    env = child_env.without_gagesite({k: v for k, v in os.environ.items() if k not in NESTED_SESSION_VARS})
    # The workspace's end-of-turn check has nothing to check here: told so, it lets the call end.
    env["GAGESITE_READ_ONLY"] = "1"
    claude_accounts.run_env(env, claude_accounts.for_run(claude_accounts.account_for(project_id, stage_key)))
    try:
        out = subprocess.run(
            [claude_binary(), "-p", "/compact", "--resume", session_id, "--output-format", "json",
             "--setting-sources", "project", "--strict-mcp-config"],
            cwd=workspace.workspace_path(project_id), env=env, capture_output=True, text=True,
            encoding="utf-8", errors="replace", timeout=COMPACT_TIMEOUT,
        )
    except (subprocess.TimeoutExpired, OSError):
        return False
    return out.returncode == 0


def compact(project_id: str) -> dict:
    """Compact every bot's conversation in the project. Returns how many were and weren't."""
    with Session(engine) as session:
        states = session.exec(select(StageState).where(StageState.project_id == project_id,
                                                       StageState.session_id != None)).all()  # noqa: E711
        todo = [(s.stage_key, s.session_id) for s in states if s.session_id]
    done = skipped = failed = 0
    for stage_key, session_id in todo:
        if openai_accounts.is_openai(claude_accounts.account_for(project_id, stage_key)):
            skipped += 1
            continue
        if _compact_one(project_id, stage_key, session_id):
            done += 1
        else:
            failed += 1
    return {"compacted": done, "skipped": skipped, "failed": failed}


def clear_team_chat(project_id: str) -> int:
    """Delete the team chat's messages. Returns how many went."""
    with Session(engine) as session:
        count = len(session.exec(select(Message.id).where(Message.project_id == project_id,
                                                          Message.stage_key == LEAD_KEY)).all())
        session.execute(delete(Message).where(Message.project_id == project_id, Message.stage_key == LEAD_KEY))
        session.commit()
    return count
