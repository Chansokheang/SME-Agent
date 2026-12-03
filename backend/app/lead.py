"""The Gagesite lead: the one the owner talks to.

The owner tells the lead what they want. The lead hands the work to the bots the owner wired on the
team canvas, reads what each bot sends back, answers a bot's questions itself when what the owner
already said (or the plan) covers them, and asks the owner only when it can't: for information only
the owner has, or an approval the owner kept for themself. Everything goes in the lead's chat: the
owner's messages, the lead's, and what passed between the lead and each bot.

How the lead works is the owner's choice (team_config.mode):
- "sequence": the owner's messages go to the bot whose turn it is, and finished work moves along
  the wiring by itself (the next bot gets a handoff).
- "lead": the lead decides: it answers the owner itself, or passes a clear brief to the bot that
  should do it. After a bot finishes, the lead decides whether to move on.
- "both": the lead routes the owner's messages, and finished work moves along the wiring.

Bots still run as the project's stages: a bot can only work while its stage is open (the earlier
ones approved). The lead never reopens approved work by itself.
"""

import asyncio
import json
import os
import re
import shutil
import subprocess
import tempfile

from sqlmodel import Session, select

from . import claude_accounts, errors, workspace
from .db import Message, Project, Run, StageState, engine, utcnow

LEAD = "00-lead"  # the lead chat's stage key in the Message table
MODES = ("sequence", "lead", "both")
MAX_STEPS = 8  # bot runs per owner message, so the lead can't loop on its own
MAX_AUTO_ANSWERS = 3  # bot questions the lead answers in a row before it asks the owner
_locks: dict[str, asyncio.Lock] = {}
_tasks: dict[str, asyncio.Task] = {}


# ---------- what the owner wired, and what the lead is doing ----------

def config(project: Project) -> dict:
    try:
        data = json.loads(project.team_config or "{}")
    except ValueError:
        data = {}
    mode = data.get("mode") if data.get("mode") in MODES else "both"
    bots = [b for b in data.get("bots") or [] if isinstance(b, dict) and isinstance(b.get("key"), str)]
    return {"mode": mode, "bots": bots}


def state(project: Project) -> dict:
    try:
        data = json.loads(project.lead_state or "{}")
    except ValueError:
        data = {}
    return {"status": data.get("status") or "idle", "bot": data.get("bot"), "question": data.get("question"),
            "detail": data.get("detail")}


def save_state(project_id: str, **values) -> None:
    with Session(engine) as session:
        project = session.get(Project, project_id)
        if not project:
            return
        current = state(project)
        current.update(values)
        project.lead_state = json.dumps(current)
        session.add(project)
        session.commit()


def say(project_id: str, text: str, kind: str = "note", bot: str | None = None, role: str = "assistant",
        attachments: str | None = None) -> None:
    """A line in the lead's chat. kind: note (to the owner), ask (the lead needs the owner),
    to_bot (the lead to a bot), from_bot (a bot to the lead), approve (an approval needed)."""
    with Session(engine) as session:
        session.add(Message(project_id=project_id, stage_key=LEAD, role=role, content=text, attachments=attachments,
                            steps=json.dumps([{"t": "lead", "kind": kind, "bot": bot}])))
        session.commit()


def info(project_id: str) -> dict:
    with Session(engine) as session:
        project = session.get(Project, project_id)
        if not project:
            return {}
        return {"config": config(project), "state": state(project),
                "busy": project_id in _tasks and not _tasks[project_id].done()}


# ---------- the stages behind the bots ----------

def _stages(project_id: str) -> dict[str, str]:
    with Session(engine) as session:
        rows = session.exec(select(StageState).where(StageState.project_id == project_id)).all()
        return {r.stage_key: r.status for r in rows}


def _ready(project_id: str, key: str) -> bool:
    """Whether a bot's work can be approved now."""
    from . import main

    try:
        artifact = main.ARTIFACTS[key][0](project_id)
        return bool(artifact.get("approvable", artifact["ready"]))
    except Exception:
        return False


