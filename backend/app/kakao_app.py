"""KakaoTalk with a Kakao app (Kakao Developers): Stackee's own, set in .env (STACKEE_KAKAO_REST_API_KEY,
STACKEE_KAKAO_CLIENT_SECRET), so the owner just signs in; or the owner's own, its REST API key and client
secret kept on the KakaoTalk connector (that one wins). The owner signs in with Kakao Login (service_signin)
to allow messages and the friends list. Bots send through kakao_mcp.py with that sign-in.

Kakao lets a friend get messages only once they signed in to the same app themselves, and, before Kakao
approves the app for friend messages, only if they are a member of its team. The invite link here is that
one-time sign-in for a friend: Stackee keeps nothing of theirs, Kakao just records their OK.
"""

import json
import re
import urllib.error
import urllib.parse
import urllib.request

from fastapi import APIRouter, HTTPException, Request
from sqlmodel import Session

from .config import settings
from .db import Connector, engine

router = APIRouter()

AUTHORIZE = "https://kauth.kakao.com/oauth/authorize"
TOKEN = "https://kauth.kakao.com/oauth/token"
API = "https://kapi.kakao.com"
COMMAND = "stackee-kakao"
SCOPES = ["talk_message", "friends", "profile_nickname"]
FRIEND_SCOPES = ["talk_message", "friends"]
INVITE = "stackee-kakao-invite"  # the state a friend's invite comes back with: nothing to trade or keep


def is_kakao(c: Connector) -> bool:
    return c.transport == "stdio" and (re.findall(r"\S+", c.command or "") or [""])[0] == COMMAND


def builtin() -> dict | None:
    """Stackee's own Kakao app from .env, or None when it isn't set."""
    key = settings.stackee_kakao_rest_api_key.strip()
    return {"id": key, "secret": settings.stackee_kakao_client_secret.strip()} if key else None


def client(c: Connector) -> tuple[dict, bool] | None:
    """The app a KakaoTalk sign-in uses: (app, is Stackee's own). The owner's own, on the connector, wins."""
    from . import connectors

    held = connectors.values_of(c)
    key = (held.get("KAKAO_REST_API_KEY") or "").strip()
    if key:
        return {"id": key, "secret": (held.get("KAKAO_CLIENT_SECRET") or "").strip()}, False
    found = builtin()
    return (found, True) if found else None


def app_of(c: Connector) -> dict | None:
    found = client(c)
    return found[0] if found else None


def _get(path: str, token: str, query: dict | None = None) -> dict:
    url = API + path + ("?" + urllib.parse.urlencode(query) if query else "")
    request = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}"})
    with urllib.request.urlopen(request, timeout=15) as answer:
        return json.loads(answer.read().decode("utf-8") or "{}")


def nickname(token: str) -> str:
    """The Kakao profile name a sign-in was for, so the connector reads "KakaoTalk (name)"."""
    try:
        me = _get("/v2/user/me", token)
    except (urllib.error.URLError, TimeoutError, ValueError):
        return ""
    found = ((me.get("kakao_account") or {}).get("profile") or {}).get("nickname") or (me.get("properties") or {}).get("nickname")
    return str(found).strip()[:40] if found else ""


def invite_url(c: Connector, redirect: str) -> str:
    app = app_of(c)
    if not app:
        raise ValueError("Add your Kakao app's REST API key first.")
    return AUTHORIZE + "?" + urllib.parse.urlencode({
        "response_type": "code", "client_id": app["id"], "redirect_uri": redirect, "state": INVITE,
        "scope": ",".join(FRIEND_SCOPES)})


@router.get("/api/kakao-app")
def kakao_app_view():
    """Whether Stackee's own Kakao app is set, so connecting KakaoTalk is one button."""
    return {"builtin": builtin() is not None}


@router.get("/api/services/{connector_id}/kakao")
def friends(connector_id: str, request: Request):
    """For KakaoTalk's Manage window: the friend invite link, and the friends who can get messages now."""
    from . import service_signin

    with Session(engine) as session:
        c = session.get(Connector, connector_id)
        if not c or not is_kakao(c):
            raise HTTPException(404, "That KakaoTalk connection was removed")
    redirect = service_signin._base(request) + service_signin.CALLBACK
    try:
        invite = invite_url(c, redirect)
    except ValueError as e:
        return {"invite": "", "friends": [], "problem": str(e), "redirect": redirect}
    token = service_signin.token(c)
    if not token:
        return {"invite": invite, "friends": [], "problem": "Sign in with Kakao first.", "redirect": redirect}
    try:
        found = _get("/v1/api/talk/friends", token, {"limit": 100, "friend_order": "nickname"})
    except urllib.error.HTTPError as e:
        try:
            said = json.loads(e.read().decode("utf-8") or "{}")
        except ValueError:
            said = {}
        problem = ("Kakao hasn't allowed the friends list for this app yet: switch on the friends list and "
                   "message consent items, then sign in again." if said.get("code") == -402
                   else f"Kakao said no ({said.get('msg') or e.code}).")
        return {"invite": invite, "friends": [], "problem": problem, "redirect": redirect}
    except (urllib.error.URLError, TimeoutError, ValueError):
        return {"invite": invite, "friends": [], "problem": "Couldn't reach Kakao.", "redirect": redirect}
    names = [f.get("profile_nickname") or "" for f in found.get("elements") or [] if f.get("uuid")]
    return {"invite": invite, "friends": names, "problem": "", "redirect": redirect}
