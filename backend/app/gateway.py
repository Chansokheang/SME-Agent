"""The event gateway: messages from outside Stackee (Telegram first) into the Chief's inbox, and what the
Chief and the teams say back out to the owner's phone.

In: Stackee asks Telegram for new messages (long polling: only outgoing connections, so it works on the
owner's own computer, with nothing hosted). Each message becomes an InboxEvent row, saved before
anything else happens. Only the owner's own chat counts: they pair it once with a short code from
Settings (or the t.me link that carries it). Anyone else who writes to the bot is logged and ignored,
with no reply. A message from the owner's chat goes to the Chief like one typed in its chat; the
Chief routes it on (it sends work to a team's lead by itself).

Out: the Chief's answer to a message that came from the phone goes back to the same chat, cards as
plain lines (a card that needs the owner's OK says to open Stackee: nothing risky is approved from a
phone). Alerts, as the owner picked them: what can't wait, the daily brief, each team's outcome, and
optionally every task. Quiet hours and a limit an hour hold alerts back; held ones come together in one
message later.

The bot's token is the Telegram connector's (Settings > Connectors), kept encrypted; it is never
logged or shown, and errors never carry it.
"""

from __future__ import annotations

import asyncio
import html
import json
import re
import secrets
import threading
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, time, timedelta, timezone

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from sqlmodel import Session, select

from . import connectors, errors
from .db import ChiefMessage, ChiefSettings, Connector, InboxEvent, engine, utcnow

router = APIRouter()

API = "https://api.telegram.org"
SOURCE = "telegram"
WAIT = 25  # seconds Telegram holds a poll open when nothing is new
IDLE = 30  # seconds between looks when Telegram isn't connected or paired
TROUBLE_WAIT = 60  # after a failed poll
CODE_FOR = timedelta(minutes=60)
MOST_TRIES = 5  # wrong codes before the code is cancelled (a new one takes a click)
LIMIT = 4000  # characters in one Telegram message (theirs is 4096)
KEEP_EVENTS = 500
DEFAULTS = {"on": True, "urgent": True, "daily": True, "finished": True, "every_task": False,
            "quiet_from": "22:00", "quiet_to": "08:00", "per_hour": 4}

_lock = threading.Lock()  # one writer at a time for the phone settings (poller, outbox, API)


class Trouble(Exception):
    pass


# ---------- settings ----------

def _load(session: Session) -> tuple[ChiefSettings, dict]:
    row = session.get(ChiefSettings, 1)
    if not row:
        row = ChiefSettings(id=1)
        session.add(row)
        session.commit()
        session.refresh(row)
    try:
        data = json.loads(row.phone or "{}")
    except ValueError:
        data = {}
    data = data if isinstance(data, dict) else {}
    for key, value in DEFAULTS.items():
        data.setdefault(key, value)
    data["sent"] = data["sent"] if isinstance(data.get("sent"), list) else []
    data["held"] = data["held"] if isinstance(data.get("held"), list) else []
    return row, data


def _store(session: Session, row: ChiefSettings, data: dict) -> None:
    row.phone = json.dumps(data)
    session.add(row)
    session.commit()


def state() -> dict:
    with Session(engine) as session:
        return _load(session)[1]


def change(fn) -> dict:
    """Read, change and save the phone settings under the lock. `fn(data)` changes data in place."""
    with _lock, Session(engine) as session:
        row, data = _load(session)
        fn(data)
        _store(session, row, data)
        return data


# ---------- Telegram ----------

def _connector(session: Session) -> Connector | None:
    for c in session.exec(select(Connector)).all():
        if c.command == "stackee-telegram" or c.brand == "telegram":
            return c
    return None


def token() -> str:
    with Session(engine) as session:
        c = _connector(session)
        return connectors.values_of(c).get("TELEGRAM_BOT_TOKEN", "").strip() if c else ""


