// POST /api/v1/auth/login            {email, password}               -> {data: session}   (public)
// POST /api/v1/auth/refresh          {refreshToken}                  -> {data: session}   (public)
// POST /api/v1/auth/logout           {refreshToken}                  -> {data: {ok}}      (public)
// POST /api/v1/auth/logout-all                                       -> {data: {ok}}
// POST /api/v1/auth/change-password  {currentPassword, newPassword}  -> {data: session}
// GET  /api/v1/auth/me                                               -> {data: user}
//
// Routes are HTTP only: describe the address (createRoute, with its Swagger tag), read the
// validated input, call the service, answer { data }. No Prisma and no business rules here.
import { createRoute } from "@hono/zod-openapi";
import type { Context } from "hono";
import { createRouter, json } from "../../lib/router.js";
import { requireUser, type AuthEnv } from "../../middlewares/auth.js";
import { clientIp, rateLimit } from "../../middlewares/rate-limit.js";
import {
  ChangePasswordIn,
  ErrorAnswer,
  LoginIn,
  MeAnswer,
  OkAnswer,
  RefreshIn,
  SessionAnswer,
} from "./auth.schemas.js";
import { authService } from "./auth.service.js";

const TAGS = ["Auth"];
export const authRoutes = createRouter<AuthEnv>();

const context = (c: Context, actorId?: string) => ({
  actorId,
  ip: clientIp(c),
  userAgent: c.req.header("user-agent") ?? null,
});

const body = <T>(schema: T) => ({ body: { content: { "application/json": { schema } }, required: true } });

// public: signing in is how a visitor gets an account's token.
authRoutes.use("/login", rateLimit("login", 10, 60));
authRoutes.openapi(
  createRoute({
    method: "post",
    path: "/login",
    tags: TAGS,
    summary: "Sign in",
    request: body(LoginIn),
    responses: {
      200: json(SessionAnswer, "Signed in"),
      401: json(ErrorAnswer, "Wrong email or password"),
      423: json(ErrorAnswer, "Locked after too many wrong passwords"),
      429: json(ErrorAnswer, "Too many attempts"),
    },
  }),
  async (c) => {
    const { email, password } = c.req.valid("json");
    return c.json({ data: await authService.login(email, password, context(c)) }, 200);
  },
);

// public: the refresh token itself is the proof.
authRoutes.use("/refresh", rateLimit("refresh", 30, 60));
authRoutes.openapi(
  createRoute({
    method: "post",
    path: "/refresh",
    tags: TAGS,
    summary: "Swap a refresh token for a new session (each refresh token works once)",
    request: body(RefreshIn),
    responses: { 200: json(SessionAnswer, "A new session"), 401: json(ErrorAnswer, "Sign in again") },
  }),
  async (c) => {
    const { refreshToken } = c.req.valid("json");
    return c.json({ data: await authService.refresh(refreshToken, context(c)) }, 200);
  },
);

// public: ending a session needs only that session's refresh token.
authRoutes.use("/logout", rateLimit("logout", 30, 60));
authRoutes.openapi(
  createRoute({
    method: "post",
    path: "/logout",
    tags: TAGS,
    summary: "Sign out (ends this session)",
    request: body(RefreshIn),
    responses: { 200: json(OkAnswer, "Signed out") },
  }),
  async (c) => {
    const { refreshToken } = c.req.valid("json");
    await authService.logout(refreshToken, context(c));
    return c.json({ data: { ok: true } }, 200);
  },
);

authRoutes.use("/logout-all", requireUser());
authRoutes.openapi(
  createRoute({
    method: "post",
    path: "/logout-all",
    tags: TAGS,
    summary: "Sign out on every device",
    security: [{ bearer: [] }],
    responses: { 200: json(OkAnswer, "Every session ended"), 401: json(ErrorAnswer, "Not signed in") },
  }),
  async (c) => {
    await authService.logoutEverywhere(c.var.user.userId, context(c, c.var.user.userId));
    return c.json({ data: { ok: true } }, 200);
  },
);

authRoutes.use("/change-password", requireUser(), rateLimit("change-password", 10, 60));
authRoutes.openapi(
  createRoute({
    method: "post",
    path: "/change-password",
    tags: TAGS,
    summary: "Change the password (ends every other session)",
    security: [{ bearer: [] }],
    request: body(ChangePasswordIn),
    responses: {
      200: json(SessionAnswer, "Changed; a fresh session"),
      400: json(ErrorAnswer, "Wrong current password or a weak new one"),
      401: json(ErrorAnswer, "Not signed in"),
    },
  }),
  async (c) => {
    const { currentPassword, newPassword } = c.req.valid("json");
    const user = c.var.user;
    return c.json(
      { data: await authService.changePassword(user.userId, currentPassword, newPassword, context(c, user.userId)) },
      200,
    );
  },
);

authRoutes.use("/me", requireUser());
authRoutes.openapi(
  createRoute({
    method: "get",
    path: "/me",
    tags: TAGS,
    summary: "The signed-in user",
    security: [{ bearer: [] }],
    responses: { 200: json(MeAnswer, "The user"), 401: json(ErrorAnswer, "Not signed in") },
  }),
  async (c) => c.json({ data: await authService.me(c.var.user.userId) }, 200),
);
