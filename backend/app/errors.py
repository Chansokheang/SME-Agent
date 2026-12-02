"""Keeping Gagesite up when something unexpected goes wrong.

- Every unexpected error in a request becomes a plain JSON answer the web app can show (with a short
  reference to find it in the log), instead of a bare "Internal Server Error" the browser can't read.
- Errors in background threads and tasks are written to the log instead of vanishing.
- The log goes to the console and to data/logs/gagesite.log (rotated, so it never grows without end).
"""

import asyncio
import json
import logging
import sys
import threading
from logging.handlers import RotatingFileHandler
from uuid import uuid4

from .config import settings

log = logging.getLogger("gagesite")


def setup_logging() -> None:
    if log.handlers:
        return
    log.setLevel(logging.INFO)
    form = logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s")
    console = logging.StreamHandler(sys.stderr)
    console.setFormatter(form)
    log.addHandler(console)
    try:
        folder = settings.data_dir / "logs"
        folder.mkdir(parents=True, exist_ok=True)
        file = RotatingFileHandler(folder / "gagesite.log", maxBytes=2_000_000, backupCount=3, encoding="utf-8")
        file.setFormatter(form)
        log.addHandler(file)
    except OSError:
        log.warning("Couldn't open the log file; logging to the console only.")


def catch_background_errors(loop: asyncio.AbstractEventLoop) -> None:
    """Threads and tasks that fail log what happened; the server itself keeps running."""

    def on_thread_error(args: threading.ExceptHookArgs) -> None:
        if args.exc_type is SystemExit:
            return
        name = args.thread.name if args.thread else "?"
        log.error("Background work %s stopped with an error", name, exc_info=(args.exc_type, args.exc_value, args.exc_traceback))

    def on_task_error(_loop: asyncio.AbstractEventLoop, context: dict) -> None:
        error = context.get("exception")
        log.error("Background task error: %s", context.get("message", ""), exc_info=error if error else None)

    threading.excepthook = on_thread_error
    loop.set_exception_handler(on_task_error)


def mark_run_failed(run_id: str, message: str) -> None:
    """Last resort when finishing a run went wrong: never leave it showing as still working."""
    from sqlmodel import Session

    from .db import Run, engine, utcnow

    try:
        with Session(engine) as session:
            run = session.get(Run, run_id)
            if run and run.status == "running":
                run.status, run.error, run.finished_at = "failed", message, utcnow()
                session.add(run)
                session.commit()
    except Exception:
        log.exception("Couldn't mark run %s as failed", run_id)


class CatchAll:
    """ASGI middleware: an unexpected error in a request answers with JSON the web app can read.

    Added before CORSMiddleware so it sits inside it: the error answer still carries the CORS
    headers, and the browser shows the message instead of "Failed to fetch".
    """

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        started = False

        async def tracked_send(message):
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
            await send(message)

        try:
            await self.app(scope, receive, tracked_send)
        except Exception:
            ref = uuid4().hex[:8]
            log.exception("Unexpected error %s on %s %s", ref, scope.get("method"), scope.get("path"))
            if started:
                return  # the answer had already begun; nothing more can be sent on it
            body = json.dumps({
                "detail": f"Something went wrong on Gagesite's side (error {ref}). Nothing was lost: try again. "
                          "If it keeps happening, the backend log has the details.",
            }).encode()
            await send({"type": "http.response.start", "status": 500,
                        "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())]})
            await send({"type": "http.response.body", "body": body})
