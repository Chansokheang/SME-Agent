// GET /api/v1/audit-logs?limit=50&cursor=<id> -> {data: [...], next_cursor}
// Only for roles with the "audit:read" permission (lib/permissions.ts; admin has "*").
import { createRoute, z } from "@hono/zod-openapi";
import { createRouter, json } from "../../lib/router.js";
import { requirePermission, type AuthEnv } from "../../middlewares/auth.js";
import { ErrorAnswer } from "../auth/auth.schemas.js";
import { auditService } from "./audit.service.js";

const TAGS = ["Audit log"];
export const auditRoutes = createRouter<AuthEnv>();

const Entry = z
  .object({
    id: z.string(),
    at: z.string(),
    actorId: z.string().nullable(),
    action: z.string(),
    target: z.string().nullable(),
    targetId: z.string().nullable(),
    ip: z.string().nullable(),
    detail: z.string().nullable(),
  })
  .openapi("AuditEntry");

// Every address of this module needs the permission (a module-wide guard: nothing slips through).
auditRoutes.use("*", requirePermission("audit:read"));
auditRoutes.openapi(
  createRoute({
    method: "get",
    path: "/",
    tags: TAGS,
    summary: "Who did what, newest first",
    security: [{ bearer: [] }],
    request: {
      query: z.object({
        limit: z.coerce.number().int().min(1).max(200).default(50),
        cursor: z.string().max(64).optional(),
      }),
    },
    responses: {
      200: json(z.object({ data: z.array(Entry), next_cursor: z.string().nullable() }), "Entries"),
      401: json(ErrorAnswer, "Not signed in"),
      403: json(ErrorAnswer, "Not allowed"),
    },
  }),
  async (c) => {
    const { limit, cursor } = c.req.valid("query");
    const rows = await auditService.list(limit, cursor);
    const data = rows.map((r) => ({
      id: r.id,
      at: r.at.toISOString(),
      actorId: r.actorId,
      action: r.action,
      target: r.target,
      targetId: r.targetId,
      ip: r.ip,
      detail: r.detail,
    }));
    return c.json({ data, next_cursor: rows.length === limit ? rows[rows.length - 1].id : null }, 200);
  },
);
