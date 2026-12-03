"use client";

import { Check, CircleNotch, Desktop, Plus, Trash, UserCircle } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";
import AppShell, { PageHeader } from "@/components/shell/AppShell";
import { Badge, btn, tableClass, tableWrap, tdClass, thClass } from "@/components/ui/table";
import { api, type ClaudeAccounts, type OpenAIAccounts } from "@/lib/api";

const input =
  "h-8 w-full rounded-md border border-line bg-surface px-2.5 text-[13px] outline-none transition placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent/15";

/**
 * Settings: the AI accounts Gagesite runs on. Claude accounts (a token from `claude setup-token`, or
 * an Anthropic Console API key),
 * and OpenAI accounts added headlessly (an API key, or the Codex CLI's own login). Each bot can be
 * set to its own account in its settings; one account never runs two jobs at the same time.
 */
export default function SettingsPage() {
  return (
    <AppShell>
      <main className="mx-auto w-full max-w-[960px] px-4 py-6 md:px-8">
        <PageHeader title="Settings" description="The AI accounts your bots run on." />
        <div className="mt-6 space-y-8">
          <ClaudeSection />
          <OpenAISection />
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
          <p className="mt-0.5 max-w-[640px] text-[13px] text-muted">{description}</p>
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

function ClaudeSection() {
  const [data, setData] = useState<ClaudeAccounts | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [token, setToken] = useState("");
  const [kind, setKind] = useState<"token" | "api_key">("token");
  const [confirm, setConfirm] = useState<string | null>(null);
  const { busy, error, run, setError } = useAction(setData);
  const what = kind === "api_key" ? "API key" : "token";

  useEffect(() => {
    api.getClaudeAccounts().then(setData).catch((e) => setError((e as Error).message));
  }, [setError]);

  const add = async () => {
    if (!name.trim() || !token.trim()) return setError(`Give the account a name and paste its ${what}.`);
    if (await run("add", () => api.addClaudeAccount(name.trim(), token.trim()))) {
      setName("");
      setToken("");
      setAdding(false);
    }
  };

  const computer = data?.computer;
  const rows = [
    {
      id: null as string | null,
      name: "This computer's login",
      detail: [computer?.email ?? (computer?.logged_in ? "Signed in" : "Not signed in"), computer?.plan && `${computer.plan} plan`].filter(Boolean).join(" · "),
      active: data ? !data.active_id : false,
      icon: Desktop,
    },
    ...(data?.accounts ?? []).map((a) => ({
      id: a.id as string | null,
      name: a.name,
      detail: `${a.kind === "api_key" ? "API key" : "Token"} ending ${a.hint}${a.last_used_at ? ` · last used ${when(a.last_used_at)}` : ""}`,
      active: a.active,
      icon: UserCircle,
    })),
  ];

  return (
    <Section
      title="Claude accounts"
      description="Bots run on the default account unless their settings pick another. Each account runs one job at a time: a bot whose account is busy waits its turn, so no account makes parallel calls."
      actions={
        !adding && (
          <button type="button" onClick={() => setAdding(true)} className={btn.secondary}>
            <Plus size={13} weight="bold" /> Add account
          </button>
        )
      }
    >
      <div className={tableWrap}>
        <table className={tableClass}>
          <thead>
            <tr>
              <th scope="col" className={thClass}>Account</th>
              <th scope="col" className={`${thClass} w-[140px]`}>Default</th>
              <th scope="col" className={`${thClass} w-[120px]`}><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {data === null ? (
              <tr>
                <td colSpan={3} className={`${tdClass} text-muted`}>Loading...</td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id ?? "computer"} className="last:[&>td]:border-b-0">
                  <td className={tdClass}>
                    <span className="flex min-w-0 items-center gap-2.5">
                      <r.icon size={16} className="shrink-0 text-muted" />
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{r.name}</span>
                        <span className="block truncate text-xs text-muted">{r.detail}</span>
                      </span>
                    </span>
                  </td>
                  <td className={tdClass}>
                    {r.active ? (
                      <Badge tone="green">Default</Badge>
                    ) : (
                      <button type="button" onClick={() => run(r.id ?? "computer", () => api.chooseClaudeAccount(r.id))} disabled={busy !== null} className={btn.ghost}>
                        {busy === (r.id ?? "computer") ? <CircleNotch size={13} className="animate-spin" /> : null}
                        Make default
                      </button>
                    )}
                  </td>
                  <td className={`${tdClass} text-right`}>
                    {r.id &&
                      (confirm === r.id ? (
                        <span className="inline-flex gap-1">
                          <button type="button" onClick={() => run(`rm-${r.id}`, () => api.removeClaudeAccount(r.id!)).then(() => setConfirm(null))} className="inline-flex h-7 items-center rounded-md bg-danger px-2 text-xs font-medium text-white">
                            Remove
                          </button>
                          <button type="button" onClick={() => setConfirm(null)} className="h-7 rounded-md px-2 text-xs text-muted hover:text-ink">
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

      {adding && (
        <div className="mt-3 space-y-2.5 rounded-lg border border-line bg-surface p-4">
          <div role="radiogroup" aria-label="How this account signs in" className="inline-flex rounded-md border border-line bg-surface p-0.5">
            {([
              ["token", "Subscription token"],
              ["api_key", "API key"],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={kind === value}
                onClick={() => setKind(value)}
                className={`h-7 rounded px-2.5 text-xs font-medium transition ${kind === value ? "bg-accent-soft text-accent" : "text-muted hover:text-ink"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="text-[13px] text-muted">
            {kind === "token" ? (
              <>
                For a Claude Pro or Max plan. In a terminal signed in to that account, run{" "}
                <code className="rounded bg-surface-2 px-1 py-0.5 font-mono text-xs text-ink">claude setup-token</code> and paste the token it prints.
              </>
            ) : (
              <>
                Paid per use. Create a key at console.anthropic.com (Settings, API keys) and paste it. The organization needs credit.
              </>
            )}{" "}
            Gagesite checks it with one tiny request, then keeps it encrypted on this computer.
          </p>
          <div className="grid gap-2 sm:grid-cols-[220px_1fr]">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, e.g. Lab account 2" maxLength={60} aria-label="Account name" className={input} />
            <input value={token} onChange={(e) => setToken(e.target.value)} type="password" autoComplete="off" spellCheck={false} placeholder={kind === "token" ? "Token (sk-ant-oat...)" : "API key (sk-ant-api...)"} aria-label={kind === "token" ? "Token" : "API key"} className={`${input} font-mono`} />
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={add} disabled={busy === "add"} className={btn.primary}>
              {busy === "add" ? <CircleNotch size={13} className="animate-spin" /> : <Check size={13} weight="bold" />}
              {busy === "add" ? `Checking the ${what}...` : "Check and add"}
            </button>
            <button type="button" onClick={() => { setAdding(false); setError(null); }} disabled={busy === "add"} className={btn.ghost}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {error && <p className="mt-2 text-[13px] text-danger">{error}</p>}
    </Section>
  );
}

function OpenAISection() {
  const [data, setData] = useState<OpenAIAccounts | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [confirm, setConfirm] = useState<string | null>(null);
  const { busy, error, run, setError } = useAction(setData);

  useEffect(() => {
    api.getOpenAIAccounts().then(setData).catch((e) => setError((e as Error).message));
  }, [setError]);

  const add = async () => {
    if (!name.trim() || !key.trim()) return setError("Give the account a name and paste its API key.");
    if (await run("add", () => api.addOpenAIAccount(name.trim(), key.trim()))) {
      setName("");
      setKey("");
      setAdding(false);
    }
  };

  const codex = data?.computer;
  return (
    <Section
      title="OpenAI accounts"
      description="Sign in without a browser: paste an API key, or sign the Codex CLI in on this computer. Bots can't run on OpenAI yet; that needs Gagesite's Codex runner, which comes next."
      actions={
        !adding && (
          <button type="button" onClick={() => setAdding(true)} className={btn.secondary}>
            <Plus size={13} weight="bold" /> Add API key
          </button>
        )
      }
    >
      <div className={tableWrap}>
        <table className={tableClass}>
          <thead>
            <tr>
              <th scope="col" className={thClass}>Account</th>
              <th scope="col" className={`${thClass} w-[140px]`}>Status</th>
              <th scope="col" className={`${thClass} w-[120px]`}><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            <tr className="last:[&>td]:border-b-0">
              <td className={tdClass}>
                <span className="flex min-w-0 items-center gap-2.5">
                  <Desktop size={16} className="shrink-0 text-muted" />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">This computer&apos;s Codex login</span>
                    <span className="block truncate text-xs text-muted">
                      {!data
                        ? "Checking..."
                        : codex?.logged_in
                          ? codex.detail ?? "Signed in"
                          : codex?.installed
                            ? "Run codex login --device-auth in a terminal"
                            : "Install with npm i -g @openai/codex, then run codex login --device-auth"}
                    </span>
                  </span>
                </span>
              </td>
              <td className={tdClass}>{data && (codex?.logged_in ? <Badge tone="green">Signed in</Badge> : <Badge tone="gray">Not signed in</Badge>)}</td>
              <td className={tdClass} />
            </tr>
            {data?.accounts.map((a) => (
              <tr key={a.id} className="last:[&>td]:border-b-0">
                <td className={tdClass}>
                  <span className="flex min-w-0 items-center gap-2.5">
                    <UserCircle size={16} className="shrink-0 text-muted" />
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{a.name}</span>
                      <span className="block truncate text-xs text-muted">API key ending {a.hint}</span>
                    </span>
                  </span>
                </td>
                <td className={tdClass}>
                  <Badge tone="green">Key works</Badge>
                </td>
                <td className={`${tdClass} text-right`}>
                  {confirm === a.id ? (
                    <span className="inline-flex gap-1">
                      <button type="button" onClick={() => run(`rm-${a.id}`, () => api.removeOpenAIAccount(a.id)).then(() => setConfirm(null))} className="inline-flex h-7 items-center rounded-md bg-danger px-2 text-xs font-medium text-white">
                        Remove
                      </button>
                      <button type="button" onClick={() => setConfirm(null)} className="h-7 rounded-md px-2 text-xs text-muted hover:text-ink">
                        Keep
                      </button>
                    </span>
                  ) : (
                    <button type="button" onClick={() => setConfirm(a.id)} aria-label={`Remove ${a.name}`} className="grid size-7 place-items-center rounded-md text-faint hover:bg-danger-soft hover:text-danger">
                      <Trash size={14} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {adding && (
        <div className="mt-3 space-y-2.5 rounded-lg border border-line bg-surface p-4">
          <p className="text-[13px] text-muted">
            Create a key at platform.openai.com/api-keys and paste it here. Gagesite checks it with one request, then keeps it encrypted; it never shows it again.
          </p>
          <div className="grid gap-2 sm:grid-cols-[220px_1fr]">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, e.g. Lab OpenAI" maxLength={60} aria-label="Account name" className={input} />
            <input value={key} onChange={(e) => setKey(e.target.value)} type="password" autoComplete="off" spellCheck={false} placeholder="API key (sk-...)" aria-label="API key" className={`${input} font-mono`} />
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={add} disabled={busy === "add"} className={btn.primary}>
              {busy === "add" ? <CircleNotch size={13} className="animate-spin" /> : <Check size={13} weight="bold" />}
              {busy === "add" ? "Checking the key..." : "Check and add"}
            </button>
            <button type="button" onClick={() => { setAdding(false); setError(null); }} disabled={busy === "add"} className={btn.ghost}>
              Cancel
            </button>
          </div>
        </div>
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
