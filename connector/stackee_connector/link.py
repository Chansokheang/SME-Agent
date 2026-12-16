"""The link to the hub: one outgoing WebSocket, kept open and redialled when it drops. The hub sends your
requests down it; each is passed to this PC's Stackee and its answer streamed back (the frames are described
in hub/app/relay.py). Only Stackee's API goes to it; nothing else on this PC is reachable."""

import asyncio
import base64
import json
from urllib.parse import parse_qs, urlsplit

import httpx
from websockets.asyncio.client import connect
from websockets.exceptions import ConnectionClosed, InvalidHandshake, InvalidStatus

from . import folders
from .settings import Settings, load, write_state

CHUNK = 64 * 1024
HOP = {"connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailer", "trailers",
       "transfer-encoding", "upgrade", "host", "content-length"}
REMOVED = 4401  # the hub's close codes: this PC was removed from the account (or paired again elsewhere),
REPLACED = 4409  # or another copy of this connector on this PC connected after this one


class Removed(Exception):
    """The hub no longer knows this PC: pair it again."""


class Replaced(Exception):
    """A newer copy of the connector took over this PC's link: this one stops."""


def relay_url(hub: str) -> str:
    parts = urlsplit(hub.rstrip("/"))
    scheme = "wss" if parts.scheme == "https" else "ws"
    return f"{scheme}://{parts.netloc}{parts.path}/hub/relay"


def _json(status: int, data: dict) -> tuple[int, list, list[bytes]]:
    return status, [["content-type", "application/json"]], [json.dumps(data).encode()]


def own_answer(method: str, path: str, settings: Settings) -> tuple[int, list, list[bytes]] | None:
    """What the connector answers itself instead of passing on; None: pass it to Stackee."""
    parts = urlsplit(path)
    if not parts.path.startswith("/api/"):
        return _json(404, {"detail": "Only Stackee's API is reachable on this PC."})
    if parts.path == "/api/local/folders" and method == "GET":
        raw = parse_qs(parts.query).get("path", [""])[0]
        saved = load()  # folders added in Stackee's Settings since this connector started count at once
        chosen = Settings(folders=saved.folders) if saved.token == settings.token else settings
        return _json(*folders.listing(raw, chosen.roots()))
    if parts.path == "/api/local/pick-folder":
        # It would open a window on the PC, where nobody may be sitting: the web's folder list is used instead.
        return _json(501, {"detail": "Pick the folder from the list instead."})
    return None


