"use client";

import { ArrowSquareOut, Check, CircleNotch, Copy, Desktop, Key, Plus, Trash, UserCircle } from "@phosphor-icons/react";
import { useCallback, useEffect, useRef, useState } from "react";
import AppShell, { PageHeader } from "@/components/shell/AppShell";
import { Badge, btn, tableClass, tableWrap, tdClass, thClass } from "@/components/ui/kit";
import { api, type ClaudeAccounts, type OpenAIAccounts, type OpenAILogin } from "@/lib/api";

const input =
  "h-8 w-full rounded-md border border-line bg-surface px-2.5 text-[13px] outline-none transition placeholder:text-faint focus:border-primary focus:ring-2 focus:ring-primary/15";
const code = "rounded bg-surface-2 px-1 py-0.5 font-mono text-xs text-ink";

type Tab = "subscriptions" | "keys";
const TABS: { id: Tab; label: string; note: string }[] = [
  { id: "subscriptions", label: "Subscriptions", note: "Claude Pro or Max plans and ChatGPT plans, signed in once. A flat monthly price." },
  { id: "keys", label: "API keys", note: "Keys from the Anthropic Console and the OpenAI platform. Paid per use." },
];
const TAB_KEY = "gagesite:settings-tab";

/**
 * Settings: the AI accounts bots run on, in two tabs. Subscriptions: Claude (a token from
 * `claude setup-token`) and ChatGPT (signed in with a device code, so no browser is needed on this
 * computer). API keys: Anthropic and OpenAI keys. Bots run on the default Claude account unless
 * their settings pick another; one account never runs two jobs at the same time.
 */
