"""Telegram on the hub: one bot everyone shares, each chat paired with one user, each message to that user's
own Stackee.

A user's Stackee talks to the hub the way it would talk to Telegram (`POST /hub/telegram/bot/<method>`,
Telegram's Bot API, with the PC's own key from pairing), so its phone code is the same whichever bot it uses:
- `getUpdates`: the user's own messages and button taps, from a queue. While their PC is off the queue keeps
  them (and the bot tells them the PC is offline), so nothing is lost; they arrive when it's back.
- `sendMessage` and the few other ways of answering: passed on to Telegram, only to the user's own chats.
- `stackeePairCode` (the hub's own): a code for the user to send the bot, which pairs their chat with them.
The bot's token stays on the hub; Stackees never see it.

Updates come in by webhook when the hub has an https address (public_url), otherwise the hub asks Telegram
for them. Either way they go through `route`.
"""

import asyncio
import hashlib
import json
import secrets
import time
from collections import OrderedDict
from datetime import timedelta
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from sqlmodel import Session, select

from . import sessions
from .config import settings
from .db import InstanceKey, TelegramChat, TelegramCode, TelegramUpdate, engine, utcnow

router = APIRouter()

WEBHOOK = "/hub/telegram/webhook"
UPDATES = json.dumps(["message", "edited_message", "callback_query"])
# Ways a Stackee may answer, each only in its own user's chats.
ANSWERS = {"sendMessage", "editMessageText", "editMessageReplyMarkup", "deleteMessage", "sendChatAction"}
CODE_MINUTES = 60
KEEP = 300  # waiting updates per user; older ones go first
OFFLINE_AFTER = 90  # seconds since a Stackee last asked for updates: its PC counts as off
TELL_OFFLINE_EVERY = 3600
TRIES, TRIES_WINDOW = 5, 600  # wrong codes per chat before it has to wait
WAIT_MOST = 25

_client: httpx.AsyncClient | None = None
_task: asyncio.Task | None = None
_secret = secrets.token_urlsafe(24)  # Telegram sends it back with each webhook call
_me: dict | None = None
_wake: dict[str, asyncio.Event] = {}
_asked: dict[str, float] = {}  # user -> when their Stackee last asked for updates (monotonic)
_told: dict[str, float] = {}  # user -> when the bot last said their PC is offline
_taps: OrderedDict[str, str] = OrderedDict()  # button tap id -> user, so only they can answer it
_tries: dict[str, list[float]] = {}


