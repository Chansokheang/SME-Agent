"""Signing in to a service: remote MCP servers that use a sign-in (OAuth) instead of a token, like
Notion, Linear, Vercel, Sentry or Kakao's PlayMCP.

The owner presses Sign in on the service; Stackee follows the MCP authorization spec:
1. Finds the service's sign-in server: the MCP server's protected-resource metadata (from its
   401 answer, or /.well-known/oauth-protected-resource), then that server's own metadata.
2. Registers Stackee with it as an app (dynamic client registration), once per address it is
   reached at, since the address the sign-in comes back to is part of the registration.
3. Opens the service's own sign-in page in a small window (PKCE, a one-time `state`). The owner
   signs in and allows access there: Stackee never sees their password.
4. The page comes back to /api/services/signin/callback with a code, which Stackee trades for a
   token. The token (and the one that renews it) is kept encrypted with the connector, renewed
   when it runs out, and reaches a run only as an environment variable (bot_mcp).
"""

import base64
import hashlib
import html
import json
import secrets
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import HTMLResponse
from sqlmodel import Session

from . import errors, google_app, kakao_app, secrets_store
from .db import Connector, engine, utcnow

router = APIRouter()

CALLBACK = "/api/services/signin/callback"
PENDING_FOR = 15 * 60  # seconds a sign-in window may stay open
RENEW_BEFORE = 120  # seconds before it runs out that a token is renewed
TIMEOUT = 15
_pending: dict[str, dict] = {}
_lock = threading.Lock()


class SignInError(Exception):
    """Why a service can't be signed in to, in plain words."""


# ---------- talking to the service ----------

def _call(url: str, data: dict | None = None, form: bool = False, headers: dict | None = None) -> tuple[int, dict, dict]:
    """(status, headers, JSON body) of a GET, or a POST of JSON or a form."""
    body, sent = None, {"Accept": "application/json", "User-Agent": "Stackee", **(headers or {})}
    if data is not None:
        if form:
            body = urllib.parse.urlencode(data).encode()
            sent["Content-Type"] = "application/x-www-form-urlencoded"
        else:
            body = json.dumps(data).encode()
            sent["Content-Type"] = "application/json"
    request = urllib.request.Request(url, data=body, headers=sent, method="POST" if data is not None else "GET")
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT) as r:
            raw, status, got = r.read(), r.status, dict(r.headers)
    except urllib.error.HTTPError as e:
        raw, status, got = e.read(), e.code, dict(e.headers or {})
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise SignInError(f"Stackee couldn't reach {urllib.parse.urlsplit(url).netloc}: {getattr(e, 'reason', e)}") from None
    try:
        found = json.loads(raw.decode("utf-8") or "{}")
    except ValueError:
        found = {}
    return status, got, found if isinstance(found, dict) else {}


def _resource_metadata(server: str) -> dict:
    """The MCP server's protected-resource metadata: which sign-in server it trusts."""
    places = []
    status, headers, _ = _call(server, {"jsonrpc": "2.0", "id": 1, "method": "ping"},
                               headers={"Accept": "application/json, text/event-stream"})
    challenge = next((v for k, v in headers.items() if k.lower() == "www-authenticate"), "")
    if 'resource_metadata="' in challenge:
        places.append(challenge.split('resource_metadata="', 1)[1].split('"', 1)[0])
    parts = urllib.parse.urlsplit(server)
    origin = f"{parts.scheme}://{parts.netloc}"
    path = parts.path.rstrip("/")
    if path:
        places.append(f"{origin}/.well-known/oauth-protected-resource{path}")
    places.append(f"{origin}/.well-known/oauth-protected-resource")
    for place in places:
        code, _, found = _call(place)
        if code == 200 and found.get("authorization_servers"):
            return found
    if status not in (401, 403):
        raise SignInError("This service doesn't ask for a sign-in. If it needs a token, add a key for it instead.")
    # Older servers: the sign-in server is the MCP server's own origin.
    return {"authorization_servers": [origin], "resource": server}


