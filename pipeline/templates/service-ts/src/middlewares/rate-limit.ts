// Request limits per visitor address, answered with 429 + Retry-After (counters: lib/throttle.ts).
import { timingSafeEqual } from "node:crypto";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { getConnInfo } from "@hono/node-server/conninfo";
import { env } from "../config/env.js";
import { hit } from "../lib/throttle.js";

const sameSecret = (given: string | undefined) => {
  if (!given || env.siteProxySecret.length < 32) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(env.siteProxySecret);
  return a.length === b.length && timingSafeEqual(a, b);
};

/** The visitor's address. The website's server passes it in X-Client-IP with X-Site-Proxy (the shared
 * SITE_PROXY_SECRET); a proxy's X-Forwarded-For counts only when TRUST_PROXY. Anything else could be faked. */
export function clientIp(c: Context): string {
  const relayed = c.req.header("x-client-ip")?.trim();
  if (relayed && relayed.length <= 64 && sameSecret(c.req.header("x-site-proxy"))) return relayed;
  if (env.trustProxy) {
    const forwarded = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
    if (forwarded) return forwarded;
  }
  try {
    return getConnInfo(c).remote.address ?? "unknown";
  } catch {
    return "unknown";
  }
}

/** rateLimit("login", 10, 60): at most 10 requests a minute per address on the routes it guards. */
export const rateLimit = (name: string, max: number, windowSeconds: number) =>
  createMiddleware(async (c, next) => {
    hit(`${name}:${clientIp(c)}`, max, windowSeconds);
    await next();
  });
