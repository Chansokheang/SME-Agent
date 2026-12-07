"use client";

import { ArrowRight, CircleNotch, Eye, EyeSlash, LockSimple, WarningCircle } from "@phosphor-icons/react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import LogoLoader from "@/components/LogoLoader";
import { API_URL } from "@/lib/api";

const ERRORS: Record<string, string> = {
  wrong: "That password isn't right.",
  locked: "Too many wrong passwords. Try again in 15 minutes.",
  unset: "No password is set on the server yet: add GAGESITE_PASSWORD to .env and restart the backend.",
};

/**
 * Signing in to Stackee: the front door in place of the old landing page. Stackee has no accounts,
 * only the one password in .env (GAGESITE_PASSWORD); the form posts to the backend
 * (backend/app/access.py), which sets the session cookie and sends the browser on, or back here with
 * ?error=. Opened from the internet the gateway sends everyone here first (deploy/Caddyfile).
 */
export default function LoginPage() {
  return (
    <main className="grid min-h-[100dvh] place-items-center bg-sidebar px-4 py-10">
      <Suspense fallback={null}>
        <SignIn />
      </Suspense>
    </main>
  );
}

function SignIn() {
  const params = useSearchParams();
  const next = params.get("next") || "/";
  const error = ERRORS[params.get("error") ?? ""];
  // Whether this server asks for a password (null while asking).
  const [needed, setNeeded] = useState<boolean | null>(null);
  const [show, setShow] = useState(false);
  const [sending, setSending] = useState(false);
  // Where the form posts, worked out in the browser: rendered on the server, API_URL can't tell a
  // public link from this computer and would point the phone's browser at localhost:8001.
  const [action, setAction] = useState<string | null>(null);

  useEffect(() => {
    setAction(`${API_URL}/auth/login`);
    fetch(`${API_URL}/auth/state`)
      .then((r) => (r.ok ? r.json() : { password: true }))
      .then((s: { password: boolean }) => setNeeded(s.password))
      .catch(() => setNeeded(true));
  }, []);

  return (
    <div className="flex w-full max-w-[380px] flex-col items-center">
      <LogoLoader size={64} once />
      <h1 className="mt-6 text-center text-[22.5px] font-semibold tracking-tight text-ink">Welcome back</h1>
      <p className="mt-1.5 text-center text-[13px] text-muted-foreground">Sign in to Stackee to open your teams.</p>

      <div className="mt-8 w-full rounded-2xl border border-line bg-surface p-6 shadow-[0_24px_48px_-32px_rgba(14,27,44,0.35)]">
        {needed === false ? (
          <div className="text-center">
            <p className="text-[13px] leading-relaxed text-muted-foreground">
              This Stackee has no password, so there&apos;s nothing to sign in to.
            </p>
            <Link
              href="/"
              className="mt-5 inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-ink text-[13px] font-semibold text-white transition hover:bg-ink/85"
            >
              Open Stackee <ArrowRight size={16} weight="bold" />
            </Link>
          </div>
        ) : (
          <form method="post" action={action ?? undefined} onSubmit={() => setSending(true)}>
            <label htmlFor="password" className="mb-2 block text-[11.5px] font-medium text-muted-foreground">
              Password
            </label>
            <div className="relative">
              <LockSimple size={17} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" aria-hidden />
              <input
                id="password"
                name="password"
                type={show ? "text" : "password"}
                autoComplete="current-password"
                autoFocus
                required
                aria-invalid={Boolean(error)}
                aria-describedby={error ? "login-error" : undefined}
                className="h-11 w-full rounded-lg border border-line bg-surface pl-10 pr-11 text-[13px] outline-none transition focus:border-transparent focus:ring-2 focus:ring-primary aria-[invalid=true]:border-danger/50"
              />
              <button
                type="button"
                onClick={() => setShow((s) => !s)}
                aria-label={show ? "Hide the password" : "Show the password"}
                aria-pressed={show}
                className="absolute right-1.5 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-md text-muted-foreground transition hover:bg-surface-2 hover:text-ink"
              >
                {show ? <EyeSlash size={17} /> : <Eye size={17} />}
              </button>
            </div>
            <input type="hidden" name="next" value={next} />

            {error && (
              <p id="login-error" role="alert" className="anim-in mt-3 flex items-start gap-2 rounded-lg bg-danger-soft px-3 py-2.5 text-[12px] text-danger">
                <WarningCircle size={17} className="mt-px shrink-0" />
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={sending || needed === null || action === null}
              className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-ink text-[13px] font-semibold text-white transition hover:bg-ink/85 disabled:opacity-60"
            >
              {sending ? <CircleNotch size={17} className="animate-spin" /> : null}
              {sending ? "Signing in" : "Sign in"}
            </button>
          </form>
        )}
      </div>

      {needed !== false && (
        <p className="mt-5 text-center text-[11.5px] text-faint">Ask the person who runs this Stackee for the password.</p>
      )}
    </div>
  );
}