def _hash(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def client() -> httpx.AsyncClient:
    global _client
    if _client is None:
        _client = httpx.AsyncClient(timeout=httpx.Timeout(40, connect=10))
    return _client


async def tg(method: str, params: dict | None = None) -> dict:
    """One call to Telegram with the hub's bot. The answer as Telegram gives it ({ok, result} or the error)."""
    try:
        url = f"{settings.telegram_api}/bot{settings.telegram_token}/{method}"
        answer = await client().post(url, data=params or {})
        body = answer.json()
    except (httpx.HTTPError, ValueError):
        return {"ok": False, "error_code": 502, "description": "The hub couldn't reach Telegram."}
    return body if isinstance(body, dict) else {"ok": False, "error_code": 502, "description": "Odd answer."}


async def say(chat: str, text: str) -> None:
    await tg("sendMessage", {"chat_id": chat, "text": text})


async def me() -> dict:
    global _me
    if _me is None:
        answer = await tg("getMe")
        if answer.get("ok"):
            _me = answer["result"]
    return _me or {}


# ---------- in: an update from Telegram, to the right user ----------

def _chat_of(update: dict) -> str:
    message = update.get("message") or update.get("edited_message")
    if isinstance(message, dict):
        return str((message.get("chat") or {}).get("id") or "")
    query = update.get("callback_query")
    if isinstance(query, dict):
        return str(((query.get("message") or {}).get("chat") or {}).get("id") or "")
    return ""


def _code_of(update: dict) -> str:
    message = update.get("message") or {}
    words = str(message.get("text") or "").split()
    if len(words) == 2 and words[0].startswith("/start"):
        return words[1]
    return words[0] if len(words) == 1 and words[0].isdigit() else ""


def _too_many(chat: str) -> bool:
    now = time.monotonic()
    _tries[chat] = [t for t in _tries.get(chat, []) if now - t < TRIES_WINDOW]
    return len(_tries[chat]) >= TRIES


def offline(user_id: str) -> bool:
    asked = _asked.get(user_id)
    return asked is None or time.monotonic() - asked > OFFLINE_AFTER


def enqueue(user_id: str, update: dict) -> None:
    with Session(engine) as session:
        session.add(TelegramUpdate(user_id=user_id, body=json.dumps(update)))
        session.commit()
        old = session.exec(select(TelegramUpdate.id).where(TelegramUpdate.user_id == user_id)
                           .order_by(TelegramUpdate.id.desc()).offset(KEEP)).all()
        for row_id in old:
            session.delete(session.get(TelegramUpdate, row_id))
        if old:
            session.commit()
    query = update.get("callback_query")
    if isinstance(query, dict) and query.get("id"):
        _taps[str(query["id"])] = user_id
        while len(_taps) > 2000:
            _taps.popitem(last=False)
    _wake.setdefault(user_id, asyncio.Event()).set()


async def route(update: dict) -> None:
    chat = _chat_of(update)
    if not chat:
        return
    with Session(engine) as session:
        paired = session.get(TelegramChat, chat)
        user_id = paired.user_id if paired else None
        if user_id is None and (code := _code_of(update)):
            if _too_many(chat):
                await say(chat, "Too many wrong codes. Wait a few minutes, then try again.")
                return
            row = session.get(TelegramCode, _hash(code))
            if row is None or sessions._aware(row.expires_at) <= utcnow():
                _tries.setdefault(chat, []).append(time.monotonic())
                await say(chat, "That code isn't right. Get a new one in Stackee: Settings, What needs your OK, "
                                "Your phone.")
                return
            user_id = row.user_id
            # One chat per user: pairing this one ends the old pairing. The code is used up.
            for old in session.exec(select(TelegramChat).where(TelegramChat.user_id == user_id)).all():
                session.delete(old)
            session.delete(row)
            session.add(TelegramChat(id=chat, user_id=user_id))
            session.commit()
    if user_id is None:
        if isinstance(update.get("callback_query"), dict):
            await tg("answerCallbackQuery", {"callback_query_id": str(update["callback_query"].get("id") or "")})
        elif not _too_many(chat):
            _tries.setdefault(chat, []).append(time.monotonic())  # hints are limited too
            await say(chat, "Hi. To talk to your Stackee here, open Stackee: Settings, What needs your OK, Your "
                            "phone, and send me the code shown there.")
        return
    enqueue(user_id, update)
    if offline(user_id) and time.monotonic() - _told.get(user_id, -TELL_OFFLINE_EVERY) >= TELL_OFFLINE_EVERY:
        _told[user_id] = time.monotonic()
        await say(chat, "Your PC is offline, so your Chief can't answer yet. Your message is kept, and reaches it "
                        "when your PC and Stackee are back on.")


@router.post(WEBHOOK)
async def webhook(request: Request):
    if not settings.telegram_token or not secrets.compare_digest(
            request.headers.get("x-telegram-bot-api-secret-token", ""), _secret):
        return JSONResponse({"ok": False}, 403)
    try:
        update = await request.json()
    except ValueError:
        return {"ok": True}
    if isinstance(update, dict):
        await route(update)
    return {"ok": True}


async def _ask_forever() -> None:
    """No https address for webhooks: ask Telegram for new updates, as a Stackee with its own bot does."""
    offset_file = settings.data_dir / "telegram-offset"
    try:
        offset = int(offset_file.read_text())
    except (OSError, ValueError):
        offset = 0
    await tg("deleteWebhook")
    while True:
        answer = await tg("getUpdates", {"timeout": WAIT_MOST, "offset": offset, "allowed_updates": UPDATES})
        if not answer.get("ok"):
            await asyncio.sleep(30)
            continue
        for update in answer.get("result") or []:
            offset = int(update.get("update_id", 0)) + 1
            offset_file.write_text(str(offset))  # saved first: each update is taken once
            try:
                await route(update)
            except Exception:  # noqa: BLE001 - one bad update never stops the bot
                pass


WEBHOOK_PORTS = {443, 80, 88, 8443}  # the only ports Telegram sends webhooks to


def webhook_url() -> str:
    """Where Telegram can send updates: the hub's https address on a port Telegram allows, or "" (then the hub
    asks Telegram for them instead, which works on any address, a port like 9024 included)."""
    url = urlsplit(settings.public_url)
    if url.scheme != "https" or (url.port or 443) not in WEBHOOK_PORTS:
        return ""
    return settings.public_url.rstrip("/") + WEBHOOK


async def start() -> None:
    global _task
    if not settings.telegram_token:
        return
    url = webhook_url()
    if url and (await tg("setWebhook", {"url": url, "secret_token": _secret, "allowed_updates": UPDATES})).get("ok"):
        return
    _task = asyncio.create_task(_ask_forever())


async def stop() -> None:
    global _client
    if _task:
        _task.cancel()
    if _client is not None:
        await _client.aclose()
        _client = None


# ---------- out: a user's Stackee, through the hub's bot ----------

def _user_for_key(request: Request) -> str | None:
    auth = request.headers.get("authorization", "")
    key = auth[7:] if auth.lower().startswith("bearer ") else ""
    if not key:
        return None
    with Session(engine) as session:
        row = session.get(InstanceKey, _hash(key))
        return row.user_id if row else None


def _refuse(code: int, text: str) -> JSONResponse:
    return JSONResponse({"ok": False, "error_code": code, "description": text}, code)


async def _updates(user_id: str, params: dict) -> dict:
    _asked[user_id] = time.monotonic()
    try:
        offset = int(params.get("offset") or 0)
        wait = max(0, min(int(params.get("timeout") or 0), WAIT_MOST))
    except ValueError:
        offset, wait = 0, 0

    def waiting() -> list[TelegramUpdate]:
        with Session(engine) as session:
            if offset:  # what the Stackee has taken is gone from the queue
                for row in session.exec(select(TelegramUpdate).where(TelegramUpdate.user_id == user_id,
                                                                     TelegramUpdate.id < offset)).all():
                    session.delete(row)
                session.commit()
            return list(session.exec(select(TelegramUpdate).where(TelegramUpdate.user_id == user_id)
                                     .order_by(TelegramUpdate.id).limit(100)).all())

    rows = waiting()
    if not rows and wait:
        event = _wake.setdefault(user_id, asyncio.Event())
        event.clear()
        try:
            await asyncio.wait_for(event.wait(), wait)
        except asyncio.TimeoutError:
            pass
        _asked[user_id] = time.monotonic()
        rows = waiting()
    return {"ok": True, "result": [{**json.loads(row.body), "update_id": row.id} for row in rows]}


def _new_code(user_id: str) -> str:
    with Session(engine) as session:
        for old in session.exec(select(TelegramCode).where(TelegramCode.user_id == user_id)).all():
            session.delete(old)
        while True:  # unique among everyone's live codes: a code says whose chat this is
            code = f"{secrets.randbelow(10**8):08d}"
            if session.get(TelegramCode, _hash(code)) is None:
                break
        session.add(TelegramCode(id=_hash(code), user_id=user_id,
                                 expires_at=utcnow() + timedelta(minutes=CODE_MINUTES)))
        session.commit()
    return code


@router.post("/hub/telegram/bot/{method}")
async def bot_api(method: str, request: Request):
    user_id = _user_for_key(request)
    if user_id is None:
        return _refuse(401, "This Stackee isn't connected to the hub any more. Connect it again in Settings.")
    if not settings.telegram_token:
        return _refuse(503, "The hub's Telegram bot isn't set up yet.")
    if "json" in request.headers.get("content-type", ""):
        params = await request.json()
    else:
        params = dict(await request.form())
    params = {k: str(v) for k, v in (params if isinstance(params, dict) else {}).items()}
    if method == "getUpdates":
        return await _updates(user_id, params)
    if method == "getMe":
        found = await me()
        return {"ok": True, "result": found} if found else _refuse(502, "The hub couldn't reach Telegram.")
    if method == "stackeePairCode":
        return {"ok": True, "result": {"code": _new_code(user_id), "username": (await me()).get("username", "")}}
    if method == "answerCallbackQuery":
        if _taps.get(params.get("callback_query_id", "")) != user_id:
            return _refuse(403, "That button isn't one of yours.")
        return await tg(method, params)
    if method in ANSWERS:
        with Session(engine) as session:
            chat = session.get(TelegramChat, params.get("chat_id", ""))
        if chat is None or chat.user_id != user_id:
            return _refuse(403, "That chat isn't paired with your account.")
        return await tg(method, params)
    return _refuse(403, f"{method} isn't something a Stackee can do through the hub.")