def _server_metadata(issuer: str) -> dict:
    parts = urllib.parse.urlsplit(issuer)
    origin, path = f"{parts.scheme}://{parts.netloc}", parts.path.rstrip("/")
    places = ([f"{origin}/.well-known/oauth-authorization-server{path}", f"{origin}/.well-known/openid-configuration{path}",
               f"{issuer.rstrip('/')}/.well-known/openid-configuration"] if path else [])
    places += [f"{origin}/.well-known/oauth-authorization-server", f"{origin}/.well-known/openid-configuration"]
    for place in places:
        code, _, found = _call(place)
        if code == 200 and found.get("authorization_endpoint") and found.get("token_endpoint"):
            return found
    raise SignInError("Stackee couldn't find this service's sign-in page.")


def discover(server: str) -> dict:
    """Where to sign in to a service: its endpoints, the scopes it asks for, and the resource it is."""
    resource = _resource_metadata(server)
    meta = _server_metadata(str(resource["authorization_servers"][0]))
    if "S256" not in (meta.get("code_challenge_methods_supported") or ["S256"]):
        raise SignInError("This service's sign-in isn't one Stackee can use safely (no PKCE).")
    return {
        "authorization_endpoint": meta["authorization_endpoint"],
        "token_endpoint": meta["token_endpoint"],
        "registration_endpoint": meta.get("registration_endpoint"),
        "scopes": resource.get("scopes_supported") or [],
        "resource": resource.get("resource") or server,
    }


# ---------- what's kept with the connector ----------

def _saved(c: Connector) -> dict:
    if not c.encrypted_oauth:
        return {}
    try:
        found = json.loads(secrets_store.decrypt(c.encrypted_oauth))
    except Exception:  # noqa: BLE001 - a key file that changed: sign in again
        return {}
    return found if isinstance(found, dict) else {}


def _save(connector_id: str, data: dict, changed: bool = True) -> None:
    """Keeps the sign-in. `changed` False: only renewed, which isn't a change the screens check again for."""
    with Session(engine) as session:
        c = session.get(Connector, connector_id)
        if not c:
            return
        c.encrypted_oauth = secrets_store.encrypt(json.dumps(data)) if data else ""
        if changed:
            c.updated_at = utcnow()
        session.add(c)
        session.commit()


def status(c: Connector) -> dict:
    """What the Services screens show: signed in or not, and which account (never the token)."""
    data = _saved(c)
    # Signed in when a run can get a token: one that can be renewed, or one that hasn't run out yet.
    expires = data.get("expires_at")
    usable = bool(data.get("refresh_token")) or bool(
        data.get("access_token") and (not isinstance(expires, (int, float)) or expires > time.time()))
    return {"signed_in": usable,
            "since": data.get("signed_in_at"), "account": data.get("account") or ""}


def account_of(answer: dict) -> str:
    """The Google address a sign-in was for, from the id token Google's token answer carries (asked for
    with the "email" scope). It came straight from Google over TLS, so its payload is read as is."""
    found = answer.get("id_token")
    if not isinstance(found, str) or found.count(".") != 2:
        return ""
    try:
        part = found.split(".")[1]
        claims = json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4)))
    except (ValueError, TypeError):
        return ""
    email = claims.get("email") if isinstance(claims, dict) else None
    return email.strip()[:120] if isinstance(email, str) and "@" in email else ""


def named_for(name: str, account: str) -> str:
    """A Google connector's name with its account, so two mailboxes read apart: "Gmail (you@gmail.com)"."""
    base = name.split(" (")[0].strip() or name
    return f"{base} ({account})"[:60] if account else name


