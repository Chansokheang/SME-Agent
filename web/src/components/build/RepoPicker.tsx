"use client";

import { CheckCircle, CircleNotch, GithubLogo, Globe, LockSimple, MagnifyingGlass } from "@phosphor-icons/react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { api, type GitHubAccount, type GitHubInfo } from "@/lib/api";
import { useT } from "@/lib/i18n";

/** GitHub's own rule for repository names, with spaces turned into dashes as the owner types. */
function cleanName(value: string) {
  return value.replace(/\s+/g, "-").replace(/[^A-Za-z0-9._-]/g, "");
}

function day(value: string | null) {
  return value ? new Date(value).toLocaleDateString(undefined, { dateStyle: "medium" }) : "";
}

/**
 * Connects a project to the owner's GitHub account (set up once, or connected in another project) without a
 * token: each project picks one of the account's repositories or gets a new private one. `fallback` is the
 * token form, shown when there is no account yet or the owner wants a different one.
 */
export default function RepoPicker({
  projectId,
  suggestedName = "",
  onDone,
  fallback,
}: {
  projectId: string;
  suggestedName?: string;
  onDone: (github: GitHubInfo) => void;
  fallback: ReactNode;
}) {
  const t = useT();
  const [account, setAccount] = useState<GitHubAccount | null>(null);
  const [mode, setMode] = useState<"new" | "existing">("new");
  const [name, setName] = useState(cleanName(suggestedName) || "my-website");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [other, setOther] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api
      .getGitHubAccount()
      .then((found) => live && setAccount(found))
      .catch(() => live && setAccount({ connected: false }));
    return () => {
      live = false;
    };
  }, []);

  const repos = useMemo(() => {
    const words = query.trim().toLowerCase();
    return (account?.repos ?? []).filter((r) => !words || r.repo.toLowerCase().includes(words));
  }, [account, query]);

  if (!account) {
    return (
      <p className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
        <CircleNotch size={14} className="animate-spin" /> {t("Looking for your GitHub account...")}
      </p>
    );
  }

  if (!account.connected || other) {
    return (
      <div className="space-y-3">
        {account.connected && (
          <button type="button" onClick={() => setOther(false)} className="text-xs font-medium text-accent-foreground hover:underline">
            {t("Use @{login} instead", { login: account.login ?? "" })}
          </button>
        )}
        {fallback}
      </div>
    );
  }

  const target = mode === "new" ? name.trim() : picked;

  async function connect() {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      onDone(await api.connectGitHub(projectId, target, "", undefined, { account: true, new: mode === "new" }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const tab = (value: "new" | "existing", label: string) => (
    <button
      type="button"
      role="radio"
      aria-checked={mode === value}
      onClick={() => {
        setMode(value);
        setError(null);
      }}
      className={`h-8 flex-1 rounded-lg px-3 text-xs font-semibold transition ${
        mode === value ? "bg-surface text-ink shadow-sm ring-1 ring-line" : "text-muted-foreground hover:text-ink"
      }`}
    >
      {label}
    </button>
  );

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        connect();
      }}
    >
      <div className="flex items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-ink text-white">
          <GithubLogo size={19} weight="fill" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">@{account.login}</p>
          <p className="truncate text-xs text-faint">
            {account.from_project ? t("Connected in {project}", { project: account.from_project }) : t("Connected in setup")}
          </p>
        </div>
      </div>

      <div role="radiogroup" aria-label={t("Repository")} className="flex gap-1 rounded-xl bg-surface-2 p-1">
        {tab("new", t("New repository"))}
        {tab("existing", t("Existing repository"))}
      </div>

      {mode === "new" ? (
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted-foreground">{t("Name")}</span>
          <div className="flex h-9 items-center overflow-hidden rounded-xl border border-line-strong bg-surface transition focus-within:border-primary focus-within:ring-4 focus-within:ring-accent">
            <span className="shrink-0 border-r border-line bg-surface-2 px-2.5 py-2 font-mono text-xs text-muted-foreground">{account.login}/</span>
            <input
              value={name}
              onChange={(e) => setName(cleanName(e.target.value))}
              spellCheck={false}
              autoComplete="off"
              aria-label={t("Repository name")}
              className="h-full min-w-0 flex-1 bg-transparent px-2.5 font-mono text-xs outline-none"
            />
          </div>
          <span className="mt-1 block text-xs text-faint">{t("Created private in your account, just for this project.")}</span>
        </label>
      ) : (
        <div>
          <div className="flex h-9 items-center gap-2 rounded-xl border border-line-strong bg-surface px-2.5 transition focus-within:border-primary focus-within:ring-4 focus-within:ring-accent">
            <MagnifyingGlass size={14} className="shrink-0 text-faint" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("Search your repositories")}
              aria-label={t("Search your repositories")}
              spellCheck={false}
              autoComplete="off"
              className="h-full min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-faint"
            />
          </div>
          <ul role="listbox" aria-label={t("Your repositories")} className="mt-2 max-h-56 space-y-0.5 overflow-y-auto rounded-xl border border-line p-1">
            {repos.length === 0 && (
              <li className="px-2.5 py-3 text-center text-xs text-faint">
                {account.repos?.length ? t("No repository matches.") : t("This account has no repositories yet.")}
              </li>
            )}
            {repos.map((r) => {
              const on = picked === r.repo;
              return (
                <li key={r.repo}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={on}
                    onClick={() => setPicked(r.repo)}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition ${
                      on ? "bg-accent text-ink" : "hover:bg-surface-2"
                    }`}
                  >
                    {r.private ? (
                      <LockSimple size={14} className="shrink-0 text-faint" aria-label={t("Private")} />
                    ) : (
                      <Globe size={14} className="shrink-0 text-faint" aria-label={t("Public")} />
                    )}
                    <span className="min-w-0 flex-1 truncate font-mono text-xs">{r.repo}</span>
                    <span className="shrink-0 text-[11px] text-faint">{day(r.pushed_at)}</span>
                    {on && <CheckCircle size={15} weight="fill" className="shrink-0 text-primary" />}
                  </button>
                </li>
              );
            })}
          </ul>
          <span className="mt-1 block text-xs text-faint">{t("Stackee saves this project's code there, next to what is already in it.")}</span>
        </div>
      )}

      {error && <p className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <button type="button" onClick={() => setOther(true)} className="text-xs font-medium text-muted-foreground hover:text-ink hover:underline">
          {t("Use another GitHub account")}
        </button>
        <button
          disabled={busy || !target}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-ink px-4 text-sm font-semibold text-white transition hover:bg-ink/85 active:scale-[0.98] disabled:bg-line-strong"
        >
          {busy ? <CircleNotch size={15} className="animate-spin" /> : <GithubLogo size={15} weight="fill" />}
          {busy ? t("Checking...") : mode === "new" ? t("Create and connect") : t("Connect")}
        </button>
      </div>
    </form>
  );
}