export default function SettingsPage() {
  const [tab, setTab] = useState<Tab>("subscriptions");
  const [claude, setClaude] = useState<ClaudeAccounts | null>(null);
  const [openai, setOpenai] = useState<OpenAIAccounts | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(TAB_KEY);
      if (saved === "keys" || saved === "subscriptions") setTab(saved);
    } catch {
      /* no storage: start on the first tab */
    }
    api.getClaudeAccounts().then(setClaude).catch((e) => setLoadError((e as Error).message));
    api.getOpenAIAccounts().then(setOpenai).catch((e) => setLoadError((e as Error).message));
  }, []);

  const choose = (next: Tab) => {
    setTab(next);
    try {
      localStorage.setItem(TAB_KEY, next);
    } catch {
      /* remembering the tab is a convenience */
    }
  };

  const note = TABS.find((t) => t.id === tab)!.note;
  return (
    <AppShell>
      <main className="mx-auto w-full max-w-[960px] px-4 py-6 md:px-8">
        <PageHeader
          title="Settings"
          description="The AI accounts your bots run on. Bots use the default Claude account unless their settings pick another, and each account runs one job at a time, so no account makes parallel calls."
        />
        <div role="tablist" aria-label="Kinds of account" className="mt-5 flex gap-5 border-b border-line">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`panel-${t.id}`}
              onClick={() => choose(t.id)}
              className={`-mb-px border-b-2 pb-2.5 text-[13px] font-medium transition ${
                tab === t.id ? "border-primary text-ink" : "border-transparent text-muted-foreground hover:text-ink"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <p className="mt-3 text-[13px] text-muted-foreground">{note}</p>
        {loadError && <p className="mt-3 text-[13px] text-danger">{loadError}</p>}
        <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="mt-6 space-y-9">
          {tab === "subscriptions" ? (
            <>
              <ClaudeAccountsSection kind="token" data={claude} setData={setClaude} />
              <ChatGPTSection data={openai} setData={setOpenai} />
            </>
          ) : (
            <>
              <ClaudeAccountsSection kind="api_key" data={claude} setData={setClaude} />
              <OpenAIKeysSection data={openai} setData={setOpenai} />
            </>
          )}
        </div>
      </main>
    </AppShell>
  );
}

function Section({ title, description, actions, children }: { title: string; description: string; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold">{title}</h2>
          <p className="mt-0.5 max-w-[640px] text-[13px] text-muted-foreground">{description}</p>
        </div>
        {actions}
      </div>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function useAction<T>(set: (value: T) => void) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(
    async (key: string, action: () => Promise<T>) => {
      setBusy(key);
      setError(null);
      try {
        set(await action());
        return true;
      } catch (e) {
        setError((e as Error).message);
        return false;
      } finally {
        setBusy(null);
      }
    },
    [set],
  );
  return { busy, error, run, setError };
}

interface Row {
  id: string;
  name: string;
  detail: string;
  icon: typeof Desktop;
  /** The middle column: a badge, a button, or nothing. */
  status: React.ReactNode;
  removable: boolean;
}

function AccountTable({ rows, middle, loading, empty, onRemove, busy }: {
  rows: Row[];
  middle: string;
  loading: boolean;
  empty: string;
  onRemove: (id: string) => void;
  busy: string | null;
}) {
  const [confirm, setConfirm] = useState<string | null>(null);
  return (
    <div className={tableWrap}>
      <table className={tableClass}>
        <thead>
          <tr>
            <th scope="col" className={thClass}>Account</th>
            <th scope="col" className={`${thClass} w-[150px]`}>{middle}</th>
            <th scope="col" className={`${thClass} w-[120px]`}><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <tr>
              <td colSpan={3} className={`${tdClass} text-muted-foreground`}>Loading...</td>
            </tr>
          ) : rows.length === 0 ? (
            <tr>
              <td colSpan={3} className={`${tdClass} text-muted-foreground`}>{empty}</td>
            </tr>
          ) : (
            rows.map((r) => (
              <tr key={r.id} className="last:[&>td]:border-b-0">
                <td className={tdClass}>
                  <span className="flex min-w-0 items-center gap-2.5">
                    <r.icon size={16} className="shrink-0 text-muted-foreground" />
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{r.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">{r.detail}</span>
                    </span>
                  </span>
                </td>
                <td className={tdClass}>{r.status}</td>
                <td className={`${tdClass} text-right`}>
                  {r.removable &&
                    (confirm === r.id ? (
                      <span className="inline-flex gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            onRemove(r.id);
                            setConfirm(null);
                          }}
                          disabled={busy !== null}
                          className="inline-flex h-7 items-center rounded-md bg-danger px-2 text-xs font-medium text-white"
                        >
                          Remove
                        </button>
                        <button type="button" onClick={() => setConfirm(null)} className="h-7 rounded-md px-2 text-xs text-muted-foreground hover:text-ink">
                          Keep
                        </button>
                      </span>
                    ) : (
                      <button type="button" onClick={() => setConfirm(r.id)} aria-label={`Remove ${r.name}`} className="grid size-7 place-items-center rounded-md text-faint hover:bg-danger-soft hover:text-danger">
                        <Trash size={14} />
                      </button>
                    ))}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

/** A name and a secret, checked by the server before it is kept. */
function AddSecret({ help, placeholder, label, checking, busy, onAdd, onCancel }: {
  help: React.ReactNode;
  placeholder: string;
  label: string;
  checking: string;
  busy: boolean;
  onAdd: (name: string, secret: string) => Promise<boolean>;
  onCancel: () => void;
}) {
  const [name, setName] = useState("");
  const [secret, setSecret] = useState("");
  return (
    <form
      className="mt-3 space-y-2.5 rounded-lg border border-line bg-surface p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await onAdd(name.trim(), secret.trim())) {
          setName("");
          setSecret("");
        }
      }}
    >
      <p className="text-[13px] text-muted-foreground">{help}</p>
      <div className="grid gap-2 sm:grid-cols-[220px_1fr]">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, e.g. Lab account 2" maxLength={60} aria-label="Account name" className={input} />
        <input value={secret} onChange={(e) => setSecret(e.target.value)} type="password" autoComplete="off" spellCheck={false} placeholder={placeholder} aria-label={label} className={`${input} font-mono`} />
      </div>
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className={btn.primary}>
          {busy ? <CircleNotch size={13} className="animate-spin" /> : <Check size={13} weight="bold" />}
          {busy ? checking : "Check and add"}
        </button>
        <button type="button" onClick={onCancel} disabled={busy} className={btn.ghost}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** Claude accounts of one kind: subscriptions (with this computer's login) or API keys. */
function ClaudeAccountsSection({ kind, data, setData }: { kind: "token" | "api_key"; data: ClaudeAccounts | null; setData: (d: ClaudeAccounts) => void }) {
  const [adding, setAdding] = useState(false);
  const { busy, error, run, setError } = useAction(setData);
  const keys = kind === "api_key";
  const what = keys ? "API key" : "token";

  const makeDefault = (id: string | null) => (
    <button type="button" onClick={() => run(id ?? "computer", () => api.chooseClaudeAccount(id))} disabled={busy !== null} className={btn.ghost}>
      {busy === (id ?? "computer") ? <CircleNotch size={13} className="animate-spin" /> : null}
      Make default
    </button>
  );
  const computer = data?.computer;
  const rows: Row[] = [
    ...(keys
      ? []
      : [{
          id: "computer",
          name: "This computer's login",
          detail: [computer?.email ?? (computer?.logged_in ? "Signed in" : "Not signed in"), computer?.plan && `${computer.plan} plan`].filter(Boolean).join(" · "),
          icon: Desktop,
          status: data && !data.active_id ? <Badge tone="green">Default</Badge> : makeDefault(null),
          removable: false,
        }]),
    ...(data?.accounts ?? [])
      .filter((a) => (a.kind ?? "token") === kind)
      .map((a) => ({
        id: a.id,
        name: a.name,
        detail: `${keys ? "API key" : "Token"} ending ${a.hint}${a.last_used_at ? ` · last used ${when(a.last_used_at)}` : ""}`,
        icon: keys ? Key : UserCircle,
        status: a.active ? <Badge tone="green">Default</Badge> : makeDefault(a.id),
        removable: true,
      })),
  ];

  return (
    <Section
      title={keys ? "Anthropic API keys" : "Claude subscriptions"}
      description={
        keys
          ? "For Claude, paid per use from your Anthropic Console organization. A key can be the default, like any account."
          : "Claude Pro or Max plans. Add as many as you have: bots set to different accounts run side by side."
      }
      actions={
        !adding && (
          <button type="button" onClick={() => setAdding(true)} className={btn.secondary}>
            <Plus size={13} weight="bold" /> {keys ? "Add Anthropic key" : "Add Claude account"}
          </button>
        )
      }
    >
      <AccountTable
        rows={rows}
        middle="Default"
        loading={data === null}
        empty="No Anthropic API keys yet."
        busy={busy}
        onRemove={(id) => run(`rm-${id}`, () => api.removeClaudeAccount(id))}
      />
      {adding && (
        <AddSecret
          help={
            keys ? (
              <>Create a key at console.anthropic.com (Settings, API keys) and paste it. The organization needs credit. Gagesite checks it with one tiny request, then keeps it encrypted on this computer.</>
            ) : (
              <>In a terminal signed in to that Claude account, run <code className={code}>claude setup-token</code> and paste the token it prints. Gagesite checks it with one tiny request, then keeps it encrypted on this computer.</>
            )
          }
          placeholder={keys ? "API key (sk-ant-api...)" : "Token (sk-ant-oat...)"}
          label={keys ? "API key" : "Token"}
          checking={`Checking the ${what}...`}
          busy={busy === "add"}
          onCancel={() => {
            setAdding(false);
            setError(null);
          }}
          onAdd={async (name, secret) => {
            if (!name || !secret) {
              setError(`Give the account a name and paste its ${what}.`);
              return false;
            }
            const ok = await run("add", () => api.addClaudeAccount(name, secret));
            if (ok) setAdding(false);
            return ok;
          }}
        />
      )}
      {error && <p className="mt-2 text-[13px] text-danger">{error}</p>}
    </Section>
  );
}

/** ChatGPT plans for Codex: this computer's Codex login, and accounts signed in with a device code. */
function ChatGPTSection({ data, setData }: { data: OpenAIAccounts | null; setData: (d: OpenAIAccounts) => void }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [login, setLogin] = useState<OpenAILogin | null>(null);
  const [copied, setCopied] = useState(false);
  const { busy, error, run, setError } = useAction(setData);
  const poll = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = () => {
    if (poll.current) clearInterval(poll.current);
    poll.current = null;
  };
  useEffect(() => stopPolling, []);

  const start = async () => {
    if (!name.trim()) return setError("Give the account a name, e.g. the email it signs in with.");
    setError(null);
    try {
      const started = await api.startOpenAILogin(name.trim());
      setLogin(started);
      stopPolling();
      poll.current = setInterval(async () => {
        try {
          const now = await api.getOpenAILogin(started.id);
          setLogin(now);
          if (now.status === "done") {
            stopPolling();
            setData(await api.getOpenAIAccounts());
            setAdding(false);
            setLogin(null);
            setName("");
          } else if (now.status === "failed" || now.status === "cancelled") {
            stopPolling();
            setError(now.error ?? "The sign-in ended. Start it again.");
            setLogin(null);
          }
        } catch (e) {
          stopPolling();
          setError((e as Error).message);
          setLogin(null);
        }
      }, 2000);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const cancel = async () => {
    stopPolling();
    if (login) await api.cancelOpenAILogin(login.id).catch(() => null);
    setLogin(null);
    setAdding(false);
    setError(null);
  };

  const codex = data?.computer;
  const rows: Row[] = [
    {
      id: "computer",
      name: "This computer's Codex login",
      detail: !data
        ? "Checking..."
        : codex?.logged_in
          ? codex.detail ?? "Signed in"
          : codex?.installed
            ? "Not signed in. Add an account below, or run codex login in a terminal."
            : "Install the Codex CLI first: npm i -g @openai/codex",
      icon: Desktop,
      status: data && (codex?.logged_in ? <Badge tone="green">Signed in</Badge> : <Badge tone="gray">Not signed in</Badge>),
      removable: false,
    },
    ...(data?.accounts ?? [])
      .filter((a) => a.kind === "chatgpt")
      .map((a) => ({
        id: a.id,
        name: a.name,
        detail: `ChatGPT plan${a.last_used_at ? ` · last used ${when(a.last_used_at)}` : ""}`,
        icon: UserCircle,
        status: a.logged_in === false ? <Badge tone="amber">Signed out</Badge> : <Badge tone="green">Signed in</Badge>,
        removable: true,
      })),
  ];

  return (
    <Section
      title="ChatGPT subscriptions"
      description="ChatGPT plans that run bots through the Codex CLI. Each account signs in once with a code you enter on any device, so this computer needs no browser."
      actions={
        !adding && (
          <button type="button" onClick={() => setAdding(true)} disabled={codex?.installed === false} className={btn.secondary}>
            <Plus size={13} weight="bold" /> Add ChatGPT account
          </button>
        )
      }
    >
      <AccountTable
        rows={rows}
        middle="Status"
        loading={data === null}
        empty=""
        busy={busy}
        onRemove={(id) => run(`rm-${id}`, () => api.removeOpenAIAccount(id))}
      />
      {adding && (
        <div className="mt-3 space-y-3 rounded-lg border border-line bg-surface p-4">
          {!login ? (
            <form
              className="space-y-2.5"
              onSubmit={(e) => {
                e.preventDefault();
                void start();
              }}
            >
              <p className="text-[13px] text-muted-foreground">
                Name the account, then Gagesite asks Codex for a sign-in code. You open a link on any device, sign in to ChatGPT there and type the code.
              </p>
              <div className="flex flex-wrap gap-2">
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, e.g. the email it signs in with" maxLength={60} aria-label="Account name" className={`${input} max-w-[320px]`} />
                <button type="submit" className={btn.primary}>
                  Get a sign-in code
                </button>
                <button type="button" onClick={cancel} className={btn.ghost}>
                  Cancel
                </button>
              </div>
            </form>
          ) : login.status === "starting" ? (
            <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
              <CircleNotch size={14} className="animate-spin" /> Asking Codex for a code...
            </p>
          ) : (
            <div className="space-y-3">
              <ol className="list-decimal space-y-2 pl-5 text-[13px] text-muted-foreground">
                <li>
                  Open{" "}
                  <a href={login.url ?? "#"} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
                    {login.url} <ArrowSquareOut size={12} />
                  </a>{" "}
                  on any device and sign in to the ChatGPT account for &ldquo;{login.name}&rdquo;.
                </li>
                <li className="space-y-1.5">
                  <span className="block">Enter this code there. It works for 15 minutes.</span>
                  <span className="inline-flex items-center gap-2">
                    <span className="rounded-md border border-line bg-surface-2 px-3 py-1.5 font-mono text-lg font-semibold tracking-[0.2em] text-ink">{login.code}</span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(login.code ?? "").then(() => {
                          setCopied(true);
                          setTimeout(() => setCopied(false), 1500);
                        });
                      }}
                      className={btn.ghost}
                    >
                      {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? "Copied" : "Copy"}
                    </button>
                  </span>
                </li>
              </ol>
              <div className="flex items-center gap-3">
                <span className="flex items-center gap-2 text-[13px] text-muted-foreground">
                  <CircleNotch size={14} className="animate-spin" /> Waiting for you to finish signing in...
                </span>
                <button type="button" onClick={cancel} className={btn.ghost}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {error && <p className="mt-2 text-[13px] text-danger">{error}</p>}
    </Section>
  );
}

function OpenAIKeysSection({ data, setData }: { data: OpenAIAccounts | null; setData: (d: OpenAIAccounts) => void }) {
  const [adding, setAdding] = useState(false);
  const { busy, error, run, setError } = useAction(setData);
  const rows: Row[] = (data?.accounts ?? [])
    .filter((a) => a.kind !== "chatgpt")
    .map((a) => ({
      id: a.id,
      name: a.name,
      detail: `API key ending ${a.hint}${a.last_used_at ? ` · last used ${when(a.last_used_at)}` : ""}`,
      icon: Key,
      status: <Badge tone="green">Key works</Badge>,
      removable: true,
    }));
  return (
    <Section
      title="OpenAI API keys"
      description="For OpenAI, paid per use from your OpenAI platform account. Bots set to a key run through the Codex CLI."
      actions={
        !adding && (
          <button type="button" onClick={() => setAdding(true)} className={btn.secondary}>
            <Plus size={13} weight="bold" /> Add OpenAI key
          </button>
        )
      }
    >
      <AccountTable
        rows={rows}
        middle="Status"
        loading={data === null}
        empty="No OpenAI API keys yet."
        busy={busy}
        onRemove={(id) => run(`rm-${id}`, () => api.removeOpenAIAccount(id))}
      />
      {adding && (
        <AddSecret
          help="Create a key at platform.openai.com/api-keys and paste it here. Gagesite checks it with one request, then keeps it encrypted; it never shows it again."
          placeholder="API key (sk-...)"
          label="API key"
          checking="Checking the key..."
          busy={busy === "add"}
          onCancel={() => {
            setAdding(false);
            setError(null);
          }}
          onAdd={async (name, secret) => {
            if (!name || !secret) {
              setError("Give the account a name and paste its API key.");
              return false;
            }
            const ok = await run("add", () => api.addOpenAIAccount(name, secret));
            if (ok) setAdding(false);
            return ok;
          }}
        />
      )}
      {error && <p className="mt-2 text-[13px] text-danger">{error}</p>}
    </Section>
  );
}

function when(iso: string): string {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(iso).toLocaleDateString();
}