def _team(project_id: str, project: Project) -> list[dict]:
    """The wired bots in order, each with its stage's status. Bots without a stage of their own
    (added by the owner) can't run yet and are left out."""
    stages = _stages(project_id)
    team = []
    for bot in sorted(config(project)["bots"], key=lambda b: (b.get("wave") or 99)):
        if bot["key"] in stages and bot.get("connected"):
            team.append({**bot, "status": stages[bot["key"]]})
    return team


def _current(team: list[dict]) -> dict | None:
    """The bot whose turn it is: the first wired bot whose stage is open."""
    return next((b for b in team if b["status"] == "active"), None)


# ---------- talking to a bot ----------

async def _run_bot(project_id: str, bot: dict, text: str, files: list[str] | None = None) -> tuple[str, bool]:
    """Send `text` (and the owner's files) to a bot and wait for its answer. Returns (its reply, whether it failed)."""
    from fastapi import HTTPException

    from . import build_team, main

    notes = (bot.get("notes") or "").strip()
    if notes and not _told_notes(project_id, bot["key"]):
        text += f"\n\n<owner-instructions-for-you>\n{notes}\n</owner-instructions-for-you>"
    with Session(engine) as session:
        try:
            result = await main.send_message(project_id, bot["key"],
                                             main.SendMessage(content=text, attachments=files or []), session)
        except HTTPException as exc:
            return str(exc.detail), True
    if result.get("queued"):  # the build team takes it in its own loop
        while build_team.is_running(project_id):
            await asyncio.sleep(5)
        with Session(engine) as session:
            last = session.exec(select(Message).where(Message.project_id == project_id,
                                                      Message.stage_key == bot["key"],
                                                      Message.role != "user")
                                .order_by(Message.id.desc())).first()
        return (last.content if last else "The build team finished this round."), bool(last and last.role == "error")
    run_id = result.get("run_id")
    while True:
        await asyncio.sleep(2)
        with Session(engine) as session:
            run = session.get(Run, run_id)
            if not run or run.status != "running":
                break
    with Session(engine) as session:
        replies = session.exec(select(Message).where(Message.run_id == run_id).order_by(Message.id)).all()
    failed = any(m.role == "error" for m in replies) or (run is not None and run.status == "failed")
    text = "\n\n".join(m.content for m in replies if m.role in ("assistant", "error")).strip()
    return text or ("The run failed." if failed else "(no reply)"), failed


def _told_notes(project_id: str, key: str) -> bool:
    """The owner's extra instructions go along with a bot's first message from the lead (its
    conversation keeps them after that)."""
    with Session(engine) as session:
        return session.exec(select(Message).where(Message.project_id == project_id, Message.stage_key == key,
                                                  Message.role == "user")).first() is not None


# ---------- the lead's own thinking ----------

PROMPT = """You are the Gagesite lead for the website project "{project}". The owner (a small-business
owner, not technical) talks only to you. You manage a team of AI bots that build their website, each
doing one part. You hand them work, answer their questions when you can, and go to the owner only
when you must. Be brief and plain: the owner wants results, not chatter.

How you work on this project: {mode_text}

The team, in the order the owner wired it:
{team}

Allowed bots to send work to right now: {allowed}

What the owner has told you so far (most recent last):
{owner}

What the plan already says (may be empty):
{plan}

The recent conversation in your chat:
{recent}

What just happened:
{event}

Decide your one next action. Answer with JSON only, one object:
{{"action": "send_to_bot", "bot": "<key>", "message": "<what the bot should do or know, complete and specific>"}}
{{"action": "ask_owner", "message": "<one short question for the owner, saying which bot needs it and why>"}}
{{"action": "tell_owner", "message": "<a short update or answer for the owner>"}}
{{"action": "approve", "bot": "<key>", "message": "<one line on what was finished>"}}

Rules:
- A bot asked a question: answer it yourself (send_to_bot) only when the owner's own words or the plan
  clearly give the answer. Never invent business facts (names, prices, addresses, opening hours,
  contact details, brand colours). If unsure, ask_owner.
- Only send work to a bot listed as allowed. Write to a bot as its manager: what to do, with the
  owner's wishes passed on faithfully.
- "approve" only for a bot whose work is ready AND whose approval is "auto". Ready work whose
  approval is "ask": tell_owner that it's ready for their review.
- Don't repeat what the owner already knows. One question at a time."""

