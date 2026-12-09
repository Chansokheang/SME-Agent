// The sign-in cookies, shared by middleware.ts and lib/session.ts. No next/headers here, so the
// middleware can use it too.
//
// Both tokens live in httpOnly cookies (JavaScript in the page can't read them, so a script
// injected into the page can't steal them), Secure online, SameSite=Lax (other sites can't make
// the browser send them with a form post). Never put a token in localStorage, a URL or the page.

export const ACCESS_COOKIE = "session";
export const REFRESH_COOKIE = "session_refresh";

export type Session = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  refreshExpiresAt: string;
  user: { id: string; email: string; name: string | null; role: string };
};

export const cookieOptions = (maxAgeSeconds: number) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: Math.max(0, Math.floor(maxAgeSeconds)),
});

export const refreshMaxAge = (session: Session) => (Date.parse(session.refreshExpiresAt) - Date.now()) / 1000;

/** Whether the access token has expired or will within a minute (read only, not verified: the API verifies). */
export function expiresSoon(token: string, marginSeconds = 60): boolean {
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const { exp } = JSON.parse(atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), "="))) as { exp?: number };
    return !exp || exp * 1000 - Date.now() < marginSeconds * 1000;
  } catch {
    return true;
  }
}

/** Headers that let the API count limits per visitor rather than per website server (lib/api.ts). */
export function proxyHeaders(visitorIp: string | null | undefined): Record<string, string> {
  const secret = process.env.SITE_PROXY_SECRET ?? "";
  if (!visitorIp || secret.length < 32) return {};
  return { "X-Site-Proxy": secret, "X-Client-IP": visitorIp.slice(0, 64) };
}

/** The visitor's address from the request headers set by the hosting platform. */
export function visitorIp(get: (name: string) => string | null): string | null {
  return get("x-forwarded-for")?.split(",")[0]?.trim() || get("x-real-ip") || null;
}

/** Swaps the refresh token for a new session; null when the API refuses it (signed out). */
export async function refreshSession(refreshToken: string, ip: string | null): Promise<Session | null> {
  try {
    const response = await fetch(`${process.env.API_URL}/api/v1/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...proxyHeaders(ip) },
      body: JSON.stringify({ refreshToken }),
      cache: "no-store",
    });
    if (!response.ok) return null;
    return ((await response.json()) as { data: Session }).data;
  } catch {
    return null;
  }
}

/** Where to go after signing in: only a path on this website (never "//other.site" or "https://..."). */
export function safeNext(next: string | null | undefined, fallback = "/"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}
