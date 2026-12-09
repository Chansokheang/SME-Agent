"""What the audit-log address answers."""

import datetime as dt

from pydantic import BaseModel, ConfigDict


class AuditEntryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    at: dt.datetime
    actor_id: str | None = None
    action: str
    target: str | None = None
    target_id: str | None = None
    ip: str | None = None
    detail: str | None = None


class AuditPage(BaseModel):
    data: list[AuditEntryOut]
    next_cursor: int | None = None
