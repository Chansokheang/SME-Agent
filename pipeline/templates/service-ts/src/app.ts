// The website's API service: every page of the website (and any app or partner) reads and
// changes data only through these addresses. The website itself never touches the database.
//
// Layout (see service/README.md): config/ (settings), db/ (Prisma client), lib/ (errors,
// security, crypto, permissions), middlewares/ (auth, rate limits), modules/<resource>/
// (routes -> service -> repository).
//
// Security that applies to every address (keep it): security headers, a request-size limit, a
// request id, CORS only for the website's own addresses, a per-address request limit, and errors
// that never show internals.
import { swaggerUI } from "@hono/swagger-ui";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { requestId } from "hono/request-id";
import { secureHeaders } from "hono/secure-headers";
import { ZodError } from "zod";
import { API_PREFIX, env } from "./config/env.js";
import { AppError, TooManyRequests } from "./lib/errors.js";
import { createRouter } from "./lib/router.js";
import { rateLimit } from "./middlewares/rate-limit.js";
import { auditRoutes } from "./modules/audit/audit.routes.js";
import { authRoutes } from "./modules/auth/auth.routes.js";

export const app = createRouter();

app.use("*", requestId());
app.use(
  "*",
  secureHeaders({
    strictTransportSecurity: env.isProduction ? "max-age=63072000; includeSubDomains; preload" : false,
    xFrameOptions: "DENY",
    referrerPolicy: "no-referrer",
    crossOriginResourcePolicy: "same-site",
    // An API answers JSON only; the docs page (/docs) needs the Swagger UI's own scripts.
    contentSecurityPolicy: undefined,
  }),
);
app.use(`${API_PREFIX}/*`, async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
  c.header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
});
app.use(
  "*",
  cors({
    origin: (origin) => (env.allowedOrigins.includes(origin) ? origin : null),
    credentials: true,
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Authorization", "Content-Type", "X-Request-Id"],
    exposeHeaders: ["Retry-After", "X-Request-Id"],
    maxAge: 600,
  }),
);
app.use(
  "*",
  bodyLimit({
    maxSize: env.bodyLimitKb * 1024,
    onError: (c) => c.json({ error: { code: "too_large", message: "This request is too large." } }, 413),
  }),
);
app.use(`${API_PREFIX}/*`, rateLimit("api", 300, 60));

// The platform and Deployment check this to know the service is up (outside the version prefix).
app.get("/health", (c) => c.json({ ok: true }));

// One line per resource, each module mounted under the version prefix.
app.route(`${API_PREFIX}/auth`, authRoutes);
app.route(`${API_PREFIX}/audit-logs`, auditRoutes);
// e.g. app.route(`${API_PREFIX}/rooms`, roomsRoutes);

app.openAPIRegistry.registerComponent("securitySchemes", "bearer", { type: "http", scheme: "bearer", bearerFormat: "JWT" });
app.doc("/openapi.json", { openapi: "3.0.0", info: { title: env.appName, version: "1.0.0" } });
app.get("/docs", swaggerUI({ url: "/openapi.json" }));

// Every error answers in the same JSON shape: { error: { code, message, fields? } }. Unexpected
// errors are logged with the request id and answered without any internals.
app.onError((err, c) => {
  if (err instanceof TooManyRequests) c.header("Retry-After", String(err.retryAfter));
  if (err instanceof AppError) {
    const error = { code: err.code, message: err.message, ...(err.fields ? { fields: err.fields } : {}) };
    return c.json({ error }, err.status as 400);
  }
  if (err instanceof ZodError) {
    const fields = Object.fromEntries(err.issues.map((i) => [i.path.join(".") || "body", i.message]));
    return c.json({ error: { code: "invalid_input", message: "Some fields need fixing", fields } }, 400);
  }
  if (err instanceof HTTPException) {
    return c.json({ error: { code: "error", message: err.message } }, err.status);
  }
  console.error(`[${c.get("requestId")}] ${c.req.method} ${c.req.path}`, err);
  return c.json(
    { error: { code: "server_error", message: "Something went wrong.", requestId: c.get("requestId") } },
    500,
  );
});
app.notFound((c) => c.json({ error: { code: "not_found", message: "Not found." } }, 404));

export default app;
