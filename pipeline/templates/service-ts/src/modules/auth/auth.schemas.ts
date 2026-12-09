// What the auth addresses take and answer (zod, also used for the OpenAPI docs).
import { z } from "@hono/zod-openapi";

export const LoginIn = z.object({
  email: z.string().trim().email("Enter a valid email").max(254).openapi({ example: "admin@example.test" }),
  password: z.string().min(1, "Enter your password").max(200),
});

export const RefreshIn = z.object({ refreshToken: z.string().min(20).max(200) });

export const ChangePasswordIn = z.object({
  currentPassword: z.string().min(1, "Enter your current password").max(200),
  newPassword: z.string().min(12, "Use at least 12 characters").max(200),
});

export const UserOut = z
  .object({ id: z.string(), email: z.string(), name: z.string().nullable(), role: z.string() })
  .openapi("User");

export const Session = z
  .object({
    accessToken: z.string(),
    refreshToken: z.string(),
    expiresIn: z.number().openapi({ description: "Seconds until the access token expires" }),
    refreshExpiresAt: z.string(),
    user: UserOut,
  })
  .openapi("Session");

export const SessionAnswer = z.object({ data: Session });
export const MeAnswer = z.object({ data: UserOut });
export const OkAnswer = z.object({ data: z.object({ ok: z.boolean() }) });
export const ErrorAnswer = z
  .object({ error: z.object({ code: z.string(), message: z.string(), fields: z.record(z.string()).optional() }) })
  .openapi("Error");

export type UserOut = z.infer<typeof UserOut>;
