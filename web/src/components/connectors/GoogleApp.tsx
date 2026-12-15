"use client";

import { ArrowSquareOut, Check, CircleNotch, Copy, FileArrowUp, Warning } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { api, type GoogleApp } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { CATALOG } from "./catalog";

const input =
  "h-9 w-full rounded-md border border-line bg-surface px-2.5 text-[11.5px] outline-none transition placeholder:text-faint focus:border-primary focus:ring-2 focus:ring-primary/15";

const CONSOLE = "https://console.cloud.google.com";
const GUIDE = "https://developers.google.com/workspace/guides/configure-mcp-servers";

/** Every Google service the catalog offers, with its MCP service: switched on in one go. */
const ALL_SERVICES = [...new Set(CATALOG.flatMap((i) => i.google?.services ?? []))];
export const SWITCH_ON = `${CONSOLE}/flows/enableapi?apiid=${ALL_SERVICES.join(",")}`;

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
 * The client file Google Cloud downloads ({"web": {client_id, client_secret, redirect_uris}}):
 * its ID and secret, and whether Stackee's sign-in address is among its redirect addresses.
 */
export function readClientFile(text: string, redirect: string): { id: string; secret: string; redirectAdded: boolean } | { error: string } {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(text);
  } catch {
    return { error: "That isn't the client file. Download it with Download JSON when Google shows the new client." };
  }
  if (data && typeof data === "object" && "installed" in data) {
    return { error: "That's a Desktop app client. Make a Web application client instead." };
  }
  const client = ((data?.web ?? data) || {}) as Record<string, unknown>;
  const id = typeof client.client_id === "string" ? client.client_id.trim() : "";
  const secret = typeof client.client_secret === "string" ? client.client_secret.trim() : "";
  if (!id || !secret) return { error: "That file has no client ID and secret. Download the JSON of a Web application client." };
  const redirects = Array.isArray(client.redirect_uris) ? client.redirect_uris.map(String) : [];
  return { id, secret, redirectAdded: redirects.includes(redirect) };
}

/**
 * Google's own services only let in apps registered with Google, so Stackee signs in with one the
 * owner makes in Google Cloud. This walks them through it once (one link switches every Google service
 * on; the client comes in as the file Google downloads); every Google service and account uses it after.
 * Stackee never makes the app or signs in for them.
 */