def call(method: str, params: dict | None = None, wait: int = 0) -> object:
    """One Bot API call. Errors never carry the token (it's part of the address)."""
    key = token()
    if not key:
        raise Trouble("Telegram isn't connected: add your bot's token under Connectors.")
    data = urllib.parse.urlencode(params or {}).encode()
    request = urllib.request.Request(f"{API}/bot{key}/{method}", data=data, method="POST")
    try:
        with urllib.request.urlopen(request, timeout=wait + 15) as response:
            body = json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        try:
            body = json.loads(e.read().decode("utf-8"))
        except ValueError:
            raise Trouble(f"Telegram answered {e.code}.") from None
    except (urllib.error.URLError, TimeoutError, OSError):
        raise Trouble("Couldn't reach Telegram. Check this computer's internet connection.") from None
    if not body.get("ok"):
        if body.get("error_code") == 401:
            raise Trouble("The bot's token isn't valid: copy it again from BotFather.")
        if body.get("error_code") == 409:
            raise Trouble("Something else is reading this bot's messages (a webhook, or another program).")
        raise Trouble("Telegram refused it: " + str(body.get("description") or "unknown problem"))
    return body.get("result")


BOLD = re.compile(r"\*\*(.+?)\*\*", re.S)
CODE = re.compile(r"`([^`\n]+)`")
HEADING = re.compile(r"^#{1,6}\s+(.+)$", re.M)


def to_html(text: str) -> str:
    """The Chief's Markdown as Telegram's HTML: bold, code and headings; everything else as plain text."""
    out = html.escape(text, quote=False)
    out = HEADING.sub(r"<b>\1</b>", out)
    out = BOLD.sub(r"<b>\1</b>", out)
    return CODE.sub(r"<code>\1</code>", out)


def plain(text: str) -> str:
    return CODE.sub(r"\1", BOLD.sub(r"\1", HEADING.sub(r"\1", text)))


def send(text: str, chat: str | None = None, options: list[str] | None = None) -> bool:
    """To the owner's paired chat (or `chat`). `options`: short replies shown as buttons under the message;
    tapping one sends it like a typed message. False when there's nowhere to send it."""
    target = chat or state().get("chat")
    text = (text or "").strip()
    if not target or not text:
        return False
    parts = [text[start:start + LIMIT] for start in range(0, len(text), LIMIT)]
    for n, part in enumerate(parts):
        params = {"chat_id": target, "disable_web_page_preview": "true"}
        if options and n == len(parts) - 1:
            params["reply_markup"] = json.dumps({"keyboard": [[{"text": o[:60]}] for o in options[:4]],
                                                 "one_time_keyboard": True, "resize_keyboard": True})
        try:
            call("sendMessage", {**params, "text": to_html(part), "parse_mode": "HTML"})
        except Trouble:  # Telegram couldn't read the HTML: the same words without it
            call("sendMessage", {**params, "text": plain(part)})
    return True


# ---------- in: messages to the inbox ----------

def _name(message: dict) -> str:
    who = message.get("from") or message.get("chat") or {}
    return " ".join(x for x in (who.get("first_name"), who.get("last_name")) if x) or who.get("username") or ""


def _record(session: Session, sender: str, name: str, text: str, status: str) -> InboxEvent:
    event = InboxEvent(source=SOURCE, sender=sender, sender_name=name[:80], text=text[:8000], status=status)
    session.add(event)
    session.commit()
    session.refresh(event)
    extra = session.exec(select(InboxEvent.id).order_by(InboxEvent.id.desc()).offset(KEEP_EVENTS)).all()
    for old in extra:
        session.delete(session.get(InboxEvent, old))
    if extra:
        session.commit()
    return event


def _code_of(text: str) -> str:
    words = text.split()
    if len(words) == 2 and words[0].startswith("/start"):
        return words[1]
    return words[0] if len(words) == 1 else ""


