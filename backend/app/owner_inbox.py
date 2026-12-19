"""What reaches the owner, and when: the urgent at once in the Chief's chat, the rest in a daily brief.

- At once ("Needs you now"): a bot that handed its browser to the owner (it waits only ASK_WAIT), and a
  question or review that holds a team up, once it has waited PING_AFTER and the owner isn't on that
  project right now (they wrote there in the last ACTIVE). Each item is told once.
- The daily brief, at the owner's time: what's waiting on them, what finished and what broke since the last
  brief. A day with nothing to say has no brief.
- Each team's progress, as it happens (feed): every task a bot finished or stopped on, with the bot's own
  summary, the lead's answers to the owner and a website going live, on a card per project ("team_update"),
  so an owner who stays in the Chief's chat sees every team's results there.

The messages are cards (type "brief") the Chief's chat draws, so their labels follow the owner's language;
the questions themselves are in the bots' words. Nothing here runs a model.
"""

import asyncio
import json
import re
import time
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from sqlmodel import Session, select

from . import errors
from .db import ChiefMessage, ChiefSettings, Deployment, ErpRequest, LeadTask, Message, Project, engine, utcnow

router = APIRouter()

TICK = 30  # seconds between looks
PING_AFTER = timedelta(minutes=3)  # a question or review this old, with the owner elsewhere, is told at once
BROWSER_AFTER = timedelta(seconds=20)  # a bot waiting for the owner in its browser: told almost at once
ACTIVE = timedelta(minutes=10)  # the owner wrote in a project this recently: they're there, no ping
LATE = timedelta(hours=12)  # a brief this late (Stackee was off at its time) waits for the next day
DEFAULT_AT = "09:00"
TIME = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")
MOST_ITEMS = 12  # rows in one card
KEEP = 300  # items remembered as seen or told
LEAD_ASKS = {  # what the lead waits on when it isn't a bot's question (lead.save_state "question")
    "web_on": "The lead asks whether to turn on web search",
    "stop_first": "The lead asks whether to stop the current work first",
    "start_queued": "The lead asks whether to start the work in line",
}


# ---------- its settings ----------

def _row(session: Session) -> ChiefSettings:
    row = session.get(ChiefSettings, 1)
    if not row:
        row = ChiefSettings(id=1)
        session.add(row)
        session.commit()
        session.refresh(row)
    return row


def _load(row: ChiefSettings) -> dict:
    try:
        data = json.loads(row.brief or "{}")
    except ValueError:
        data = {}
    data = data if isinstance(data, dict) else {}
    data.setdefault("on", True)
    data.setdefault("now", True)
    if not TIME.match(str(data.get("at") or "")):
        data["at"] = DEFAULT_AT
    data["seen"] = data["seen"] if isinstance(data.get("seen"), dict) else {}
    data["pinged"] = data["pinged"] if isinstance(data.get("pinged"), list) else []
    data.setdefault("feed", True)
    data["fed"] = data["fed"] if isinstance(data.get("fed"), list) else []
    return data


def _store(session: Session, row: ChiefSettings, data: dict) -> None:
    seen = sorted(data["seen"].items(), key=lambda kv: kv[1])[-KEEP:]
    data["seen"] = dict(seen)
    data["pinged"] = data["pinged"][-KEEP:]
    data["fed"] = data["fed"][-KEEP:]
    row.brief = json.dumps(data)
    session.add(row)
    session.commit()


def _zone(name: str):
    if name:
        try:
            return ZoneInfo(name)
        except (ZoneInfoNotFoundError, ValueError):
            pass
    return datetime.now().astimezone().tzinfo  # this computer's own time zone


def _aware(moment: datetime | None) -> datetime | None:
    if moment is None:
        return None
    return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)


def _iso(moment: datetime) -> str:
    return _aware(moment).astimezone(timezone.utc).isoformat()


def _seconds(value) -> float | None:
    """A moment as seconds since 1970, from either form bot_browser writes (a number or an ISO time)."""
    if isinstance(value, (int, float)):
        return float(value)
    moment = _parse(value) if isinstance(value, str) else None
    return moment.timestamp() if moment else None


