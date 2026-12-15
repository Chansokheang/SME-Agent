"use client";

import { CircleNotch, LockKey, Plus, Trash } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { api, type SavedLogin } from "@/lib/api";
import { useT } from "@/lib/i18n";

/**
 * Settings, Saved sign-ins (backend vault.py): usernames and passwords bots can sign in with in their
 * browser without ever seeing them. Encrypted with a key locked to the owner's Windows account; the owner
 * approves each use. Values go in here once and never come back out: the list shows only names and sites.
 */
export default function VaultPanel() {
  const t = useT();
  const [logins, setLogins] = useState<SavedLogin[] | null>(null);
  const [unavailable, setUnavailable] = useState("");
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState("");

  const load = () =>
    api
      .listLogins()
      .then((r) => {
        setLogins(r.logins);
        setUnavailable(r.problem ?? "");
      })
      .catch((e) => setProblem(e instanceof Error ? e.message : String(e)));
  useEffect(() => {
    load();
  }, []);

  const remove = async (login: SavedLogin) => {
    if (!window.confirm(t("Remove the saved sign-in \"{name}\"? Bots can't use it after this.", { name: login.name }))) return;
    try {
      await api.removeLogin(login.id);
      load();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="space-y-4">
      <header>
        <h1 className="flex items-center gap-2 text-[18px] font-semibold text-ink">
          <LockKey size={20} weight="fill" className="text-[#334155]" />
          {t("Saved sign-ins")}
        </h1>
        <p className="mt-1 max-w-[680px] text-[12.5px] leading-relaxed text-muted-foreground">
          {t(
            "Bots can sign in to these sites in their browser without ever seeing the username or password. Each time, they ask you first, here or on your phone. They're encrypted with a key locked to your Windows sign-in. Codes sent to your phone aren't saved: you type those.",
          )}
        </p>
      </header>

      {problem && <p className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{problem}</p>}
      {unavailable && <p className="rounded-lg bg-surface-2 px-3 py-2 text-[12.5px] text-muted-foreground">{t(unavailable)}</p>}

      {!!logins?.length && (
        <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
          {logins.map((l) => (
            <li key={l.id} className="flex items-center gap-3 px-4 py-3">
              <LockKey size={16} className="shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium text-ink">{l.name}</p>
                <p className="truncate text-[11.5px] text-muted-foreground">
                  {l.site}
                  {" · "}
                  {l.last_used ? t("Last used {when}", { when: new Date(l.last_used * 1000).toLocaleString() }) : t("Not used yet")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void remove(l)}
                aria-label={t("Remove")}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12px] text-muted-foreground transition hover:bg-danger-soft hover:text-danger"
              >
                <Trash size={14} />
                {t("Remove")}
              </button>
            </li>
          ))}
        </ul>
      )}

      {logins && logins.length === 0 && !adding && !unavailable && (
        <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-[12.5px] text-muted-foreground">
          {t("No saved sign-ins yet. Without one, a bot hands you the browser when a site needs you to sign in.")}
        </p>
      )}

      {!unavailable &&
        (adding ? (
          <LoginForm
            onDone={() => {
              setAdding(false);
              load();
            }}
            onCancel={() => setAdding(false)}
          />
        ) : (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-[12px] font-medium text-ink transition hover:bg-surface-2"
          >
            <Plus size={14} weight="bold" />
            {t("Save a sign-in")}
          </button>
        ))}
    </div>
  );
}

function LoginForm({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const t = useT();
  const [name, setName] = useState("");
  const [site, setSite] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setProblem("");
    try {
      await api.addLogin({ name: name.trim(), site: site.trim(), username, password });
      setUsername("");
      setPassword("");
      onDone();
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const field = "h-9 w-full rounded-lg border border-line bg-surface px-2.5 text-[12.5px] text-ink outline-none focus:border-ink";
  return (
    <form onSubmit={save} autoComplete="off" className="space-y-3 rounded-xl border border-line bg-surface px-4 py-3.5">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-[12px] font-medium text-ink">
          {t("Name")}
          <input className={`${field} mt-1`} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("School LMS")} required maxLength={60} />
        </label>
        <label className="block text-[12px] font-medium text-ink">
          {t("Site")}
          <input className={`${field} mt-1`} value={site} onChange={(e) => setSite(e.target.value)} placeholder="lms.example.ac.kr" required maxLength={253} autoComplete="off" />
        </label>
        <label className="block text-[12px] font-medium text-ink">
          {t("Username")}
          <input className={`${field} mt-1`} value={username} onChange={(e) => setUsername(e.target.value)} required maxLength={300} autoComplete="off" spellCheck={false} />
        </label>
        <label className="block text-[12px] font-medium text-ink">
          {t("Password")}
          <input className={`${field} mt-1`} type="password" value={password} onChange={(e) => setPassword(e.target.value)} required maxLength={300} autoComplete="new-password" />
        </label>
      </div>
      <p className="text-[11.5px] leading-relaxed text-muted-foreground">
        {t("Use the address of the sign-in page itself: some sites sign in on another one (Wikipedia signs in on auth.wikimedia.org). Only pages there and on its subdomains can get it. After you save, nobody can view it here again, you included: to change it, remove it and save it again.")}
      </p>
      {problem && <p className="text-[12px] text-danger">{problem}</p>}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={busy}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-ink px-3 text-[12px] font-medium text-white transition hover:opacity-90 disabled:opacity-60"
        >
          {busy && <CircleNotch size={13} className="animate-spin" />}
          {t("Save sign-in")}
        </button>
        <button type="button" onClick={onCancel} className="inline-flex h-8 items-center rounded-lg px-3 text-[12px] text-muted-foreground transition hover:bg-surface-2">
          {t("Cancel")}
        </button>
      </div>
    </form>
  );
}
