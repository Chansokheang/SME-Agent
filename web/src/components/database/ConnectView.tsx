"use client";

import {
  ArrowSquareOut,
  ArrowsClockwise,
  CheckCircle,
  CircleNotch,
  Database,
  Eye,
  EyeSlash,
  Lightning,
  LockSimple,
  Plugs,
  ShieldCheck,
  WarningCircle,
  type Icon,
} from "@phosphor-icons/react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useState } from "react";
import CreateTables from "@/components/database/CreateTables";
import { api, type ConnectionTest, type DbConnection, type DbProvider } from "@/lib/api";
import { useT, useTText } from "@/lib/i18n";

const PROVIDERS: {
  key: DbProvider;
  icon: Icon;
  title: string;
  text: string;
  link?: { href: string; label: string };
  steps: string[];
  placeholder: string;
}[] = [
  {
    key: "supabase",
    icon: Lightning,
    title: "Supabase",
    text: "Free to start, easy dashboard. Recommended.",
    link: { href: "https://supabase.com/dashboard", label: "Open Supabase" },
    steps: [
      "Create a free project. Write down the database password you choose.",
      "In the project, click Connect at the top of the page.",
      "Pick Session pooler and copy the URI.",
      "Paste it below and replace [YOUR-PASSWORD] with your database password.",
    ],
    placeholder: "postgresql://postgres.abcdefgh:your-password@aws-0-ap-northeast-2.pooler.supabase.com:5432/postgres",
  },
  {
    key: "neon",
    icon: Database,
    title: "Neon",
    text: "Serverless PostgreSQL with a free plan.",
    link: { href: "https://console.neon.tech", label: "Open Neon" },
    steps: ["Create a project.", "On the dashboard, click Connect and copy the connection string.", "Paste it below."],
    placeholder: "postgresql://user:password@ep-example-123456.ap-southeast-1.aws.neon.tech/neondb?sslmode=require",
  },
  {
    key: "postgres",
    icon: Plugs,
    title: "My own PostgreSQL",
    text: "Any PostgreSQL server you already run.",
    steps: [
      "Use a database user that can create tables.",
      "Make sure the server accepts connections from outside.",
      "Paste the connection string below.",
    ],
    placeholder: "postgresql://user:password@your-server.example.com:5432/your_database",
  },
];

