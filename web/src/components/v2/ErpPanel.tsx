"use client";

import { ArrowSquareOut, Calculator, CircleNotch, Copy, Eye, EyeSlash, Key, Plugs, Power } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";
import { api, type ErpRequest, type ErpStatus } from "@/lib/api";
import { useT, useTText } from "@/lib/i18n";
import { ErpAnswer } from "./NeedsYouAction";

/** The countries offered for a new ERPNext, with the currency each starts with. */
const COUNTRIES: [string, string][] = [
  ["Korea, Republic of", "KRW"],
  ["United States", "USD"],
  ["Japan", "JPY"],
  ["Cambodia", "KHR"],
  ["Vietnam", "VND"],
  ["Thailand", "THB"],
  ["Singapore", "SGD"],
  ["United Kingdom", "GBP"],
];

const RESULT: Record<ErpRequest["status"], { label: string; tone: string }> = {
  asking: { label: "Waiting for your OK", tone: "text-[#b4690e]" },
  submitting: { label: "Submitting", tone: "text-[#2a7ab8]" },
  done: { label: "Approved", tone: "text-[#16714a]" },
  failed: { label: "Failed", tone: "text-danger" },
  declined: { label: "Declined", tone: "text-muted-foreground" },
  gone: { label: "Not submitted", tone: "text-muted-foreground" },
};

const small = "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] font-medium transition disabled:opacity-60";
const field = "h-9 w-full rounded-lg border border-line bg-surface px-2.5 text-[12.5px] text-ink outline-none focus:border-ink";

/**
 * The project's ERP (ERPNext, backend erp.py), in the team's details: start one on this PC or connect the
 * owner's own, follow it while it starts, open it, and answer the draft entries its bots wait on. Shown when
 * a bot on the team may use the ERP (`wanted`), or once the project has one.
 */
