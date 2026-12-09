"""The audit log: append only (no update, no delete). Queries only."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import AuditLog


def add(db: Session, entry: AuditLog) -> None:
    db.add(entry)
    db.commit()


def page(db: Session, limit: int, before_id: int | None = None) -> list[AuditLog]:
    query = select(AuditLog).order_by(AuditLog.id.desc()).limit(limit)
    if before_id:
        query = query.where(AuditLog.id < before_id)
    return list(db.scalars(query))
