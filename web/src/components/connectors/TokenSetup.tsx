"use client";

import { ArrowSquareOut, CircleNotch } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { api, type ConnectedAccounts, type Connector } from "@/lib/api";
import { useT } from "@/lib/i18n";

const input =
  "h-8 w-full rounded-md border border-line bg-surface px-2.5 font-mono text-[11.5px] outline-none transition placeholder:text-faint focus:border-primary focus:ring-2 focus:ring-primary/15";

/** Where to make a token, for the services whose page for it is well known. */
const MAKE_TOKEN: Record<string, { label: string; url: string }> = {
  github: { label: "Make a GitHub token", url: "https://github.com/settings/personal-access-tokens/new" },
};

/**
 * The GitHub accounts already connected to a project (to save its code), offered in one click: the
 * token itself stays on the server and is copied there.
 */
export function GitHubAccounts({ c, keyName, onChange }: { c: Connector; keyName: string; onChange: (list: Connector[]) => void }) {
  const t = useT();
  const [accounts, setAccounts] = useState<ConnectedAccounts["github"]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.getConnectors().then((r) => setAccounts(r.github), () => setAccounts([]));
  }, []);
  if (!accounts.length) return null;
  const use = async (projectId: string) => {
    setBusy(projectId);
    setError(null);
    try {
      onChange((await api.setServiceToken(c.id, { key: keyName, github_project: projectId })).connectors);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="mt-2">
      <p className="text-[10.5px] text-muted-foreground">{t("Or use a GitHub account you already connected:")}</p>
      <ul className="mt-1.5 flex flex-wrap gap-1.5">
        {accounts.map((a) => (
          <li key={a.project_id}>
            <button
              type="button"
              disabled={!!busy}
              onClick={() => use(a.project_id)}
              title={t("The token connected to {project}", { project: a.project_name })}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-[11.5px] font-medium text-ink transition hover:bg-surface-2 disabled:opacity-60"
            >
              {busy === a.project_id && <CircleNotch size={12} className="animate-spin" />}
              {a.login}
              <span className="font-normal text-muted-foreground">{t("from {project}", { project: a.project_name })}</span>
            </button>
          </li>
        ))}
      </ul>
      {error && <p className="mt-1.5 text-[11.5px] text-danger">{error}</p>}
    </div>
  );
}

/**
 * A service that turns callers away and whose sign-in other apps can't register for (GitHub's, for
 * one) takes a token instead: pasting it adds the key it travels in and keeps it encrypted.
 */
export default function TokenSetup({ c, keyName, brand, onChange }: { c: Connector; keyName: string; brand?: string | null; onChange: (list: Connector[]) => void }) {
  const t = useT();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const make = brand ? MAKE_TOKEN[brand] : undefined;

  const save = async () => {
    if (!value.trim()) return;
    setBusy(true);
    setError(null);
    try {
      onChange((await api.setServiceToken(c.id, { key: keyName, value: value.trim() })).connectors);
      setValue("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[11.5px] font-semibold">{t("Token")}</h3>
        {make && (
          <a
            href={make.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-ink"
          >
            {t(make.label)} <ArrowSquareOut size={12} weight="bold" />
          </a>
        )}
      </div>
      <div className="mt-2 rounded-lg border border-line px-3 py-2.5">
        <p className="text-[11.5px] leading-relaxed text-muted-foreground">
          {t("{name} doesn't let other apps sign in to it, so it takes a token instead.", { name: c.name })}
        </p>
        <div className="mt-2 flex gap-1.5">
          <input
            type="password"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                save();
              }
            }}
            placeholder={t("Paste {key}", { key: keyName })}
            aria-label={keyName}
            autoComplete="off"
            spellCheck={false}
            className={input}
          />
          <button
            type="button"
            disabled={!value.trim() || busy}
            onClick={save}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md bg-ink px-3 text-[10.5px] font-semibold text-white disabled:opacity-40"
          >
            {busy && <CircleNotch size={11} className="animate-spin" />} {t("Save")}
          </button>
        </div>
        {brand === "github" && <GitHubAccounts c={c} keyName={keyName} onChange={onChange} />}
        {error && <p className="mt-1.5 text-[11.5px] text-danger">{error}</p>}
      </div>
      <p className="mt-1.5 text-[10px] text-faint">{t("Kept encrypted on this computer. A bot gets it only while it runs.")}</p>
    </section>
  );
}