def _parse(text: str | None) -> datetime | None:
    try:
        return _aware(datetime.fromisoformat(text)) if text else None
    except ValueError:
        return None


# ---------- what there is to tell ----------

def _names(project: Project) -> dict[str, str]:
    from . import lead

    return {b["key"]: b.get("name") or b["key"] for b in lead.config(project)["bots"]}


def _owner_here(session: Session, project_id: str, now: datetime) -> bool:
    """The owner wrote in this team's chats lately, so they see what it needs there. Not when they've been
    on their phone since: what reached the team then was the Chief passing their words on."""
    from .db import InboxEvent

    last = session.exec(select(Message.created_at).where(Message.project_id == project_id, Message.role == "user")
                        .order_by(Message.id.desc())).first()
    if not last or now - _aware(last) >= ACTIVE:
        return False
    phone = session.exec(select(InboxEvent.created_at).where(InboxEvent.status == "routed")
                         .order_by(InboxEvent.id.desc())).first()
    return not (phone and _aware(phone) >= _aware(last) - timedelta(minutes=1))


def _browser_asks(projects: dict[str, Project]) -> list[dict]:
    """Bots whose browser waits for the owner (bot_browser's ask.json), still within their wait."""
    from . import bot_browser, custom_bots, lead

    out = []
    if not bot_browser.ROOT.is_dir():
        return out
    for path in bot_browser.ROOT.glob("*/*/ask.json"):
        project_id, key = path.parent.parent.name, path.parent.name
        project = projects.get(project_id)
        if not project:
            continue  # the Chief's own browser asks in its own chat
        try:
            ask = json.loads(path.read_text(encoding="utf-8"))
            if not isinstance(ask, dict):
                continue
            asked = _seconds(ask.get("asked_at")) or path.stat().st_mtime
        except (OSError, ValueError):
            continue
        if time.time() - asked > bot_browser.ASK_WAIT:
            continue  # the bot gave up waiting
        if not custom_bots._running(project_id, key):
            continue  # its run ended (a restart closes the bots' browsers): nobody takes the browser back
        bot = lead.browser_bot(key)  # a Build team developer's browser belongs to the Build team
        out.append({"id": f"browser:{project_id}:{key}:{ask.get('id', '')}", "kind": "browser",
                    "project": project_id, "project_name": project.name, "bot": bot,
                    "bot_name": _names(project).get(bot, bot), "ask": ask.get("kind") or "take_over",
                    "text": str(ask.get("message") or "")[:300],
                    "since": _iso(datetime.fromtimestamp(asked, timezone.utc))})
    return out


def waiting(session: Session) -> list[dict]:
    """Everything waiting on the owner, in every project: bots' questions and work to review, the lead's own
    questions, and browsers handed over. Each item has an id that stays the same while it waits."""
    from . import lead

    projects = {p.id: p for p in session.exec(select(Project)).all()}
    items: list[dict] = []
    for project in projects.values():
        names = _names(project)
        asks = lead.asks(project.id)
        for a in asks:
            base = {"project": project.id, "project_name": project.name, "bot": a["bot"],
                    "bot_name": names.get(a["bot"], a["bot"])}
            if a["review"]:
                items.append({**base, "id": f"task:{a['task']}:review", "kind": "review", "text": a["title"]})
            else:
                questions = [q["text"] for q in a["questions"]]
                items.append({**base, "id": f"task:{a['task']}:ask", "kind": "question",
                              "text": questions[0] if questions else a["title"], "more": max(len(questions) - 1, 0),
                              "options": a["questions"][0]["options"][:4] if a["questions"] else []})
        st = lead.state(project)
        if st["status"] == "waiting_owner" and not asks and st["question"]:
            q = str(st["question"])
            text = LEAD_ASKS.get(q) or ("" if q == "ask" else q)
            if text:
                items.append({"id": f"lead:{project.id}:{q[:60]}", "kind": "lead", "project": project.id,
                              "project_name": project.name, "bot": None, "bot_name": "", "text": text[:300]})
    items += _browser_asks({k: v for k, v in projects.items() if not v.solo_bot})
    items += _server_asks(projects)
    items += _erp_asks(projects)
    items += _send_asks(session)
    return items