# url -> (what it asks of a caller, checked at): "open" (nothing), "signin" (a sign-in Stackee can
# use) or "token" (it turns callers away but has no sign-in an app can register for, like GitHub's).
_asks: dict[str, tuple[str, float]] = {}
ASK_FOR = 6 * 3600  # seconds an answer is kept
ASK_AGAIN = 300  # seconds before a server that didn't answer is asked again


def _google(c: Connector) -> list[str] | None:
    """The access a Google service asks for, when the connector is one of Google's own MCP servers.
    They sign in with the owner's Google app (google_app.py), not one Stackee registers itself."""
    if c.transport not in ("http", "sse") or json.loads(c.keys or "[]"):
        return None
    return google_app.scopes_for(urllib.parse.urlsplit(c.url).hostname or "")


def _remote_keyless(c: Connector) -> bool:
    host = (urllib.parse.urlsplit(c.url).hostname or "").lower()
    return c.transport in ("http", "sse") and not json.loads(c.keys or "[]") and host not in ("127.0.0.1", "localhost")


def _probe(url: str) -> None:
    """Whether the server turns away a caller with no token (401/403). One that answers anyone
    (even if it also offers a sign-in, like Context7) works for bots as it is."""
    kind, keep = "open", ASK_FOR
    try:
        status, _, _ = _call(url, {"jsonrpc": "2.0", "id": 1, "method": "ping"},
                             headers={"Accept": "application/json, text/event-stream"})
        keep = ASK_FOR if status < 500 else ASK_AGAIN
        if status in (401, 403):
            kind = "signin"
            try:
                # A sign-in Stackee can use needs a page to sign in on and a way to register as an app.
                kind = "signin" if discover(url)["registration_endpoint"] else "token"
            except SignInError as e:
                if str(e).startswith("Stackee couldn't reach"):
                    keep = ASK_AGAIN
                else:
                    kind = "token"
    except SignInError:
        keep = ASK_AGAIN  # not reached: ask again soon
    _asks[url] = (kind, time.time() - ASK_FOR + keep)


def check(connectors: list[Connector]) -> None:
    """Asks the servers not checked lately, all at once (a few seconds at most)."""
    now = time.time()
    due = {c.url for c in connectors if _remote_keyless(c) and not _google(c) and now - _asks.get(c.url, ("open", 0.0))[1] > ASK_FOR}
    if not due:
        return
    threads = [threading.Thread(target=_probe, args=(u,), daemon=True) for u in due]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=6)


def can_sign_in(c: Connector) -> bool:
    """A remote service with no token to type in that asks for a sign-in instead (OAuth). Public
    servers that need neither, and Figma's desktop app on this computer, don't."""
    if kakao_app.is_kakao(c):  # Stackee's KakaoTalk service signs in with the owner's Kakao app
        return True
    if not _remote_keyless(c):
        return False
    if _google(c) or status(c)["signed_in"]:
        return True
    check([c])
    return _asks.get(c.url, ("open", 0.0))[0] == "signin"


def needs_token(c: Connector) -> bool:
    """A remote service with no token set up that turns callers away, and whose sign-in other apps
    can't register for (GitHub's, for one): it takes a token instead, pasted on its connector."""
    if not _remote_keyless(c) or _google(c) or status(c)["signed_in"]:
        return False
    check([c])
    return _asks.get(c.url, ("open", 0.0))[0] == "token"


# ---------- signing in ----------

def _base(request: Request) -> str:
    """Stackee's address as the owner's browser reaches it (this computer, or the phone link)."""
    proto = (request.headers.get("x-forwarded-proto") or request.url.scheme).split(",")[0].strip()
    host = (request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc).split(",")[0].strip()
    return f"{proto}://{host}"


def _loopback(url: str) -> bool:
    return (urllib.parse.urlsplit(url).hostname or "") in ("localhost", "127.0.0.1", "::1")


