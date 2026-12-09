"""Every setting the service reads from its environment, in one place. Checked once at start-up:
in production a missing or weak secret stops the service instead of running insecurely."""

import os
import re
import sys
from functools import lru_cache

# All addresses live under this prefix (e.g. /api/v1/rooms). /health and /docs stay outside it.
API_PREFIX = "/api/v1"


def _number(name: str, default: int) -> int:
    try:
        value = int(os.environ.get(name, default))
    except ValueError:
        return default
    return value if value > 0 else default


class Settings:
    def __init__(self) -> None:
        self.app_name = os.environ.get("APP_NAME", "API")
        self.database_url = os.environ.get("DATABASE_URL", "sqlite:///./dev.db")
        self.is_production = os.environ.get("ENV") == "production" or os.environ.get("VERCEL") == "1"
        # Signs the short-lived access tokens (HS256). At least 32 random characters.
        self.jwt_secret = os.environ.get("SERVICE_JWT_SECRET", "")
        self.jwt_issuer = os.environ.get("JWT_ISSUER", "api")
        self.jwt_audience = os.environ.get("JWT_AUDIENCE", "site")
        self.access_minutes = _number("ACCESS_TOKEN_MINUTES", 15)
        self.refresh_days = _number("REFRESH_TOKEN_DAYS", 7)
        # Encrypts sensitive fields at rest (AES-256-GCM, core/crypto.py). At least 32 random characters.
        self.encryption_key = os.environ.get("DATA_ENCRYPTION_KEY", "")
        self.old_encryption_keys = [k.strip() for k in os.environ.get("DATA_ENCRYPTION_KEYS_OLD", "").split(",")
                                    if len(k.strip()) >= 32]
        # Sign-in protection: this many wrong passwords in a row lock the account for lock_minutes.
        self.max_login_failures = _number("MAX_LOGIN_FAILURES", 5)
        self.lock_minutes = _number("LOCK_MINUTES", 15)
        # Behind a proxy that sets X-Forwarded-For (Vercel, the server tunnel): read the visitor's address from it.
        self.trust_proxy = os.environ.get("TRUST_PROXY") == "true" or os.environ.get("VERCEL") == "1"
        # Shared with the website's server only: proves that its X-Client-IP header (the visitor's real
        # address) can be believed, so limits count each visitor rather than the website's server.
        self.site_proxy_secret = os.environ.get("SITE_PROXY_SECRET", "")
        self.body_limit_kb = _number("BODY_LIMIT_KB", 1024)
        self.allowed_origins = [
            o.strip() for o in os.environ.get("ALLOWED_ORIGINS", "http://localhost:3000").split(",") if o.strip()
        ]

    def problems(self) -> list[str]:
        found = []
        if len(self.jwt_secret) < 32:
            found.append("SERVICE_JWT_SECRET must be at least 32 random characters")
        if len(self.encryption_key) < 32:
            found.append("DATA_ENCRYPTION_KEY must be at least 32 random characters")
        if re.search(r"change-me|dev-only", self.jwt_secret, re.I):
            found.append("SERVICE_JWT_SECRET is a placeholder")
        if re.search(r"change-me|dev-only", self.encryption_key, re.I):
            found.append("DATA_ENCRYPTION_KEY is a placeholder")
        return found


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    problems = settings.problems()
    if problems:
        if settings.is_production:
            raise RuntimeError("Refusing to start: " + "; ".join(problems))
        print("[security] " + "; ".join(problems), file=sys.stderr)
    return settings
