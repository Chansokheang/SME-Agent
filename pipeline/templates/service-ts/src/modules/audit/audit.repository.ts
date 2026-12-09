// The audit log: append only (no update, no delete). Prisma queries only.
import { db } from "../../db/prisma.js";

export type AuditEntry = {
  actorId?: string | null;
  action: string;
  target?: string | null;
  targetId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  detail?: string | null;
};

export const auditRepository = {
  add: (entry: AuditEntry) => db.auditLog.create({ data: entry }),
  list: (take: number, cursor?: string) =>
    db.auditLog.findMany({
      take,
      orderBy: { at: "desc" },
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    }),
};
