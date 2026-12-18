"""Stackee's hub: one address for everyone. It signs people in, and sends each signed-in user's requests to
their own Stackee (the API: on their PC through the relay, relay.py, or straight to it, signed: signing.py)
and to the Stackee web app (everything else). Users' projects, keys and chats never live here: each Stackee
keeps its own.

Run it: `uv run --project hub uvicorn app.main:app --app-dir hub --port 8090`.
"""

from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse, RedirectResponse
from sqlmodel import Session

from . import devices, instances, online, pages, proxy, relay, sessions, telegram
from .config import settings
from .db import User, engine, init_db, instance_of


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    await telegram.start()
    yield
    await telegram.stop()
    await proxy.close()


app = FastAPI(title="Stackee hub", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.include_router(pages.router)
app.include_router(devices.router)
app.include_router(relay.router)
app.include_router(telegram.router)
app.include_router(online.router)

METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"]
# The web app's own public pictures, shown on the sign-in page before anyone is signed in.
PUBLIC = ("/home/", "/icon.svg", "/favicon.ico")
PICTURES = (".jpg", ".png", ".webp", ".svg", ".ico")


def secret_for(user: User) -> str:
    """The secret the owner's own Stackee shares with the hub (HUB_SECRET). An online Stackee has its own
    (instances.py); a PC's goes through the relay and needs none."""
    return settings.secret if user.is_owner else ""


@app.api_route("/{path:path}", methods=METHODS, include_in_schema=False)
async def everything(path: str, request: Request):
    with Session(engine) as session:
        user = sessions.user_for(session, request)
        device = relay.device_of(session, user.id) if user else None
        mine = instances.of(session, user) if user and not user.is_owner else None
    api = request.url.path.startswith("/api/")
    if user is None and request.method == "GET" and request.url.path.startswith(PUBLIC) \
            and request.url.path.endswith(PICTURES) and ".." not in path:
        return await proxy.forward(request, settings.web_url, "")
    if user is None:
        return JSONResponse({"detail": "Sign in first."}, 401) if api else pages.to_login(request)
    if mine and not instances.allowed(user):  # the owner took them off the list: stop it, keep its files
        await run_in_threadpool(instances.stop, mine)
        mine = None
    link = relay.link_for(device)
    instance, secret = (instances.address(mine), mine.secret) if mine else (instance_of(user), secret_for(user))
    if link is None and not instance:
        if device:
            return relay.offline_answer(api, device)
        if api:
            return JSONResponse({"detail": "Your Stackee isn't ready yet."}, 409)
        return pages.waiting(user, online=instances.allowed(user))
    if api:
        if link:  # their PC is connected: its Stackee answers, through the relay
            return await relay.forward(request, link)
        return await proxy.forward(request, instance, user.id, secret)
    if mine and request.headers.get("sec-fetch-dest", "document") == "document" and not await instances.ready(mine):
        return RedirectResponse("/hub/online/starting", 303)  # stopped or still starting: start it, then come back
    return await proxy.forward(request, settings.web_url, user.id)