MODE_TEXT = {
    "sequence": "follow the wiring. The owner's messages go to the bot whose turn it is; you don't "
                "reroute them. When a bot's work is approved, the next bot in the wiring starts.",
    "lead": "you decide. For each owner message, answer it yourself or brief the right bot. When a bot "
            "finishes, decide whether its work is good enough to move on or needs another round.",
    "both": "you route the owner's messages to the right bot (or answer them yourself), and finished "
            "work moves along the wiring: when a bot's work is approved, the next bot starts.",
}


def _recent(project_id: str, limit: int = 14) -> str:
    with Session(engine) as session:
        rows = session.exec(select(Message).where(Message.project_id == project_id, Message.stage_key == LEAD)
                            .order_by(Message.id.desc()).limit(limit)).all()
    lines = []
    for m in reversed(rows):
        kind = (json.loads(m.steps)[0].get("kind") if m.steps else None) or ""
        who = "Owner" if m.role == "user" else {"to_bot": "You to a bot", "from_bot": "A bot to you"}.get(kind, "You")
        lines.append(f"{who}: {m.content[:600]}")
    return "\n".join(lines) or "(nothing yet)"


def _owner_words(project_id: str) -> str:
    with Session(engine) as session:
        rows = session.exec(select(Message).where(Message.project_id == project_id, Message.role == "user")
                            .order_by(Message.id.desc()).limit(30)).all()
    return "\n".join(f"- {m.content[:500]}" for m in reversed(rows)) or "(nothing yet)"


def _plan(project_id: str) -> str:
    text = workspace.read_text(project_id, "docs/01-scope.json") or ""
    return text[:4000]


def _think(project_id: str, project: Project, team: list[dict], allowed: list[str], event: str) -> dict:
    from .runner import NESTED_SESSION_VARS, claude_binary

    mode = config(project)["mode"]
    team_text = "\n".join(
        f"- {b['key']}: {b.get('name')} ({b.get('does', '')}). Status: "
        + {"approved": "done", "active": "its turn" + (" — work ready to approve" if _ready(project_id, b['key']) else ""),
           "locked": "waiting for earlier bots"}.get(b["status"], b["status"])
        + f". Approval: {b.get('approval') or 'ask'}."
        for b in team) or "(no bots wired yet)"
    prompt = PROMPT.format(project=project.name, mode_text=MODE_TEXT[mode], team=team_text,
                           allowed=", ".join(allowed) or "none", owner=_owner_words(project_id),
                           plan=_plan(project_id) or "(no plan yet)", recent=_recent(project_id), event=event)
    env = {k: v for k, v in os.environ.items() if k not in NESTED_SESSION_VARS}
    account = claude_accounts.bot_accounts(project).get("lead")
    claude_accounts.run_env(env, claude_accounts.for_run(account))
    folder = tempfile.mkdtemp(prefix="gagesite-lead-")
    try:
        out = subprocess.run(
            [claude_binary(), "-p", "--max-turns", "1", "--model", "sonnet", "--output-format", "text",
             "--setting-sources", "project", "--strict-mcp-config", "--disallowedTools",
             "Bash,Edit,Write,Read,Glob,Grep,WebFetch,WebSearch,Task,NotebookEdit,TodoWrite,PowerShell"],
            input=prompt, cwd=folder, env=env, capture_output=True, text=True, encoding="utf-8",
            errors="replace", timeout=180,
        )
    finally:
        shutil.rmtree(folder, ignore_errors=True)
    found = re.search(r"\{.*\}", out.stdout or "", re.S)
    if out.returncode != 0 or not found:
        raise RuntimeError("The lead couldn't decide: " + claude_accounts.scrub((out.stderr or out.stdout or "")[-200:]))
    action = json.loads(found.group(0))
    if action.get("action") not in ("send_to_bot", "ask_owner", "tell_owner", "approve"):
        raise RuntimeError("The lead gave an unknown action")
    return action