def start(c: Connector, request: Request) -> str:
    """The service's sign-in page for this connector, ready to open in a small window."""
    if not can_sign_in(c):
        raise SignInError("This service doesn't use a sign-in.")
    if _google(c):
        return _start_google(c, request)
    if kakao_app.is_kakao(c):
        return _start_kakao(c, request)
    found = discover(c.url)
    redirect = _base(request) + CALLBACK
    data = _saved(c)
    client = data.get("client") if isinstance(data.get("client"), dict) else {}
    if client.get("redirect") != redirect or client.get("token_endpoint") != found["token_endpoint"]:
        if not found["registration_endpoint"]:
            raise SignInError("This service only lets apps it already knows sign in, so Stackee can't connect to it this way.")
        code, _, made = _call(found["registration_endpoint"], {
            "client_name": "Stackee", "redirect_uris": [redirect], "grant_types": ["authorization_code", "refresh_token"],
            "response_types": ["code"], "token_endpoint_auth_method": "none"})
        if code not in (200, 201) or not made.get("client_id"):
            detail = made.get("error_description") or made.get("error") or f"answer {code}"
            raise SignInError(f"The service didn't let Stackee register for its sign-in ({detail}).")
        client = {"id": made["client_id"], "secret": made.get("client_secret") or "", "redirect": redirect,
                  "token_endpoint": found["token_endpoint"]}
        _save(c.id, {**data, "client": client})
    verifier = secrets.token_urlsafe(48)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    state = secrets.token_urlsafe(32)
    with _lock:
        now = time.time()
        for old in [s for s, p in _pending.items() if now - p["at"] > PENDING_FOR]:
            _pending.pop(old, None)
        _pending[state] = {"connector": c.id, "verifier": verifier, "redirect": redirect, "at": now,
                           "resource": found["resource"], "scopes": found["scopes"]}
    query = {"response_type": "code", "client_id": client["id"], "redirect_uri": redirect, "state": state,
             "code_challenge": challenge, "code_challenge_method": "S256", "resource": found["resource"]}
    if found["scopes"]:
        query["scope"] = " ".join(str(s) for s in found["scopes"])
    joiner = "&" if "?" in found["authorization_endpoint"] else "?"
    return found["authorization_endpoint"] + joiner + urllib.parse.urlencode(query)


def _start_google(c: Connector, request: Request) -> str:
    """Google's sign-in page for one of its services, with the owner's own Google app."""
    found = google_app.client()
    if not found:
        raise SignInError("Add your Google app first: Google only lets in apps "
                          "registered with it, so Stackee signs in to Google with yours.")
    app, stackees = found
    redirect = _base(request) + CALLBACK
    if stackees and not _loopback(redirect):
        # Stackee's app is a desktop one: Google sends the sign-in back only to this computer.
        raise SignInError("Sign in to Google on the computer Stackee runs on, then it works from your phone too.")
    data = _saved(c)
    client = {"id": app["id"], "secret": app["secret"], "redirect": redirect, "token_endpoint": google_app.TOKEN}
    if data.get("client") != client:
        _save(c.id, {**data, "client": client})
    verifier = secrets.token_urlsafe(48)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    state = secrets.token_urlsafe(32)
    # openid + email: which Google account this is, so several mailboxes are told apart.
    scopes = [*(_google(c) or []), "openid", "email"]
    with _lock:
        now = time.time()
        for old in [s for s, p in _pending.items() if now - p["at"] > PENDING_FOR]:
            _pending.pop(old, None)
        _pending[state] = {"connector": c.id, "verifier": verifier, "redirect": redirect, "at": now,
                           "resource": "", "scopes": scopes}
    # offline + consent: Google gives a renewal token, so the owner signs in once, not every hour.
    query = {"response_type": "code", "client_id": app["id"], "redirect_uri": redirect, "state": state,
             "code_challenge": challenge, "code_challenge_method": "S256", "scope": " ".join(scopes),
             "access_type": "offline", "prompt": "consent", "include_granted_scopes": "true"}
    return google_app.AUTHORIZE + "?" + urllib.parse.urlencode(query)


