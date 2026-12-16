"""Sign in with Google on the hub, with the hub's own Google app (a "Web application" OAuth client whose
redirect URI is <hub address>/hub/google/callback). Without HUB_GOOGLE_CLIENT_ID the button doesn't show.

Only the account's email, name and Google id are asked for (openid email profile), never Gmail or Drive:
those stay in each user's own Stackee."""

import base64
import hashlib
import secrets
from urllib.parse import urlencode

import httpx
from fastapi import Request

from .config import settings

AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN = "https://oauth2.googleapis.com/token"
USERINFO = "https://openidconnect.googleapis.com/v1/userinfo"
STATE_COOKIE = "stackee_hub_google"


class GoogleError(Exception):
    pass


def configured() -> bool:
    return bool(settings.google_client_id and settings.google_client_secret)


def redirect_uri(request: Request) -> str:
    base = settings.public_url.rstrip("/") if settings.public_url else str(request.base_url).rstrip("/")
    return f"{base}/hub/google/callback"


def start(request: Request) -> tuple[str, str]:
    """The Google page to send the browser to, and the value for the state cookie (state + PKCE verifier)."""
    state, verifier = secrets.token_urlsafe(24), secrets.token_urlsafe(48)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    query = urlencode({"client_id": settings.google_client_id, "redirect_uri": redirect_uri(request),
                       "response_type": "code", "scope": "openid email profile", "state": state,
                       "code_challenge": challenge, "code_challenge_method": "S256", "prompt": "select_account"})
    return f"{AUTHORIZE}?{query}", f"{state}.{verifier}"


async def finish(request: Request, code: str, state: str) -> dict:
    """Google's answer, checked: {sub, email, name}. Raises GoogleError."""
    saved = request.cookies.get(STATE_COOKIE, "")
    expected, _, verifier = saved.partition(".")
    if not code or not expected or not secrets.compare_digest(expected, state or ""):
        raise GoogleError("That sign-in link expired. Try again.")
    async with httpx.AsyncClient(timeout=15) as client:
        token = await client.post(TOKEN, data={
            "code": code, "client_id": settings.google_client_id, "client_secret": settings.google_client_secret,
            "redirect_uri": redirect_uri(request), "grant_type": "authorization_code", "code_verifier": verifier})
        if token.status_code != 200:
            raise GoogleError("Google didn't accept the sign-in. Try again.")
        access = token.json().get("access_token", "")
        info = await client.get(USERINFO, headers={"Authorization": f"Bearer {access}"})
    if info.status_code != 200:
        raise GoogleError("Google didn't share your account. Try again.")
    data = info.json()
    if not data.get("sub") or not data.get("email") or data.get("email_verified") is not True:
        raise GoogleError("That Google account has no confirmed email.")
    return {"sub": str(data["sub"]), "email": str(data["email"]).lower(), "name": str(data.get("name") or "")[:80]}
