"use client";

import { CheckCircle, CircleNotch, Copy, GoogleChromeLogo, LinkBreak } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { btn } from "@/components/ui/kit";
import { api, type OwnerChrome } from "@/lib/api";
import { useT } from "@/lib/i18n";

/**
 * Settings, Your Chrome (backend owner_chrome.py): the Stackee Chief extension in the owner's own Chrome. The
 * Chief can use that Chrome when the owner asks, in its own tab group, asking before it sends, books or pays and never
 * typing passwords, cards or codes. Pairing shows a code once; only its hash is kept.
 */
export default function ChromePanel() {
  const t = useT();
  const [status, setStatus] = useState<OwnerChrome | null>(null);
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    let live = true;
    const load = () =>
      api
        .ownerChrome()
        .then((s) => live && setStatus(s))
        .catch((e) => live && setProblem(e instanceof Error ? e.message : String(e)));
    load();
    const timer = window.setInterval(load, 3000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, []);

  const run = async (work: () => Promise<OwnerChrome & { code?: string }>) => {
    setBusy(true);
    setProblem("");
    try {
      const next = await work();
      setStatus(next);
      setCode(next.code ?? "");
      setCopied(false);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const steps = [
    t("Open chrome://extensions in Chrome and switch on Developer mode (top right)."),
    t("Press Load unpacked and choose this folder:"),
    t("Press Pair below, then click the Stackee Chief button in Chrome's toolbar and paste the code."),
  ];

  return (
    <div className="space-y-4">
      <header>
        <h1 className="flex items-center gap-2 text-[18px] font-semibold text-ink">
          <GoogleChromeLogo size={20} weight="fill" className="text-[#334155]" />
          {t("Your Chrome")}
        </h1>
        <p className="mt-1 max-w-[680px] text-[12.5px] leading-relaxed text-muted-foreground">
          {t(
            "The Chief can use your own Chrome, signed in as you, when you ask it to: for sites that turn away its own browser. It works only in its own tab group, asks you before it sends, books or pays, and never types passwords, card details or codes. You can pause it from Chrome's toolbar.",
          )}
        </p>
      </header>

      {problem && <p className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{problem}</p>}

      <div className="rounded-xl border border-line bg-surface px-4 py-3">
        <p className="flex items-center gap-2 text-[13px] font-medium text-ink">
          <span className={`size-2 rounded-full ${status?.connected ? "bg-emerald-500" : "bg-slate-300"}`} />
          {!status
            ? t("Checking...")
            : status.connected
              ? t("Connected: the Chief can use your Chrome when you ask")
              : status.paired
                ? t("Paired, but Chrome isn't connected (closed, or the extension is paused)")
                : t("Not set up yet")}
        </p>
      </div>

      {status?.outdated && (
        <p className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-[12.5px] text-amber-950">
          {t("The extension needs one refresh: open chrome://extensions in Chrome and press the reload arrow on Stackee Chief. Until then the Chief can only open and read pages there.")}
        </p>
      )}

      {!status?.connected && (
        <ol className="space-y-2 rounded-xl border border-line bg-surface px-4 py-3 text-[12.5px] text-ink">
          {steps.map((s, i) => (
            <li key={s} className="flex gap-2.5">
              <span className="grid size-5 shrink-0 place-items-center rounded-full bg-surface-2 text-[11px] font-semibold text-muted-foreground">{i + 1}</span>
              <div className="min-w-0">
                <p>{s}</p>
                {i === 1 && status && (
                  <p className="mt-1 break-all rounded-md bg-surface-2 px-2 py-1 font-mono text-[11px] text-muted-foreground">{status.extension_folder}</p>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}

      {code && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-[12.5px] text-amber-950">
          <p className="font-semibold">{t("Your pairing code (shown once)")}</p>
          <div className="mt-2 flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-md bg-white px-2 py-1.5 font-mono text-[12px]">{code}</code>
            <button
              type="button"
              onClick={() => navigator.clipboard.writeText(code).then(() => setCopied(true))}
              className={btn.secondary}
            >
              {copied ? <CheckCircle size={14} weight="bold" /> : <Copy size={14} />} {copied ? t("Copied") : t("Copy")}
            </button>
          </div>
          <p className="mt-2 text-[11.5px]">{t("Paste it in the Stackee Chief extension. Anyone with it can connect a Chrome, so don't share it.")}</p>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={() => run(() => api.pairOwnerChrome())} className={btn.primary}>
          {busy ? <CircleNotch size={14} className="animate-spin" /> : <GoogleChromeLogo size={14} />}
          {status?.paired ? t("Make a new pairing code") : t("Pair")}
        </button>
        {status?.paired && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (window.confirm(t("Unpair Chrome? The Chief can't use your Chrome until you pair it again."))) void run(() => api.unpairOwnerChrome());
            }}
            className={btn.secondary}
          >
            <LinkBreak size={14} /> {t("Unpair")}
          </button>
        )}
      </div>
    </div>
  );
}
