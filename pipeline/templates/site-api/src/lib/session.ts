// Signing in and out from server actions (the login form, the sign-out button, "change password").
// Server only. Cookies can only be changed in server actions and route handlers, so these are
// called from there; pages read the signed-in user with lib/auth-guard.ts.
import "server-only";
import { cookies, headers } from "next/headers";
import { ApiError, api } from "./api";
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  cookieOptions,
  refreshMaxAge,
  type Session,
} from "./session-cookies";

async function save(session: Session) {
  const jar = await cookies();
  jar.set(ACCESS_COOKIE, session.accessToken, cookieOptions(session.expiresIn));
  jar.set(REFRESH_COOKIE, session.refreshToken, cookieOptions(refreshMaxAge(session)));
}

async function clear() {
  const jar = await cookies();
  jar.delete(ACCESS_COOKIE);
  jar.delete(REFRESH_COOKIE);
}

/** Signs in; returns null on success or the API's message to show on the form. */
export async function signIn(email: string, password: string): Promise<string | null> {
  try {
    const { data } = await api<{ data: Session }>("/auth/login", {
      method: "POST",
      body: { email, password },
      auth: false,
    });
    await save(data);
    return null;
  } catch (error) {
    if (error instanceof ApiError) return error.message;
    throw error;
  }
}

/** Ends this session on the API too (the refresh token stops working), then forgets the cookies. */
export async function signOut() {
  const refreshToken = (await cookies()).get(REFRESH_COOKIE)?.value;
  if (refreshToken) {
    await api("/auth/logout", { method: "POST", body: { refreshToken }, auth: false }).catch(() => undefined);
  }
  await clear();
}

/** Ends every session of this account on every device. */
export async function signOutEverywhere() {
  await api("/auth/logout-all", { method: "POST" }).catch(() => undefined);
  await clear();
}

/** Changes the password; the API ends every other session and returns a fresh one for this browser. */
export async function changePassword(currentPassword: string, newPassword: string): Promise<ApiError | null> {
  try {
    const { data } = await api<{ data: Session }>("/auth/change-password", {
      method: "POST",
      body: { currentPassword, newPassword },
    });
    await save(data);
    return null;
  } catch (error) {
    if (error instanceof ApiError) return error;
    throw error;
  }
}

/** For logs and audit context: the visitor's address as the hosting platform reported it. */
export async function requestIp() {
  const list = await headers();
  return list.get("x-forwarded-for")?.split(",")[0]?.trim() || list.get("x-real-ip") || null;
}
