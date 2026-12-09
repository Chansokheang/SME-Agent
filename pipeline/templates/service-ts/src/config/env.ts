// Every setting the service reads from its environment, in one place. Checked once at start-up:
// in production a missing or weak secret stops the service instead of running insecurely.

/** All addresses live under this prefix (e.g. /api/v1/rooms). /health and /docs stay outside it. */
export const API_PREFIX = "/api/v1";

const isProduction = process.env.NODE_ENV === "production" || process.env.VERCEL === "1";
const number = (name: string, fallback: number) => {
  const value = Number(process.env[name] ?? fallback);
  return Number.isFinite(value) && value > 0 ? value : fallback;
};

export const env = {
  appName: process.env.APP_NAME ?? "API",
  port: number("PORT", 4000),
  isProduction,
  // Signs the short-lived access tokens (HS256). At least 32 random characters.
  jwtSecret: process.env.SERVICE_JWT_SECRET ?? "",
  jwtIssuer: process.env.JWT_ISSUER ?? "api",
  jwtAudience: process.env.JWT_AUDIENCE ?? "site",
  accessMinutes: number("ACCESS_TOKEN_MINUTES", 15),
  refreshDays: number("REFRESH_TOKEN_DAYS", 7),
  // Encrypts sensitive fields at rest (AES-256-GCM, see lib/crypto.ts). At least 32 random characters.
  encryptionKey: process.env.DATA_ENCRYPTION_KEY ?? "",
  // Sign-in protection: this many wrong passwords in a row lock the account for lockMinutes.
  maxLoginFailures: number("MAX_LOGIN_FAILURES", 5),
  lockMinutes: number("LOCK_MINUTES", 15),
  // Behind a proxy that sets X-Forwarded-For (Vercel, the server tunnel): read the visitor's address from it.
  trustProxy: process.env.TRUST_PROXY === "true" || process.env.VERCEL === "1",
  // Shared with the website's server only: proves that its X-Client-IP header (the visitor's real
  // address) can be believed, so limits count each visitor rather than the website's server.
  siteProxySecret: process.env.SITE_PROXY_SECRET ?? "",
  bodyLimitKb: number("BODY_LIMIT_KB", 1024),
  allowedOrigins: (process.env.ALLOWED_ORIGINS ?? "http://localhost:3000")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean),
};

/** Problems with the settings; in production any of them stops the service. */
export function settingProblems(): string[] {
  const problems: string[] = [];
  if (env.jwtSecret.length < 32) problems.push("SERVICE_JWT_SECRET must be at least 32 random characters");
  if (env.encryptionKey.length < 32) problems.push("DATA_ENCRYPTION_KEY must be at least 32 random characters");
  if (/change-me|dev-only/i.test(env.jwtSecret)) problems.push("SERVICE_JWT_SECRET is a placeholder");
  if (/change-me|dev-only/i.test(env.encryptionKey)) problems.push("DATA_ENCRYPTION_KEY is a placeholder");
  return problems;
}

const problems = settingProblems();
if (problems.length) {
  if (isProduction) throw new Error("Refusing to start: " + problems.join("; "));
  console.warn("[security] " + problems.join("; "));
}
