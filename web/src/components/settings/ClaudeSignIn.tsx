"use client";

import { ArrowSquareOut, CheckCircle, CircleNotch } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { btn } from "@/components/ui/kit";
import { api, type ClaudeAccounts } from "@/lib/api";
import { useT } from "@/lib/i18n";

/**
 * Sign in to a Claude subscription with no terminal: Stackee runs Claude Code's own sign-in
 * (backend/app/claude_signin.py), this opens claude.ai, and the code claude.ai shows after signing in is
 * pasted back here. The account is then kept encrypted, like a pasted token. Used in setup and Settings
 * when the accounts overview says `signin` (a friend's online Stackee, Docker; not Windows).
 */
export default function ClaudeSignIn({ onDone, onCancel }: { onDone: (data: ClaudeAccounts) => void; onCancel?: () => void }) {
  const t = useT();
  const [signin, setSignin] = useState<{ id: string; url: string } | null>(null);
  const [opened, setOpened] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"start" | "code" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const current = useRef<string | null>(null);

  const start = async () => {
    setBusy("start");
    setError(null);
    setCode("");
    setOpened(false);
    try {
      const started = await api.startClaudeSignIn();
      current.current = started.id;
      setSignin(started);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const began = useRef(false);
  useEffect(() => {
    if (!began.current) {
      began.current = true; // once, even when React runs this twice in development
      void start();
    }
    // An unfinished sign-in is dropped when the box closes.
    return () => {
      if (current.current) void api.cancelClaudeSignIn(current.current).catch(() => null);
    };
  }, []);

  const finish = async () => {
    if (!signin || !code.trim()) return;
    setBusy("code");
    setError(null);
    try {
      const data = await api.finishClaudeSignIn(signin.id, code.trim());
      current.current = null;
      onDone(data);
    } catch (e) {
      // The CLI's sign-in ends either way: a new link is needed for another try.
      current.current = null;
      setSignin(null);
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const step = "grid size-5 shrink-0 place-items-center rounded-full bg-surface text-[11px] font-semibold text-ink ring-1 ring-line";
  return (
    <div className="rounded-xl bg-surface-2/60 p-4 text-[12.5px] leading-relaxed text-muted-foreground">
      {!signin ? (
        <div className="flex flex-wrap items-center gap-3">
          {busy === "start" ? (
            <p className="inline-flex items-center gap-1.5">
              <CircleNotch size={13} className="animate-spin" /> {t("Getting a Claude sign-in link...")}
            </p>
          ) : (
            <>
              {error && <p className="min-w-[12rem] flex-1 text-danger">{error}</p>}
              <button type="button" onClick={start} className={btn.primary}>
                {t("Start again")}
              </button>
              {onCancel && (
                <button type="button" onClick={onCancel} className={btn.ghost}>
                  {t("Cancel")}
                </button>
              )}
            </>
          )}
        </div>
      ) : (
        <ol className="space-y-3">
          <li className="flex gap-3">
            <span className={`mt-px ${step}`}>{opened ? <CheckCircle size={14} weight="fill" className="text-success" /> : 1}</span>
            <div className="min-w-0 flex-1 space-y-2">
              <p>{t("Sign in on claude.ai with your own Claude account, then press Authorize.")}</p>
              <a
                href={signin.url}
                target="_blank"
                rel="noreferrer"
                onClick={() => setOpened(true)}
                className={opened ? btn.secondary : btn.primary}
              >
                {t("Open claude.ai")} <ArrowSquareOut size={13} />
              </a>
            </div>
          </li>
          <li className="flex gap-3">
            <span className={`mt-px ${step}`}>2</span>
            <div className="min-w-0 flex-1 space-y-2">
              <p>{t("claude.ai then shows a code. Copy it and paste it here:")}</p>
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void finish();
                }}
              >
                <input
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value);
                    setError(null);
                  }}
                  placeholder={t("Code from claude.ai")}
                  aria-label={t("Code from claude.ai")}
                  autoComplete="off"
                  spellCheck={false}
                  className="h-9 min-w-0 flex-1 rounded-md border border-line bg-surface px-3 font-mono text-[12px] text-ink outline-none focus:border-ink/40"
                />
                <button type="submit" disabled={busy !== null || !code.trim()} className={btn.primary}>
                  {busy === "code" && <CircleNotch size={14} className="animate-spin" />} {busy === "code" ? t("Signing in") : t("Done")}
                </button>
              </form>
              {error && <p className="text-[12px] text-danger">{error}</p>}
            </div>
          </li>
          <li className="flex items-center justify-between gap-3 pl-8 text-[11px] text-faint">
            <span>{t("Stackee never sees your password. It keeps only the access Claude gives it, encrypted.")}</span>
            {onCancel && (
              <button type="button" onClick={onCancel} className="shrink-0 font-medium text-muted-foreground underline underline-offset-2 hover:text-ink">
                {t("Cancel")}
              </button>
            )}
          </li>
        </ol>
      )}
    </div>
  );
}
