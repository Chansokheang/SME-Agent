"use client";

import { AppWindow, ArrowLeft, Browser, CheckCircle, CircleNotch, Eye, EyeSlash, HandPointing, PaperPlaneRight, Power, SealCheck, XCircle } from "@phosphor-icons/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { btn } from "@/components/ui/kit";
import { api, type BotBrowser, type BrowserInput } from "@/lib/api";
import { useT, useTText } from "@/lib/i18n";

/** The bot's browser, asked for every couple of seconds while `enabled`. */
export function useBotBrowser(projectId: string, botKey: string, enabled: boolean) {
  const [status, setStatus] = useState<BotBrowser | null>(null);
  const load = useCallback(() => {
    api
      .getBotBrowser(projectId, botKey)
      .then(setStatus)
      .catch(() => undefined);
  }, [projectId, botKey]);
  useEffect(() => {
    if (!enabled) return;
    load();
    // Only while the page is in view (a tab in the background asks nothing), and at once when it's back.
    const timer = window.setInterval(() => document.visibilityState === "visible" && load(), 2000);
    const back = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", back);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, [enabled, load]);
  return { status, reload: load };
}

const KEYS = [
  ["Enter", "Enter"],
  ["Tab", "Tab"],
  ["Backspace", "Delete"],
  ["Escape", "Esc"],
] as const;

/**
 * The live view of a bot's own browser ("Use a browser"): what it shows now and
 * the owner's turn: taking over (sign in, a CAPTCHA) or approving a step that can't be undone. The
 * owner clicks and types in it only while the bot has handed it over or isn't running.
 */
export default function LiveBrowser({
  projectId,
  botKey,
  name,
  status,
  reload,
}: {
  projectId: string;
  botKey: string;
  name: string;
  status: BotBrowser | null;
  reload: () => void;
}) {
  const t = useT();
  const tText = useTText();
  const [n, setN] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [text, setText] = useState("");
  const [hidden, setHidden] = useState(false);
  const [address, setAddress] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<number | null>(null);
  const wheel = useRef(0);

  const open = Boolean(status?.open);
  const control = Boolean(status?.can_control);
  const ask = status?.ask ?? null;

  // The next picture a moment after this one arrived: a steady view without flooding the server.
  const next = useCallback((delay: number) => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setN((v) => v + 1), delay);
  }, []);
  useEffect(() => () => {
    if (timer.current) window.clearTimeout(timer.current);
  }, []);
  useEffect(() => {
    if (open) next(0);
  }, [open, next]);
  useEffect(() => setNote(""), [ask?.id]);

  async function send(body: BrowserInput) {
    setError(null);
    try {
      await api.botBrowserInput(projectId, botKey, body);
      next(150);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await work();
      reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function at(e: React.MouseEvent<HTMLImageElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    return { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height };
  }

  if (!status)
    return (
      <div className="mt-5 grid h-64 place-items-center rounded-xl border border-line text-muted-foreground">
        <CircleNotch size={18} className="animate-spin" />
      </div>
    );

  if (status.problem)
    return <p className="mt-5 rounded-xl bg-amber-50 px-4 py-3 text-[11.5px] text-amber-950">{tText(status.problem)}</p>;

  if (!open)
    return (
      <div className="mt-5 rounded-xl border border-dashed border-line px-6 py-10 text-center">
        <Browser size={28} className="mx-auto text-faint" />
        <p className="mt-2 text-[11.5px] font-medium">{t("{name}'s browser is closed", { name })}</p>
        <p className="mx-auto mt-1 max-w-md text-[11.5px] text-muted-foreground">
          {t("It opens when {name} starts a task that needs it, and you can watch it here. To sign in to a site for {name} first, open it now: what you sign in to stays for its next tasks.", { name })}
        </p>
        {!status.running && (
          <button type="button" disabled={busy} onClick={() => run(() => api.openBotBrowser(projectId, botKey))} className={`${btn.secondary} mt-4`}>
            {busy ? <CircleNotch size={14} className="animate-spin" /> : <Browser size={14} />} {t("Open the browser")}
          </button>
        )}
        {error && <p className="mt-3 text-xs text-danger">{error}</p>}
      </div>
    );

  // Same check as the server's (bot_browser.SECRET): the bot reads notes, so no sign-in details in them.
  const secret = /pass ?word|passwd|passcode|\bpwd?\b|\botp\b|비밀 ?번호|비번|암호|인증 ?번호/i.test(note);
  const who = ask ? t("Your turn") : status.running ? t("{name} is using it", { name }) : t("You can use it");

  return (
    <div className="mt-5 space-y-3">
      {ask && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-[11.5px] text-amber-950">
          <p className="flex items-center gap-1.5 font-semibold">
            {ask.kind === "approve" ? <SealCheck size={15} weight="fill" /> : <HandPointing size={15} weight="fill" />}
            {ask.kind === "approve" ? t("{name} asks before it goes on", { name }) : t("{name} handed you the browser", { name })}
          </p>
          <p className="mt-1 whitespace-pre-line leading-relaxed">{ask.message}</p>
          {ask.kind === "take_over" && ask.window === "open" && (
            <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-white px-2.5 py-2 leading-relaxed">
              <AppWindow size={14} weight="bold" className="mt-px shrink-0" />
              {t("{name}'s browser is open as a window on your screen. Sign in there as usual, then press Done here or just close that window: {name} carries on, signed in.", { name })}
            </p>
          )}
          {ask.kind === "take_over" && ask.window === "failed" && (
            <p className="mt-2 text-[11px] text-danger">{t("The window didn't open. Use the page below instead.")}</p>
          )}
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t("A note for the bot (optional). It reads this: no passwords")}
            className={`mt-2 h-8 w-full rounded-lg border bg-white px-2.5 text-[11.5px] outline-none ${secret ? "border-danger" : "border-amber-200 focus:border-amber-400"}`}
          />
          {secret && (
            <p className="mt-1 text-[11px] text-danger">
              {t("That looks like a password or a code. The bot reads notes, so type it in the page below instead.")}
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                run(() => api.answerBotBrowser(projectId, botKey, { id: ask.id, answer: ask.kind === "approve" ? "approved" : "done", note }))
              }
              className={btn.primary}
            >
              <CheckCircle size={14} weight="bold" /> {ask.kind === "approve" ? t("Approve") : t("Done, hand it back")}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => run(() => api.answerBotBrowser(projectId, botKey, { id: ask.id, answer: "declined", note }))}
              className={btn.secondary}
            >
              <XCircle size={14} /> {ask.kind === "approve" ? t("Don't do it") : t("I can't do this")}
            </button>
            {ask.kind === "take_over" && status.can_window && ask.window !== "open" && (
              <button
                type="button"
                disabled={busy}
                onClick={() => run(() => api.windowBotBrowser(projectId, botKey, ask.id))}
                title={t("Opens {name}'s own browser as a normal window on your screen, so the sign-in stays with {name}.", { name })}
                className={btn.secondary}
              >
                <AppWindow size={14} /> {t("Sign in in a normal window")}
              </button>
            )}
          </div>
          {ask.kind === "take_over" && (
            <p className="mt-2 text-xs text-amber-800">{t("Click and type in the page below. {name} doesn't see what you type, and waits up to 15 minutes.", { name })}</p>
          )}
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-line bg-surface-2">
        {/* The address bar */}
        <div className="flex items-center gap-1.5 border-b border-line bg-surface px-2 py-1.5">
          <button type="button" aria-label={t("Back")} disabled={!control} onClick={() => send({ kind: "back" })} className={`${btn.ghost} px-1.5`}>
            <ArrowLeft size={14} />
          </button>
          <form
            className="min-w-0 flex-1"
            onSubmit={(e) => {
              e.preventDefault();
              if (address?.trim()) send({ kind: "go", text: address.trim() });
              setAddress(null);
            }}
          >
            <input
              value={address ?? status.url ?? ""}
              onChange={(e) => setAddress(e.target.value)}
              onBlur={() => setAddress(null)}
              readOnly={!control}
              aria-label={t("Address")}
              className="h-7 w-full truncate rounded-md bg-surface-2 px-2.5 font-mono text-[10.5px] text-muted-foreground outline-none focus:text-ink"
            />
          </form>
          <span
            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${
              ask ? "bg-amber-100 text-amber-900" : status.running ? "bg-blue-50 text-blue-700" : "bg-surface-2 text-muted-foreground"
            }`}
          >
            {who}
          </span>
          {!status.running && (
            <button
              type="button"
              aria-label={t("Close the browser")}
              title={t("Close the browser (sign-ins stay)")}
              disabled={busy}
              onClick={() => run(() => api.closeBotBrowser(projectId, botKey))}
              className={`${btn.ghost} px-1.5`}
            >
              <Power size={14} />
            </button>
          )}
        </div>

        {/* The page */}
        <div className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element -- a live picture from the backend */}
          <img
            src={api.botBrowserFrameUrl(projectId, botKey, n)}
            alt={status.title ? t("{name}'s browser: {title}", { name, title: status.title }) : t("{name}'s browser", { name })}
            draggable={false}
            onLoad={() => {
              setLoaded(true);
              next(400);
            }}
            onError={() => next(1500)}
            onClick={(e) => control && send({ kind: "click", ...at(e) })}
            onWheel={(e) => {
              if (!control) return;
              wheel.current += e.deltaY;
              const dy = wheel.current;
              if (Math.abs(dy) < 60) return;
              wheel.current = 0;
              send({ kind: "scroll", ...at(e), dy });
            }}
            className={`block w-full select-none ${control ? "cursor-pointer" : "cursor-default"} ${loaded ? "" : "min-h-64"}`}
          />
          {!control && (
            <p className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/45 to-transparent px-3 pb-2 pt-6 text-[10px] text-white">
              <Eye size={12} className="mr-1 inline" />
              {t("Watching {name}. You can act when it hands you the browser, or after it stops.", { name })}
            </p>
          )}
        </div>

        {/* Typing, for the owner's turn */}
        {control && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-line bg-surface px-2 py-1.5">
            <form
              className="flex min-w-[12rem] flex-1 items-center gap-1"
              onSubmit={(e) => {
                e.preventDefault();
                if (text) send({ kind: "type", text });
                setText("");
              }}
            >
              <input
                type={hidden ? "password" : "text"}
                value={text}
                onChange={(e) => setText(e.target.value)}
                autoComplete="off"
                placeholder={t("Click a field in the page, then type here")}
                aria-label={t("Type into the page")}
                className="h-7 min-w-0 flex-1 rounded-md border border-line bg-surface px-2 text-[11.5px] outline-none focus:border-primary"
              />
              <button type="button" aria-label={hidden ? t("Show what I type") : t("Hide what I type")} onClick={() => setHidden((v) => !v)} className={`${btn.ghost} px-1.5`}>
                {hidden ? <Eye size={14} /> : <EyeSlash size={14} />}
              </button>
              <button type="submit" aria-label={t("Type it")} className={`${btn.ghost} px-1.5`}>
                <PaperPlaneRight size={14} />
              </button>
            </form>
            <div className="flex gap-1">
              {KEYS.map(([key, label]) => (
                <button key={key} type="button" onClick={() => send({ kind: "key", text: key })} className="rounded-md border border-line px-2 py-0.5 text-[10px] text-muted-foreground hover:text-ink">
                  {t(label)}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {error && <p className="text-xs text-danger">{error}</p>}

      {status.sites.length > 0 && <p className="text-xs text-faint">{t("Only these sites: {sites}", { sites: status.sites.join(", ") })}</p>}
    </div>
  );
}