def _send_asks(session: Session) -> list[dict]:
    """Messages a bot wants to send, waiting for the owner's OK (send_gate.py)."""
    from . import send_gate

    return [{"id": f"send:{a['id']}", "kind": "send", "project": a["project_id"], "project_name": a["project"] or a["bot_name"],
             "bot": a["bot"], "bot_name": a["bot_name"] if a["project"] else "", "text": a["headline"][:300],
             "why": a["why"], "send_id": a["id"], "since": a["asked_at"]} for a in send_gate.asking(session)]


def _erp_asks(projects: dict[str, Project]) -> list[dict]:
    """Drafts in a project's ERP that a bot asked the owner to make final (erp.py)."""
    from . import erp

    out = []
    with Session(engine) as session:
        asks = erp.asking(session)
    for ask in asks:
        project = projects.get(ask["project_id"])
        name = (_names(project).get(ask["bot"]) if project else "") or "ERP bot"
        out.append({"id": f"erp:{ask['id']}", "kind": "erp", "project": ask["project_id"],
                    "project_name": project.name if project else "", "bot": ask["bot"], "bot_name": name,
                    "text": ask["summary"][:300], "why": ask["why"], "request_id": ask["id"], "link": ask["link"],
                    "since": ask["asked_at"]})
    return out


def _server_asks(projects: dict[str, Project]) -> list[dict]:
    """Commands a Server bot waits to run on the owner's server (server_bot.py)."""
    from . import server_bot

    out = []
    for ask in server_bot.asking():
        project = projects.get(ask["project_id"])
        name = (_names(project).get(ask["bot"]) if project else "") or (project.name if project else "Server bot")
        out.append({"id": f"server:{ask['id']}", "kind": "server", "project": ask["project_id"],
                    "project_name": project.name if project else "", "bot": ask["bot"], "bot_name": name,
                    "text": ask["command"][:300], "why": ask["why"], "risk": ask["risk"], "command_id": ask["id"],
                    "server": ask["server"], "since": _iso(ask["asked_at"])})
    return out


def finished(session: Session, since: datetime) -> list[dict]:
    """Per project, the work its bots finished since then (and websites that went live)."""
    rows = session.exec(select(LeadTask).where(LeadTask.status == "done", LeadTask.finished_at != None,  # noqa: E711
                                               LeadTask.finished_at > since).order_by(LeadTask.id)).all()
    by: dict[str, list[LeadTask]] = {}
    for r in rows:
        by.setdefault(r.project_id, []).append(r)
    out = []
    for project_id, done in by.items():
        project = session.get(Project, project_id)
        if not project:
            continue
        out.append({"id": f"done:{project_id}", "kind": "done", "project": project_id, "project_name": project.name,
                    "count": len(done), "text": "; ".join(r.title for r in done[-3:])[:300]})
    for d in session.exec(select(Deployment).where(Deployment.live_at != None, Deployment.live_at > since)).all():  # noqa: E711
        project = session.get(Project, d.project_id)
        if project:
            out.append({"id": f"live:{d.project_id}", "kind": "live", "project": d.project_id,
                        "project_name": project.name, "text": d.url or ""})
    return out


def broken(session: Session, since: datetime) -> list[dict]:
    """What stopped since then: bots' tasks that failed (and weren't done again later), and going online."""
    out = []
    rows = session.exec(select(LeadTask).where(LeadTask.status == "failed", LeadTask.finished_at != None,  # noqa: E711
                                               LeadTask.finished_at > since).order_by(LeadTask.id)).all()
    for r in rows:
        again = session.exec(select(LeadTask.id).where(LeadTask.project_id == r.project_id, LeadTask.bot == r.bot,
                                                       LeadTask.id > r.id, LeadTask.status == "done")).first()
        project = session.get(Project, r.project_id)
        if again or not project:
            continue
        out.append({"id": f"failed:{r.id}", "kind": "failed", "project": r.project_id, "project_name": project.name,
                    "bot": r.bot, "bot_name": _names(project).get(r.bot, r.bot), "text": r.title,
                    "note": (r.note or "")[:240]})
    for d in session.exec(select(Deployment).where(Deployment.status == "failed", Deployment.finished_at != None,  # noqa: E711
                                                   Deployment.finished_at > since)).all():
        project = session.get(Project, d.project_id)
        if project:
            out.append({"id": f"deploy:{d.project_id}", "kind": "failed", "project": d.project_id,
                        "project_name": project.name, "bot": None, "bot_name": "",
                        "text": "Going online", "note": (d.error or "")[:240]})
    return out