/** Final step of Stage 2: connect the database the finished website will use. */
export default function ConnectView({
  projectId,
  approved,
  connection,
  onChange,
}: {
  projectId: string;
  approved: boolean;
  connection: DbConnection | null;
  onChange: (connection: DbConnection | null) => void;
}) {
  const t = useT();
  const [replacing, setReplacing] = useState(false);

  if (!approved) {
    return (
      <div className="grid place-items-center py-16 text-center">
        <div className="max-w-sm">
          <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-surface-2 text-faint">
            <LockSimple size={26} />
          </span>
          <p className="mt-4 font-display text-lg font-bold">{t("Approve the design first")}</p>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            {t("Once the design is approved, you choose where your website will keep its data.")}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header>
        <h3 className="font-display text-2xl font-bold tracking-tight">{t("Where will your website's data live?")}</h3>
        <p className="mt-2 max-w-[60ch] text-[13px] leading-relaxed text-muted-foreground">
          {t(
            "Bookings, menus and customer details are stored in a database you own. We don't keep your website's data on our platform, so you stay in control even if you leave.",
          )}
        </p>
      </header>

      {connection && !replacing ? (
        <>
          <ConnectedCard projectId={projectId} connection={connection} onReplace={() => setReplacing(true)} onChange={onChange} />
          <CreateTables
            key={connection.tested_at}
            projectId={projectId}
            onCreated={() => api.getConnection(projectId).then(onChange)}
          />
        </>
      ) : (
        <ConnectForm
          projectId={projectId}
          canCancel={Boolean(connection)}
          onCancel={() => setReplacing(false)}
          onSaved={(saved) => {
            setReplacing(false);
            onChange(saved);
          }}
        />
      )}

      <p className="flex items-start gap-2 rounded-2xl bg-surface-2 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
        <ShieldCheck size={16} className="mt-px shrink-0 text-primary" />
        {t(
          "The connection string is stored encrypted and is never shown to Stackee, written into your code or displayed again. It is only used to set up your tables and import your data when the site goes live.",
        )}
      </p>
    </div>
  );
}

export function ConnectForm({
  projectId,
  canCancel,
  onCancel,
  onSaved,
}: {
  projectId: string;
  canCancel: boolean;
  onCancel: () => void;
  onSaved: (connection: DbConnection) => void;
}) {
  const t = useT();
  const tText = useTText();
  const [provider, setProvider] = useState<DbProvider>("supabase");
  const [url, setUrl] = useState("");
  const [visible, setVisible] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<ConnectionTest | null>(null);
  // Saving needs a successful test of exactly this string.
  const [testedUrl, setTestedUrl] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const reduce = useReducedMotion();
  const guide = PROVIDERS.find((p) => p.key === provider)!;
  const testedOk = result?.ok && testedUrl === url.trim();

  async function test() {
    setTesting(true);
    setSaveError(null);
    try {
      const outcome = await api.testConnection(projectId, provider, url);
      setResult(outcome);
      setTestedUrl(url.trim());
    } catch (e) {
      setResult({ ok: false, error: (e as Error).message } as ConnectionTest);
    } finally {
      setTesting(false);
    }
  }

  async function save() {
    setSaving(true);
    setSaveError(null);
    try {
      onSaved(await api.saveConnection(projectId, provider, url));
      setUrl("");
    } catch (e) {
      setSaveError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-2" role="radiogroup" aria-label={t("Database service")}>
        {PROVIDERS.map((p) => {
          const selected = p.key === provider;
          return (
            <button
              key={p.key}
              role="radio"
              aria-checked={selected}
              onClick={() => {
                setProvider(p.key);
                setResult(null);
              }}
              className={`group flex items-center gap-4 rounded-2xl border p-3.5 text-left transition duration-300 hover:-translate-y-0.5 ${
                selected ? "border-primary bg-accent" : "border-line bg-surface hover:border-line-strong"
              }`}
            >
              <span
                className={`grid size-10 shrink-0 place-items-center rounded-xl transition-transform duration-500 group-hover:scale-105 ${
                  selected ? "bg-primary text-white" : "bg-surface-2 text-primary"
                }`}
              >
                <p.icon size={20} weight="duotone" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className={`font-semibold ${selected ? "text-accent-foreground" : ""}`}>{t(p.title)}</span>
                  {p.key === "supabase" && (
                    <span className="rounded-full bg-primary px-2 py-0.5 text-[10px] font-semibold text-white">{t("Recommended")}</span>
                  )}
                </span>
                <span className="block text-sm text-muted-foreground">{t(p.text)}</span>
              </span>
              <span
                aria-hidden
                className={`grid size-5 shrink-0 place-items-center rounded-full border-2 ${selected ? "border-primary" : "border-line-strong"}`}
              >
                {selected && <span className="size-2.5 rounded-full bg-primary" />}
              </span>
            </button>
          );
        })}
      </div>

      <div className="rounded-2xl border border-line p-5">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-semibold">{t("How to get your connection string")}</p>
          {guide.link && (
            <a
              href={guide.link.href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:text-primary/90"
            >
              {t(guide.link.label)}
              <ArrowSquareOut size={14} />
            </a>
          )}
        </div>
        <ol className="mt-3 space-y-2">
          {guide.steps.map((step, i) => (
            <li key={step} className="flex gap-3 text-sm leading-relaxed text-muted-foreground">
              <span className="grid size-5 shrink-0 place-items-center rounded-full bg-accent text-[10px] font-semibold text-accent-foreground">
                {i + 1}
              </span>
              {t(step)}
            </li>
          ))}
        </ol>

        <label htmlFor="connection-string" className="mt-5 block text-sm font-medium">
          {t("Connection string")}
        </label>
        <div className="mt-2 flex items-center gap-2 rounded-xl border border-line-strong bg-surface px-3 transition focus-within:border-primary focus-within:ring-4 focus-within:ring-accent">
          <input
            id="connection-string"
            type={visible ? "text" : "password"}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder={guide.placeholder}
            autoComplete="off"
            spellCheck={false}
            className="min-w-0 flex-1 bg-transparent py-3 font-mono text-xs outline-none placeholder:text-faint"
          />
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? t("Hide connection string") : t("Show connection string")}
            className="text-faint transition hover:text-ink"
          >
            {visible ? <EyeSlash size={18} /> : <Eye size={18} />}
          </button>
        </div>
        <p className="mt-2 text-xs text-faint">{t("Starts with postgresql://. Your password is part of it.")}</p>

        <AnimatePresence>
          {result && (
            <motion.div
              initial={reduce ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduce ? undefined : { opacity: 0 }}
              className={`mt-4 flex gap-2.5 rounded-xl px-4 py-3 text-sm ${
                result.ok ? "bg-accent text-accent-foreground" : "bg-danger-soft text-danger"
              }`}
            >
              {result.ok ? (
                <CheckCircle size={18} weight="fill" className="mt-px shrink-0" />
              ) : (
                <WarningCircle size={18} weight="fill" className="mt-px shrink-0" />
              )}
              <div className="space-y-0.5">
                {result.ok ? (
                  <>
                    <p className="font-medium">{t("Connected to {host}", { host: result.host ?? "" })}</p>
                    <p className="text-xs opacity-80">
                      PostgreSQL {result.server_version}.{" "}
                      {result.table_count
                        ? result.table_count === 1
                          ? t("It already has 1 table; your website's tables will be added next to it.")
                          : t("It already has {n} tables; your website's tables will be added next to them.", { n: result.table_count })
                        : t("The database is empty and ready.")}
                    </p>
                    {result.can_create === false && (
                      <p className="text-xs text-danger">{t("This user can't create tables. Use the main database user.")}</p>
                    )}
                  </>
                ) : (
                  <>
                    <p className="font-medium">{tText(result.error ?? "")}</p>
                    {result.hint && <p className="text-xs opacity-80">{tText(result.hint)}</p>}
                  </>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        {saveError && <p className="mt-3 rounded-xl bg-danger-soft px-4 py-2.5 text-sm text-danger">{tText(saveError)}</p>}

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          {canCancel && (
            <button onClick={onCancel} className="rounded-xl px-4 py-2.5 text-sm font-medium text-muted-foreground hover:text-ink">
              {t("Cancel")}
            </button>
          )}
          <button
            onClick={test}
            disabled={!url.trim() || testing}
            className="inline-flex items-center gap-2 rounded-xl border border-line-strong bg-surface px-4 py-2.5 text-sm font-medium transition hover:border-primary hover:text-accent-foreground active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {testing && <CircleNotch size={16} className="animate-spin" />}
            {testing ? t("Testing...") : t("Test connection")}
          </button>
          <button
            onClick={save}
            disabled={!testedOk || result?.can_create === false || saving}
            title={testedOk ? "" : t("Test the connection first")}
            className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-primary/90 active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-line-strong"
          >
            {saving && <CircleNotch size={16} className="animate-spin" />}
            {t("Save connection")}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ConnectedCard({
  projectId,
  connection,
  onReplace,
  onChange,
}: {
  projectId: string;
  connection: DbConnection;
  onReplace: () => void;
  onChange: (connection: DbConnection | null) => void;
}) {
  const t = useT();
  const tText = useTText();
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<ConnectionTest | null>(null);
  const [confirming, setConfirming] = useState(false);
  const provider = PROVIDERS.find((p) => p.key === connection.provider)!;

  async function retest() {
    setChecking(true);
    try {
      const outcome = await api.retestConnection(projectId);
      setResult(outcome);
      if (outcome.ok) onChange(await api.getConnection(projectId));
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="overflow-hidden rounded-3xl border border-primary/40 bg-gradient-to-br from-accent via-surface-2 to-surface">
      <div className="flex items-start gap-4 p-5">
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-primary text-white shadow-[0_8px_24px_-10px_rgba(34,102,212,0.7)]">
          <provider.icon size={24} weight="duotone" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 font-semibold text-accent-foreground">
            <CheckCircle size={18} weight="fill" className="text-primary" />
            {t("Connected to {name}", { name: t(provider.title) })}
          </p>
          <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-muted-foreground">{t("Server")}</dt>
            <dd className="truncate font-mono text-xs leading-5">{connection.host}</dd>
            <dt className="text-muted-foreground">{t("Database")}</dt>
            <dd className="truncate font-mono text-xs leading-5">{connection.database}</dd>
            <dt className="text-muted-foreground">{t("Checked")}</dt>
            <dd className="text-xs leading-5 text-muted-foreground">
              {new Date(connection.tested_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}, PostgreSQL{" "}
              {connection.server_version}
            </dd>
          </dl>
        </div>
      </div>

      {result && !result.ok && (
        <p className="mx-5 mb-3 rounded-xl bg-danger-soft px-4 py-2.5 text-sm text-danger">
          {tText(result.error ?? "")} {result.hint ? tText(result.hint) : ""}
        </p>
      )}
      {result?.ok && <p className="mx-5 mb-3 text-sm text-accent-foreground">{t("Still connected.")}</p>}

      <div className="flex flex-wrap items-center gap-2 border-t border-primary/20 bg-surface/60 px-5 py-3">
        <button
          onClick={retest}
          disabled={checking}
          className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-accent-foreground transition hover:bg-accent disabled:opacity-50"
        >
          {checking ? <CircleNotch size={15} className="animate-spin" /> : <ArrowsClockwise size={15} />}
          {t("Test again")}
        </button>
        <button
          onClick={onReplace}
          className="rounded-lg px-3 py-1.5 text-sm font-medium text-muted-foreground transition hover:bg-surface-2 hover:text-ink"
        >
          {t("Use a different database")}
        </button>
        <span className="flex-1" />
        {confirming ? (
          <span className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">{t("Disconnect?")}</span>
            <button
              onClick={async () => {
                await api.deleteConnection(projectId);
                onChange(null);
              }}
              className="rounded-lg bg-danger px-3 py-1.5 font-medium text-white"
            >
              {t("Disconnect")}
            </button>
            <button onClick={() => setConfirming(false)} className="px-2 py-1.5 text-muted-foreground hover:text-ink">
              {t("Keep")}
            </button>
          </span>
        ) : (
          <button
            onClick={() => setConfirming(true)}
            className="rounded-lg px-3 py-1.5 text-sm text-faint transition hover:text-danger"
          >
            {t("Disconnect")}
          </button>
        )}
      </div>
    </div>
  );
}
