// Who is signed in, for pages, layouts, server actions and route handlers. The API decides for real
// (it checks every request); these guards decide what to SHOW and where to send people, and must
// be called in every protected page AND in every server action that changes something.
//
//   const user = await requireUser();                     // any signed-in account, else the login page
//   const user = await requireUser("admin", "staff");      // one of these roles, else "not found"
//   const user = await requirePermission("bookings:write") // a permission from lib/security/permissions.ts
import "server-only";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { ApiError, api } from "./api";
import { can } from "./security/permissions";

export type CurrentUser = { id: string; email: string; name: string | null; role: string };

/** The signed-in account (asked once per request), or null. */
export const currentUser = cache(async (): Promise<CurrentUser | null> => {
  try {
    const { data } = await api<{ data: CurrentUser }>("/auth/me");
    return data;
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) return null;
    throw error;
  }
});

async function loginRedirect(): Promise<never> {
  const list = await headers();
  const here = list.get("x-pathname") ?? "/";
  redirect(`/login?next=${encodeURIComponent(here)}`);
}

export async function requireUser(...roles: string[]): Promise<CurrentUser> {
  const user = await currentUser();
  if (!user) return loginRedirect();
  // A page someone may not see is "not found" to them: it doesn't reveal that it exists.
  if (roles.length && !roles.includes(user.role)) notFound();
  return user;
}

export async function requirePermission(...permissions: string[]): Promise<CurrentUser> {
  const user = await currentUser();
  if (!user) return loginRedirect();
  if (!permissions.every((p) => can(user.role, p))) notFound();
  return user;
}
