"use client";

import { ArrowSquareOut, Check, CircleNotch, Copy } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { api, type GoogleApp } from "@/lib/api";
import { useT } from "@/lib/i18n";

const input =
  "h-9 w-full rounded-md border border-line bg-surface px-2.5 text-[11.5px] outline-none transition placeholder:text-faint focus:border-primary focus:ring-2 focus:ring-primary/15";

const CONSOLE = "https://console.cloud.google.com";
const GUIDE = "https://developers.google.com/workspace/guides/configure-mcp-servers";

function Link({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline">
      {children}
      <ArrowSquareOut size={10} weight="bold" />
    </a>
  );
}

/** The owner's Google app, loaded once per dialog; `null` while loading. */
export function useGoogleApp() {
  const [app, setApp] = useState<GoogleApp | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api
      .getGoogleApp()
      .then(setApp)
      .catch((e) => setError((e as Error).message));
  }, []);
  return { app, setApp, error };
}

/**
 * Google's own services only let in apps registered with Google, so Stackee signs in with one the
 * owner makes in Google Cloud. This walks them through it once; every Google service uses it after.
 * Stackee never makes the app or signs in for them.
 */
export default function GoogleAppSetup({
  app,
  onChange,
  services = [],
}: {
  app: GoogleApp;
  onChange: (app: GoogleApp) => void;
  /** The Cloud services this connector needs switched on in the app's project. */
  services?: string[];
}) {
  const t = useT();
  const [changing, setChanging] = useState(!app.set);
  const [id, setId] = useState("");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const next = await api.setGoogleApp(id.trim(), secret.trim());
      onChange(next);
      setChanging(false);
      setId("");
      setSecret("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const copy = () => {
    navigator.clipboard?.writeText(app.redirect).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };

  const switches =
    services.length > 0 ? (
      <p className="mt-1.5 text-[10.5px] leading-relaxed text-muted-foreground">
        {t("This service needs these switched on in the app's project:")}{" "}
        {services.map((s, i) => (
          <span key={s}>
            {i > 0 && ", "}
            <Link href={`${CONSOLE}/apis/library/${s}`}>
              <span className="font-mono text-[10px]">{s}</span>
            </Link>
          </span>
        ))}
      </p>
    ) : null;

  if (!changing) {
    return (
      <section className="mt-4">
        <div className="flex items-center gap-2 rounded-lg border border-line px-3 py-2">
          <Check size={12} weight="bold" className="shrink-0 text-[#16714a]" />
          <span className="min-w-0 flex-1">
            <span className="block text-[11.5px] font-medium">{t("Signs in with your Google app")}</span>
            <span className="block truncate font-mono text-[10px] text-muted-foreground" title={app.client_id}>
              {app.client_id}
            </span>
          </span>
          <button type="button" onClick={() => setChanging(true)} className="text-xs font-medium text-muted-foreground hover:text-ink">
            {t("Change")}
          </button>
        </div>
        {switches}
      </section>
    );
  }

  const steps: React.ReactNode[] = [
    <>
      {t("Make a project in Google Cloud (free), or pick one you have.")} <Link href={`${CONSOLE}/projectcreate`}>Google Cloud</Link>
    </>,
    <>
      {t("Switch on the Google services you want, each with its MCP service.")} <Link href={`${CONSOLE}/apis/library`}>{t("API library")}</Link>
      {switches}
    </>,
    <>
      {t("Under Audience, choose External and add your own Google address as a test user. A Google Workspace account can choose Internal instead.")}{" "}
      <Link href={`${CONSOLE}/auth/audience`}>{t("Audience")}</Link>
    </>,
    <>
      {t("Under Clients, create a Web application client. Tick “Use this client for an AI-powered agent”, and add this address under Authorized redirect URIs:")}{" "}
      <Link href={`${CONSOLE}/auth/clients/create`}>{t("Clients")}</Link>
      <span className="mt-1.5 flex items-center gap-1.5">
        <code className="min-w-0 flex-1 truncate rounded-md bg-surface-2 px-2 py-1 font-mono text-[10px]" title={app.redirect}>
          {app.redirect}
        </code>
        <button type="button" onClick={copy} className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-[10.5px] font-medium text-muted-foreground hover:bg-surface-2 hover:text-ink">
          {copied ? <Check size={11} weight="bold" /> : <Copy size={11} />} {copied ? t("Copied") : t("Copy")}
        </button>
      </span>
    </>,
    t("Paste the client ID and client secret Google shows you:"),
  ];

  return (
    <section className="mt-4 rounded-lg border border-line p-3.5">
      <h3 className="text-[11.5px] font-semibold">{t("Your Google app")}</h3>
      <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
        {t("Google lets its services sign in only to apps registered with it. Make one in Google Cloud once, about 10 minutes; every Google service here signs in with it. You stay the only one who can use it.")}
      </p>
      <ol className="mt-3 space-y-2.5">
        {steps.map((step, i) => (
          <li key={i} className="flex gap-2.5 text-[11px] leading-relaxed">
            <span className="mt-px grid size-[18px] shrink-0 place-items-center rounded-full bg-surface-2 text-[10px] font-semibold tabular-nums text-muted-foreground">
              {i + 1}
            </span>
            <span className="min-w-0 flex-1">{step}</span>
          </li>
        ))}
      </ol>
      <div className="mt-2.5 space-y-2 pl-[28px]">
        <input
          value={id}
          onChange={(e) => setId(e.target.value)}
          placeholder="123456789012-abc...apps.googleusercontent.com"
          aria-label={t("Client ID")}
          autoComplete="off"
          spellCheck={false}
          className={`${input} font-mono`}
        />
        <input
          type="password"
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
          placeholder={t("Client secret")}
          aria-label={t("Client secret")}
          autoComplete="off"
          spellCheck={false}
          className={`${input} font-mono`}
        />
        {error && <p className="text-xs text-danger">{error}</p>}
        <div className="flex items-center justify-end gap-3">
          {app.set && (
            <button type="button" onClick={() => setChanging(false)} className="text-xs font-medium text-muted-foreground hover:text-ink">
              {t("Cancel")}
            </button>
          )}
          <button
            type="button"
            onClick={save}
            disabled={busy || !id.trim() || !secret.trim()}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[11.5px] font-medium text-white transition hover:bg-ink/85 disabled:opacity-40"
          >
            {busy && <CircleNotch size={12} className="animate-spin" />} {t("Save the Google app")}
          </button>
        </div>
      </div>
      <p className="mt-3 text-[10px] leading-relaxed text-faint">
        {t("Kept encrypted on this computer. While the app's audience is in Testing, Google asks you to sign in again every 7 days.")}{" "}
        <Link href={GUIDE}>{t("Google's guide")}</Link>
      </p>
    </section>
  );
}