def _start_kakao(c: Connector, request: Request) -> str:
    """Kakao Login with the owner's own Kakao app: messages, the friends list and the profile name."""
    found = kakao_app.client(c)
    if not found:
        raise SignInError("Add your Kakao app's REST API key first (Manage, then Settings).")
    app, stackees = found
    redirect = _base(request) + CALLBACK
    if stackees and not _loopback(redirect):
        # Stackee's app has this computer's address registered for the sign-in to come back to.
        raise SignInError("Sign in to Kakao on the computer Stackee runs on, then it works from your phone too.")
    data = _saved(c)
    client = {"id": app["id"], "secret": app["secret"], "redirect": redirect, "token_endpoint": kakao_app.TOKEN}
    if data.get("client") != client:
        _save(c.id, {**data, "client": client})
    state = secrets.token_urlsafe(32)
    with _lock:
        now = time.time()
        for old in [s for s, p in _pending.items() if now - p["at"] > PENDING_FOR]:
            _pending.pop(old, None)
        _pending[state] = {"connector": c.id, "verifier": "", "redirect": redirect, "at": now,
                           "resource": "", "scopes": kakao_app.SCOPES}
    query = {"response_type": "code", "client_id": app["id"], "redirect_uri": redirect, "state": state,
             "scope": ",".join(kakao_app.SCOPES)}
    return kakao_app.AUTHORIZE + "?" + urllib.parse.urlencode(query)


def _tokens(answer: dict, before: dict) -> dict:
    expires = answer.get("expires_in")
    return {**before, "access_token": answer["access_token"],
            "refresh_token": answer.get("refresh_token") or before.get("refresh_token") or "",
            "expires_at": time.time() + float(expires) if isinstance(expires, (int, float)) else None}


def finish(state: str, code: str) -> str:
    """The sign-in came back: trade its code for a token. Returns the connector's name."""
    with _lock:
        pending = _pending.pop(state, None)
    if not pending or time.time() - pending["at"] > PENDING_FOR:
        raise SignInError("This sign-in window is too old. Close it and press Sign in again.")
    with Session(engine) as session:
        c = session.get(Connector, pending["connector"])
        if not c:
            raise SignInError("That service was removed.")
        name, data, url, google, kakao = c.name, _saved(c), c.url, bool(_google(c)), kakao_app.is_kakao(c)
    client = data.get("client") or {}
    form = {"grant_type": "authorization_code", "code": code, "redirect_uri": pending["redirect"],
            "client_id": client.get("id", "")}
    if pending["verifier"]:
        form["code_verifier"] = pending["verifier"]
    if pending["resource"]:
        form["resource"] = pending["resource"]
    if client.get("secret"):
        form["client_secret"] = client["secret"]
    status_code, _, answer = _call(client.get("token_endpoint", ""), form, form=True)
    if status_code != 200 or not answer.get("access_token"):
        raise SignInError(f"The service didn't finish the sign-in ({answer.get('error_description') or answer.get('error') or status_code}).")
    account = (kakao_app.nickname(answer["access_token"]) if kakao else account_of(answer)) or data.get("account") or ""
    _save(pending["connector"], {**_tokens(answer, data), "resource": pending["resource"],
                                 "signed_in_at": utcnow().isoformat(), **({"account": account} if account else {})})
    if account:
        with Session(engine) as session:
            c = session.get(Connector, pending["connector"])
            if c and c.name != named_for(c.name, account):
                c.name = named_for(c.name, account)
                session.add(c)
                session.commit()
                name = c.name
    if google:  # the empty entries earlier tries left for this service go
        from . import connectors

        connectors.drop_unfinished(url, pending["connector"])
    return name


