"""Refresh tokens (hashes only). Queries only: no rules, no HTTP."""

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from ...core.security import now
from .models import RefreshToken


def create(db: Session, token: RefreshToken) -> RefreshToken:
    db.add(token)
    db.commit()
    return token


def get_by_hash(db: Session, token_hash: str) -> RefreshToken | None:
    return db.scalar(select(RefreshToken).where(RefreshToken.token_hash == token_hash))


def mark_replaced(db: Session, token_id: int, replaced_by: str) -> bool:
    """Marks the token used only if nobody used it first; True when this call won."""
    result = db.execute(update(RefreshToken).where(RefreshToken.id == token_id, RefreshToken.revoked_at.is_(None))
                        .values(revoked_at=now(), replaced_by=replaced_by))
    db.commit()
    return result.rowcount == 1


def revoke_family(db: Session, family: str) -> None:
    db.execute(update(RefreshToken).where(RefreshToken.family == family, RefreshToken.revoked_at.is_(None))
               .values(revoked_at=now()))
    db.commit()


def revoke_all_for_user(db: Session, user_id: int) -> None:
    db.execute(update(RefreshToken).where(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None))
               .values(revoked_at=now()))
    db.commit()
