"""Who may do what: role-based access control, deny by default.

Fill PERMISSIONS from the plan's `permissions` (docs/01-scope.json): one entry per role, listing
"resource:action" permissions ("bookings:read", "bookings:write", "users:manage"...), or "*" for
everything. A role or permission that is not listed is refused. Routers check with
Depends(require_permission("bookings:write")) (api/deps.py); services check ownership themselves
(a customer may read THEIR booking, not any booking: compare the row's owner with the user)."""

from .errors import Forbidden

PERMISSIONS: dict[str, tuple[str, ...]] = {
    "admin": ("*",),
    "user": ("profile:read", "profile:write"),
}


def can(role: str, permission: str) -> bool:
    granted = PERMISSIONS.get(role)
    if not granted:
        return False
    if "*" in granted or permission in granted:
        return True
    resource = permission.split(":", 1)[0]
    return f"{resource}:*" in granted


def assert_can(role: str, permission: str) -> None:
    """Raises Forbidden unless the role has the permission (for checks inside services)."""
    if not can(role, permission):
        raise Forbidden("You don't have access to this")


def assert_owner_or(user_id: str, role: str, owner_id: object, permission: str) -> None:
    """Raises Forbidden unless the user owns the row or their role may act on everyone's rows."""
    if owner_id is not None and str(owner_id) == str(user_id):
        return
    assert_can(role, permission)