def token(c: Connector) -> str | None:
    """A token for a run, renewed first when it is about to run out. None: not signed in (or the
    renewal failed, so the owner has to sign in again)."""
    data = _saved(c)
    if not data.get("access_token"):
        return None
    expires = data.get("expires_at")
    if not expires or expires - time.time() > RENEW_BEFORE:
        return data["access_token"]
    client = data.get("client") or {}
    if not data.get("refresh_token") or not client.get("token_endpoint"):
        return data["access_token"] if expires > time.time() else None  # can't renew: used while it lasts
    form = {"grant_type": "refresh_token", "refresh_token": data["refresh_token"], "client_id": client.get("id", "")}
    if data.get("resource"):
        form["resource"] = data["resource"]
    if client.get("secret"):
        form["client_secret"] = client["secret"]
    try:
        code, _, answer = _call(client["token_endpoint"], form, form=True)
    except SignInError:
        return data["access_token"] if expires > time.time() else None
    if code != 200 or not answer.get("access_token"):
        errors.log.warning("Renewing the sign-in to %s failed (%s)", c.name, answer.get("error") or code)
        if code in (400, 401) or answer.get("error") in ("invalid_grant", "invalid_client", "unauthorized_client"):
            _save(c.id, {k: v for k, v in data.items() if k in ("client", "account")})  # signed out: sign in again
            return None
        # The service had a passing trouble (busy, down): the sign-in stays, and is renewed next time.
        return data["access_token"] if expires > time.time() else None
    data = _tokens(answer, data)
    _save(c.id, data, changed=False)
    return data["access_token"]


# ---------- routes ----------

@router.post("/api/services/{connector_id}/signin")
def sign_in(connector_id: str, request: Request):
    """The service's sign-in page, to open in a small window."""
    with Session(engine) as session:
        c = session.get(Connector, connector_id)
        if not c:
            raise HTTPException(404, "That service was removed")
    try:
        return {"url": start(c, request)}
    except SignInError as e:
        raise HTTPException(400, str(e)) from None


@router.delete("/api/services/{connector_id}/signin")
def sign_out(connector_id: str):
    """Forget the sign-in (Stackee's own copy; the owner can also remove Stackee in the service's settings)."""
    with Session(engine) as session:
        c = session.get(Connector, connector_id)
        if not c:
            raise HTTPException(404, "That service was removed")
        client = _saved(c).get("client")
    _save(connector_id, {"client": client} if client else {})
    return {"ok": True}


def _page(title: str, text: str, ok: bool) -> HTMLResponse:
    """The small window's last page: it tells the Services screen and closes itself."""
    message = json.dumps({"type": "stackee:service-signin", "ok": ok})
    return HTMLResponse(f"""<!doctype html><meta charset="utf-8"><title>{html.escape(title)}</title>
<body style="font:14px system-ui,sans-serif;display:grid;place-items:center;height:90vh;margin:0;color:#111">
<div style="max-width:340px;text-align:center"><p style="font-weight:600;font-size:16px">{html.escape(title)}</p>
<p style="color:#555">{html.escape(text)}</p></div>
<script>try{{window.opener&&window.opener.postMessage({message},"*")}}catch(e){{}}{"setTimeout(function(){window.close()},1200)" if ok else ""}</script>
</body>""", status_code=200 if ok else 400)


@router.get(CALLBACK)
def callback(state: str = "", code: str = "", error: str = "", error_description: str = ""):
    if state == kakao_app.INVITE:  # a friend's one-time OK: Kakao has it now, and Stackee keeps nothing
        if error:
            return _page("Not allowed", "You didn't allow it. You can close this window.", False)
        return _page("Thanks, you're all set", "Your friend can now send you KakaoTalk messages from Stackee. You can close this window.", True)
    if error:
        reason = "You didn't allow access." if error == "access_denied" else (error_description or error)
        with _lock:
            _pending.pop(state, None)
        return _page("Not signed in", f"{reason} You can close this window and try again.", False)
    try:
        name = finish(state, code)
    except SignInError as e:
        return _page("Not signed in", str(e), False)
    return _page(f"Signed in to {name}", "You can close this window. Your bots can use it now.", True)
