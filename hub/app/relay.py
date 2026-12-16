"""The relay: how a user's own PC answers through the hub without opening anything on that PC to the internet.

The connector on the PC (connector/) dials out to `/hub/relay` over one WebSocket and keeps it open. The hub
sends each of the user's API requests down it and streams the answer back, so live run updates arrive as they
happen. Many requests share the one link, each with its own id. Frames are JSON text (bodies in base64):

    hub -> PC  {"t": "req", "id": 7, "method": "GET", "path": "/api/x?y=1", "headers": [[name, value], ...]}
               {"t": "body", "id": 7, "data": "..."}  (any number)   {"t": "end", "id": 7}
               {"t": "cancel", "id": 7}   the browser went away: stop sending
    PC -> hub  {"t": "head", "id": 7, "status": 200, "headers": [[name, value], ...]}
               {"t": "data", "id": 7, "data": "..."}  (any number)   {"t": "end", "id": 7}

Pairing: the Devices page (devices.py) shows a one-time code; the connector trades it here for its own token
(only the token's sha256 is kept). Links live in this process's memory, so the hub runs as one worker.
"""

import asyncio
import base64
import hashlib
import json
import re
import secrets
from datetime import timedelta

from fastapi import APIRouter, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse, Response, StreamingResponse
from pydantic import BaseModel
from sqlmodel import Session, select

from . import pages, proxy, sessions
from .db import Device, InstanceKey, PairCode, engine, utcnow

router = APIRouter()

CHUNK = 64 * 1024
CODE_MINUTES = 10
ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # no 0/O, 1/I/L: read off a screen and typed in