def take(update: dict) -> tuple[str, InboxEvent | None]:
    """One update from Telegram. Returns what to do: ("chief", event) for the owner's message,
    ("paired", event), ("reply:<text>", event) for a plain answer to the owner, or ("", event|None)."""
    message = update.get("message") or update.get("edited_message")
    if not isinstance(message, dict):
        return "", None
    chat = str((message.get("chat") or {}).get("id") or "")
    if not chat:
        return "", None
    text = (message.get("text") or message.get("caption") or "").strip()
    name = _name(message)
    data = state()
    with Session(engine) as session:
        if data.get("chat") != chat:
            code, expires = data.get("code"), data.get("code_until")
            fresh = expires and datetime.fromisoformat(expires) > utcnow()
            if code and fresh and secrets.compare_digest(_code_of(text), code):
                change(lambda d: d.update(chat=chat, chat_name=name, code=None, code_until=None))
                return "paired", _record(session, chat, name, text, "paired")
            if code and fresh and _code_of(text).isdigit():
                # A wrong code: after MOST_TRIES the code is cancelled, so it can't be guessed.
                tries = int(data.get("tries") or 0) + 1
                change(lambda d: d.update(tries=tries) if tries < MOST_TRIES
                       else d.update(tries=0, code=None, code_until=None))
                return ("reply:That code isn't right." if tries < MOST_TRIES else
                        "reply:Too many wrong codes, so that code was cancelled. Make a new one in Stackee.",
                        _record(session, chat, name, "(wrong code)", "ignored"))
            if not data.get("chat") and code and fresh and text.startswith("/start"):
                # Pairing is under way and nobody is paired yet: say what to send (never once paired).
                return ("reply:Send the 6-digit code shown in Stackee (Settings, What needs your OK, Your phone).",
                        _record(session, chat, name, "(start)", "ignored"))
            # Not the owner's chat: kept for the record, never answered or passed on.
            return "", _record(session, chat, name, text or "(not text)", "ignored")
        if not text:
            return ("reply:Only text reaches the Chief from here for now. Open Stackee to send files.",
                    _record(session, chat, name, "(not text)", "ignored"))
        if text.startswith("/start"):
            return "reply:This chat is already paired with your Stackee. Write to the Chief here.", None
        return "chief", _record(session, chat, name, text, "new")


def _pass_on(event: InboxEvent) -> None:
    """The owner's message from the phone, to the Chief (like one typed in its chat)."""
    from . import chief, project_keys

    if project_keys.looks_secret(event.text):
        status = "ignored"
        send("That message looks like it holds a secret key, so it wasn't passed on or kept. Add keys in Stackee's Settings.")
    else:
        chief.start(event.text, via=SOURCE)
        status = "routed"
    with Session(engine) as session:
        row = session.get(InboxEvent, event.id)
        if row:
            row.status = status
            if status == "ignored":
                row.text = "(held back: looked like a secret)"
            session.add(row)
            session.commit()


async def poll_once() -> None:
    data = state()
    if not data.get("on") or not token():
        await asyncio.sleep(IDLE)
        return
    params = {"timeout": WAIT, "allowed_updates": json.dumps(["message", "edited_message"])}
    if data.get("offset"):
        params["offset"] = data["offset"]
    updates = await asyncio.to_thread(call, "getUpdates", params, WAIT)
    for update in updates if isinstance(updates, list) else []:
        # Saved first: an update is taken once, even if what follows fails.
        change(lambda d, n=update.get("update_id", 0): d.update(offset=n + 1))
        try:
            what, event = await asyncio.to_thread(take, update)
            if what == "chief" and event:
                _pass_on(event)
            elif what == "paired":
                await asyncio.to_thread(send, "Paired. Messages you write here go to your Stackee Chief, and "
                                              "its answers come back here.")
            elif what.startswith("reply:"):
                await asyncio.to_thread(send, what.removeprefix("reply:"))
        except Exception:
            errors.log.exception("Gateway: a Telegram message couldn't be handled")
    await asyncio.to_thread(flush)


async def watch_forever() -> None:
    """Started with the app: Telegram's new messages, as they come."""
    while True:
        try:
            await poll_once()
        except Trouble as e:
            change(lambda d: d.update(problem=str(e)))
            await asyncio.sleep(TROUBLE_WAIT)
        except Exception:
            errors.log.exception("Gateway: polling failed")
            await asyncio.sleep(TROUBLE_WAIT)
        else:
            if state().get("problem"):
                change(lambda d: d.pop("problem", None))


# ---------- out: answers and alerts ----------

