"""Reading and writing users. Queries only: no rules, no HTTP."""

import datetime as dt

from sqlalchemy import select
from sqlalchemy.orm import Session

from ...core.security import now
from .models import User


def get_by_email(db: Session, email: str) -> User | None:
    return db.scalar(select(User).where(User.email == email.strip().lower()))


def get(db: Session, user_id: int | str) -> User | None:
    try:
        return db.get(User, int(user_id))
    except (TypeError, ValueError):
        return None


def record_failed_login(db: Session, user: User, failed_logins: int, locked_until: dt.datetime | None) -> None:
    user.failed_logins = failed_logins
    user.locked_until = locked_until
    db.commit()


def record_login(db: Session, user: User) -> None:
    user.failed_logins = 0
    user.locked_until = None
    user.last_login_at = now()
    db.commit()


def set_password(db: Session, user: User, password_hash: str) -> None:
    moment = now()
    user.password_hash = password_hash
    user.password_changed_at = moment
    user.sessions_valid_from = moment
    user.failed_logins = 0
    user.locked_until = None
    db.commit()


def end_all_sessions(db: Session, user: User) -> None:
    user.sessions_valid_from = now()
    db.commit()
