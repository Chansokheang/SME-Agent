"""Password hashing and sign-in tokens. No HTTP here.

- Passwords: bcrypt, cost 12. Never stored, logged or returned in any other form.
- Access token: a JWT (HS256) valid for ACCESS_TOKEN_MINUTES (15), sent as "Authorization: Bearer <token>".
  It carries the user id (sub), role and a unique id (jti); issuer, audience, expiry and algorithm are
  checked on every read.
- Refresh token: 32 random bytes, valid for REFRESH_TOKEN_DAYS (7). Only its SHA-256 hash is stored
  (refresh_tokens table); each use replaces it (rotation), and reusing an old one revokes the whole
  sign-in (see modules/auth/service.py)."""

import datetime as dt
import hashlib
import secrets
import uuid
from functools import lru_cache

import bcrypt
import jwt

from .config import get_settings

BCRYPT_COST = 12
MAX_PASSWORD_BYTES = 72  # bcrypt reads only the first 72 bytes


def _secret() -> str:
    value = get_settings().jwt_secret
    if not value:
        raise RuntimeError("SERVICE_JWT_SECRET is not set")
    return value


def now() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


def as_utc(value: dt.datetime | None) -> dt.datetime | None:
    """SQLite gives datetimes back without a timezone; they were saved in UTC."""
    if value is None or value.tzinfo is not None:
        return value
    return value.replace(tzinfo=dt.timezone.utc)


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode()[:MAX_PASSWORD_BYTES], bcrypt.gensalt(BCRYPT_COST)).decode()


@lru_cache
def _dummy_hash() -> str:
    # Compared against when the email is unknown, so a wrong email takes as long as a wrong password.
    return hash_password("not-a-real-password")


def check_password(password: str, hashed: str | None) -> bool:
    """Constant-time check; a missing hash still spends the same time (no account guessing by timing)."""
    try:
        ok = bcrypt.checkpw(password.encode()[:MAX_PASSWORD_BYTES], (hashed or _dummy_hash()).encode())
    except ValueError:
        return False
    return ok and bool(hashed)


def sign_access_token(user_id: str, role: str) -> str:
    settings = get_settings()
    issued = now()
    payload = {
        "sub": str(user_id),
        "role": role,
        "typ": "access",
        # The moment of issue in milliseconds, so "sign out everywhere" also ends tokens from the same second.
        "ims": int(issued.timestamp() * 1000),
        "jti": str(uuid.uuid4()),
        "iss": settings.jwt_issuer,
        "aud": settings.jwt_audience,
        "iat": issued,
        "exp": issued + dt.timedelta(minutes=settings.access_minutes),
    }
    return jwt.encode(payload, _secret(), algorithm="HS256")


def read_access_token(token: str) -> dict | None:
    """{"userId", "role", "issuedAt" (ms)}, or None when the token is missing, forged, expired or not an access token."""
    settings = get_settings()
    try:
        payload = jwt.decode(token, _secret(), algorithms=["HS256"], issuer=settings.jwt_issuer,
                             audience=settings.jwt_audience, options={"require": ["exp", "iat", "sub"]})
    except jwt.PyJWTError:
        return None
    if payload.get("typ") != "access":
        return None
    issued_at = int(payload.get("ims") or int(payload["iat"]) * 1000)
    return {"userId": str(payload["sub"]), "role": str(payload.get("role", "")), "issuedAt": issued_at}


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def new_refresh_token() -> tuple[str, str, dt.datetime]:
    """(token for the client, hash to store, expiry)."""
    token = secrets.token_urlsafe(32)
    return token, hash_token(token), now() + dt.timedelta(days=get_settings().refresh_days)


def access_seconds() -> int:
    return get_settings().access_minutes * 60
