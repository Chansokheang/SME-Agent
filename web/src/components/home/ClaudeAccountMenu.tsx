"use client";

import { CaretDown, Check, CircleNotch, Desktop, Plus, Trash, UserCircle, X } from "@phosphor-icons/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type ClaudeAccounts } from "@/lib/api";
import { useT } from "@/lib/i18n";

/**
 * Which Claude account Stackee's AI runs use. Accounts are added with a token from
 * `claude setup-token`; with none picked, runs use this computer's own Claude Code login.
 * Switching is always the owner's choice: Stackee never switches by itself.
 */
export default function ClaudeAccountMenu({ placement = "nav" }: { placement?: "nav" | "sidebar" }) {
  const t = useT();
  const inSidebar = placement === "sidebar";
  const [data, setData] = useState<ClaudeAccounts | null>(null);
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [token, setToken] = useState("");
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    api
      .getClaudeAccounts()
      .then(setData)
      .catch(() => undefined);
  }, []);
  useEffect(() => load(), [load]);

  // Close on a click outside or Escape (not while a token is being checked).
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (!busy && box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && setOpen(false);
    document.addEventListener("mousedown", onClick);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, busy]);

  async function act(key: string, action: () => Promise<ClaudeAccounts>) {
    setBusy(key);
    setError(null);
    try {
      setData(await action());
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function add() {
    if (!name.trim() || !token.trim()) {
      setError(t("Give the account a name and paste its token."));
      return;
    }
    if (await act("add", () => api.addClaudeAccount(name.trim(), token.trim()))) {
      setName("");
      setToken("");
      setAdding(false);
    }
  }

  const active = data?.accounts.find((a) => a.active);
  // The help around the command, in the owner's language: the command goes where {command} is.
  const setupHelp = t(
    "In a terminal signed in to that account, run {command} and paste the token it prints. Stackee checks it with one tiny request, then keeps it encrypted.",
  ).split("{command}");
  const computerLabel = data?.computer.email ?? (data?.computer.logged_in ? t("Signed in") : t("Not signed in"));
  const label = active ? active.name : t("This computer");

  return (
    <div ref={box} className="relative">
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={t("Which Claude account Stackee uses")}
        className={
          inSidebar
            ? "flex h-10 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[11.5px] text-muted-foreground transition hover:bg-surface-2 hover:text-ink"
            : "flex items-center gap-1.5 rounded-full px-3 py-2 text-sm font-medium text-muted-foreground transition hover:bg-accent hover:text-accent-foreground"
        }
      >
        <UserCircle size={inSidebar ? 16 : 18} weight={active ? "fill" : "regular"} className={`shrink-0 ${active ? "text-primary" : ""}`} />
        {inSidebar ? (
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block text-[10px] text-faint">{t("Claude account")}</span>
            <span className="block truncate font-medium text-ink">{data ? label : t("Loading")}</span>
          </span>
        ) : (
          <span className="hidden max-w-[9rem] truncate sm:inline">{data ? label : "Claude"}</span>
        )}
        <CaretDown size={12} weight="bold" className={inSidebar ? "-rotate-90" : ""} />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={t("Claude account")}
          className={`absolute z-40 w-[22rem] max-w-[calc(100vw-2rem)] ${
            inSidebar ? "bottom-0 left-full ml-2" : "right-0 top-full mt-2"
          } rounded-2xl border border-line bg-surface p-4 text-left shadow-[0_24px_48px_-24px_rgba(14,42,87,0.4)]`}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-display text-base font-bold">{t("Claude account")}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{t("Every AI step in Stackee runs on the account you pick here.")}</p>
            </div>
            <button
              onClick={() => setOpen(false)}
              aria-label={t("Close")}
              className="rounded-lg p-1 text-faint hover:bg-surface-2 hover:text-ink"
            >
              <X size={14} weight="bold" />
            </button>
          </div>

          <ul className="mt-3 space-y-1.5">
            <Option
              selected={!active}
              busy={busy === "computer"}
              onSelect={() => act("computer", () => api.chooseClaudeAccount(null))}
              icon={<Desktop size={16} />}
              title={t("This computer's login")}
              detail={[computerLabel, data?.computer.plan && t("{plan} plan", { plan: data.computer.plan })].filter(Boolean).join(" · ")}
            />
            {data?.accounts.map((account) => (
              <Option
                key={account.id}
                selected={account.active}
                busy={busy === account.id}
                onSelect={() => act(account.id, () => api.chooseClaudeAccount(account.id))}
                icon={<UserCircle size={16} />}
                title={account.name}
                detail={
                  account.last_used_at
                    ? t("Token ending {hint} · last used {when}", { hint: account.hint, when: when(account.last_used_at, t) })
                    : t("Token ending {hint}", { hint: account.hint })
                }
                action={
                  confirmRemove === account.id ? (
                    <span className="flex items-center gap-1 text-xs">
                      <button
                        onClick={() =>
                          act(`rm-${account.id}`, () => api.removeClaudeAccount(account.id)).then(() =>
                            setConfirmRemove(null),
                          )
                        }
                        className="rounded-md bg-danger px-2 py-1 font-semibold text-white"
                      >
                        {t("Remove")}
                      </button>
                      <button onClick={() => setConfirmRemove(null)} className="rounded-md px-2 py-1 text-muted-foreground">
                        {t("Keep")}
                      </button>
                    </span>
                  ) : (
                    <button
                      onClick={() => setConfirmRemove(account.id)}
                      aria-label={t("Remove {name}", { name: account.name })}
                      className="rounded-lg p-1.5 text-faint transition hover:bg-danger-soft hover:text-danger"
                    >
                      <Trash size={14} />
                    </button>
                  )
                }
              />
            ))}
          </ul>

          {adding ? (
            <div className="mt-3 space-y-2 rounded-xl border border-line bg-surface-2 p-3">
              <p className="text-xs leading-relaxed text-muted-foreground">
                {setupHelp[0]}
                <code className="rounded bg-surface px-1 py-0.5 font-mono text-[10px] text-ink">claude setup-token</code>
                {setupHelp[1]}
              </p>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("Name, e.g. Lab account")}
                maxLength={60}
                className="w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm outline-none focus:border-primary"
              />
              <input
                value={token}
                onChange={(e) => setToken(e.target.value)}
                type="password"
                autoComplete="off"
                spellCheck={false}
                placeholder={t("Token (sk-ant-...)")}
                className="w-full rounded-lg border border-line-strong bg-surface px-3 py-2 font-mono text-sm outline-none focus:border-primary"
              />
              <div className="flex items-center gap-2">
                <button
                  onClick={add}
                  disabled={busy === "add"}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-sm font-semibold text-white transition hover:bg-primary/90 disabled:opacity-60"
                >
                  {busy === "add" ? <CircleNotch size={14} className="animate-spin" /> : <Check size={14} weight="bold" />}
                  {busy === "add" ? t("Checking the token...") : t("Check and add")}
                </button>
                <button
                  onClick={() => {
                    setAdding(false);
                    setError(null);
                  }}
                  disabled={busy === "add"}
                  className="rounded-lg px-3 py-1.5 text-sm text-muted-foreground hover:text-ink"
                >
                  {t("Cancel")}
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={() => {
                setAdding(true);
                setError(null);
              }}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-dashed border-line-strong px-3 py-1.5 text-sm font-medium text-muted-foreground transition hover:border-primary hover:text-accent-foreground"
            >
              <Plus size={14} weight="bold" />
              {t("Add an account")}
            </button>
          )}

          {error && <p className="mt-2 text-sm text-danger">{error}</p>}
          <p className="mt-3 text-[10px] leading-snug text-faint">
            {t("Runs started after a switch use the new account; one already running finishes on its account. Stackee never switches accounts by itself.")}
          </p>
        </div>
      )}
    </div>
  );
}

function Option({
  selected,
  busy,
  onSelect,
  icon,
  title,
  detail,
  action,
}: {
  selected: boolean;
  busy: boolean;
  onSelect: () => void;
  icon: React.ReactNode;
  title: string;
  detail: string;
  action?: React.ReactNode;
}) {
  return (
    <li
      className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 transition ${
        selected ? "border-primary bg-accent" : "border-line hover:border-line-strong"
      }`}
    >
      <button
        onClick={onSelect}
        disabled={selected || busy}
        aria-pressed={selected}
        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
      >
        <span className={`grid size-5 shrink-0 place-items-center ${selected ? "text-primary" : "text-faint"}`}>
          {busy ? <CircleNotch size={14} className="animate-spin" /> : selected ? <Check size={16} weight="bold" /> : icon}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-ink">{title}</span>
          <span className="block truncate text-xs text-muted-foreground">{detail}</span>
        </span>
      </button>
      {action}
    </li>
  );
}

function when(iso: string, t: (text: string, vars?: Record<string, string | number>) => string): string {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return t("just now");
  if (minutes < 60) return t("{n} min ago", { n: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return t("{n} h ago", { n: hours });
  return new Date(iso).toLocaleDateString();
}
