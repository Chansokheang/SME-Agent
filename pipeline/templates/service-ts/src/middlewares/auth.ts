// Guards for routes. Every route that is not deliberately public uses one of them (deny by default):
//   requireUser()                       any signed-in, active account
//   requireUser("admin", "staff")       one of these roles
//   requirePermission("bookings:write") a permission from lib/permissions.ts (preferred)
// The account is re-read on every request, so a disabled account or a changed role takes effect at
// once rather than when the token expires. The user is put on c.var.user.
import { createMiddleware } from "hono/factory";
import { Forbidden, Unauthorized } from "../lib/errors.js";
import { can } from "../lib/permissions.js";
import { readAccessToken, type TokenUser } from "../lib/security.js";
import { usersRepository } from "../modules/users/users.repository.js";

export type AuthEnv = { Variables: { user: TokenUser } };

async function signedIn(header: string | undefined): Promise<TokenUser> {
  const token = header?.startsWith("Bearer ") ? await readAccessToken(header.slice(7)) : null;
  if (!token) throw new Unauthorized("Please sign in");
  const account = await usersRepository.findById(token.userId);
  if (!account || account.disabledAt) throw new Unauthorized("Please sign in");
  // Tokens issued before the last password change or sign-out-everywhere are no longer valid.
  if (account.sessionsValidFrom && token.issuedAt < account.sessionsValidFrom.getTime()) {
    throw new Unauthorized("Please sign in again");
  }
  return { userId: String(account.id), role: account.role ?? "user" };
}

export const requireUser = (...roles: string[]) =>
  createMiddleware<AuthEnv>(async (c, next) => {
    const user = await signedIn(c.req.header("Authorization"));
    if (roles.length && !roles.includes(user.role)) throw new Forbidden("You don't have access to this");
    c.set("user", user);
    await next();
  });

export const requirePermission = (...permissions: string[]) =>
  createMiddleware<AuthEnv>(async (c, next) => {
    const user = await signedIn(c.req.header("Authorization"));
    if (!permissions.every((p) => can(user.role, p))) throw new Forbidden("You don't have access to this");
    c.set("user", user);
    await next();
  });
