// Who may do what: role-based access control, deny by default.
//
// Fill PERMISSIONS from the plan's `permissions` (docs/01-scope.json): one entry per role, listing
// "resource:action" permissions ("bookings:read", "bookings:write", "users:manage"...), or "*" for
// everything. A role or permission that is not listed is refused. Routes check with
// requirePermission("bookings:write") (lib/auth-guard.ts) in every page, server action and route handler
// that needs it; data functions check ownership themselves
// (a customer may read THEIR booking, not any booking: compare the row's owner with the user).
export class Forbidden extends Error {}

export const PERMISSIONS: Record<string, readonly string[]> = {
  admin: ["*"],
  user: ["profile:read", "profile:write"],
};

export type Permission = string;

export function can(role: string, permission: Permission): boolean {
  const granted = PERMISSIONS[role];
  if (!granted) return false;
  if (granted.includes("*") || granted.includes(permission)) return true;
  const [resource] = permission.split(":");
  return granted.includes(`${resource}:*`);
}

/** Throws Forbidden unless the role has the permission (for checks inside services). */
export function assertCan(role: string, permission: Permission) {
  if (!can(role, permission)) throw new Forbidden("You don't have access to this");
}

/** Throws Forbidden unless the user owns the row or their role may act on everyone's rows. */
export function assertOwnerOr(user: { userId: string; role: string }, ownerId: string | number | null | undefined,
  permission: Permission) {
  if (ownerId != null && String(ownerId) === user.userId) return;
  assertCan(user.role, permission);
}
