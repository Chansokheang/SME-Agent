"""What routers ask FastAPI for: a database session, the signed-in user (with a role or permission
check), request limits and the request's audit context.

Every route that is not deliberately public uses one of these (deny by default):
    Depends(require_user())                       any signed-in, active account
    Depends(require_user("admin", "staff"))       one of these roles
    Depends(require_permission("bookings:write")) a permission from core/permissions.py (preferred)
or the whole router: APIRouter(..., dependencies=[Depends(require_permission("audit:read"))]).
The account is re-read on every request, so a disabled account or a changed role takes effect at once."""

import hmac
from typing import Annotated

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..core.config import get_settings
from ..core.db import get_session
from ..core.errors import Forbidden, Unauthorized
from ..core.permissions import can
from ..core.security import as_utc, read_access_token
from ..core.throttle import hit
from ..modules.users import repository as users

DbSession = Annotated[Session, Depends(get_session)]


class CurrentUser(BaseModel):
    user_id: str
    role: str


# Declared as a security scheme so the API docs (/docs) get an "Authorize" button: sign in with
# POST /api/v1/auth/login, paste the access token there, and every call in the docs sends it.
bearer = HTTPBearer(auto_error=False, description="The accessToken from POST /api/v1/auth/login")


def current_user(db: DbSession, credentials: HTTPAuthorizationCredentials | None = Depends(bearer)) -> CurrentUser:
    token = read_access_token(credentials.credentials) if credentials else None
    if not token:
        raise Unauthorized("Please sign in")
    account = users.get(db, token["userId"])
    if not account or account.disabled_at:
        raise Unauthorized("Please sign in")
    # Tokens issued before the last password change or sign-out-everywhere are no longer valid.
    valid_from = as_utc(account.sessions_valid_from)
    if valid_from and token["issuedAt"] < int(valid_from.timestamp() * 1000):
        raise Unauthorized("Please sign in again")
    return CurrentUser(user_id=str(account.id), role=account.role or "user")


def require_user(*roles: str):
    """A signed-in user, optionally with one of the given roles:
    `user: CurrentUser = Depends(require_user("admin"))`."""

    def check(user: CurrentUser = Depends(current_user)) -> CurrentUser:
        if roles and user.role not in roles:
            raise Forbidden("You don't have access to this")
        return user

    return check


def require_permission(*permissions: str):
    """A signed-in user whose role has every given permission (core/permissions.py)."""

    def check(user: CurrentUser = Depends(current_user)) -> CurrentUser:
        if not all(can(user.role, p) for p in permissions):
            raise Forbidden("You don't have access to this")
        return user

    return check


def client_ip(request: Request) -> str:
    """The visitor's address. The website's server passes it in X-Client-IP with X-Site-Proxy (the shared
    SITE_PROXY_SECRET); a proxy's X-Forwarded-For counts only when TRUST_PROXY. Anything else could be faked."""
    settings = get_settings()
    relayed = (request.headers.get("x-client-ip") or "").strip()
    given = request.headers.get("x-site-proxy") or ""
    if (relayed and len(relayed) <= 64 and len(settings.site_proxy_secret) >= 32
            and hmac.compare_digest(given.encode(), settings.site_proxy_secret.encode())):
        return relayed
    if settings.trust_proxy:
        forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
        if forwarded:
            return forwarded
    return request.client.host if request.client else "unknown"


def rate_limit(name: str, limit: int, window_seconds: int):
    """Depends(rate_limit("login", 10, 60)): at most 10 requests a minute per address."""

    def check(request: Request) -> None:
        hit(f"{name}:{client_ip(request)}", limit, window_seconds)

    return check


def audit_context(request: Request) -> dict:
    """Who is asking from where, for auditing: pass it to the service (add "actor_id" when signed in)."""
    return {"ip": client_ip(request), "user_agent": (request.headers.get("user-agent") or "")[:300]}


AuditContext = Annotated[dict, Depends(audit_context)]
