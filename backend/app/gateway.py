"""The event gateway: messages from outside Stackee (Telegram first) into the Chief's inbox, and what the
Chief and the teams say back out to the owner's phone.

In: Stackee asks Telegram for new messages (long polling: only outgoing connections, so it works on the
owner's own computer, with nothing hosted). Each message becomes an InboxEvent row, saved before
anything else happens. Only the owner's own chat counts: they pair it once with a short code from
Settings (or the t.me link that carries it). Anyone else who writes to the bot is logged, never answered
or passed to the Chief; it only starts the owner's routines set to watch for that (triggers.py). A message from the owner's chat goes to the Chief like one typed in its chat; the
Chief routes it on (it sends work to a team's lead by itself).

Out: the Chief's answer to a message that came from the phone goes back to the same chat, cards as
plain lines (a card that needs the owner's OK says to open Stackee: nothing risky is approved from a
phone). Alerts, as the owner picked them: what can't wait, the daily brief, each team's outcome, and
optionally every task. Quiet hours and a limit an hour hold alerts back; held ones come together in one
message later.

The bot's token is the Telegram connector's (Connections), kept encrypted; it is never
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
from typing import Literal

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

def _connector(session: Session, pairing: bool = False) -> Connector | None:
    """The owner's own Telegram bot: the one their chat was paired with. Another Telegram connector (a bot a
    team uses with customers) never takes over the owner's phone: when the paired one is removed, the phone
    waits to be paired again. Pairing (or a pairing from before this was kept) takes the first with a token."""
    found = [c for c in session.exec(select(Connector).order_by(Connector.id)).all()
             if c.command.strip() == "stackee-telegram" or c.brand == "telegram"]
    paired = state().get("connector")
    for c in found:
        if c.id == paired:
            return c
    if paired and not pairing:
        return None
    ready = [c for c in found if connectors.values_of(c).get("TELEGRAM_BOT_TOKEN", "").strip()]
    return (ready or found or [None])[0]


def hub() -> tuple[str, str] | None:
    """The hub's shared bot, when the owner chose it (Settings, Your phone) and this PC is paired with a hub
    (hub_link.py): its address and this Stackee's key. None: the owner's own bot."""
    if state().get("via") != "hub":
        return None
    from . import hub_link

    return hub_link.for_phone()


def token() -> str:
    """What the Bot API is called with: the owner's own bot's token, or this Stackee's key for the hub."""
    shared = hub()
    if shared:
        return shared[1]
    if state().get("via") == "hub":
        return ""
    with Session(engine) as session:
        c = _connector(session)
        return connectors.values_of(c).get("TELEGRAM_BOT_TOKEN", "").strip() if c else ""


def call(method: str, params: dict | None = None, wait: int = 0) -> object:
    """One Bot API call, to Telegram with the owner's own bot, or to the hub's shared bot (the same API).
    Errors never carry the token (it's part of the address) or the hub's key."""
    shared = hub()
    key = token()
    if not key:
        raise Trouble("Stackee's shared bot needs this PC connected to your account: Settings, Use from anywhere."
                      if state().get("via") == "hub" else
                      "Telegram isn't connected: add your bot's token under Connections.")
    data = urllib.parse.urlencode(params or {}).encode()
    if shared:
        request = urllib.request.Request(f"{shared[0]}/hub/telegram/bot/{method}", data=data, method="POST",
                                         headers={"Authorization": f"Bearer {shared[1]}"})
    else:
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
        raise Trouble("Couldn't reach " + ("your Stackee account" if shared else "Telegram") +
                      ". Check this computer's internet connection.") from None
    if not body.get("ok"):
        if shared and body.get("error_code") in (401, 403, 503):
            raise Trouble(str(body.get("description") or "Your Stackee account said no."))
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
                return ("reply:Send the code shown in Stackee (Settings, What needs your OK, Your phone).",
                        _record(session, chat, name, "(start)", "ignored"))
            # Not the owner's chat: kept for the record, never answered or passed on (a routine may watch for it).
            # A command or a code guess ("/start", "123456") is no one's message to a routine.
            plain_message = text and not text.startswith("/") and not _code_of(text).isdigit()
            return ("other" if plain_message else ""), _record(session, chat, name, text or "(not text)", "ignored")
        if not text:
            return ("reply:Only text reaches the Chief from here for now. Open Stackee to send files.",
                    _record(session, chat, name, "(not text)", "ignored"))
        if text.startswith("/start"):
            return "reply:This chat is already paired with your Stackee. Write to the Chief here.", None
        return "chief", _record(session, chat, name, text, "new")