def _card_lines(card: dict) -> list[str]:
    kind = card.get("type")
    if kind == "brief":
        title = {"now": "Needs you now", "daily": "Daily brief"}.get(card.get("mode"), "Update")
        lines = [title + ":"] + [f"- {i.get('project_name') or ''}: {i.get('text') or i.get('title') or ''}".rstrip(": ")
                                 for i in card.get("items") or []]
        if card.get("more"):
            lines.append(f"- and {card['more']} more in Stackee")
        return lines
    if kind == "team_update":
        return [f"{card.get('project_name')}:"] + [f"- {_item_line(i)}" for i in card.get("items") or []]
    if kind == "tell_lead":
        return [f"(Passed to the {card.get('project_name')} lead.)"] if card.get("status") == "done" else []
    label = card.get("label") or card.get("title") or ""
    if card.get("status") == "waiting" and not card.get("auto") and label:
        return [f"Waiting for your OK in Stackee: {label}"]
    return [label] if label else []


def _item_line(item: dict) -> str:
    who = item.get("bot_name") or "Lead"
    words = (item.get("title") or item.get("text") or item.get("brief") or "").strip()
    what = {"done": "finished", "failed": "stopped", "answer": "answered", "live": "is online"}.get(item.get("kind"), "")
    return " ".join(x for x in (who, what) if x) + (f": {words[:400]}" if words else "")


def render(message: ChiefMessage) -> tuple[str, list[str]]:
    """The Chief's message for the phone: its words with its cards as lines, and the replies it offered
    (its "options" card) to show as buttons."""
    from . import chief

    lines = [message.content.strip()] if (message.content or "").strip() else []
    options: list[str] = []
    for card in chief._cards_of(message):
        if card.get("type") == "options":
            options += [str(o) for o in card.get("items") or [] if str(o).strip()]
            continue
        lines += _card_lines(card)
    return "\n".join(lines).strip(), options


def answer_back(after_id: int) -> None:
    """The Chief answered a message that came from the phone: its words (and cards, as lines) back there."""
    with Session(engine) as session:
        rows = session.exec(select(ChiefMessage).where(ChiefMessage.id > after_id, ChiefMessage.role == "chief")
                            .order_by(ChiefMessage.id)).all()
    for row in rows:
        try:
            text, options = render(row)
            send(text, options=options)
        except Trouble:
            errors.log.warning("Gateway: the Chief's answer couldn't be sent back to Telegram")


def _clock(text: str) -> time:
    hour, minute = (int(x) for x in str(text).split(":"))
    return time(hour, minute)


def _local(now: datetime) -> datetime:
    from . import owner_inbox

    with Session(engine) as session:
        tz = owner_inbox._load(owner_inbox._row(session)).get("tz") or ""
    return owner_inbox._aware(now).astimezone(owner_inbox._zone(tz))


def quiet(data: dict, now: datetime) -> bool:
    try:
        start, end = _clock(data["quiet_from"]), _clock(data["quiet_to"])
    except (KeyError, ValueError):
        return False
    at = _local(now).time()
    return start <= at < end if start < end else (at >= start or at < end) if start != end else False


def _room(data: dict, now: datetime) -> bool:
    recent = [s for s in data["sent"] if now - datetime.fromisoformat(s) < timedelta(hours=1)]
    data["sent"] = recent
    return len(recent) < int(data.get("per_hour") or DEFAULTS["per_hour"])


def alert(text: str, now: datetime | None = None) -> None:
    """An alert for the phone: sent now, or held for quiet hours and the limit an hour."""
    now = now or utcnow()
    data = state()
    if not data.get("on") or not data.get("chat") or not text.strip():
        return
    if quiet(data, now) or not _room(dict(data), now):
        change(lambda d: d["held"].append(text.strip()[:1500]))
        return
    try:
        send(text)
    except Trouble:
        change(lambda d: d["held"].append(text.strip()[:1500]))
        return
    change(lambda d: d.update(sent=[s for s in d["sent"] if now - datetime.fromisoformat(s) < timedelta(hours=1)]
                              + [now.isoformat()]))