class Session:
    """The requests in flight on one link."""

    def __init__(self, ws, settings: Settings, local: httpx.AsyncClient):
        self.ws, self.settings, self.local = ws, settings, local
        self.lock = asyncio.Lock()
        self.bodies: dict[int, asyncio.Queue] = {}
        self.tasks: dict[int, asyncio.Task] = {}

    async def send(self, frame: dict) -> None:
        async with self.lock:
            await self.ws.send(json.dumps(frame))

    async def run(self) -> None:
        try:
            async for message in self.ws:
                try:
                    frame = json.loads(message)
                except ValueError:
                    continue
                kind, sid = frame.get("t"), frame.get("id")
                if kind == "req" and sid not in self.tasks:
                    self.bodies[sid] = asyncio.Queue()
                    task = asyncio.create_task(self.handle(sid, frame))
                    self.tasks[sid] = task
                    task.add_done_callback(lambda _t, sid=sid: self._done(sid))
                elif kind in ("body", "end") and sid in self.bodies:
                    self.bodies[sid].put_nowait(frame)
                elif kind == "cancel" and sid in self.tasks:
                    self.tasks[sid].cancel()
        finally:
            for task in list(self.tasks.values()):
                task.cancel()

    def _done(self, sid: int) -> None:
        self.tasks.pop(sid, None)
        self.bodies.pop(sid, None)

    async def _body(self, sid: int) -> bytes:
        parts = []
        while True:
            frame = await self.bodies[sid].get()
            if frame.get("t") == "end":
                return b"".join(parts)
            parts.append(base64.b64decode(frame.get("data", "")))

    async def _stream(self, sid: int, chunks) -> None:
        async for chunk in chunks:
            for start in range(0, len(chunk), CHUNK):
                await self.send({"t": "data", "id": sid,
                                 "data": base64.b64encode(chunk[start:start + CHUNK]).decode()})

    async def handle(self, sid: int, frame: dict) -> None:
        method, path = str(frame.get("method", "GET")), str(frame.get("path", "/"))
        try:
            body = await self._body(sid)
            mine = own_answer(method, path, self.settings)
            if mine is not None:
                status, headers, chunks = mine
                await self.send({"t": "head", "id": sid, "status": status, "headers": headers})
                for chunk in chunks:
                    await self.send({"t": "data", "id": sid, "data": base64.b64encode(chunk).decode()})
                await self.send({"t": "end", "id": sid})
                return
            headers = [(k, v) for k, v in frame.get("headers", []) if str(k).lower() not in HOP]
            request = self.local.build_request(method, self.settings.stackee.rstrip("/") + path, headers=headers,
                                               content=body)
            try:
                answer = await self.local.send(request, stream=True)
            except httpx.RequestError:
                status, headers, chunks = _json(502, {"detail": "Stackee isn't running on this PC. Start it, then "
                                                                "try again."})
                await self.send({"t": "head", "id": sid, "status": status, "headers": headers})
                await self.send({"t": "data", "id": sid, "data": base64.b64encode(chunks[0]).decode()})
                await self.send({"t": "end", "id": sid})
                return
            try:
                await self.send({"t": "head", "id": sid, "status": answer.status_code,
                                 "headers": [[k, v] for k, v in answer.headers.multi_items()
                                             if k.lower() not in HOP]})
                try:
                    await self._stream(sid, answer.aiter_raw())
                except httpx.HTTPError:
                    pass  # Stackee stopped mid-answer: the browser gets what came
                await self.send({"t": "end", "id": sid})
            finally:
                await answer.aclose()
        except ConnectionClosed:
            pass


async def serve(ws, settings: Settings, local: httpx.AsyncClient) -> None:
    await Session(ws, settings, local).run()


async def run(settings: Settings, say=print, local: httpx.AsyncClient | None = None) -> None:
    """Keeps the link up until this PC is removed from the account (raises Removed) or you stop it."""
    if local is None:
        async with httpx.AsyncClient(timeout=httpx.Timeout(None, connect=5)) as own:
            return await run(settings, say, own)
    url, delay, was_up = relay_url(settings.hub), 1, False
    while True:
        try:
            async with connect(url, additional_headers={"Authorization": f"Bearer {settings.token}"},
                               max_size=8 * 1024 * 1024, ping_interval=20, ping_timeout=20,
                               open_timeout=15) as ws:
                say(f"Connected to {settings.hub}. Your Stackee can be used from there now. Ctrl+C stops.")
                write_state(True, "Connected")
                delay, was_up = 1, True
                await serve(ws, settings, local)
                if ws.close_code == REMOVED:
                    raise Removed
                if ws.close_code == REPLACED:
                    raise Replaced
        except InvalidStatus as problem:
            if problem.response.status_code in (401, 403):
                raise Removed from problem
        except ConnectionClosed as problem:
            if problem.rcvd and problem.rcvd.code == REMOVED:
                raise Removed from problem
            if problem.rcvd and problem.rcvd.code == REPLACED:
                raise Replaced from problem
        except (OSError, InvalidHandshake, asyncio.TimeoutError):
            pass
        lost = "Lost the hub." if was_up else "Can't reach the hub."
        write_state(False, f"{lost} Trying again.")
        say(f"{lost} Trying again in {delay}s.")
        was_up = False
        await asyncio.sleep(delay)
        delay = min(delay * 2, 60)