def _card(mode: str, items: list[dict], extra: int = 0) -> dict:
    return {"type": "brief", "mode": mode, "items": items[:MOST_ITEMS], "more": max(len(items) - MOST_ITEMS, 0) + extra}


# ---------- each team's progress, as it happens ----------

FEED_MOST = 8  # items in one team's update card before a new card starts
FEED_JOIN = timedelta(minutes=30)  # a team's newest update card this recent, with nothing after it, takes new items
FULL_MOST = 6000  # characters of a report or answer the card keeps for "Show all"


def _kind(m: Message) -> tuple[str | None, dict]:
    try:
        step = (json.loads(m.steps or "[]") or [{}])[0]
    except (ValueError, TypeError):
        return None, {}
    return (step.get("kind"), step) if isinstance(step, dict) else (None, {})


def _report(session: Session, task: LeadTask) -> tuple[str, str]:
    """The bot's own words when it finished the task: (in brief, in full)."""
    from . import lead

    q = select(Message).where(Message.project_id == task.project_id, Message.stage_key == lead.LEAD,
                              Message.role == "assistant", Message.steps.contains(f'"{task.bot}"'))
    if task.started_at:
        q = q.where(Message.created_at >= task.started_at)
    if task.finished_at:
        q = q.where(Message.created_at <= _aware(task.finished_at) + timedelta(minutes=1))
    for m in session.exec(q.order_by(Message.id.desc()).limit(20)).all():
        kind, step = _kind(m)
        if kind == "from_bot" and step.get("bot") == task.bot:
            return step.get("brief") or lead.gist(m.content), m.content[:FULL_MOST]
    return lead.gist(task.note or "") if task.note else "", (task.note or "")[:FULL_MOST]


def _followed(session: Session) -> dict[str, list[tuple[datetime, datetime | None]]]:
    """Per project, when each request the Chief passed to its lead runs (a sent tell_lead card with its
    thread): the card follows that work live, so the feed doesn't post its tasks again."""
    from . import chief, lead

    out: dict[str, list[tuple[datetime, datetime | None]]] = {}
    rows = session.exec(select(ChiefMessage).where(ChiefMessage.cards.contains('"thread"'))).all()
    for row in rows:
        for card in chief._cards_of(row):
            if chief.follows(card):
                window = lead.thread_window(session, str(card.get("project") or ""), card["thread"])
                if window:
                    out.setdefault(str(card["project"]), []).append(window)
    return out


def _within(windows: list[tuple[datetime, datetime | None]], moment: datetime) -> bool:
    at = _aware(moment)
    return any(_aware(start) <= at and (end is None or at < _aware(end)) for start, end in windows)


