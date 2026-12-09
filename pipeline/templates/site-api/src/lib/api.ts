// The one client the website uses to talk to the API service (server components, server actions and
// route handlers only: never a "use client" file). Add one typed function per address below `api`,
// e.g. export const listRooms = () => api<{ data: Room[] }>("/rooms").
//
// It sends the signed-in visitor's access token from the httpOnly cookie, the visitor's address
// (so the API's limits count each visitor), never caches answers, and turns every error answer into
// an ApiError with the API's own message (show it in the page's error state).
import "server-only";
import { cookies, headers } from "next/headers";
import { ACCESS_COOKIE, proxyHeaders, visitorIp } from "./session-cookies";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code: string,
    public fields?: Record<string, string>,
  ) {
    super(message);
  }
}

type Options = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  /** Send the visitor's access token (default true). */
  auth?: boolean;
};

const BASE = () => `${process.env.API_URL ?? "http://localhost:4000"}/api/v1`;

export async function api<T = unknown>(path: string, options: Options = {}): Promise<T> {
  const url = new URL(BASE() + path);
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
  }
  const list = await headers();
  const token = options.auth === false ? undefined : (await cookies()).get(ACCESS_COOKIE)?.value;
  let response: Response;
  try {
    response = await fetch(url, {
      method: options.method ?? "GET",
      headers: {
        Accept: "application/json",
        ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...proxyHeaders(visitorIp((name) => list.get(name))),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      cache: "no-store",
    });
  } catch {
    throw new ApiError("The service can't be reached right now. Please try again in a moment.", 503, "unreachable");
  }
  const text = await response.text();
  const json = text ? (JSON.parse(text) as { error?: { code: string; message: string; fields?: Record<string, string> } }) : {};
  if (!response.ok) {
    const error = json.error;
    throw new ApiError(error?.message ?? "Something went wrong.", response.status, error?.code ?? "error", error?.fields);
  }
  return json as T;
}