export default function GoogleAppSetup({ app, onChange }: { app: GoogleApp; onChange: (app: GoogleApp) => void }) {
  const t = useT();
  const [changing, setChanging] = useState(!app.set);
  const [typing, setTyping] = useState(false);
  const [id, setId] = useState("");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  const save = async (clientId: string, clientSecret: string) => {
    setBusy(true);
    setError(null);
    try {
      const next = await api.setGoogleApp(clientId, clientSecret);
      onChange(next);
      setChanging(false);
      setTyping(false);
      setId("");
      setSecret("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const readFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setWarning(null);
    if (file.size > 64 * 1024) return setError(t("That isn't the client file. Download it with Download JSON when Google shows the new client."));
    const found = readClientFile(await file.text(), app.redirect);
    if ("error" in found) return setError(t(found.error));
    if (!found.redirectAdded) {
      setWarning(t("This client doesn't have Stackee's address under Authorized redirect URIs yet. Add it in Google Cloud, or Google refuses the sign-in."));
    }
    await save(found.id, found.secret);
  };
  const copy = () => {
    navigator.clipboard?.writeText(app.redirect).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };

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
        {warning && (
          <p className="mt-2 flex gap-1.5 text-[10.5px] leading-relaxed text-[#94570f]">
            <Warning size={12} weight="bold" className="mt-px shrink-0" /> {warning}
          </p>
        )}
        <p className="mt-1.5 text-[10.5px] leading-relaxed text-muted-foreground">
          {t("If Google says a service is off:")} <Link href={SWITCH_ON}>{t("switch them all on")}</Link>
        </p>
      </section>
    );
  }

  const steps: React.ReactNode[] = [
    <>
      <span className="font-medium text-ink">{t("Switch on Google's services.")}</span>{" "}
      {t("Pick or make a project (free); this switches on Gmail, Drive, Calendar, Docs, Sheets, Slides and Tasks at once.")}{" "}
      <Link href={SWITCH_ON}>{t("Open Google Cloud")}</Link>
    </>,
    <>
      <span className="font-medium text-ink">{t("Set up the sign-in screen.")}</span>{" "}
      {t("Press Get started, name it Stackee, pick your email and choose External.")} <Link href={`${CONSOLE}/auth/overview`}>{t("Sign-in screen")}</Link>{" "}
      {t("Then under Audience press Publish app, so Google doesn't sign you out every 7 days.")} <Link href={`${CONSOLE}/auth/audience`}>{t("Audience")}</Link>
    </>,
    <>
      <span className="font-medium text-ink">{t("Make the client.")}</span>{" "}
      {t("Choose Web application, tick “Use this client for an AI-powered agent”, and add this address under Authorized redirect URIs:")}{" "}
      <Link href={`${CONSOLE}/auth/clients/create`}>{t("New client")}</Link>
      <span className="mt-1.5 flex items-center gap-1.5">
        <code className="min-w-0 flex-1 truncate rounded-md bg-surface-2 px-2 py-1 font-mono text-[10px]" title={app.redirect}>
          {app.redirect}
        </code>
        <button type="button" onClick={copy} className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-[10.5px] font-medium text-muted-foreground hover:bg-surface-2 hover:text-ink">
          {copied ? <Check size={11} weight="bold" /> : <Copy size={11} />} {copied ? t("Copied") : t("Copy")}
        </button>
      </span>
    </>,
    <>
      <span className="font-medium text-ink">{t("Bring the client here.")}</span> {t("When Google shows the new client, press Download JSON and drop the file below.")}
    </>,
  ];

  return (
    <section className="mt-4 rounded-lg border border-line p-3.5">
      <h3 className="text-[11.5px] font-semibold">{t("Your Google app, once")}</h3>
      <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
        {t("Google lets its services sign in only to apps registered with it. Make yours once, about 3 minutes; after that every Google service and every account is one click. You stay the only one who can use it.")}
      </p>
      <ol className="mt-3 space-y-2.5">
        {steps.map((step, i) => (
          <li key={i} className="flex gap-2.5 text-[11px] leading-relaxed">
            <span className="mt-px grid size-[18px] shrink-0 place-items-center rounded-full bg-surface-2 text-[10px] font-semibold tabular-nums text-muted-foreground">
              {i + 1}
            </span>
            <span className="min-w-0 flex-1 text-muted-foreground">{step}</span>
          </li>
        ))}
      </ol>
      <div className="mt-2.5 pl-[28px]">
        <input
          ref={picker}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            void readFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          onClick={() => picker.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            void readFile(e.dataTransfer.files?.[0]);
          }}
          disabled={busy}
          className={`flex w-full flex-col items-center gap-1 rounded-lg border border-dashed px-3 py-4 text-center transition ${
            over ? "border-primary bg-primary/5" : "border-line-strong hover:bg-surface-2"
          } disabled:opacity-60`}
        >
          {busy ? <CircleNotch size={18} className="animate-spin text-muted-foreground" /> : <FileArrowUp size={18} className="text-muted-foreground" />}
          <span className="text-[11.5px] font-medium">{busy ? t("Saving the Google app") : t("Drop the client file here")}</span>
          <span className="text-[10.5px] text-muted-foreground">{t("or click to pick it (client_secret_….json)")}</span>
        </button>
        {error && <p className="mt-2 text-xs text-danger">{error}</p>}
        {warning && (
          <p className="mt-2 flex gap-1.5 text-[10.5px] leading-relaxed text-[#94570f]">
            <Warning size={12} weight="bold" className="mt-px shrink-0" /> {warning}
          </p>
        )}
        {typing ? (
          <div className="mt-2.5 space-y-2">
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
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => save(id.trim(), secret.trim())}
                disabled={busy || !id.trim() || !secret.trim()}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[11.5px] font-medium text-white transition hover:bg-ink/85 disabled:opacity-40"
              >
                {busy && <CircleNotch size={12} className="animate-spin" />} {t("Save the Google app")}
              </button>
            </div>
          </div>
        ) : null}
        <div className="mt-2 flex items-center justify-between gap-3">
          <button type="button" onClick={() => setTyping((v) => !v)} className="text-[10.5px] font-medium text-muted-foreground hover:text-ink">
            {typing ? t("Hide") : t("Or type the client ID and secret")}
          </button>
          {app.set && (
            <button type="button" onClick={() => setChanging(false)} className="text-xs font-medium text-muted-foreground hover:text-ink">
              {t("Cancel")}
            </button>
          )}
        </div>
      </div>
      <p className="mt-3 text-[10px] leading-relaxed text-faint">
        {t("Kept encrypted on this computer. Since the app is yours and not checked by Google, its sign-in page says Google hasn't verified it: choose Advanced, then Go to Stackee.")}{" "}
        <Link href={GUIDE}>{t("Google's guide")}</Link>
      </p>
    </section>
  );
}