# ---------- the loop ----------

def start(project_id: str, owner_text: str, files: list[str] | None = None, files_json: str | None = None) -> None:
    """The owner wrote to the lead: save it and let the lead act on it (in the background)."""
    say(project_id, owner_text, kind="note", role="user", attachments=files_json)
    task = asyncio.get_running_loop().create_task(_turn(project_id, owner_text, files or []))
    _tasks[project_id] = task


async def _turn(project_id: str, owner_text: str, files: list[str]) -> None:
    lock = _locks.setdefault(project_id, asyncio.Lock())
    async with lock:
        try:
            await _work(project_id, owner_text, files)
        except Exception as exc:
            errors.log.exception("The lead failed on project %s", project_id)
            say(project_id, f"I ran into a problem and stopped: {str(exc)[:200]}. Send me a message to carry on.")
            save_state(project_id, status="idle", bot=None, question=None, detail=None)


async def _work(project_id: str, owner_text: str, files: list[str]) -> None:
    with Session(engine) as session:
        project = session.get(Project, project_id)
    mode = config(project)["mode"]
    current_state = state(project)
    team = _team(project_id, project)
    if not team:
        say(project_id, "Your team is empty, or no bot is connected to me yet. Wire the bots on the canvas "
                        "(drag from my dot to a bot), then tell me what you'd like.")
        return

    # The owner's message: to the bot waiting for an answer, to the bot whose turn it is, or the lead decides.
    waiting = current_state["status"] == "waiting_owner" and current_state.get("bot")
    if waiting and any(b["key"] == waiting and b["status"] == "active" for b in team):
        target, text = next(b for b in team if b["key"] == waiting), f"The owner answers: {owner_text}"
    elif mode == "sequence":
        target, text = _current(team), owner_text
        if not target:
            say(project_id, "Every wired bot is done. Reopen a bot's work from its chat if you want changes.")
            return
    else:
        target, text = None, ""
        action = await _decide(project_id, project, team, f"The owner wrote to you: {owner_text}")
        if action is None:
            return
        target, text = action
    await _drive(project_id, target, text, files)


async def _decide(project_id: str, project: Project, team: list[dict], event: str):
    """Ask the lead's brain what to do; act on everything but a handoff, which is returned as (bot, text)."""
    allowed = [b["key"] for b in team if b["status"] == "active"]
    save_state(project_id, status="thinking", bot=None, detail=None)
    action = await asyncio.to_thread(_think, project_id, project, team, allowed, event)
    kind, message = action["action"], str(action.get("message") or "").strip()
    bot = next((b for b in team if b["key"] == action.get("bot")), None)
    if kind == "send_to_bot" and bot and bot["key"] in allowed and message:
        return bot, message
    if kind == "approve" and bot and (bot.get("approval") == "auto") and _ready(project_id, bot["key"]):
        await _approve(project_id, bot, message)
        return None
    if kind == "ask_owner" and message:
        say(project_id, message, kind="ask", bot=bot["key"] if bot else None)
        save_state(project_id, status="waiting_owner", bot=bot["key"] if bot else None, question=message)
        return None
    say(project_id, message or "Noted.", kind="note")
    save_state(project_id, status="idle", bot=None, question=None)
    return None


async def _approve(project_id: str, bot: dict, message: str) -> None:
    from fastapi import HTTPException

    from . import main

    with Session(engine) as session:
        try:
            main.approve_stage(project_id, bot["key"], session)
        except HTTPException as exc:
            say(project_id, f"I couldn't approve {bot.get('name')}'s work: {exc.detail}", kind="note", bot=bot["key"])
            return
    say(project_id, f"Approved {bot.get('name')}'s work. {message}".strip(), kind="note", bot=bot["key"])


