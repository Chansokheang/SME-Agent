"""Passing a signed-in user's request on to their own Stackee, and its answer back, as a stream: live run
updates (server-sent events) arrive as they happen, and big downloads never sit in the hub's memory.

What the user's browser sent that only the hub should see stays here: the hub's session cookie, and any
`x-stackee-hub-*` header (only the hub may say which user a request is from: signing.py)."""

from http.cookies import SimpleCookie

import httpx
from fastapi import Request
from fastapi.responses import HTMLResponse, Response, StreamingResponse
from starlette.background import BackgroundTask

from . import sessions, signing

# Headers about one hop of the connection, never passed on.
HOP = {"connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailer", "trailers",
       "transfer-encoding", "upgrade", "host", "content-length"}

_client: httpx.AsyncClient | None = None


def client() -> httpx.AsyncClient:
    global _client
    if _client is None:
        # No read timeout: a run's live stream stays open for as long as the run goes on.
        _client = httpx.AsyncClient(timeout=httpx.Timeout(None, connect=10), follow_redirects=False)
    return _client


async def close() -> None:
    global _client
    if _client is not None:
        await _client.aclose()
        _client = None


def _cookie_without_hub(value: str) -> str | None:
    jar = SimpleCookie()
    try:
        jar.load(value)
    except Exception:  # noqa: BLE001 - a cookie header we can't read is dropped, never passed on half-read
        return None
    kept = [f"{k}={m.value}" for k, m in jar.items() if k != sessions.COOKIE]
    return "; ".join(kept) or None


def request_headers(request: Request) -> list[tuple[str, str]]:
    out = []
    for name, value in request.headers.items():
        low = name.lower()
        if low in HOP or low.startswith(signing.PREFIX):
            continue
        if low == "cookie":
            value = _cookie_without_hub(value)
            if value is None:
                continue
        out.append((name, value))
    host = request.headers.get("host", "")
    out += [("x-forwarded-host", host), ("x-forwarded-proto", request.url.scheme),
            ("x-forwarded-for", request.client.host if request.client else "")]
    return out


def unreachable() -> HTMLResponse:
    return HTMLResponse(
        "<!doctype html><meta charset=utf-8><title>Stackee isn't answering</title><body style=\"font:15px system-ui;"
        "display:grid;place-items:center;min-height:90vh\"><div><h1 style=\"font-size:20px\">Your Stackee isn't "
        "answering</h1><p>The computer it runs on may be off or restarting. Try again in a moment.</p></div>",
        status_code=502)


async def forward(request: Request, base: str, user_id: str, secret: str = "") -> Response:
    """Sends the request to `base` (the user's Stackee, or the web app) and streams the answer back. With a
    secret, the request carries the hub's signature for this user."""
    path = request.url.path
    url = base.rstrip("/") + path + (f"?{request.url.query}" if request.url.query else "")
    headers = request_headers(request)
    if secret:
        headers += list(signing.headers(secret, user_id, request.method, path).items())
    upstream = client().build_request(request.method, url, headers=headers, content=request.stream())
    try:
        answer = await client().send(upstream, stream=True)
    except httpx.RequestError:
        return unreachable()
    out = StreamingResponse(answer.aiter_raw(), status_code=answer.status_code,
                            background=BackgroundTask(answer.aclose))
    out.raw_headers = [(k, v) for k, v in answer.headers.raw if k.decode("latin-1").lower() not in HOP]
    out.headers["x-accel-buffering"] = "no"  # streams pass through any proxy in front unbuffered
    return out
