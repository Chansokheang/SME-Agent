// Refresh tokens (hashes only). Prisma queries only: no rules, no HTTP.
import { db } from "../../db/prisma.js";

export type NewRefreshToken = {
  tokenHash: string;
  family: string;
  userId: string;
  expiresAt: Date;
  ip?: string | null;
  userAgent?: string | null;
};

export const authRepository = {
  create: (token: NewRefreshToken) => db.refreshToken.create({ data: token }),
  findByHash: (tokenHash: string) => db.refreshToken.findUnique({ where: { tokenHash } }),

  /** Marks the token used (replaced by the next one) only if nobody used it first; true when this call won. */
  async markReplaced(id: string, replacedBy: string) {
    const changed = await db.refreshToken.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: new Date(), replacedBy },
    });
    return changed.count === 1;
  },
  revoke: (tokenHash: string) =>
    db.refreshToken.updateMany({ where: { tokenHash, revokedAt: null }, data: { revokedAt: new Date() } }),
  revokeFamily: (family: string) =>
    db.refreshToken.updateMany({ where: { family, revokedAt: null }, data: { revokedAt: new Date() } }),
  revokeAllForUser: (userId: string) =>
    db.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }),
  deleteExpired: () => db.refreshToken.deleteMany({ where: { expiresAt: { lt: new Date() } } }),
};
