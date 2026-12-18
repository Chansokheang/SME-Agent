"""The hub's pages for online Stackees (instances.py): "Use it online" makes and starts the user's own, a page
waits while it starts, and opens the app once it answers."""

from fastapi import APIRouter, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse, RedirectResponse, Response
from sqlmodel import Session

from . import instances, pages, sessions
from .db import engine

router = APIRouter()


def _user(request: Request):
    with Session(engine) as session:
        return sessions.user_for(session, request)


@router.post("/hub/online")
def use_online(request: Request):
    if not pages._same_origin(request):
        return Response(status_code=403)
    user = _user(request)
    if user is None:
        return pages.to_login(request)
    if not instances.allowed(user):
        return RedirectResponse("/", 303)
    with Session(engine) as session:
        instances.create(session, user)
    return RedirectResponse("/hub/online/starting", 303)


@router.get("/hub/online/starting")
def starting_page(request: Request):
    user = _user(request)
    if user is None:
        return pages.to_login(request)
    return pages.starting()


@router.get("/hub/online/status")
async def status(request: Request):
    user = _user(request)
    if user is None:
        return JSONResponse({"detail": "Sign in first."}, 401)
    with Session(engine) as session:
        instance = instances.of(session, user)
    if instance is None or not instances.allowed(user):
        return {"ready": False, "problem": "There's no online Stackee for this account."}
    if await instances.ready(instance):
        return {"ready": True}
    problem = await run_in_threadpool(instances.start, instance)  # not running (stopped, or never made): start it
    return {"ready": False, "problem": f"Your Stackee couldn't start: {problem}" if problem else ""}