def tapped(query: dict) -> None:
    """A button under one of Stackee's messages (Allow / Deny on a Server bot's command). Only the paired chat's
    taps count; anyone else's get nothing but the end of the spinner."""
    from . import send_gate, server_bot

    chat = str(((query.get("message") or {}).get("chat") or {}).get("id") or "")
    paired = state().get("chat")
    said = ""
    if paired and chat == paired and str((query.get("from") or {}).get("id") or "") == paired:
        data = str(query.get("data") or "")
        said = send_gate.tap(data) if data.startswith("snd:") else server_bot.tap(data, chat)
    with Session(engine) as session:
        _record(session, chat, _name(query), "(button) " + str(query.get("data") or "")[:40],
                "routed" if said else "ignored")
    try:
        call("answerCallbackQuery", {"callback_query_id": str(query.get("id") or ""), "text": said[:190]})
    except Trouble:
        pass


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
    params = {"timeout": WAIT, "allowed_updates": json.dumps(["message", "edited_message", "callback_query"])}
    if data.get("offset"):
        params["offset"] = data["offset"]
    updates = await asyncio.to_thread(call, "getUpdates", params, WAIT)
    for update in updates if isinstance(updates, list) else []:
        # Saved first: an update is taken once, even if what follows fails.
        change(lambda d, n=update.get("update_id", 0): d.update(offset=n + 1))
        if isinstance(update.get("callback_query"), dict):
            try:
                if str(update["callback_query"].get("data") or "").startswith("card:"):
                    await card_tap(update["callback_query"])
                elif str(update["callback_query"].get("data") or "").startswith("rev:"):
                    await asyncio.to_thread(review_tap, update["callback_query"])
                else:
                    await asyncio.to_thread(tapped, update["callback_query"])
            except Exception:
                errors.log.exception("Gateway: a button tap couldn't be handled")
            continue
        try:
            what, event = await asyncio.to_thread(take, update)
            if what == "chief" and event:
                if not await yes_to_card(event):
                    _pass_on(event)
            elif what == "other" and event:
                from . import triggers

                await asyncio.to_thread(triggers.telegram, event)
            elif what == "paired":
                await asyncio.to_thread(send, "Paired. Messages you write here go to your Stackee Chief, and "
                                              "its answers come back here.")
            elif what.startswith("reply:"):
                await asyncio.to_thread(send, what.removeprefix("reply:"))
        except Exception:
            errors.log.exception("Gateway: a Telegram message couldn't be handled")
    await asyncio.to_thread(flush)
    try:
        await asyncio.to_thread(review_buttons)
    except Trouble:
        errors.log.warning("Gateway: a review couldn't be sent to Telegram")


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
        title = {"now": "Needs you now", "daily": "Daily brief", "checkin": "Check-in"}.get(card.get("mode"), "Update")
        lines = [title + ":"] + ([str(card["text"])] if card.get("text") else [])
        lines += [f"- {i.get('project_name') or ''}: {_checkin_words(i) or i.get('text') or i.get('title') or ''}".rstrip(": ")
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
        if phone_ok(card):
            return []  # its own message follows, with Approve and Not now buttons (answer_back)
        return [f"Waiting for your OK in Stackee: {label} (this one can only be done there)"]
    return [label] if label else []


# Cards the owner may approve from the phone. Never: removing a team (it deletes its chats and files), and
# the ones the project's screen finishes (adding bots to a team, wiring a team the Chief designed).
PHONE_KINDS = ("create_project", "rename_project", "tell_lead", "ask_bot", "switch_account", "handover", "automation")


def phone_ok(card: dict) -> bool:
    if card.get("type") not in PHONE_KINDS or card.get("status") != "waiting" or card.get("auto"):
        return False
    if card.get("type") == "handover":
        return bool(card.get("team"))  # a ready-made team: the backend sets it up without the screen
    if card.get("type") == "ask_bot":
        return bool(card.get("project"))  # the bot already has its workspace
    if card.get("type") == "automation":
        return card.get("bot") == "new" or bool(card.get("project"))  # made here, or it has its workspace
    return True


def _ok_label(card: dict) -> str:
    label = card.get("label") or card.get("title") or "this"
    if card.get("type") == "handover" and card.get("team_name"):
        label += f' (the {card["team_name"]} team)'
    return label


def send_ok_buttons(message_id: int, index: int, card: dict) -> None:
    """One waiting card as its own message, with Approve and Not now under it (tapped by card_tap)."""
    target = state().get("chat")
    if not target:
        return
    data = f"card:{message_id}:{index}"
    call("sendMessage", {"chat_id": target, "parse_mode": "HTML",
                         "text": "Waiting for your OK: <b>" + to_html(_ok_label(card)) + "</b>",
                         "reply_markup": json.dumps({"inline_keyboard": [[
                             {"text": "Approve", "callback_data": data + ":y"},
                             {"text": "Not now", "callback_data": data + ":n"}]]})})


async def card_tap(query: dict) -> None:
    """Approve or Not now under a Chief card on the phone: the same as pressing the card's button in
    Stackee. Only the paired chat's taps count."""
    from . import chief

    chat = str(((query.get("message") or {}).get("chat") or {}).get("id") or "")
    paired = state().get("chat")
    data = str(query.get("data") or "")
    said = ""
    if paired and chat == paired and str((query.get("from") or {}).get("id") or "") == paired:
        said = await _act_on(data)
    with Session(engine) as session:
        _record(session, chat, _name(query), "(button) " + data[:40], "routed" if said else "ignored")
    try:
        call("answerCallbackQuery", {"callback_query_id": str(query.get("id") or ""), "text": said[:190]})
        if said:
            words = (query.get("message") or {}).get("text") or ""
            call("editMessageText", {"chat_id": chat, "message_id": (query.get("message") or {}).get("message_id"),
                                     "text": plain(words + "\n\n" + said)})
    except Trouble:
        pass


async def _act_on(data: str) -> str:
    from fastapi import HTTPException

    from . import chief

    try:
        _, message_id, index, answer = data.split(":")
        message_id, index = int(message_id), int(index)
    except ValueError:
        return ""
    with Session(engine) as session:
        row = session.get(ChiefMessage, message_id)
        cards = chief._cards_of(row) if row else []
    card = cards[index] if 0 <= index < len(cards) else None
    if not card:
        return "That card is gone."
    if card.get("status") != "waiting":
        return "Already handled in Stackee."
    if answer == "y" and not phone_ok(card):
        return "This one can only be done in Stackee."
    try:
        await chief.act(message_id, index, answer == "y", choice="ready" if card.get("type") == "handover" else None)
    except HTTPException as exc:
        return f"Couldn't do it: {exc.detail}"
    with Session(engine) as session:
        card = chief._cards_of(session.get(ChiefMessage, message_id))[index]
    if card.get("status") == "dismissed":
        return "Set aside."
    if card.get("status") == "failed":
        return "Couldn't do it: " + str(card.get("result") or "")
    if card.get("status") == "waiting" and card.get("problem"):
        return str(card["problem"])  # nothing was done yet: what to fix first
    return "Approved. " + str(card.get("result") or "")


def _checkin_words(item: dict) -> str:
    """A check-in's own kinds in words (the others show their text)."""
    kind, since = item.get("kind"), item.get("since") or ""
    if kind == "stalled":
        return f"work paused, waiting for you to say carry on: {item.get('text') or ''}" if item.get("paused") \
            else f"nothing has moved for {since}: {item.get('text') or ''}"
    if kind == "slow":
        return f"{item.get('bot_name') or 'A bot'} has been working for {since}"
    if kind == "down":
        return f"the website doesn't answer: {item.get('text') or ''}"
    if str(item.get("id") or "").startswith("remind:"):
        return f"still waiting on you after {since}: {item.get('text') or ''}"
    return ""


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


PASSES_ON = ("tell_lead", "ask_lead", "ask_bot")  # cards where the Chief only hands work on


def handoff_only(message: ChiefMessage) -> bool:
    """The Chief's answer only says it passed the work to a team or a bot: not worth a buzz on the phone.
    Its result, a question or something to approve comes on its own. Anything else (a question in the
    answer, replies to tap, a card that waits or failed) still goes."""
    from . import chief

    cards = chief._cards_of(message)
    if not cards or any(c.get("type") not in PASSES_ON for c in cards):
        return False
    if any(c.get("status") == "failed" or (c.get("status") == "waiting" and not c.get("auto")) for c in cards):
        return False
    return "?" not in (message.content or "")


def answer_back(after_id: int) -> None:
    """The Chief answered a message that came from the phone: its words (and cards, as lines) back there."""
    with Session(engine) as session:
        rows = session.exec(select(ChiefMessage).where(ChiefMessage.id > after_id, ChiefMessage.role == "chief")
                            .order_by(ChiefMessage.id)).all()
    for row in rows:
        if handoff_only(row):
            continue  # the owner hears when there's a result, a question or something to approve
        try:
            text, options = render(row)
            send(text, options=options)
        except Trouble:
            errors.log.warning("Gateway: the Chief's answer couldn't be sent back to Telegram")
    try:
        _waiting_with_buttons()
    except Trouble:
        errors.log.warning("Gateway: a card's buttons couldn't be sent to Telegram")


# A whole message that only says yes: it approves the one card waiting, like tapping Approve.
YES = {"ok", "okay", "ok go", "yes", "y", "yep", "yeah", "sure", "go", "go ahead", "do it", "approve", "approved",
       "start", "yes please", "please do", "네", "예", "응", "좋아요", "좋아", "네 좋아요", "진행", "진행해",
       "진행해 주세요", "진행해주세요", "시작", "승인"}


def is_yes(text: str) -> bool:
    return re.sub(r"[^\w\s가-힣]", "", (text or "").lower()).strip() in YES


def waiting_cards() -> list[tuple[int, int, dict]]:
    """The cards still waiting that the phone can approve, newest first, one per card (copies made again
    count once)."""
    from . import chief

    with Session(engine) as session:
        rows = session.exec(select(ChiefMessage).where(ChiefMessage.role == "chief")
                            .order_by(ChiefMessage.id.desc()).limit(30)).all()
    seen, out = set(), []
    for row in rows:
        for index, card in enumerate(chief._cards_of(row)):
            same = (card.get("type"), card.get("label"))
            if phone_ok(card) and same not in seen:
                seen.add(same)
                out.append((row.id, index, card))
    return out


async def yes_to_card(event: InboxEvent) -> bool:
    """The owner typed "ok" (or "yes", "네"...) with exactly one card waiting: approve it, as the Approve
    button would, and say so in both chats. False when it isn't that (the Chief reads the message)."""
    from . import chief

    waiting = waiting_cards()
    if not is_yes(event.text) or len(waiting) != 1:
        return False
    message_id, index, card = waiting[0]
    chief.say(event.text, role="user", via=SOURCE)
    said = await _act_on(f"card:{message_id}:{index}:y")
    chief.say(f"{said} ({_ok_label(card)})")
    send(f"{said} ({_ok_label(card)})")
    with Session(engine) as session:
        row = session.get(InboxEvent, event.id)
        if row:
            row.status = "routed"
            session.add(row)
            session.commit()
    return True


# ---------- work to review, approved from the phone ----------

def review_buttons(now: datetime | None = None) -> None:
    """A bot's work waiting for the owner's review, once the owner was told it's needed (owner_inbox's "Needs
    you now": it waited a few minutes with the owner elsewhere): to the phone with the bot's summary and
    Approve / Not now, once each. Held while the owner sleeps."""
    from . import owner_inbox

    now = now or utcnow()
    data = state()
    if not data.get("on") or not data.get("chat") or not data.get("urgent", True) or _sleeping(data, now):
        return
    with Session(engine) as session:
        told = set(owner_inbox._load(owner_inbox._row(session)).get("pinged") or [])
        items = [i for i in owner_inbox.waiting(session) if i.get("kind") == "review" and i["id"] in told]
    shown = set(data.get("reviews") or [])
    new = [i for i in items if i["id"] not in shown]
    for item in new:
        task = int(item["id"].split(":")[1])
        call("sendMessage", {"chat_id": data["chat"], "parse_mode": "HTML", "disable_web_page_preview": "true",
                             "text": to_html(_review_text(item, task)),
                             "reply_markup": json.dumps({"inline_keyboard": [[
                                 {"text": "Approve", "callback_data": f"rev:{item['project']}:{task}:y"},
                                 {"text": "Not now", "callback_data": f"rev:{item['project']}:{task}:n"}]]})})
        shown.add(item["id"])
    if new:
        change(lambda d: d.update(reviews=sorted(shown)[-100:]))


def _review_text(item: dict, task_id: int) -> str:
    """What the owner reads before approving: who, what, the bot's own summary, and what approving does."""
    from .db import LeadTask, Message

    with Session(engine) as session:
        task = session.get(LeadTask, task_id)
        said = session.exec(select(Message.content).where(Message.project_id == item["project"],
                                                          Message.stage_key == item["bot"],
                                                          Message.role == "assistant")
                            .order_by(Message.id.desc())).first() or ""
    summary = plain(said).strip()
    summary = summary if len(summary) <= 900 else summary[:900].rsplit(" ", 1)[0] + " ..."
    saves = bool(task and task.note in ("Ready to save to GitHub", "Couldn't save to GitHub"))
    lines = [f"**{item['project_name']}: {item['bot_name']} is done** and waits for your review: {item['text']}"]
    if summary:
        lines += ["", summary]
    lines += ["", "Approving saves it to GitHub." if saves else "Approving accepts it, and the team goes on.",
              "To ask for changes, reply here with what to change."]
    return "\n".join(lines)


def review_tap(query: dict) -> None:
    """Approve or Not now under a review on the phone: Approve is the same as approving the bot's work in the
    team chat. Only the paired chat's taps count."""
    chat = str(((query.get("message") or {}).get("chat") or {}).get("id") or "")
    paired = state().get("chat")
    data = str(query.get("data") or "")
    said = ""
    if paired and chat == paired and str((query.get("from") or {}).get("id") or "") == paired:
        said = _approve_review(data)
    with Session(engine) as session:
        _record(session, chat, _name(query), "(button) " + data[:40], "routed" if said else "ignored")
    try:
        call("answerCallbackQuery", {"callback_query_id": str(query.get("id") or ""), "text": said[:190]})
        if said:
            words = (query.get("message") or {}).get("text") or ""
            call("editMessageText", {"chat_id": chat, "message_id": (query.get("message") or {}).get("message_id"),
                                     "text": plain(words + "\n\n" + said)[:LIMIT]})
    except Trouble:
        pass


def _approve_review(data: str) -> str:
    from fastapi import HTTPException

    from . import lead, main
    from .db import LeadTask

    try:
        _, project_id, task_id, answer = data.split(":")
        task_id = int(task_id)
    except ValueError:
        return ""
    with Session(engine) as session:
        task = session.get(LeadTask, task_id)
    if not task or task.project_id != project_id:
        return "That work is gone."
    if task.status != "waiting":
        return "Already handled in Stackee."
    if answer != "y":
        return "Left waiting. Reply here with what to change, or approve it later."
    try:
        with Session(engine) as session:
            result = main.approve_stage(project_id, task.bot, session)
    except HTTPException as exc:
        return f"Couldn't approve it: {exc.detail}"
    except Exception:
        errors.log.exception("Approving %s's work from the phone failed", task.bot)
        return "Couldn't approve it: something went wrong on Stackee's side. Approve it in Stackee."
    if not result.get("already"):
        lead.after_owner_approved(project_id, task.bot)
    return "Approved. The team goes on."


def _waiting_with_buttons() -> None:
    """Every card still waiting that the phone can approve and hasn't had its buttons yet (the ones in this
    answer, and older ones sent before), once each, the latest of any copies."""
    shown = set(state().get("buttons") or [])
    new = [w for w in waiting_cards() if f"{w[0]}:{w[1]}" not in shown]
    for message_id, index, card in reversed(new):
        send_ok_buttons(message_id, index, card)
        shown.add(f"{message_id}:{index}")
    if new:
        keep = sorted(shown, key=lambda k: int(k.split(":")[0]))[-100:]
        change(lambda d: d.update(buttons=keep))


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


AWAKE = timedelta(minutes=30)  # the owner wrote from the phone this recently: quiet hours don't hold alerts


def _sleeping(data: dict, now: datetime) -> bool:
    """Quiet hours, unless the owner is plainly up: they wrote from the paired phone in the last AWAKE."""
    if not quiet(data, now):
        return False
    with Session(engine) as session:
        last = session.exec(select(InboxEvent.created_at).where(InboxEvent.sender == str(data.get("chat") or ""))
                            .order_by(InboxEvent.id.desc())).first()
    if last is None:
        return True
    last = last if last.tzinfo else last.replace(tzinfo=timezone.utc)
    now = now if now.tzinfo else now.replace(tzinfo=timezone.utc)
    return now - last >= AWAKE


def _still_true(text: str) -> str:
    """A held alert, without the "Needs you now" lines that no longer wait on the owner (answered, or done
    in Stackee meanwhile). Other alerts stay as they were."""
    from . import owner_inbox

    if not text.startswith("Needs you now:"):
        return text
    with Session(engine) as session:
        current = {line for i in owner_inbox.waiting(session)
                   for line in _card_lines({"type": "brief", "mode": "now", "items": [i]})[1:]}
    lines = text.splitlines()
    keep = [l for l in lines[1:] if not l.startswith("- ") or l in current]
    return "\n".join([lines[0]] + keep) if any(l.startswith("- ") for l in keep) else ""


def alert(text: str, now: datetime | None = None) -> None:
    """An alert for the phone: sent now, or held for quiet hours and the limit an hour."""
    now = now or utcnow()
    data = state()
    if not data.get("on") or not data.get("chat") or not text.strip():
        return
    if _sleeping(data, now) or not _room(dict(data), now):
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
    if not data["held"] or not data.get("chat") or _sleeping(data, now) or not _room(dict(data), now):
        return
    held = [h for h in (_still_true(h) for h in data["held"]) if h]
    if not held:
        change(lambda d: d.update(held=[]))
        return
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
    if kind == "brief" and not data.get("daily" if card.get("mode") == "daily" else "urgent"):
        return  # "now" and the check-in go with what can't wait
    if kind == "brief" and card.get("quiet"):
        return  # "All quiet" (the owner pressed Check in now in Stackee): not worth a buzz
    if kind == "brief" and card.get("mode") == "now":
        # Work to review comes as its own message with Approve under it (review_buttons).
        items = [i for i in card.get("items") or [] if i.get("kind") != "review"]
        if not items:
            return
        card = {**card, "items": items}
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
    via: Literal["own", "hub"] | None = None  # the owner's own bot, or the hub's shared one
    on: bool | None = None
    urgent: bool | None = None
    daily: bool | None = None
    finished: bool | None = None
    every_task: bool | None = None
    quiet_from: str | None = None
    quiet_to: str | None = None
    per_hour: int | None = None


def _out(data: dict) -> dict:
    from . import hub_link

    with Session(engine) as session:
        connected = bool(token()) if data.get("via") == "hub" else (_connector(session) is not None and bool(token()))
        events = session.exec(select(InboxEvent).order_by(InboxEvent.id.desc()).limit(8)).all()
    code_live = data.get("code") and data.get("code_until") and datetime.fromisoformat(data["code_until"]) > utcnow()
    return {
        "connected": connected, "paired": bool(data.get("chat")), "chat_name": data.get("chat_name") or "",
        "via": data.get("via") or "own", "hub_ready": hub_link.for_phone() is not None,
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
    if changes.get("via") and changes["via"] != (state().get("via") or "own"):
        # Another bot: the chat is paired again with it, and its messages are counted from the start.
        changes.update(chat=None, chat_name="", code=None, code_until=None, offset=None, held=[], problem=None)
    return _out(change(lambda d: d.update(changes)))


@router.post("/api/phone/pair")
def pair() -> dict:
    """A new code to pair the owner's Telegram chat (and the bot's username, for its t.me link). On the hub's
    shared bot the hub makes the code, so it knows whose chat sends it."""
    try:
        if hub():
            given = call("stackeePairCode") or {}
            code, me = str(given.get("code") or ""), {"username": given.get("username") or ""}
        else:
            with Session(engine) as session:  # the bot this chat pairs with stays the phone's bot
                own = _connector(session, pairing=True)
            before = state().get("connector")
            if own and own.id != before:
                change(lambda d: d.update(connector=own.id))
                if before:  # another bot than before: its chat pairs anew, its messages counted from the start
                    change(lambda d: d.update(chat=None, chat_name="", offset=None, held=[]))
            me = call("getMe") or {}
            code = f"{secrets.randbelow(10**6):06d}"
    except Trouble as e:
        raise HTTPException(400, str(e)) from None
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
