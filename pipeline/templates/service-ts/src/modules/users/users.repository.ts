// Reading and writing users. Prisma queries only: no rules, no HTTP.
// Adjust to the data design's user table (prisma/schema.prisma): its model name and fields.
import { db } from "../../db/prisma.js";

export const usersRepository = {
  findByEmail: (email: string) => db.user.findUnique({ where: { email: email.trim().toLowerCase() } }),
  findById: (id: string) => db.user.findUnique({ where: { id } }),

  recordFailedLogin: (id: string, failedLogins: number, lockedUntil: Date | null) =>
    db.user.update({ where: { id }, data: { failedLogins, lockedUntil } }),
  recordLogin: (id: string) =>
    db.user.update({ where: { id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() } }),
  setPassword: (id: string, passwordHash: string) =>
    db.user.update({
      where: { id },
      data: { passwordHash, passwordChangedAt: new Date(), sessionsValidFrom: new Date(), failedLogins: 0, lockedUntil: null },
    }),
  endAllSessions: (id: string) => db.user.update({ where: { id }, data: { sessionsValidFrom: new Date() } }),
};
