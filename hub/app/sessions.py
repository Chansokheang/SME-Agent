"""Sign-in sessions: a random token in an HttpOnly cookie, and only its sha256 in the database, so a copy
of the database signs no one in. Signing out deletes the row."""

import hashlib
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import Request
from sqlmodel import Session, select

from .db import HubSession, User, utcnow

COOKIE = "stackee_hub"
DAYS = 30


def _key(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _aware(moment: datetime) -> datetime:
    return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)


def create(session: Session, user_id: str) -> str:
    """A new session for this user; returns the cookie's token."""
    token = secrets.token_urlsafe(32)
    session.add(HubSession(id=_key(token), user_id=user_id, expires_at=utcnow() + timedelta(days=DAYS)))
    session.commit()
    return token


def user_for(session: Session, request: Request) -> User | None:
    token = request.cookies.get(COOKIE)
    if not token:
        return None
    row = session.get(HubSession, _key(token))
    if row is None:
        return None
    now = utcnow()
    if _aware(row.expires_at) <= now:
        session.delete(row)
        session.commit()
        return None
    if now - _aware(row.last_seen) > timedelta(hours=1):  # sliding: a used session stays signed in
        row.last_seen, row.expires_at = now, now + timedelta(days=DAYS)
        session.add(row)
        session.commit()
    return session.get(User, row.user_id)


def end(session: Session, request: Request) -> None:
    token = request.cookies.get(COOKIE)
    row = session.get(HubSession, _key(token)) if token else None
    if row:
        session.delete(row)
        session.commit()


def end_all(session: Session, user_id: str) -> None:
    for row in session.exec(select(HubSession).where(HubSession.user_id == user_id)).all():
        session.delete(row)
    session.commit()