def progress(session: Session, since: datetime, told: set[str]) -> dict[str, list[dict]]:
    """Per project (team projects only), what happened since then: each task a bot finished or stopped on,
    with the bot's own summary, the lead's answers to the owner, and a website going live. `told`: ids
    already in the Chief's chat. Tasks of a request the Chief passed on are left out (its card shows them);
    the lead's answer to it still comes, as the request's outcome, once it's done."""
    from . import lead

    projects = {p.id: p for p in session.exec(select(Project).where(Project.solo_bot == None)).all()}  # noqa: E711
    out: dict[str, list[dict]] = {}

    def add(project: Project, item: dict) -> None:
        if item["id"] not in told:
            out.setdefault(project.id, []).append(item)

    followed = _followed(session)
    tasks = session.exec(select(LeadTask).where(LeadTask.status.in_(("done", "failed")),
                                                LeadTask.finished_at != None,  # noqa: E711
                                                LeadTask.finished_at > since).order_by(LeadTask.finished_at)).all()
    for task in tasks:
        project = projects.get(task.project_id)
        if not project or _within(followed.get(task.project_id, []), task.created_at):
            continue  # a request the Chief passed on: its card in the chat shows each task as it goes
        brief, full = _report(session, task)
        add(project, {"id": f"task:{task.id}:{task.status}", "kind": "done" if task.status == "done" else "failed",
                      "bot": task.bot, "bot_name": _names(project).get(task.bot, task.bot), "title": task.title[:200],
                      "text": brief[:400], "full": full if full.strip() != brief.strip() else "",
                      "at": _iso(task.finished_at)})
    answers = session.exec(select(Message).where(Message.stage_key == lead.LEAD, Message.role == "assistant",
                                                 Message.created_at > since).order_by(Message.created_at)).all()
    for m in answers:
        project = projects.get(m.project_id)
        kind, _ = _kind(m)
        if project and kind == "done":
            add(project, {"id": f"answer:{m.id}:{len(m.content)}", "kind": "answer", "bot": None, "bot_name": "",
                          "title": "", "text": lead.gist(m.content, 400), "full": m.content[:FULL_MOST],
                          "at": _iso(m.created_at)})
    for d in session.exec(select(Deployment).where(Deployment.live_at != None, Deployment.live_at > since)).all():  # noqa: E711
        project = projects.get(d.project_id)
        if project:
            add(project, {"id": f"live:{d.id}", "kind": "live", "bot": None, "bot_name": "", "title": "",
                          "text": d.url or "", "full": "", "at": _iso(d.live_at)})
    # Entries a bot made in the team's ERP and asked the owner about: the card shows each with its state now.
    for r in session.exec(select(ErpRequest).where(ErpRequest.asked_at > since)).all():
        project = projects.get(r.project_id)
        if project:
            add(project, {"id": f"erp:{r.id}", "kind": "erp", "bot": r.bot, "bot_name": _names(project).get(r.bot, r.bot),
                          "title": f"{r.doctype} {r.docname}", "text": r.summary[:400], "full": "",
                          "at": _iso(r.asked_at), "request_id": r.id})
    for items in out.values():
        items.sort(key=lambda i: i["at"])
    return out


def _post_progress(session: Session, project: Project, items: list[dict], now: datetime) -> None:
    """A team's update card in the Chief's chat: new items join its newest card while that card is the
    chat's last message, recent and not full; otherwise a new card."""
    from . import chief

    last = session.exec(select(ChiefMessage).order_by(ChiefMessage.id.desc())).first()
    cards = chief._cards_of(last) if last else []
    card = cards[0] if len(cards) == 1 else {}
    if card.get("type") == "team_update" and card.get("project") == project.id \
            and now - _aware(last.created_at) < FEED_JOIN and len(card.get("items") or []) < FEED_MOST:
        room = FEED_MOST - len(card["items"])
        card["items"] = card["items"] + items[:room]
        last.cards = json.dumps([card])
        session.add(last)
        session.commit()
        items = items[room:]
    while items:
        chief.say("", [{"type": "team_update", "project": project.id, "project_name": project.name,
                        "items": items[:FEED_MOST]}], role=chief.UPDATE)
        items = items[FEED_MOST:]


def feed(session: Session, data: dict, now: datetime) -> None:
    """Tell the Chief's chat what each team did since the last look."""
    since = _parse(data.get("feed_at"))
    data["feed_at"] = _iso(now)
    if since is None:
        return  # the first look: from now on, not the whole history
    told = set(data["fed"])
    for project_id, items in progress(session, since - timedelta(seconds=TICK), told).items():
        project = session.get(Project, project_id)
        if project:
            _post_progress(session, project, items, now)
            data["fed"] += [i["id"] for i in items]
            from . import gateway

            gateway.card_alert({"type": "team_update", "project": project.id, "project_name": project.name, "items": items})


# ---------- telling ----------

def _say(card: dict) -> None:
    from . import chief, gateway

    chief.say("", [card], role=chief.UPDATE)
    gateway.card_alert(card)  # the owner's phone too, as they picked


def _due_brief(data: dict, now: datetime) -> bool:
    local = now.astimezone(_zone(data.get("tz") or ""))
    hour, minute = (int(x) for x in data["at"].split(":"))
    planned = local.replace(hour=hour, minute=minute, second=0, microsecond=0)
    return data["on"] and data.get("last_day") != local.date().isoformat() and planned <= local < planned + LATE


