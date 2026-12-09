// Server only. Counting attempts per key (an address, an account) in fixed time windows. No HTTP here, so server actions
// and route handlers can use it (sign-in per address and per account, contact forms, paid AI calls). Kept in memory: right for one server. With several
// servers or serverless instances, keep the counters in a shared store (Redis, the database) instead.
export class TooManyRequests extends Error {
  retryAfter: number;
  constructor(message: string, retryAfterSeconds: number) {
    super(message);
    this.retryAfter = Math.max(1, Math.ceil(retryAfterSeconds));
  }
}

type Window = { count: number; resetAt: number };
const windows = new Map<string, Window>();

// Forget finished windows now and then so the map can't grow without end.
setInterval(() => {
  const now = Date.now();
  for (const [key, window] of windows) if (window.resetAt <= now) windows.delete(key);
}, 60_000).unref?.();

/** Counts one hit for `key`; throws TooManyRequests past `max` within `windowSeconds`. */
export function hit(key: string, max: number, windowSeconds: number) {
  const now = Date.now();
  let window = windows.get(key);
  if (!window || window.resetAt <= now) {
    window = { count: 0, resetAt: now + windowSeconds * 1000 };
    windows.set(key, window);
  }
  window.count += 1;
  if (window.count > max) {
    throw new TooManyRequests("Too many requests. Please wait a moment and try again.", (window.resetAt - now) / 1000);
  }
}
