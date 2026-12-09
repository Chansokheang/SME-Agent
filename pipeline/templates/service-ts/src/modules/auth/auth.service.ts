// Sign-in rules. Takes plain values, throws lib/errors; knows nothing about HTTP (no Context),
// so any route, script or test can call it.
//
// - Wrong passwords are counted per account: MAX_LOGIN_FAILURES in a row lock it for LOCK_MINUTES,
//   and per-account attempts are throttled on top of the per-address limit on the route.
// - The answer never says whether the email exists.
// - Refresh tokens rotate: each one works once. A used token presented again after the grace period
//   means it was copied, so the whole sign-in (its family) is revoked.
// - Every sign-in event is written to the audit log.
import { randomUUID } from "node:crypto";
import { env } from "../../config/env.js";
import { BadInput, Locked, NotFound, Unauthorized } from "../../lib/errors.js";
import { passwordProblem } from "../../lib/password-policy.js";
import {
  accessSeconds,
  checkPassword,
  hashPassword,
  hashToken,
  newRefreshToken,
  signAccessToken,
} from "../../lib/security.js";
import { hit } from "../../lib/throttle.js";
import { auditService, type AuditContext } from "../audit/audit.service.js";
import { usersRepository } from "../users/users.repository.js";
import { authRepository } from "./auth.repository.js";
import type { UserOut } from "./auth.schemas.js";

type UserRow = { id: string | number; email: string; name?: string | null; role?: string | null };

// Two tabs refreshing at the same moment both present the same token: that is not theft.
const REUSE_GRACE_MS = 30_000;
const WRONG = "Email or password is incorrect";

const toOut = (user: UserRow): UserOut => ({
  id: String(user.id),
  email: user.email,
  name: user.name ?? null,
  role: user.role ?? "user",
});

async function issue(user: UserOut, ctx: AuditContext, family: string = randomUUID()) {
  const refresh = newRefreshToken();
  await authRepository.create({
    tokenHash: refresh.hash,
    family,
    userId: user.id,
    expiresAt: refresh.expiresAt,
    ip: ctx.ip ?? null,
    userAgent: ctx.userAgent?.slice(0, 300) ?? null,
  });
  return {
    accessToken: await signAccessToken({ userId: user.id, role: user.role }),
    refreshToken: refresh.token,
    expiresIn: accessSeconds(),
    refreshExpiresAt: refresh.expiresAt.toISOString(),
    user,
  };
}

export const authService = {
  async login(email: string, password: string, ctx: AuditContext = {}) {
    const normalized = email.trim().toLowerCase();
    hit(`login-account:${normalized}`, env.maxLoginFailures * 4, 15 * 60);
    const user = await usersRepository.findByEmail(normalized);
    if (user?.lockedUntil && user.lockedUntil > new Date()) {
      await auditService.record({ ...ctx, actorId: String(user.id) }, "auth.login_locked");
      const minutes = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60_000);
      throw new Locked(`Too many wrong passwords. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`);
    }
    const ok = await checkPassword(password, user?.passwordHash);
    if (!user || !ok) {
      if (user) {
        // A lock that has run out starts the count again.
        const failures = (user.lockedUntil ? 0 : user.failedLogins) + 1;
        const lock = failures >= env.maxLoginFailures ? new Date(Date.now() + env.lockMinutes * 60_000) : null;
        await usersRepository.recordFailedLogin(String(user.id), lock ? 0 : failures, lock);
        await auditService.record({ ...ctx, actorId: String(user.id) }, lock ? "auth.locked" : "auth.login_failed",
          undefined, { failures });
      } else {
        await auditService.record(ctx, "auth.login_failed", undefined, { reason: "unknown email" });
      }
      throw new Unauthorized(WRONG, "wrong_credentials");
    }
    if (user.disabledAt) {
      await auditService.record({ ...ctx, actorId: String(user.id) }, "auth.login_disabled");
      throw new Unauthorized("This account has been disabled. Contact the administrator.", "account_disabled");
    }
    await usersRepository.recordLogin(String(user.id));
    await auditService.record({ ...ctx, actorId: String(user.id) }, "auth.login");
    return issue(toOut(user), ctx);
  },

  async refresh(refreshToken: string, ctx: AuditContext = {}) {
    const row = await authRepository.findByHash(hashToken(refreshToken));
    if (!row || row.expiresAt < new Date()) throw new Unauthorized("Please sign in again", "session_expired");
    if (row.revokedAt) {
      const concurrent = row.replacedBy && Date.now() - row.revokedAt.getTime() < REUSE_GRACE_MS;
      if (!concurrent) {
        if (row.replacedBy) {
          await authRepository.revokeFamily(row.family);
          await auditService.record({ ...ctx, actorId: row.userId }, "auth.refresh_reuse_detected",
            { type: "session", id: row.family });
        }
        throw new Unauthorized("Please sign in again", "session_expired");
      }
    }
    const user = await usersRepository.findById(row.userId);
    if (!user || user.disabledAt || (user.sessionsValidFrom && user.sessionsValidFrom > row.createdAt)) {
      await authRepository.revokeFamily(row.family);
      throw new Unauthorized("Please sign in again", "session_expired");
    }
    const answer = await issue(toOut(user), ctx, row.family);
    if (!row.revokedAt) await authRepository.markReplaced(row.id, hashToken(answer.refreshToken));
    return answer;
  },

  async logout(refreshToken: string, ctx: AuditContext = {}) {
    const row = await authRepository.findByHash(hashToken(refreshToken));
    if (row) {
      await authRepository.revokeFamily(row.family);
      await auditService.record({ ...ctx, actorId: row.userId }, "auth.logout");
    }
  },

  async logoutEverywhere(userId: string, ctx: AuditContext = {}) {
    await authRepository.revokeAllForUser(userId);
    await usersRepository.endAllSessions(userId);
    await auditService.record({ ...ctx, actorId: userId }, "auth.logout_everywhere");
  },

  async changePassword(userId: string, current: string, next: string, ctx: AuditContext = {}) {
    hit(`password-change:${userId}`, 10, 15 * 60);
    const user = await usersRepository.findById(userId);
    if (!user) throw new NotFound("This account no longer exists");
    if (!(await checkPassword(current, user.passwordHash))) {
      await auditService.record({ ...ctx, actorId: userId }, "auth.password_change_failed");
      throw new BadInput("Your current password is incorrect", "wrong_password", { currentPassword: "Incorrect" });
    }
    const problem = passwordProblem(next, user.email);
    if (problem) throw new BadInput(problem, "weak_password", { newPassword: problem });
    await usersRepository.setPassword(userId, await hashPassword(next));
    await authRepository.revokeAllForUser(userId);
    await auditService.record({ ...ctx, actorId: userId }, "auth.password_changed");
    return issue(toOut(user), ctx);
  },

  async me(userId: string) {
    const user = await usersRepository.findById(userId);
    if (!user) throw new NotFound("This account no longer exists");
    return toOut(user);
  },
};