def brief(session: Session, since: datetime) -> dict | None:
    """The daily brief's card: waiting first, then what broke, then what finished. None: nothing to say."""
    items = waiting(session) + broken(session, since) + finished(session, since)
    return _card("daily", items) if items else None


def tick(now: datetime | None = None) -> None:
    now = _aware(now or utcnow())
    with Session(engine) as session:
        row = _row(session)
        data = _load(row)
        items = waiting(session)
        # Remember when each item first showed up, and forget what no longer waits.
        current = {i["id"] for i in items}
        for i in items:
            data["seen"].setdefault(i["id"], i.get("since") or _iso(now))
        data["seen"] = {k: v for k, v in data["seen"].items() if k in current}
        if data["now"]:
            due = []
            for i in items:
                if i["id"] in data["pinged"]:
                    continue
                age = now - (_parse(data["seen"][i["id"]]) or now)
                if i["kind"] in ("server", "send"):
                    continue  # the phone got it with its buttons, and the Chief's chat shows it over the message box
                if i["kind"] == "browser":
                    if age >= BROWSER_AFTER:
                        due.append(i)
                elif age >= PING_AFTER and not _owner_here(session, i["project"], now):
                    due.append(i)
            if due:
                _say(_card("now", due))
                data["pinged"] += [i["id"] for i in due]
        if _due_brief(data, now):
            since = _parse(data.get("last_at")) or now - timedelta(days=1)
            card = brief(session, since)
            if card:
                _say(card)
                # What the brief listed counts as told: it isn't pinged again later.
                data["pinged"] += [i["id"] for i in card["items"] if i["id"] in current]
            data["last_day"] = now.astimezone(_zone(data.get("tz") or "")).date().isoformat()
            data["last_at"] = _iso(now)
        if data["feed"]:
            feed(session, data, now)
        else:
            data.pop("feed_at", None)  # turned on again later: from then on, not what happened while off
        _store(session, row, data)


async def watch_forever() -> None:
    """Started with the app: every TICK seconds, tell the owner what can't wait, and the brief when it's time."""
    while True:
        try:
            await asyncio.to_thread(tick)
        except Exception:
            errors.log.exception("Owner inbox: the check failed")
        await asyncio.sleep(TICK)


# ---------- API ----------

class BriefBody(BaseModel):
    on: bool | None = None
    now: bool | None = None
    at: str | None = None
    tz: str | None = None
    feed: bool | None = None


def _out(data: dict) -> dict:
    return {"on": data["on"], "now": data["now"], "at": data["at"], "tz": data.get("tz") or "", "feed": data["feed"]}


@router.get("/api/brief")
def get_brief() -> dict:
    with Session(engine) as session:
        return _out(_load(_row(session)))


@router.put("/api/brief")
def set_brief(body: BriefBody) -> dict:
    if body.at is not None and not TIME.match(body.at):
        raise HTTPException(400, "The time must look like 09:00.")
    if body.tz:
        try:
            ZoneInfo(body.tz)
        except (ZoneInfoNotFoundError, ValueError):
            raise HTTPException(400, "Unknown time zone.")
    with Session(engine) as session:
        row = _row(session)
        data = _load(row)
        for name in ("on", "now", "at", "tz", "feed"):
            value = getattr(body, name)
            if value is not None:
                data[name] = value
        _store(session, row, data)
        return _out(data)


@router.get("/api/brief/waiting")
def still_waiting() -> dict:
    """The ids of what waits on the owner right now: the Chief's chat folds the cards' items that don't."""
    with Session(engine) as session:
        return {"ids": [i["id"] for i in waiting(session)]}


@router.post("/api/brief/now")
def brief_now() -> dict:
    """The brief, right away (the owner asked for it): what's waiting, and the last day's news."""
    with Session(engine) as session:
        row = _row(session)
        data = _load(row)
        since = _parse(data.get("last_at")) or utcnow() - timedelta(days=1)
        card = brief(session, since) or _card("daily", [])
    _say(card)
    return {"sent": True}
