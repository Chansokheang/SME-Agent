// Records who did what. Call auditService.record(...) from services for: sign-in events, role or
// permission changes, admin actions, exports, deletions and every change to sensitive data.
// Never put passwords, tokens or decrypted sensitive values in `detail`: name the fields instead.
// A failure to write the log is reported but never breaks the action itself.
import { auditRepository, type AuditEntry } from "./audit.repository.js";

export type AuditContext = { actorId?: string | null; ip?: string | null; userAgent?: string | null };

const SECRET_KEYS = /pass(word)?|token|secret|key|hash|card|iban|ssn/i;

function safeDetail(detail?: Record<string, unknown>): string | null {
  if (!detail) return null;
  const cleaned = Object.fromEntries(
    Object.entries(detail).map(([k, v]) => [k, SECRET_KEYS.test(k) ? "[hidden]" : v]),
  );
  return JSON.stringify(cleaned).slice(0, 4000);
}

export const auditService = {
  async record(ctx: AuditContext, action: string, target?: { type: string; id?: string | number | null },
    detail?: Record<string, unknown>) {
    const entry: AuditEntry = {
      actorId: ctx.actorId ?? null,
      action,
      target: target?.type ?? null,
      targetId: target?.id != null ? String(target.id) : null,
      ip: ctx.ip ?? null,
      userAgent: ctx.userAgent?.slice(0, 300) ?? null,
      detail: safeDetail(detail),
    };
    try {
      await auditRepository.add(entry);
    } catch (error) {
      console.error("[audit] could not record", action, error);
    }
  },

  list: (limit: number, cursor?: string) => auditRepository.list(Math.min(Math.max(limit, 1), 200), cursor),
};