async def _drive(project_id: str, target: dict, text: str, files: list[str] | None = None) -> None:
    """Hand work to a bot, then keep going on what it answers, until the owner is needed or the
    team is done (at most MAX_STEPS bot runs). The owner's files go with the first handoff."""
    answers = 0
    for _ in range(MAX_STEPS):
        name = target.get("name") or target["key"]
        say(project_id, text, kind="to_bot", bot=target["key"])
        save_state(project_id, status="working", bot=target["key"], question=None, detail=f"{name} is working")
        reply, failed = await _run_bot(project_id, target, text, files)
        files = None
        say(project_id, reply[:6000], kind="from_bot", bot=target["key"])
        if failed:
            say(project_id, f"{name} stopped with a problem. I'll wait: tell me to try again, or open its chat.",
                kind="note", bot=target["key"])
            save_state(project_id, status="idle", bot=None, detail=None)
            return

        with Session(engine) as session:
            project = session.get(Project, project_id)
        mode = config(project)["mode"]
        team = _team(project_id, project)
        me = next((b for b in team if b["key"] == target["key"]), target)
        ready = _ready(project_id, target["key"])

        if ready and mode in ("sequence", "both"):
            # Finished work moves along the wiring: approved by the lead when the owner chose
            # "approve automatically", else the owner reviews it first.
            if me.get("approval") == "auto":
                await _approve(project_id, me, "")
                nxt = _current(_team(project_id, project))
                if not nxt:
                    say(project_id, "Every wired bot is done.", kind="note")
                    save_state(project_id, status="idle", bot=None, detail=None)
                    return
                target, text = nxt, (f"{name} finished its part and it's approved. Your turn: do your part of "
                                     "the project, building on the earlier work in the project's files.")
                answers = 0
                continue
            say(project_id, f"{name} finished its work. Review it and approve, and I'll hand the next part on.",
                kind="approve", bot=target["key"])
            save_state(project_id, status="waiting_owner", bot=target["key"], question="approve", detail=None)
            return

        event = (f"{name} ({target['key']}) answered you" + (" and its work is ready to approve" if ready else "")
                 + f":\n<bot-reply>\n{reply[:5000]}\n</bot-reply>")
        decided = await _decide(project_id, project, team, event)
        if decided is None:
            return
        nxt, nxt_text = decided
        answers = answers + 1 if nxt["key"] == target["key"] else 0
        if answers > MAX_AUTO_ANSWERS:
            say(project_id, f"{name} keeps asking for more. What should I tell it?", kind="ask", bot=target["key"])
            save_state(project_id, status="waiting_owner", bot=target["key"], question="more", detail=None)
            return
        target, text = nxt, nxt_text
    say(project_id, "I've handed work back and forth several times now, so I'm pausing here. "
                    "Tell me to carry on when you're ready.")
    save_state(project_id, status="idle", bot=None, detail=None)


def after_owner_approved(project_id: str, stage_key: str) -> None:
    """The owner approved a bot's work: in sequence or both mode, the lead hands the next part on."""
    with Session(engine) as session:
        project = session.get(Project, project_id)
        if not project or not project.team_config:
            return
    mode = config(project)["mode"]
    current_state = state(project)
    if current_state.get("bot") == stage_key:
        save_state(project_id, status="idle", bot=None, question=None, detail=None)
    if mode not in ("sequence", "both") or (project_id in _tasks and not _tasks[project_id].done()):
        return  # the lead decides itself, or it's already at work and moves on by itself
    team = _team(project_id, project)
    if not any(b["key"] == stage_key for b in team):
        return
    nxt = _current(team)
    if not nxt:
        return
    name = next((b.get("name") for b in team if b["key"] == stage_key), stage_key)
    say(project_id, f"You approved {name}'s work. I'm handing the next part to {nxt.get('name')}.", kind="note")

    async def go():
        lock = _locks.setdefault(project_id, asyncio.Lock())
        async with lock:
            try:
                await _drive(project_id, nxt, f"{name} finished its part and the owner approved it. Your turn: "
                                              "do your part of the project, building on the earlier work in the project's files.")
            except Exception as exc:
                errors.log.exception("The lead failed on project %s", project_id)
                say(project_id, f"I ran into a problem and stopped: {str(exc)[:200]}. Send me a message to carry on.")
                save_state(project_id, status="idle", bot=None, detail=None)

    _tasks[project_id] = asyncio.get_running_loop().create_task(go())


def now_iso() -> str:
    return utcnow().isoformat()
