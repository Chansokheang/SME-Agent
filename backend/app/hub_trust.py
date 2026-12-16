"""Stackee behind the hub (hub/: accounts for the public): with HUB_SECRET set, every request must come
through the hub, signed for the user it is from (hub/app/signing.py, the same formula), or from this
computer itself (the owner opening localhost, and the PC connector, which only talks to localhost).
Without HUB_SECRET nothing changes: Stackee works as it always has.
"""

import hashlib
import hmac
import time

from fastapi import Request
from fastapi.responses import JSONResponse

from .config import settings

USER, TIME, SIG = "x-stackee-hub-user", "x-stackee-hub-time", "x-stackee-hub-sig"
MAX_SKEW = 120  # seconds a signature stays good: the hub signs each request as it passes it on
LOOPBACK = {"127.0.0.1", "::1", "localhost"}


def signature(secret: str, user: str, stamp: str, method: str, path: str) -> str:
    message = f"{user}\n{stamp}\n{method.upper()}\n{path}".encode()
    return hmac.new(secret.encode(), message, hashlib.sha256).hexdigest()


def problem(secret: str, request: Request, now: float | None = None) -> str | None:
    """Why this request may not come in, or None."""
    sig = request.headers.get(SIG)
    if sig is None:
        host = request.client.host if request.client else ""
        return None if host in LOOPBACK else "Open Stackee through its hub."
    user, stamp = request.headers.get(USER, ""), request.headers.get(TIME, "")
    try:
        age = abs((now if now is not None else time.time()) - int(stamp))
    except ValueError:
        return "The hub's signature is unreadable."
    if not user or age > MAX_SKEW:
        return "The hub's signature is too old."
    expected = signature(secret, user, stamp, request.method, request.url.path)
    return None if hmac.compare_digest(expected, sig) else "The hub's signature doesn't match."


async def middleware(request: Request, call_next):
    secret = settings.hub_secret
    if secret and (why := problem(secret, request)):
        return JSONResponse({"detail": why}, status_code=401)
    return await call_next(request)
