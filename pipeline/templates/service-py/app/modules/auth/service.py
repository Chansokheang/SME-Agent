"""Sign-in rules. Takes plain values and a database session, raises core.errors; knows nothing
about HTTP (no Request, no HTTPException), so any router, script or test can call it.

- Wrong passwords are counted per account: MAX_LOGIN_FAILURES in a row lock it for LOCK_MINUTES,
  and per-account attempts are throttled on top of the per-address limit on the route.
- The answer never says whether the email exists.
- Refresh tokens rotate: each one works once. A used token presented again after the grace period
  means it was copied, so the whole sign-in (its family) is revoked.
- Every sign-in event is written to the audit log.

`ctx` is the audit context from the router: {"ip", "user_agent"} (api/deps.py)."""

import datetime as dt
import math
import uuid

from sqlalchemy.orm import Session

from ...core.config import get_settings
from ...core.errors import BadInput, Locked, NotFound, Unauthorized
from ...core.password_policy import password_problem
from ...core.security import (
    access_seconds,
    as_utc,
    check_password,
    hash_password,
    hash_token,
    new_refresh_token,
    now,
    sign_access_token,
)
from ...core.throttle import hit
from ..audit import service as audit
from ..users import repository as users
from . import repository
from .models import RefreshToken
from .schemas import SessionOut, UserOut

# Two tabs refreshing at the same moment both present the same token: that is not theft.
REUSE_GRACE = dt.timedelta(seconds=30)
WRONG = "Email or password is incorrect"


def _out(user) -> UserOut:
    return UserOut(id=str(user.id), email=user.email, name=getattr(user, "name", None),
                   role=getattr(user, "role", None) or "user")


def _as(ctx: dict, actor_id: object) -> dict:
    return {**ctx, "actor_id": actor_id}


def _issue(db: Session, user, ctx: dict, family: str | None = None) -> SessionOut:
    token, token_hash, expires = new_refresh_token()
    repository.create(db, RefreshToken(token_hash=token_hash, family=family or str(uuid.uuid4()), user_id=user.id,
                                       expires_at=expires, ip=ctx.get("ip"),
                                       user_agent=(ctx.get("user_agent") or "")[:300] or None))
    out = _out(user)
    return SessionOut(accessToken=sign_access_token(out.id, out.role), refreshToken=token,
                      expiresIn=access_seconds(), refreshExpiresAt=expires.isoformat(), user=out)


def login(db: Session, email: str, password: str, ctx: dict) -> SessionOut:
    settings = get_settings()
    normalized = email.strip().lower()
    hit(f"login-account:{normalized}", settings.max_login_failures * 4, 15 * 60)
    user = users.get_by_email(db, normalized)
    locked_until = as_utc(user.locked_until) if user else None
    if user and locked_until and locked_until > now():
        audit.record(db, _as(ctx, user.id), "auth.login_locked")
        minutes = math.ceil((locked_until - now()).total_seconds() / 60)
        raise Locked(f"Too many wrong passwords. Try again in {minutes} minute{'' if minutes == 1 else 's'}.")
    ok = check_password(password, user.password_hash if user else None)
    if not user or not ok:
        if user:
            # A lock that has run out starts the count again.
            failures = (0 if locked_until else user.failed_logins or 0) + 1
            lock = now() + dt.timedelta(minutes=settings.lock_minutes) if failures >= settings.max_login_failures else None
            users.record_failed_login(db, user, 0 if lock else failures, lock)
            audit.record(db, _as(ctx, user.id), "auth.locked" if lock else "auth.login_failed",
                         detail={"failures": failures})
        else:
            audit.record(db, ctx, "auth.login_failed", detail={"reason": "unknown email"})
        raise Unauthorized(WRONG, code="wrong_credentials")
    if user.disabled_at:
        audit.record(db, _as(ctx, user.id), "auth.login_disabled")
        raise Unauthorized("This account has been disabled. Contact the administrator.", code="account_disabled")
    users.record_login(db, user)
    audit.record(db, _as(ctx, user.id), "auth.login")
    return _issue(db, user, ctx)


def refresh(db: Session, refresh_token: str, ctx: dict) -> SessionOut:
    row = repository.get_by_hash(db, hash_token(refresh_token))
    if not row or as_utc(row.expires_at) < now():
        raise Unauthorized("Please sign in again", code="session_expired")
    revoked_at = as_utc(row.revoked_at)
    if revoked_at:
        concurrent = row.replaced_by and now() - revoked_at < REUSE_GRACE
        if not concurrent:
            if row.replaced_by:
                repository.revoke_family(db, row.family)
                audit.record(db, _as(ctx, row.user_id), "auth.refresh_reuse_detected", "session", row.family)
            raise Unauthorized("Please sign in again", code="session_expired")
    user = users.get(db, row.user_id)
    valid_from = as_utc(user.sessions_valid_from) if user else None
    if not user or user.disabled_at or (valid_from and valid_from > as_utc(row.created_at)):
        repository.revoke_family(db, row.family)
        raise Unauthorized("Please sign in again", code="session_expired")
    session = _issue(db, user, ctx, row.family)
    if not revoked_at:
        repository.mark_replaced(db, row.id, hash_token(session.refreshToken))
    return session


def logout(db: Session, refresh_token: str, ctx: dict) -> None:
    row = repository.get_by_hash(db, hash_token(refresh_token))
    if row:
        repository.revoke_family(db, row.family)
        audit.record(db, _as(ctx, row.user_id), "auth.logout")


def logout_everywhere(db: Session, user_id: str, ctx: dict) -> None:
    user = users.get(db, user_id)
    if not user:
        raise NotFound("This account no longer exists")
    repository.revoke_all_for_user(db, user.id)
    users.end_all_sessions(db, user)
    audit.record(db, _as(ctx, user.id), "auth.logout_everywhere")


def change_password(db: Session, user_id: str, current: str, new: str, ctx: dict) -> SessionOut:
    hit(f"password-change:{user_id}", 10, 15 * 60)
    user = users.get(db, user_id)
    if not user:
        raise NotFound("This account no longer exists")
    if not check_password(current, user.password_hash):
        audit.record(db, _as(ctx, user.id), "auth.password_change_failed")
        raise BadInput("Your current password is incorrect", code="wrong_password",
                       fields={"currentPassword": "Incorrect"})
    problem = password_problem(new, user.email)
    if problem:
        raise BadInput(problem, code="weak_password", fields={"newPassword": problem})
    users.set_password(db, user, hash_password(new))
    repository.revoke_all_for_user(db, user.id)
    audit.record(db, _as(ctx, user.id), "auth.password_changed")
    return _issue(db, user, ctx)


def me(db: Session, user_id: str) -> UserOut:
    user = users.get(db, user_id)
    if not user:
        raise NotFound("This account no longer exists")
    return _out(user)
