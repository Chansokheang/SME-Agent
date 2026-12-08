"use client";

import { ArrowSquareOut, CheckCircle, CircleNotch, Database, LockSimple } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import RepoPicker from "@/components/build/RepoPicker";
import { BrandTile, NeonMark, SupabaseMark } from "@/components/ui/brands";
import { Collapse } from "@/components/ui/motion";
import { api, type ConnectedAccounts, type DbConnection, type DbProvider, type GitHubInfo, type VercelInfo } from "@/lib/api";
import { useT } from "@/lib/i18n";

const DB_SERVICES: { key: DbProvider; name: string; mark: React.ReactNode; link?: string; hint: string; placeholder: string }[] = [
  {
    key: "supabase",
    name: "Supabase",
    mark: <SupabaseMark size={16} />,
    link: "https://supabase.com/dashboard",
    hint: "Create a free project, press Connect, choose Session pooler and copy the address. Put your database password in it.",
    placeholder: "postgresql://postgres.xxxx:password@aws-0-....pooler.supabase.com:5432/postgres",
  },
  {
    key: "neon",
    name: "Neon",
    mark: <NeonMark size={16} />,
    link: "https://console.neon.tech",
    hint: "Create a project, press Connect and copy the address.",
    placeholder: "postgresql://user:password@ep-....neon.tech/neondb?sslmode=require",
  },
  {
    key: "postgres",
    name: "My own",
    mark: <Database size={16} weight="duotone" className="text-primary" />,
    hint: "Paste the address of a PostgreSQL database whose user can create tables.",
    placeholder: "postgresql://user:password@your-server:5432/your_database",
  },
];

/** Sent when GitHub, Vercel or the live database is connected or changed anywhere: the map and the chat read them again. */
export const ACCOUNTS_CHANGED = "stackee:accounts";

