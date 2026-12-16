"""The hub's signature on each API request it passes to a user's Stackee: which user, when, and an HMAC over
those and the request line, with the secret that Stackee shares with the hub. Stackee checks it
(backend/app/hub_trust.py, the same formula), so nobody can reach a hosted Stackee around the hub."""

import hashlib
import hmac
import time

USER, TIME, SIG = "x-stackee-hub-user", "x-stackee-hub-time", "x-stackee-hub-sig"
PREFIX = "x-stackee-hub-"


def signature(secret: str, user: str, stamp: str, method: str, path: str) -> str:
    message = f"{user}\n{stamp}\n{method.upper()}\n{path}".encode()
    return hmac.new(secret.encode(), message, hashlib.sha256).hexdigest()


def headers(secret: str, user: str, method: str, path: str, now: float | None = None) -> dict[str, str]:
    stamp = str(int(now if now is not None else time.time()))
    return {USER: user, TIME: stamp, SIG: signature(secret, user, stamp, method, path)}
