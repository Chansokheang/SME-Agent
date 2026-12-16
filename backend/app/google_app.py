"""The Google app Stackee signs in to Google's services with (Gmail, Drive, Calendar, Docs, Sheets,
Slides, Tasks), whose official MCP servers only let in apps registered with Google.

Two kinds: Stackee's own (builtin(): a "Desktop app" client set once in .env by whoever runs Stackee, so
owners just press Sign in with Google), or the owner's own, below, which wins when they add one.

The owner makes the app once in Google Cloud (Stackee never does it for them) and pastes its client ID
and secret here. They're kept encrypted in data/ (never in git, never shown again); every Google
service connector signs in with them (service_signin.py), each asking only for its own access.
"""

import json
import re

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from . import secrets_store
from .config import settings

router = APIRouter()

AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN = "https://oauth2.googleapis.com/token"

# Google's MCP servers (developers.google.com/workspace/guides/configure-mcp-servers): the access each asks for.
_DRIVE = ["https://www.googleapis.com/auth/drive.readonly", "https://www.googleapis.com/auth/drive.file"]
SCOPES = {
    "gmailmcp.googleapis.com": ["https://www.googleapis.com/auth/gmail.readonly",
                                "https://www.googleapis.com/auth/gmail.compose",
                                "https://www.googleapis.com/auth/gmail.modify"],
    "drivemcp.googleapis.com": _DRIVE,
    "docsmcp.googleapis.com": [*_DRIVE, "https://www.googleapis.com/auth/documents.readonly",
                               "https://www.googleapis.com/auth/documents"],
    "sheetsmcp.googleapis.com": [*_DRIVE, "https://www.googleapis.com/auth/spreadsheets.readonly",
                                 "https://www.googleapis.com/auth/spreadsheets"],
    "slidesmcp.googleapis.com": [*_DRIVE, "https://www.googleapis.com/auth/presentations.readonly",
                                 "https://www.googleapis.com/auth/presentations"],
    "calendarmcp.googleapis.com": ["https://www.googleapis.com/auth/calendar.calendarlist.readonly",
                                   "https://www.googleapis.com/auth/calendar.events.freebusy",
                                   "https://www.googleapis.com/auth/calendar.events.readonly",
                                   "https://www.googleapis.com/auth/calendar.events"],
    "tasksmcp.googleapis.com": ["https://www.googleapis.com/auth/tasks.readonly",
                                "https://www.googleapis.com/auth/tasks"],
}

CLIENT_ID = re.compile(r"^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$")


def _file():
    return settings.data_dir / "google-app.enc"


def get() -> dict | None:
    """{"id", "secret"} of the owner's Google app, or None before they add it."""
    path = _file()
    if not path.exists():
        return None
    try:
        found = json.loads(secrets_store.decrypt(path.read_text(encoding="utf-8").strip()))
    except Exception:  # noqa: BLE001 - a key that changed: the owner pastes it again
        return None
    return found if isinstance(found, dict) and found.get("id") and found.get("secret") else None


def builtin() -> dict | None:
    """Stackee's own Google app from .env, or None when it isn't set (or isn't a Google client ID)."""
    client_id = settings.stackee_google_client_id.strip()
    secret = settings.stackee_google_client_secret.strip()
    return {"id": client_id, "secret": secret} if CLIENT_ID.match(client_id) and secret else None


def client() -> tuple[dict, bool] | None:
    """The app a Google sign-in uses: (app, is Stackee's own). The owner's own wins when they added one."""
    own = get()
    if own:
        return own, False
    found = builtin()
    return (found, True) if found else None


def save(client_id: str, secret: str) -> None:
    path = _file()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(secrets_store.encrypt(json.dumps({"id": client_id, "secret": secret})), encoding="utf-8")


def forget() -> None:
    _file().unlink(missing_ok=True)


def scopes_for(host: str) -> list[str] | None:
    """The access a Google MCP server needs, or None for any other address."""
    return SCOPES.get((host or "").lower())


# ---------- routes ----------

class AppBody(BaseModel):
    client_id: str = Field(min_length=10, max_length=200)
    client_secret: str = Field(min_length=6, max_length=200)


def _view(request: Request) -> dict:
    from .service_signin import CALLBACK, _base

    app = get()
    return {"set": bool(app), "client_id": app["id"] if app else "",
            # Stackee's own app is set: Sign in with Google works with no setup ("ready").
            "builtin": bool(builtin()), "ready": bool(app or builtin()),
            # The address to add under "Authorized redirect URIs" in Google Cloud.
            "redirect": _base(request) + CALLBACK}


@router.get("/api/google-app")
def google_app(request: Request):
    return _view(request)


@router.put("/api/google-app")
def set_google_app(body: AppBody, request: Request):
    client_id, secret = body.client_id.strip(), body.client_secret.strip()
    if not CLIENT_ID.match(client_id):
        raise HTTPException(400, "That isn't a Google client ID. It ends in .apps.googleusercontent.com.")
    if CLIENT_ID.match(secret) or " " in secret:
        raise HTTPException(400, "That isn't the client secret. Copy the secret shown next to the client ID.")
    save(client_id, secret)
    return _view(request)


@router.delete("/api/google-app")
def remove_google_app(request: Request):
    forget()
    return _view(request)