/** The three accounts the website goes online with, one simple row each. */
export default function AccountRows({
  projectId,
  github,
  database,
  vercel,
  needsDatabase,
  suggestedName,
  locked,
  onGitHubChange,
  onDatabaseChange,
  onVercelChange,
}: {
  projectId: string;
  github: GitHubInfo | null;
  database: DbConnection | null;
  vercel: VercelInfo | null;
  needsDatabase: boolean;
  suggestedName: string;
  /** True while the website is going online: accounts can't change mid-way. */
  locked: boolean;
  onGitHubChange: (github: GitHubInfo | null) => void;
  onDatabaseChange: (database: DbConnection | null) => void;
  onVercelChange: (vercel: VercelInfo | null) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState<"github" | "database" | "vercel" | null>(null);
  // Every change is also told to the rest of the screen (the map's account nodes, the chat's cards).
  const tell = () => window.dispatchEvent(new Event(ACCOUNTS_CHANGED));
  const told = {
    onGitHubChange: (v: GitHubInfo | null) => (onGitHubChange(v), tell()),
    onDatabaseChange: (v: DbConnection | null) => (onDatabaseChange(v), tell()),
    onVercelChange: (v: VercelInfo | null) => (onVercelChange(v), tell()),
  };
  // Accounts connected to other projects, to connect here in one click.
  const [others, setOthers] = useState<ConnectedAccounts>({ github: [], vercel: [] });
  useEffect(() => {
    api.getConnectors().then(
      (all) =>
        setOthers({
          github: all.github.filter((a) => a.project_id !== projectId),
          vercel: all.vercel.filter((a) => a.project_id !== projectId),
        }),
      () => {},
    );
  }, [projectId, github, vercel]);
  const toggle = (key: typeof open) => setOpen(open === key ? null : key);
  const dbService = DB_SERVICES.find((s) => s.key === database?.provider);

  return (
    <section className="overflow-hidden rounded-lg border border-line bg-surface">
      <Row
        logo={<BrandTile brand="github" size={32} />}
        name="GitHub"
        purpose={t("Keeps your website's code")}
        connected={github ? { label: github.repo, href: github.url } : null}
        open={open === "github"}
        locked={locked}
        onToggle={() => toggle("github")}
        onDisconnect={async () => {
          await api.disconnectGitHub(projectId);
          told.onGitHubChange(null);
        }}
      >
        <GitHubForm
          projectId={projectId}
          suggestedName={suggestedName}
          accounts={others.github}
          onDone={(g) => {
            told.onGitHubChange(g);
            setOpen(null);
          }}
        />
      </Row>

      {needsDatabase && (
        <Row
          logo={
            <span className="grid size-8 place-items-center rounded-[9px] bg-[#1c1c1c]">
              {dbService?.key === "neon" ? (
                <NeonMark size={18} />
              ) : dbService?.key === "postgres" ? (
                <Database size={18} weight="duotone" className="text-white" />
              ) : (
                <SupabaseMark size={18} />
              )}
            </span>
          }
          name={dbService && dbService.key !== "postgres" ? dbService.name : t("Database")}
          purpose={t("Keeps your orders, accounts and content")}
          connected={database ? { label: database.host } : null}
          open={open === "database"}
          locked={locked}
          confirmDisconnect
          onToggle={() => toggle("database")}
          onDisconnect={async () => {
            await api.deleteConnection(projectId);
            told.onDatabaseChange(null);
          }}
        >
          <DatabaseForm
            projectId={projectId}
            onDone={(d) => {
              told.onDatabaseChange(d);
              setOpen(null);
            }}
          />
        </Row>
      )}

      <Row
        logo={<BrandTile brand="vercel" size={32} />}
        name="Vercel"
        purpose={t("Runs your website online")}
        connected={vercel ? { label: vercel.username } : null}
        open={open === "vercel"}
        locked={locked}
        onToggle={() => toggle("vercel")}
        onDisconnect={async () => {
          await api.disconnectVercel(projectId);
          told.onVercelChange(null);
        }}
      >
        <VercelForm
          projectId={projectId}
          accounts={others.vercel}
          onDone={(v) => {
            told.onVercelChange(v);
            setOpen(null);
          }}
        />
      </Row>

      <p className="flex items-center gap-1.5 bg-surface-2/60 px-4 py-2 text-xs text-faint">
        <LockSimple size={13} className="shrink-0" />
        {t("These are your own free accounts. Keys are stored encrypted.")}
      </p>
    </section>
  );
}

function Row({
  logo,
  name,
  purpose,
  connected,
  open,
  locked,
  confirmDisconnect = false,
  onToggle,
  onDisconnect,
  children,
}: {
  logo: React.ReactNode;
  name: string;
  purpose: string;
  connected: { label: string; href?: string } | null;
  open: boolean;
  locked: boolean;
  confirmDisconnect?: boolean;
  onToggle: () => void;
  onDisconnect: () => Promise<void>;
  children: React.ReactNode;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  async function disconnect() {
    setBusy(true);
    try {
      await onDisconnect();
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  return (
    <div className="border-b border-line">
      <div className="flex items-center gap-3 px-4 py-3">
        <span className="shrink-0">{logo}</span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-sm font-semibold">
            {name}
            {connected && <CheckCircle size={14} weight="fill" className="text-emerald-500" />}
          </p>
          {connected ? (
            connected.href ? (
              <a
                href={connected.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex max-w-full items-center gap-1 truncate text-sm text-accent-foreground hover:underline"
              >
                {connected.label} <ArrowSquareOut size={11} className="shrink-0" />
              </a>
            ) : (
              <p className="truncate text-sm text-muted-foreground">{connected.label}</p>
            )
          ) : (
            <p className="text-[11.5px] text-muted-foreground">{purpose}</p>
          )}
        </div>
        {connected ? (
          confirming ? (
            <span className="flex shrink-0 items-center gap-1 text-sm">
              <button
                onClick={disconnect}
                disabled={busy}
                className="rounded-lg bg-danger px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50"
              >
                {t("Disconnect")}
              </button>
              <button onClick={() => setConfirming(false)} className="px-2 py-1 text-xs text-muted-foreground hover:text-ink">
                {t("Keep")}
              </button>
            </span>
          ) : (
            <button
              onClick={() => (confirmDisconnect ? setConfirming(true) : disconnect())}
              disabled={busy || locked}
              className="shrink-0 rounded-lg px-2.5 py-1 text-xs font-semibold text-faint transition hover:bg-danger-soft hover:text-danger disabled:opacity-40"
            >
              {t("Disconnect")}
            </button>
          )
        ) : (
          <button
            onClick={onToggle}
            disabled={locked}
            className={`inline-flex h-8 shrink-0 items-center rounded-md border px-3 text-[11.5px] font-medium transition active:scale-[0.98] disabled:opacity-40 ${
              open ? "border-transparent text-muted-foreground hover:text-ink" : "border-line-strong bg-surface text-ink hover:bg-surface-2"
            }`}
          >
            {open ? t("Close") : t("Connect")}
          </button>
        )}
      </div>
      <Collapse open={open && !connected} className="px-4 pb-4 sm:pl-[3.75rem]">
        {children}
      </Collapse>
    </div>
  );
}

const inputClass =
  "h-8 w-full rounded-md border border-line-strong bg-surface px-2.5 font-mono text-xs outline-none transition placeholder:text-faint focus:border-primary focus:ring-2 focus:ring-accent";

function Hint({ href, label, children }: { href?: string; label?: string; children: React.ReactNode }) {
  return (
    <p className="text-sm leading-relaxed text-muted-foreground">
      {children}{" "}
      {href && (
        <a href={href} target="_blank" rel="noopener noreferrer" className="font-medium text-accent-foreground hover:underline">
          {label} <ArrowSquareOut size={11} className="inline" />
        </a>
      )}
    </p>
  );
}

function Submit({ busy, disabled, label }: { busy: boolean; disabled: boolean; label: string }) {
  const t = useT();
  return (
    <button
      disabled={busy || disabled}
      className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-md bg-ink px-3 text-[11.5px] font-medium text-white transition hover:bg-ink/85 active:scale-[0.98] disabled:bg-line-strong"
    >
      {busy && <CircleNotch size={13} className="animate-spin" />}
      {busy ? t("Checking...") : label}
    </button>
  );
}

function Failure({ text }: { text: string | null }) {
  return text ? <p className="anim-in mt-2 rounded-md bg-danger-soft px-3 py-2 text-[11.5px] text-danger">{text}</p> : null;
}

/** A one-click button for an account already connected to another project. */
function Reuse({ label, from, busy, onClick }: { label: string; from: string; busy: boolean; onClick: () => void }) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className="lift flex w-full items-center gap-2.5 rounded-md border border-line px-3 py-2 text-left disabled:opacity-50"
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{t("Use {name}", { name: label })}</span>
        <span className="block truncate text-xs text-muted-foreground">{t("Already connected on {project}", { project: from })}</span>
      </span>
      <span className="shrink-0 rounded-md bg-ink px-2.5 py-1 text-xs font-medium text-white">{busy ? t("Connecting...") : t("Connect")}</span>
    </button>
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <div className="flex gap-2.5">
      <span className="mt-1 grid size-5 shrink-0 place-items-center rounded-full bg-surface-2 text-[10px] font-semibold text-muted-foreground">{n}</span>
      <div className="min-w-0 flex-1 space-y-1.5">{children}</div>
    </div>
  );
}

function OpenLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line-strong px-3 text-[11.5px] font-medium transition hover:bg-surface-2"
    >
      {children} <ArrowSquareOut size={12} />
    </a>
  );
}

// GitHub's token page with the name and the one permission Stackee needs already filled in.
const GITHUB_TOKEN_URL = "https://github.com/settings/tokens/new?description=Stackee&scopes=repo";

function GitHubForm({
  projectId,
  suggestedName,
  accounts,
  onDone,
}: {
  projectId: string;
  suggestedName: string;
  accounts: ConnectedAccounts["github"];
  onDone: (github: GitHubInfo) => void;
}) {
  // The owner's GitHub account (from setup) first: each project picks a repository or makes a new one.
  const tokenForm = <GitHubTokenForm projectId={projectId} suggestedName={suggestedName} accounts={accounts} onDone={onDone} />;
  return <RepoPicker projectId={projectId} suggestedName={suggestedName} onDone={onDone} fallback={tokenForm} />;
}

function GitHubTokenForm({
  projectId,
  suggestedName,
  accounts,
  onDone,
}: {
  projectId: string;
  suggestedName: string;
  accounts: ConnectedAccounts["github"];
  onDone: (github: GitHubInfo) => void;
}) {
  const t = useT();
  const [repo, setRepo] = useState(suggestedName || "my-website");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function connect(how: { token?: string; from?: string }, id: string) {
    if (!repo.trim()) return setError(t("Give the repository a name."));
    setBusy(id);
    setError(null);
    try {
      onDone(await api.connectGitHub(projectId, repo.trim(), how.token ?? "", how.from));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-3">
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-muted-foreground">{t("Repository for the code")}</span>
        <input value={repo} onChange={(e) => setRepo(e.target.value)} spellCheck={false} autoComplete="off" className={inputClass} />
        <span className="mt-1 block text-xs text-faint">{t("Private, in your GitHub account, and created for you if it's new. For an organisation, write org/name.")}</span>
      </label>

      {accounts.map((a) => (
        <Reuse key={a.login} label={`@${a.login}`} from={a.project_name} busy={busy === a.login} onClick={() => connect({ from: a.project_id }, a.login)} />
      ))}

      <form
        className="space-y-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          connect({ token: token.trim() }, "token");
        }}
      >
        {accounts.length > 0 && <p className="text-xs font-medium text-faint">{t("Or another GitHub account:")}</p>}
        <Step n={1}>
          <OpenLink href={GITHUB_TOKEN_URL}>{t("Create a token on GitHub")}</OpenLink>
          <p className="text-xs text-muted-foreground">{t("Its name and permission are filled in. Scroll down, press Generate token, and copy it.")}</p>
        </Step>
        <Step n={2}>
          <div className="flex gap-2">
            <input
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder={t("Paste the token (ghp_...)")}
              aria-label={t("GitHub token")}
              spellCheck={false}
              autoComplete="off"
              className={inputClass}
            />
            <Submit busy={busy === "token"} disabled={!token.trim() || Boolean(busy)} label={t("Connect")} />
          </div>
        </Step>
      </form>
      <Failure text={error} />
    </div>
  );
}

