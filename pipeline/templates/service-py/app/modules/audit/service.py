"""Records who did what. Call service.record(...) from services for: sign-in events, role or
permission changes, admin actions, exports, deletions and every change to sensitive data.
Never put passwords, tokens or decrypted sensitive values in `detail`: name the fields instead.
A failure to write the log is reported but never breaks the action itself."""

import json
import logging
import re

from sqlalchemy.orm import Session

from . import repository
from .models import AuditLog

SECRET_KEYS = re.compile(r"pass(word)?|token|secret|key|hash|card|iban|ssn", re.I)


def _safe_detail(detail: dict | None) -> str | None:
    if not detail:
        return None
    cleaned = {k: "[hidden]" if SECRET_KEYS.search(k) else v for k, v in detail.items()}
    return json.dumps(cleaned, default=str)[:4000]


def record(db: Session, ctx: dict, action: str, target: str | None = None, target_id: object = None,
           detail: dict | None = None) -> None:
    """ctx: {"actor_id", "ip", "user_agent"} (api/deps.py audit_context, plus actor_id when known)."""
    entry = AuditLog(actor_id=str(ctx["actor_id"]) if ctx.get("actor_id") is not None else None, action=action,
                     target=target, target_id=str(target_id) if target_id is not None else None,
                     ip=ctx.get("ip"), user_agent=(ctx.get("user_agent") or "")[:300] or None,
                     detail=_safe_detail(detail))
    try:
        repository.add(db, entry)
    except Exception:  # never let the log break the action
        db.rollback()
        logging.getLogger("app").exception("[audit] could not record %s", action)


def page(db: Session, limit: int, before_id: int | None = None) -> list[AuditLog]:
    return repository.page(db, max(1, min(limit, 200)), before_id)