def _hash(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def normal_code(code: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", code.upper())


def new_code(session: Session, user_id: str) -> str:
    """A fresh pairing code for this user (any older one stops working), shown as ABCD-EFGH."""
    for old in session.exec(select(PairCode).where(PairCode.user_id == user_id)).all():
        session.delete(old)
    code = "".join(secrets.choice(ALPHABET) for _ in range(8))
    session.add(PairCode(id=_hash(code), user_id=user_id, expires_at=utcnow() + timedelta(minutes=CODE_MINUTES)))
    session.commit()
    return f"{code[:4]}-{code[4:]}"


def forget_keys(session: Session, device_id: str) -> None:
    """The removed PC's Stackee can no longer use the hub (its phone chats through the shared bot)."""
    for key in session.exec(select(InstanceKey).where(InstanceKey.device_id == device_id)).all():
        session.delete(key)


def device_of(session: Session, user_id: str) -> Device | None:
    return session.exec(select(Device).where(Device.user_id == user_id)).first()


# ---------- links ----------

class Gone(Exception):
    """The PC's link closed."""


class Link:
    """One connected PC: its WebSocket and the requests waiting on it."""

    def __init__(self, ws: WebSocket, device_id: str):
        self.ws, self.device_id = ws, device_id
        self.streams: dict[int, asyncio.Queue] = {}
        self.next_id = 0
        self.lock = asyncio.Lock()
        self.closed = False

    async def send(self, frame: dict) -> None:
        if self.closed:
            raise Gone
        try:
            async with self.lock:
                await self.ws.send_text(json.dumps(frame))
        except (WebSocketDisconnect, RuntimeError) as problem:
            raise Gone from problem

    def open(self) -> tuple[int, asyncio.Queue]:
        self.next_id += 1
        queue: asyncio.Queue = asyncio.Queue()
        self.streams[self.next_id] = queue
        return self.next_id, queue

    def drop(self, sid: int) -> None:
        self.streams.pop(sid, None)

    def feed(self, frame: dict) -> None:
        queue = self.streams.get(frame.get("id")) if isinstance(frame, dict) else None
        if queue is not None:
            queue.put_nowait(frame)

    def shut(self) -> None:
        self.closed = True
        for queue in self.streams.values():
            queue.put_nowait({"t": "gone"})
        self.streams.clear()


_links: dict[str, Link] = {}


def online(device_id: str) -> bool:
    return device_id in _links


def link_for(device: Device | None) -> Link | None:
    return _links.get(device.id) if device else None


REMOVED, REPLACED = 4401, 4409  # close codes the connector acts on: pair again, or another copy took over


async def disconnect(device_id: str, code: int = REMOVED) -> None:
    link = _links.pop(device_id, None)
    if link:
        link.shut()
        try:
            await link.ws.close(code=code)
        except RuntimeError:
            pass


# ---------- the connector's side ----------

class PairIn(BaseModel):
    code: str
    name: str = ""


@router.post("/hub/devices/pair")
async def pair(body: PairIn, request: Request):
    """The connector trades a pairing code for its own token. Pairing a PC replaces the user's earlier one."""
    ip = pages._ip(request)
    if pages._paused(ip):
        return JSONResponse({"detail": "Too many tries. Wait a few minutes, then try again."}, 429)
    with Session(engine) as session:
        row = session.get(PairCode, _hash(normal_code(body.code)))
        if row is None or sessions._aware(row.expires_at) <= utcnow():
            pages._fail(ip)
            if row:
                session.delete(row)
                session.commit()
            return JSONResponse({"detail": "That code isn't right or has run out. Make a new one on the Devices "
                                           "page."}, 400)
        user_id = row.user_id
        session.delete(row)
        old = device_of(session, user_id)
        old_id = old.id if old else None
        if old:
            forget_keys(session, old.id)
            session.delete(old)
        # Two secrets: the connector's, for this link, and the PC's Stackee's own, for its phone chats.
        token, instance_key = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
        device = Device(user_id=user_id, name=(body.name.strip() or "My PC")[:80], token_hash=_hash(token))
        session.add(device)
        session.add(InstanceKey(id=_hash(instance_key), user_id=user_id, device_id=device.id))
        session.commit()
        device_id = device.id
    if old_id:
        await disconnect(old_id)
    return {"device": device_id, "token": token, "instance_key": instance_key}


@router.websocket("/hub/relay")
async def relay(ws: WebSocket):
    auth = ws.headers.get("authorization", "")
    token = auth[7:] if auth.lower().startswith("bearer ") else ""
    with Session(engine) as session:
        device = session.exec(select(Device).where(Device.token_hash == _hash(token))).first() if token else None
        if device is None:
            await ws.close(code=REMOVED)  # the connector stops and asks to pair again
            return
        device_id = device.id
        device.last_seen = utcnow()
        session.add(device)
        session.commit()
    await ws.accept()
    if device_id in _links:  # the same PC dialled again (another copy, or its old link died quietly): newest wins
        await disconnect(device_id, REPLACED)
    link = _links[device_id] = Link(ws, device_id)
    try:
        while True:
            text = await ws.receive_text()
            try:
                link.feed(json.loads(text))
            except ValueError:
                continue
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        link.shut()
        if _links.get(device_id) is link:
            del _links[device_id]
        with Session(engine) as session:
            device = session.get(Device, device_id)
            if device:
                device.last_seen = utcnow()
                session.add(device)
                session.commit()


# ---------- a user's request, through their PC ----------

def offline_answer(api: bool, device: Device) -> Response:
    if api:
        return JSONResponse({"detail": "Your PC is offline. Turn it on and start Stackee's connector."}, 503)
    from . import devices  # the page lives with the Devices page

    return devices.offline_page(device)


async def forward(request: Request, link: Link) -> Response:
    """Sends the request down the PC's link and streams the PC's answer back."""
    sid, queue = link.open()
    path = request.url.path + (f"?{request.url.query}" if request.url.query else "")
    try:
        await link.send({"t": "req", "id": sid, "method": request.method, "path": path,
                         "headers": proxy.request_headers(request)})
        async for chunk in request.stream():
            for start in range(0, len(chunk), CHUNK):
                await link.send({"t": "body", "id": sid,
                                 "data": base64.b64encode(chunk[start:start + CHUNK]).decode()})
        await link.send({"t": "end", "id": sid})
        head = await queue.get()
    except Gone:
        head = {"t": "gone"}
    if head.get("t") != "head":
        link.drop(sid)
        return proxy.unreachable()

    async def body():
        finished = False
        try:
            while True:
                frame = await queue.get()
                if frame.get("t") == "data":
                    yield base64.b64decode(frame.get("data", ""))
                    continue
                finished = frame.get("t") == "end"
                break
        finally:
            link.drop(sid)
            if not finished and not link.closed:
                asyncio.ensure_future(_quietly(link.send({"t": "cancel", "id": sid})))

    out = StreamingResponse(body(), status_code=int(head.get("status", 502)))
    out.raw_headers = [(str(k).encode("latin-1"), str(v).encode("latin-1")) for k, v in head.get("headers", [])
                       if str(k).lower() not in proxy.HOP]
    out.headers["x-accel-buffering"] = "no"
    return out


async def _quietly(job) -> None:
    try:
        await job
    except Gone:
        pass