function DatabaseForm({ projectId, onDone }: { projectId: string; onDone: (database: DbConnection) => void }) {
  const t = useT();
  const [provider, setProvider] = useState<DbProvider>("supabase");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const service = DB_SERVICES.find((s) => s.key === provider)!;

  return (
    <form
      className="space-y-2.5"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          // Test first, then save: only a working database is kept.
          const test = await api.testConnection(projectId, provider, url.trim());
          if (!test.ok) setError([test.error, test.hint].filter(Boolean).join(" "));
          else if (test.can_create === false) setError(t("This database user can't create tables. Use the main database user."));
          else onDone(await api.saveConnection(projectId, provider, url.trim()));
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t("Database service")}>
        {DB_SERVICES.map((s) => (
          <button
            key={s.key}
            type="button"
            role="radio"
            aria-checked={s.key === provider}
            onClick={() => {
              setProvider(s.key);
              setError(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition ${
              s.key === provider ? "border-primary bg-accent text-accent-foreground" : "border-line text-muted-foreground hover:border-line-strong"
            }`}
          >
            {s.mark}
            {t(s.name)}
          </button>
        ))}
      </div>
      <Hint href={service.link} label={t("Open {name}", { name: t(service.name) })}>
        {t(service.hint)}
      </Hint>
      <div className="flex gap-2">
        <input
          type="password"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder={service.placeholder}
          aria-label={t("Database address")}
          spellCheck={false}
          autoComplete="off"
          className={inputClass}
        />
        <Submit busy={busy} disabled={!url.trim()} label={t("Connect")} />
      </div>
      <Failure text={error} />
    </form>
  );
}

function VercelForm({
  projectId,
  accounts,
  onDone,
}: {
  projectId: string;
  accounts: ConnectedAccounts["vercel"];
  onDone: (vercel: VercelInfo) => void;
}) {
  const t = useT();
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function connect(how: { token?: string; from?: string }, id: string) {
    setBusy(id);
    setError(null);
    try {
      onDone(await api.connectVercel(projectId, how.token ?? "", how.from));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-3">
      {accounts.map((a) => (
        <Reuse key={a.username} label={a.username} from={a.project_name} busy={busy === a.username} onClick={() => connect({ from: a.project_id }, a.username)} />
      ))}
      <form
        className="space-y-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          connect({ token: token.trim() }, "token");
        }}
      >
        {accounts.length > 0 && <p className="text-xs font-medium text-faint">{t("Or another Vercel account:")}</p>}
        <Step n={1}>
          <OpenLink href="https://vercel.com/account/settings/tokens">{t("Create a token on Vercel")}</OpenLink>
          <p className="text-xs text-muted-foreground">
            {t("Name it Stackee, keep the scope on your account, press Create and copy it.")}{" "}
            {t("No account yet? {signup}.").split("{signup}")[0]}
            <a href="https://vercel.com/signup" target="_blank" rel="noopener noreferrer" className="font-medium text-accent-foreground hover:underline">
              {t("Sign up free")}
            </a>
            {t("No account yet? {signup}.").split("{signup}")[1]}
          </p>
        </Step>
        <Step n={2}>
          <div className="flex gap-2">
            <input
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder={t("Paste the token")}
              aria-label={t("Vercel token")}
              spellCheck={false}
              autoComplete="off"
              className={inputClass}
            />
            <Submit busy={busy === "token"} disabled={!token.trim() || Boolean(busy)} label={t("Connect")} />
          </div>
        </Step>
      </form>
      <Failure text={error} />
    </div>
  );
}