def flush(now: datetime | None = None) -> None:
    """Held alerts, together in one message, once quiet hours are over and there's room."""
    now = now or utcnow()
    data = state()
    if not data["held"] or not data.get("chat") or quiet(data, now) or not _room(dict(data), now):
        return
    held = data["held"]
    text = "While you were away:\n\n" + "\n\n".join(held[-12:])
    if len(held) > 12:
        text += f"\n\n...and {len(held) - 12} more in Stackee."
    try:
        send(text)
    except Trouble:
        return
    change(lambda d: d.update(held=[], sent=d["sent"] + [now.isoformat()]))


def card_alert(card: dict) -> None:
    """A card the Chief's chat got without anyone writing (owner_inbox): to the phone if the owner wants it.
    Never fails: the Chief's chat comes first."""
    try:
        _card_alert(card)
    except Exception:
        errors.log.exception("Gateway: an alert couldn't be sent")


def _card_alert(card: dict) -> None:
    data = state()
    kind = card.get("type")
    if kind == "brief" and not data.get("urgent" if card.get("mode") == "now" else "daily"):
        return
    if kind == "team_update":
        wanted = {"answer", "live", "failed"} | ({"done"} if data.get("every_task") else set())
        items = [i for i in card.get("items") or [] if i.get("kind") in wanted]
        if not data.get("finished") and not data.get("every_task"):
            return
        if not items:
            return
        card = {**card, "items": items}
    elif kind != "brief":
        return
    alert("\n".join(_card_lines(card)))


# ---------- API ----------

class PhoneBody(BaseModel):
    on: bool | None = None
    urgent: bool | None = None
    daily: bool | None = None
    finished: bool | None = None
    every_task: bool | None = None
    quiet_from: str | None = None
    quiet_to: str | None = None
    per_hour: int | None = None


def _out(data: dict) -> dict:
    with Session(engine) as session:
        connected = _connector(session) is not None and bool(token())
        events = session.exec(select(InboxEvent).order_by(InboxEvent.id.desc()).limit(8)).all()
    code_live = data.get("code") and data.get("code_until") and datetime.fromisoformat(data["code_until"]) > utcnow()
    return {
        "connected": connected, "paired": bool(data.get("chat")), "chat_name": data.get("chat_name") or "",
        "bot": data.get("bot") or "", "code": data.get("code") if code_live else None,
        "problem": data.get("problem") or "", "held": len(data["held"]),
        **{k: data[k] for k in DEFAULTS},
        "events": [{"id": e.id, "status": e.status, "text": e.text[:160] if e.status != "ignored" else "",
                    "from": e.sender_name if e.status != "ignored" else "", "at": e.created_at.isoformat()}
                   for e in events],
    }


@router.get("/api/phone")
def get_phone() -> dict:
    return _out(state())


@router.put("/api/phone")
def set_phone(body: PhoneBody) -> dict:
    changes = body.model_dump(exclude_none=True)
    for key in ("quiet_from", "quiet_to"):
        if key in changes:
            try:
                _clock(changes[key])
            except ValueError:
                raise HTTPException(400, "Times look like 22:00.") from None
    if "per_hour" in changes:
        changes["per_hour"] = max(1, min(int(changes["per_hour"]), 60))
    return _out(change(lambda d: d.update(changes)))


@router.post("/api/phone/pair")
def pair() -> dict:
    """A new code to pair the owner's Telegram chat (and the bot's username, for its t.me link)."""
    try:
        me = call("getMe") or {}
    except Trouble as e:
        raise HTTPException(400, str(e)) from None
    code = f"{secrets.randbelow(10**6):06d}"
    until = (utcnow() + CODE_FOR).isoformat()
    return _out(change(lambda d: d.update(code=code, code_until=until, tries=0, bot=(me or {}).get("username") or "")))


@router.post("/api/phone/unpair")
def unpair() -> dict:
    return _out(change(lambda d: d.update(chat=None, chat_name="", code=None, code_until=None, held=[])))


@router.post("/api/phone/test")
def test() -> dict:
    try:
        ok = send("A test message from your Stackee. Write here to talk to your Chief.")
    except Trouble as e:
        raise HTTPException(400, str(e)) from None
    if not ok:
        raise HTTPException(400, "Pair your Telegram chat first.")
    return _out(state())
