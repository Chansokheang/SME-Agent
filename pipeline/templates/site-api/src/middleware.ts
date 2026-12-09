// Runs before every page: keeps the sign-in fresh and keeps signed-out visitors off private pages.
//
// - Deny by default: every page needs a signed-in visitor unless it is listed in PUBLIC_PATHS or
//   under a PUBLIC_PREFIXES entry. Fill both from the plan's pages that Visitors may open.
// - The access token lasts 15 minutes; shortly before it runs out (or once it has), this swaps the
//   refresh token for a new pair and stores both in httpOnly cookies, so the visitor stays signed
//   in for up to 7 days of use without ever seeing a token.
// - Roles are checked in the pages themselves (lib/auth-guard.ts) and, for real, by the API.
import { NextResponse, type NextRequest } from "next/server";
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  cookieOptions,
  expiresSoon,
  refreshMaxAge,
  refreshSession,
  visitorIp,
} from "@/lib/session-cookies";

const PUBLIC_PATHS = new Set(["/", "/login"]);
const PUBLIC_PREFIXES: string[] = []; // e.g. "/menu", "/blog"

const isPublic = (path: string) =>
  PUBLIC_PATHS.has(path) || PUBLIC_PREFIXES.some((prefix) => path === prefix || path.startsWith(prefix + "/"));

export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;
  let access = request.cookies.get(ACCESS_COOKIE)?.value;
  const refresh = request.cookies.get(REFRESH_COOKIE)?.value;

  let renewed: Awaited<ReturnType<typeof refreshSession>> = null;
  let signedOut = false;
  if (refresh && (!access || expiresSoon(access))) {
    renewed = await refreshSession(refresh, visitorIp((name) => request.headers.get(name)));
    access = renewed?.accessToken;
    signedOut = !renewed;
    // This same request already uses the new token.
    if (renewed) request.cookies.set(ACCESS_COOKIE, renewed.accessToken);
    else request.cookies.delete([ACCESS_COOKIE, REFRESH_COOKIE]);
  }

  let response: NextResponse;
  if (!access && !isPublic(path)) {
    const login = new URL("/login", request.url);
    login.searchParams.set("next", path + request.nextUrl.search);
    response = NextResponse.redirect(login);
  } else {
    const forwarded = new Headers(request.headers);
    forwarded.set("x-pathname", path + request.nextUrl.search); // for lib/auth-guard.ts's login redirect
    response = NextResponse.next({ request: { headers: forwarded } });
  }

  if (renewed) {
    response.cookies.set(ACCESS_COOKIE, renewed.accessToken, cookieOptions(renewed.expiresIn));
    response.cookies.set(REFRESH_COOKIE, renewed.refreshToken, cookieOptions(refreshMaxAge(renewed)));
  } else if (signedOut) {
    response.cookies.delete(ACCESS_COOKIE);
    response.cookies.delete(REFRESH_COOKIE);
  }
  // Private pages are never stored by the browser or a shared cache.
  if (!isPublic(path)) response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  // Every page, not Next.js files or static files (images, fonts, the 3D model...).
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\.(?:png|jpe?g|gif|webp|avif|svg|ico|glb|gltf|mp4|webm|woff2?|ttf|css|js|map|txt)$).*)"],
};