export default function ErpPanel({ projectId, wanted, names }: { projectId: string; wanted: boolean; names: Record<string, string> }) {
  const t = useT();
  const tText = useTText();
  const [erp, setErp] = useState<ErpStatus | null>(null);
  const [recent, setRecent] = useState<ErpRequest[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const now = await api.getErp(projectId);
      setErp(now);
      if (now.exists && now.status === "ready") {
        const rows = await api.listErpRequests({ project_id: projectId, limit: 20 });
        setRecent(rows.filter((r) => r.status !== "asking").slice(0, 5));
      }
    } catch {
      // the next look tries again
    }
  }, [projectId]);
  useEffect(() => {
    load();
  }, [load]);
  // Closely while it starts (it says what it's doing), now and then otherwise (bots ask for approvals).
  // Before it exists too, when the team wants one: the lead may start it on its own, and the panel
  // should show that without a reload.
  const exists = Boolean(erp?.exists);
  const starting = erp?.exists === true && (erp.status === "starting" || erp.status === "stopping");
  useEffect(() => {
    if (!exists && !wanted) return;
    const timer = window.setInterval(() => document.visibilityState === "visible" && load(),
                                     starting ? 4000 : exists ? 15000 : 8000);
    return () => window.clearInterval(timer);
  }, [exists, wanted, starting, load]);

  const act = async (work: () => Promise<ErpStatus>) => {
    setBusy(true);
    setProblem(null);
    try {
      setErp(await work());
    } catch (e) {
      setProblem(e instanceof Error ? e.message : t("It didn't go through"));
    } finally {
      setBusy(false);
    }
  };

  if (!erp || (!erp.exists && !wanted)) return null;

  return (
    <section>
      <p className="mb-2.5 text-[12px] font-medium text-faint">{t("ERP")}</p>
      {!erp.exists ? (
        <SetUp projectId={projectId} canRun={erp.can_run_here} busy={busy} act={act} />
      ) : (
        <div className="space-y-2">
          <div className="overflow-hidden rounded-xl border border-line bg-surface">
            <div className="flex items-center gap-3 px-3 py-2.5">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-ink">
                <Calculator size={19} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium text-ink">{erp.company || "ERPNext"}</span>
                <span className="block truncate text-[12px] text-muted-foreground">
                  {[erp.kind === "local" ? t("On this PC") : t("Your own ERPNext"), erp.currency].filter(Boolean).join(" · ")}
                </span>
              </span>
              {erp.status === "ready" && erp.url && erp.kind === "local" && <OpenSignedIn projectId={projectId} url={erp.url} />}
              {erp.status === "ready" && erp.url && erp.kind !== "local" && (
                <a href={erp.url} target="_blank" rel="noreferrer" className={`${small} shrink-0 border border-line bg-surface text-ink hover:bg-surface-2`}>
                  {t("Open ERPNext")} <ArrowSquareOut size={13} />
                </a>
              )}
            </div>

            {erp.status === "stopping" && (
              <div className="flex items-center gap-2 border-t border-line px-3 py-2.5">
                <CircleNotch size={14} className="shrink-0 animate-spin text-muted-foreground" />
                <span className="text-[12.5px] text-muted-foreground">{t("Stopping")}</span>
              </div>
            )}

            {erp.status === "starting" && (
              <div className="flex items-start gap-2 border-t border-line px-3 py-2.5">
                <CircleNotch size={14} className="mt-0.5 shrink-0 animate-spin text-[#2a7ab8]" />
                <span className="min-w-0 flex-1 text-[12.5px] leading-relaxed text-ink">
                  {erp.step ? tText(erp.step) : t("Starting")}
                  <span className="mt-0.5 block text-[11.5px] text-muted-foreground">{t("The first start downloads about 8 GB and takes 5-10 minutes.")}</span>
                </span>
              </div>
            )}

            {erp.status === "failed" && (
              <div className="border-t border-line px-3 py-2.5">
                <p className="text-[12.5px] leading-relaxed text-danger">{erp.error ? tText(erp.error) : t("It couldn't start.")}</p>
                {erp.kind === "local" && (
                  <button type="button" disabled={busy} onClick={() => act(() => api.retryErp(projectId))} className={`${small} mt-2 bg-ink text-white hover:bg-ink/85`}>
                    {busy && <CircleNotch size={13} className="animate-spin" />} {t("Try again")}
                  </button>
                )}
              </div>
            )}

            {erp.status === "stopped" && (
              <div className="flex items-center gap-2 border-t border-line px-3 py-2.5">
                <span className="min-w-0 flex-1 text-[12.5px] text-muted-foreground">{t("Stopped. Its data is kept.")}</span>
                <button type="button" disabled={busy} onClick={() => act(() => api.retryErp(projectId))} className={`${small} bg-ink text-white hover:bg-ink/85`}>
                  {busy && <CircleNotch size={13} className="animate-spin" />} {t("Start again")}
                </button>
              </div>
            )}

            {erp.status === "ready" && erp.kind === "local" && <SignIn projectId={projectId} />}

            {/* Stop (one Stackee runs, data kept) or forget (the owner's own): small, at the bottom, asked first. */}
            {/* Not while it starts: the backend can't stop a setup half-way (it says to wait). */}
            {(erp.kind === "local" ? erp.status === "ready" : true) && (
              <div className="flex justify-end border-t border-line px-2 py-1">
                {erp.kind === "local" ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => window.confirm(t("Stop the ERP? Its data stays; you can start it again.")) && act(() => api.stopErp(projectId))}
                    className={`${small} h-7 px-2 text-muted-foreground hover:text-ink`}
                  >
                    <Power size={13} /> {t("Stop")}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      window.confirm(t("Disconnect this ERPNext? Stackee forgets its keys; nothing in it is deleted.")) && act(() => api.forgetErp(projectId))
                    }
                    className={`${small} h-7 px-2 text-muted-foreground hover:text-ink`}
                  >
                    <Plugs size={13} /> {t("Disconnect")}
                  </button>
                )}
              </div>
            )}
          </div>

          {erp.waiting.length > 0 && (
            <div>
              <p className="mb-1.5 mt-3 text-[12px] font-medium text-faint">{t("Waiting for your OK ({n})", { n: erp.waiting.length })}</p>
              <ul className="space-y-2">
                {erp.waiting.map((row) => (
                  <li key={row.id} className="rounded-xl border border-[#f1c48b] bg-surface px-3 py-2.5">
                    <Entry row={row} name={names[row.bot]} />
                    <ErpAnswer id={row.id} why={row.why} link={row.link} onAnswered={() => load()} />
                  </li>
                ))}
              </ul>
            </div>
          )}

          {recent.length > 0 && (
            <div>
              <p className="mb-1.5 mt-3 text-[12px] font-medium text-faint">{t("Recent")}</p>
              <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
                {recent.map((row) => (
                  <li key={row.id} className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink" title={row.summary}>
                        {row.summary || `${row.doctype} ${row.docname}`}
                      </span>
                      <span className={`shrink-0 text-[11px] font-medium ${RESULT[row.status].tone}`}>{t(RESULT[row.status].label)}</span>
                    </div>
                    {row.result && row.status !== "declined" && (
                      <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-relaxed text-muted-foreground">{tText(row.result)}</p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {problem && <p className="mt-1.5 text-[12px] text-danger">{tText(problem)}</p>}
    </section>
  );
}

/** What a waiting draft is: the bot that made it, who it's with, the amount, and the draft as read. */
function Entry({ row, name }: { row: ErpRequest; name?: string }) {
  const tText = useTText();
  const amount = row.amount != null ? `${row.amount.toLocaleString()} ${row.currency}`.trim() : "";
  return (
    <>
      <p className="text-[12px] text-muted-foreground">
        <span className="font-semibold text-ink">{tText(name || row.bot)}</span>
        {[row.doctype, row.party, amount].filter(Boolean).map((part) => ` · ${part}`)}
      </p>
      {row.summary && <p className="mt-0.5 whitespace-pre-line text-[12.5px] leading-relaxed text-ink">{row.summary}</p>}
    </>
  );
}

/** An ERP Stackee runs: its Administrator sign-in, fetched only when asked, the password hidden until shown. */
/**
 * Opens the ERP on this PC already signed in: Stackee asks ERPNext for its own one-time sign-in link (the one
 * "Login with Email Link" would email) and opens it. The tab opens first, on the click, so no pop-up blocker
 * stops it; if the link can't be made, it opens the sign-in page instead.
 */
function OpenSignedIn({ projectId, url }: { projectId: string; url: string }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const open = async () => {
    const tab = window.open("about:blank", "_blank");
    if (tab) tab.opener = null;
    setBusy(true);
    try {
      const { url: signedIn } = await api.openErp(projectId);
      if (tab) tab.location.href = signedIn;
      else window.open(signedIn, "_blank", "noreferrer");
    } catch {
      if (tab) tab.location.href = url;
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" onClick={open} disabled={busy} className={`${small} shrink-0 border border-line bg-surface text-ink hover:bg-surface-2`}>
      {busy ? <CircleNotch size={13} className="animate-spin" /> : null}
      {t("Open ERPNext")} {!busy && <ArrowSquareOut size={13} />}
    </button>
  );
}

function SignIn({ projectId }: { projectId: string }) {
  const t = useT();
  const [login, setLogin] = useState<{ user: string; password: string } | null>(null);
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const open = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const got = await api.erpLogin(projectId);
      setLogin({ user: got.user, password: got.password });
    } catch (e) {
      setProblem(e instanceof Error ? e.message : t("It didn't go through"));
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    if (!login) return;
    try {
      await navigator.clipboard.writeText(login.password);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // the owner can still reveal it and copy it by hand
    }
  };
  if (!login)
    return (
      <div className="border-t border-line px-3 py-2">
        <button type="button" disabled={busy} onClick={open} className={`${small} -ml-1.5 px-1.5 text-muted-foreground hover:text-ink`}>
          {busy ? <CircleNotch size={13} className="animate-spin" /> : <Key size={13} />} {t("Show sign-in")}
        </button>
        {problem && <p className="mt-1 text-[11.5px] text-danger">{problem}</p>}
      </div>
    );
  return (
    <div className="space-y-1.5 border-t border-line px-3 py-2.5 text-[12.5px]">
      <div className="flex items-center gap-2">
        <span className="w-20 shrink-0 text-muted-foreground">{t("User")}</span>
        <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-ink">{login.user}</code>
      </div>
      <div className="flex items-center gap-2">
        <span className="w-20 shrink-0 text-muted-foreground">{t("Password")}</span>
        <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-ink">{shown ? login.password : "•".repeat(12)}</code>
        <button
          type="button"
          onClick={() => setShown((v) => !v)}
          aria-label={shown ? t("Hide the password") : t("Show the password")}
          title={shown ? t("Hide the password") : t("Show the password")}
          className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground transition hover:bg-surface-2 hover:text-ink"
        >
          {shown ? <EyeSlash size={14} /> : <Eye size={14} />}
        </button>
        <button
          type="button"
          onClick={copy}
          aria-label={t("Copy the password")}
          title={copied ? t("Copied") : t("Copy the password")}
          className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground transition hover:bg-surface-2 hover:text-ink"
        >
          <Copy size={14} />
        </button>
      </div>
      {copied && <p className="text-[11.5px] text-[#16714a]">{t("Copied")}</p>}
      <p className="text-[11.5px] leading-relaxed text-muted-foreground">
        {t("On ERPNext's sign-in page, type Administrator in the Email field. Open ERPNext above signs you in without this.")}
      </p>
      <button
        type="button"
        onClick={() => {
          setLogin(null);
          setShown(false);
        }}
        className="text-[11.5px] text-muted-foreground transition hover:text-ink"
      >
        {t("Hide sign-in")}
      </button>
    </div>
  );
}

/** No ERP yet: start ERPNext on this PC, or connect the owner's own (the only way when Stackee is online). */
function SetUp({ projectId, canRun, busy, act }: { projectId: string; canRun: boolean; busy: boolean; act: (work: () => Promise<ErpStatus>) => Promise<void> }) {
  const t = useT();
  const [mode, setMode] = useState<"start" | "connect" | null>(null);
  const showing = canRun ? mode : "connect";
  const option = (id: "start" | "connect", icon: React.ReactNode, title: string, line: string) => (
    <button
      type="button"
      onClick={() => setMode((m) => (m === id ? null : id))}
      aria-expanded={mode === id}
      className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition hover:bg-surface-2 ${mode === id ? "border-ink/30 bg-surface-2" : "border-line"}`}
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-ink">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-medium text-ink">{title}</span>
        <span className="block truncate text-[12px] text-muted-foreground">{line}</span>
      </span>
    </button>
  );
  return (
    <div className="space-y-1.5">
      {canRun ? (
        <>
          {option("start", <Calculator size={19} />, t("Start a new ERPNext on this PC"), t("Stackee runs it for this project, in Docker"))}
          {option("connect", <Plugs size={19} />, t("Connect my ERPNext"), t("One you already have, with an API key"))}
        </>
      ) : (
        <p className="text-[12.5px] leading-relaxed text-muted-foreground">{t("Your Stackee is online, so it can't run an ERP here.")}</p>
      )}
      {showing === "start" && <StartForm projectId={projectId} busy={busy} act={act} />}
      {showing === "connect" && <ConnectForm projectId={projectId} busy={busy} act={act} />}
    </div>
  );
}

function StartForm({ projectId, busy, act }: { projectId: string; busy: boolean; act: (work: () => Promise<ErpStatus>) => Promise<void> }) {
  const t = useT();
  const [company, setCompany] = useState("");
  const [country, setCountry] = useState(COUNTRIES[0][0]);
  const [currency, setCurrency] = useState(COUNTRIES[0][1]);
  const [fy, setFy] = useState(() => `${new Date().getFullYear()}-01-01`);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void act(() => api.startErp(projectId, { company: company.trim(), country, currency: currency.trim().toUpperCase(), fy_start: fy }));
      }}
      className="space-y-3 rounded-xl border border-line bg-surface px-3.5 py-3"
    >
      <label className="block text-[12px] font-medium text-ink">
        {t("Company name")}
        <input className={`${field} mt-1`} value={company} onChange={(e) => setCompany(e.target.value)} required minLength={2} maxLength={80} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-[12px] font-medium text-ink">
          {t("Country")}
          <select
            className={`${field} mt-1`}
            value={country}
            onChange={(e) => {
              setCountry(e.target.value);
              setCurrency(COUNTRIES.find(([c]) => c === e.target.value)?.[1] ?? currency);
            }}
          >
            {COUNTRIES.map(([c]) => (
              <option key={c} value={c}>
                {t(c)}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-[12px] font-medium text-ink">
          {t("Currency")}
          <input
            className={`${field} mt-1 uppercase`}
            value={currency}
            onChange={(e) => setCurrency(e.target.value.replace(/[^a-zA-Z]/g, "").slice(0, 3))}
            required
            minLength={3}
            maxLength={3}
            autoComplete="off"
          />
        </label>
      </div>
      <label className="block text-[12px] font-medium text-ink">
        {t("Financial year starts")}
        <input type="date" className={`${field} mt-1`} value={fy} onChange={(e) => setFy(e.target.value)} />
      </label>
      <p className="text-[11.5px] leading-relaxed text-muted-foreground">{t("The first start downloads about 8 GB and takes 5-10 minutes.")}</p>
      <button type="submit" disabled={busy || company.trim().length < 2} className={`${small} bg-ink text-white hover:bg-ink/85`}>
        {busy && <CircleNotch size={13} className="animate-spin" />} {t("Start ERPNext")}
      </button>
    </form>
  );
}

function ConnectForm({ projectId, busy, act }: { projectId: string; busy: boolean; act: (work: () => Promise<ErpStatus>) => Promise<void> }) {
  const t = useT();
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const [secret, setSecret] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void act(() => api.connectErp(projectId, { url: url.trim(), api_key: key.trim(), api_secret: secret.trim() }));
      }}
      className="space-y-3 rounded-xl border border-line bg-surface px-3.5 py-3"
    >
      <label className="block text-[12px] font-medium text-ink">
        {t("ERPNext address")}
        <input className={`${field} mt-1`} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://mycompany.erpnext.com" required maxLength={300} autoComplete="off" />
      </label>
      <label className="block text-[12px] font-medium text-ink">
        {t("API key")}
        <input className={`${field} mt-1`} value={key} onChange={(e) => setKey(e.target.value)} required minLength={5} maxLength={200} autoComplete="off" />
      </label>
      <label className="block text-[12px] font-medium text-ink">
        {t("API secret")}
        <input type="password" className={`${field} mt-1`} value={secret} onChange={(e) => setSecret(e.target.value)} required minLength={5} maxLength={200} autoComplete="new-password" />
      </label>
      <p className="text-[11.5px] leading-relaxed text-muted-foreground">{t("In ERPNext: your user menu, My Settings, API Access, Generate Keys.")}</p>
      <button type="submit" disabled={busy} className={`${small} bg-ink text-white hover:bg-ink/85`}>
        {busy && <CircleNotch size={13} className="animate-spin" />} {t("Connect")}
      </button>
    </form>
  );
}
