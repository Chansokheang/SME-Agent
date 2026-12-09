"""GET /api/v1/audit-logs?limit=50&cursor=<id> -> {data: [...], next_cursor}
Only for roles with the "audit:read" permission (core/permissions.py; admin has "*").
The whole router is guarded (dependencies=...), so no address of it can be left open by mistake."""

from fastapi import APIRouter, Depends, Query

from ...api.deps import DbSession, require_permission
from . import service
from .schemas import AuditPage

router = APIRouter(prefix="/audit-logs", tags=["Audit log"], dependencies=[Depends(require_permission("audit:read"))])


@router.get("", response_model=AuditPage)
def list_entries(db: DbSession, limit: int = Query(50, ge=1, le=200), cursor: int | None = Query(None, ge=1)):
    rows = service.page(db, limit, cursor)
    return {"data": rows, "next_cursor": rows[-1].id if len(rows) == limit else None}
