"use client";

import { CircleNotch, Key, PencilSimple, Plus, Trash, X } from "@phosphor-icons/react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import AppShell, { PageHeader } from "@/components/shell/AppShell";
import { Badge, btn, FilterTabs, Pagination, RowMenu, SearchBox, tableClass, tableWrap, tdClass, thClass } from "@/components/ui/kit";
import { api, type SharedKey, type SharedKeys } from "@/lib/api";

type Filter = "all" | "missing" | "set";

const input =
  "h-8 w-full rounded-md border border-line bg-surface px-2.5 text-[13px] outline-none transition placeholder:text-faint focus:border-primary focus:ring-2 focus:ring-primary/15";

/**
 * Keys: every key any project uses (API keys, MCP server keys, settings), in one place. Set,
 * update or remove a key across all the projects that use it, or add one to several at once,
 * without opening each project. Values never come back from the server: only set or not.
 */
export default function KeysPage() {
  const [data, setData] = useState<SharedKeys | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState<Partial<SharedKey> | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .getAllKeys()
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => setError((e as Error).message));
  }, []);
  useEffect(() => load(), [load]);

  const missing = (k: SharedKey) => k.projects.filter((p) => !p.set).length;
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.keys ?? []).filter(
      (k) =>
        (filter === "all" || (filter === "missing" ? missing(k) > 0 : missing(k) === 0)) &&
        (!q || k.name.toLowerCase().includes(q) || k.purpose.toLowerCase().includes(q) || k.projects.some((p) => p.name.toLowerCase().includes(q))),
    );
  }, [data, filter, query]);
  useEffect(() => setPage(0), [filter, query, pageSize]);
  const shown = rows.slice(page * pageSize, (page + 1) * pageSize);
  const current = data?.keys.find((k) => k.name === editing) ?? null;

  const remove = async (name: string) => {
    try {
      setData(await api.removeSharedKey(name));
    } catch (e) {
      setError((e as Error).message);
    }
    setConfirm(null);
  };

  return (
    <AppShell>
      <main className="mx-auto w-full max-w-[1280px] px-4 py-6 md:px-8">
        <PageHeader
          title="Keys"
          description="The API keys and settings your projects and their bots' MCP servers use. Change one here and every project that uses it gets the new value."
          actions={
            <button type="button" onClick={() => setAdding({})} disabled={!data?.projects.length} className={btn.primary}>
              <Plus size={14} weight="bold" /> New key
            </button>
          }
        />

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
          <FilterTabs<Filter>
            value={filter}
            onChange={setFilter}
            options={[
              { id: "all", label: "All", count: data?.keys.length ?? 0 },
              { id: "missing", label: "Missing a value", count: data?.keys.filter((k) => missing(k) > 0).length ?? 0 },
              { id: "set", label: "Set everywhere", count: data?.keys.filter((k) => missing(k) === 0).length ?? 0 },
            ]}
          />
          <SearchBox value={query} onChange={setQuery} placeholder="Search keys or projects" />
        </div>

        {error && <p className="mt-3 text-[13px] text-danger">{error}</p>}

        <div className={`mt-3 ${tableWrap}`}>
          <div className="overflow-x-auto">
            <table className={`${tableClass} min-w-[820px] table-fixed`}>
              <colgroup>
                <col className="w-[34%]" />
                <col />
                <col className="w-[150px]" />
                <col className="w-[48px]" />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col" className={thClass}>Key</th>
                  <th scope="col" className={thClass}>Used in</th>
                  <th scope="col" className={thClass}>Value</th>
                  <th scope="col" className={thClass}><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {data === null ? (
                  [0, 1, 2].map((i) => (
                    <tr key={i}>
                      <td colSpan={4} className={tdClass}>
                        <div className="h-4 w-1/2 animate-pulse rounded bg-surface-2" />
                      </td>
                    </tr>
                  ))
                ) : shown.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-14 text-center">
                      <Key size={22} className="mx-auto text-faint" />
                      <p className="mt-2 text-[13px] font-medium">{data.keys.length ? "No keys match" : "No keys yet"}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {data.keys.length
                          ? "Try another search or filter."
                          : "Keys appear here when a project or a bot's MCP server needs one. You can also add one to several projects at once."}
                      </p>
                    </td>
                  </tr>
                ) : (
                  shown.map((k) => {
                    const gaps = missing(k);
                    return (
                      <tr key={k.name} className="cursor-pointer transition-colors hover:bg-surface-2/50" onClick={() => setEditing(k.name)}>
                        <td className={tdClass}>
                          <span className="block truncate font-mono text-[12.5px] font-medium">{k.name}</span>
                          <span className="block truncate text-xs text-muted-foreground">{k.purpose || (k.secret ? "Secret" : "Setting")}</span>
                        </td>
                        <td className={tdClass}>
                          <span className="flex flex-wrap gap-1">
                            {k.projects.slice(0, 4).map((p) => (
                              <span key={p.id} className="inline-flex h-6 max-w-[180px] items-center gap-1.5 rounded border border-line px-1.5 text-xs" title={p.set ? `Set in ${p.name}` : `No value in ${p.name}`}>
                                <span className={`size-1.5 shrink-0 rounded-full ${p.set ? "bg-[#1c9b62]" : "bg-[#d98a1c]"}`} />
                                <span className="truncate">{p.name}</span>
                              </span>
                            ))}
                            {k.projects.length > 4 && <span className="inline-flex h-6 items-center px-1 text-xs text-muted-foreground">+{k.projects.length - 4}</span>}
                          </span>
                        </td>
                        <td className={tdClass}>
                          {gaps === 0 ? (
                            <Badge tone="green">Set{k.projects.length > 1 ? ` in all ${k.projects.length}` : ""}</Badge>
                          ) : (
                            <Badge tone="amber">Missing in {gaps}</Badge>
                          )}
                        </td>
                        <td className={`${tdClass} text-right`} onClick={(e) => e.stopPropagation()}>
                          {confirm === k.name ? (
                            <span className="inline-flex">
                              <button type="button" onClick={() => remove(k.name)} className="h-7 rounded-md bg-danger px-2 text-xs font-medium text-white">
                                Remove
                              </button>
                            </span>
                          ) : (
                            <RowMenu
                              label={`Actions for ${k.name}`}
                              items={[
                                { label: "Set value", icon: PencilSimple, onClick: () => setEditing(k.name) },
                                ...(data.projects.length > k.projects.length
                                  ? [{ label: "Add to more projects", icon: Plus, onClick: () => setAdding({ name: k.name, purpose: k.purpose, secret: k.secret }) }]
                                  : []),
                                { label: "Remove from all projects", icon: Trash, danger: true, onClick: () => setConfirm(k.name) },
                              ]}
                            />
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          {rows.length > 0 && <div className="border-t border-line"><Pagination page={page} pageSize={pageSize} total={rows.length} onPage={setPage} onPageSize={setPageSize} noun="keys" /></div>}
        </div>
      </main>

      {current && <EditKey item={current} onClose={() => setEditing(null)} onSaved={setData} />}
      {adding && data && (
        <NewKey
          preset={adding}
          projects={data.projects.filter((p) => !data.keys.find((k) => k.name === adding.name)?.projects.some((x) => x.id === p.id))}
          onClose={() => setAdding(null)}
          onSaved={(d) => {
            setData(d);
            setAdding(null);
          }}
        />
      )}
    </AppShell>
  );
}

function Dialog({ title, description, onClose, children }: { title: string; description?: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" className="absolute inset-0 bg-ink/30" onClick={onClose} aria-label="Close" />
      <div className="relative w-full max-w-[520px] rounded-xl border border-line bg-surface p-5 shadow-[0_24px_48px_-24px_rgba(14,42,87,0.4)]" style={{ animation: "overlay-in 140ms ease-out" }}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-[15px] font-semibold">{title}</h2>
            {description && <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p>}
          </div>
          <button type="button" onClick={onClose} className="grid size-7 shrink-0 place-items-center rounded-md text-faint hover:bg-surface-2 hover:text-ink" aria-label="Close">
            <X size={14} />
          </button>
        </div>
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}

function ProjectPicks({ projects, picked, onChange, detail }: { projects: { id: string; name: string }[]; picked: string[]; onChange: (ids: string[]) => void; detail?: (id: string) => React.ReactNode }) {
  return (
    <ul className="max-h-56 divide-y divide-line overflow-y-auto rounded-lg border border-line">
      {projects.map((p) => (
        <li key={p.id} className="flex h-10 items-center gap-2.5 px-3">
          <input
            type="checkbox"
            id={`pick-${p.id}`}
            checked={picked.includes(p.id)}
            onChange={(e) => onChange(e.target.checked ? [...picked, p.id] : picked.filter((x) => x !== p.id))}
            className="size-4 accent-[var(--color-primary)]"
          />
          <label htmlFor={`pick-${p.id}`} className="min-w-0 flex-1 truncate text-[13px]">
            {p.name}
          </label>
          {detail?.(p.id)}
        </li>
      ))}
    </ul>
  );
}

function EditKey({ item, onClose, onSaved }: { item: SharedKey; onClose: () => void; onSaved: (d: SharedKeys) => void }) {
  const [value, setValue] = useState("");
  const [picked, setPicked] = useState(item.projects.map((p) => p.id));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const act = async (key: string, action: () => Promise<SharedKeys>, close = false) => {
    setBusy(key);
    setError(null);
    try {
      onSaved(await action());
      if (close) onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog title={item.name} description={item.purpose || "A value your projects read."} onClose={onClose}>
      <label className="block text-xs font-medium text-muted-foreground" htmlFor="key-value">
        New value
      </label>
      <input
        id="key-value"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        type={item.secret ? "password" : "text"}
        autoComplete="off"
        spellCheck={false}
        placeholder={item.secret ? "Paste the key" : "Value"}
        className={`${input} mt-1 font-mono`}
      />
      <p className="mt-1 text-[11px] text-faint">Saved encrypted on this computer. Gagesite never shows it again, only its last 4 characters.</p>

      <p className="mb-1.5 mt-4 text-xs font-medium text-muted-foreground">Set it in</p>
      <ProjectPicks
        projects={item.projects}
        picked={picked}
        onChange={setPicked}
        detail={(id) => {
          const p = item.projects.find((x) => x.id === id)!;
          return (
            <span className="flex shrink-0 items-center gap-2">
              <span className="font-mono text-[11px] text-muted-foreground">{p.set ? (item.secret ? `…${p.hint}` : p.hint) : "not set"}</span>
              <Link href={`/projects/${id}`} className="text-[11px] text-primary hover:underline">
                Open
              </Link>
              {p.source === "owner" ? (
                <button
                  type="button"
                  onClick={() => act(`rm-${id}`, () => api.removeSharedKey(item.name, id), item.projects.length === 1)}
                  disabled={busy !== null}
                  aria-label={`Remove ${item.name} from ${p.name}`}
                  className="grid size-6 place-items-center rounded text-faint hover:bg-danger-soft hover:text-danger"
                >
                  {busy === `rm-${id}` ? <CircleNotch size={12} className="animate-spin" /> : <Trash size={12} />}
                </button>
              ) : (
                <span className="w-6" title="The website's code needs this key, so it stays listed" />
              )}
            </span>
          );
        }}
      />

      {error && <p className="mt-3 text-[13px] text-danger">{error}</p>}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => act("clear", () => api.setSharedKey(item.name, "", picked))}
          disabled={!picked.length || busy !== null}
          className={btn.ghost}
        >
          Clear value
        </button>
        <span className="flex gap-2">
          <button type="button" onClick={onClose} className={btn.ghost}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => act("save", () => api.setSharedKey(item.name, value, picked), true)}
            disabled={!value.trim() || !picked.length || busy !== null}
            className={btn.primary}
          >
            {busy === "save" && <CircleNotch size={13} className="animate-spin" />}
            Save to {picked.length} project{picked.length === 1 ? "" : "s"}
          </button>
        </span>
      </div>
    </Dialog>
  );
}

function NewKey({
  preset,
  projects,
  onClose,
  onSaved,
}: {
  preset: Partial<SharedKey>;
  projects: { id: string; name: string }[];
  onClose: () => void;
  onSaved: (d: SharedKeys) => void;
}) {
  const [name, setName] = useState(preset.name ?? "");
  const [purpose, setPurpose] = useState(preset.purpose ?? "");
  const [secret, setSecret] = useState(preset.secret ?? true);
  const [value, setValue] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fixedName = Boolean(preset.name);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      onSaved(await api.addSharedKey({ name: name.trim(), purpose: purpose.trim(), secret, value, projects: picked }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={fixedName ? `Add ${preset.name} to more projects` : "New key"}
      description="Add a key to several projects at once, with the same value."
      onClose={onClose}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="text-xs font-medium text-muted-foreground">Name</span>
          <input value={name} onChange={(e) => setName(e.target.value.toUpperCase())} disabled={fixedName} placeholder="e.g. OPENWEATHER_API_KEY" className={`${input} mt-1 font-mono disabled:opacity-60`} />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-muted-foreground">What it&apos;s for</span>
          <input value={purpose} onChange={(e) => setPurpose(e.target.value)} disabled={fixedName} placeholder="e.g. Weather on the home page" maxLength={200} className={`${input} mt-1 disabled:opacity-60`} />
        </label>
      </div>
      <label className="mt-3 block">
        <span className="text-xs font-medium text-muted-foreground">Value (optional)</span>
        <input value={value} onChange={(e) => setValue(e.target.value)} type={secret ? "password" : "text"} autoComplete="off" spellCheck={false} className={`${input} mt-1 font-mono`} />
      </label>
      {!fixedName && (
        <label className="mt-2 flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={secret} onChange={(e) => setSecret(e.target.checked)} className="size-4 accent-[var(--color-primary)]" />
          It&apos;s a secret (never shown to the website&apos;s visitors)
        </label>
      )}
      <p className="mb-1.5 mt-4 text-xs font-medium text-muted-foreground">Add it to</p>
      {projects.length ? (
        <ProjectPicks projects={projects} picked={picked} onChange={setPicked} />
      ) : (
        <p className="text-[13px] text-muted-foreground">Every project already has this key.</p>
      )}
      {error && <p className="mt-3 text-[13px] text-danger">{error}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onClose} className={btn.ghost}>
          Cancel
        </button>
        <button type="button" onClick={save} disabled={!name.trim() || !picked.length || busy} className={btn.primary}>
          {busy && <CircleNotch size={13} className="animate-spin" />}
          Add to {picked.length} project{picked.length === 1 ? "" : "s"}
        </button>
      </div>
    </Dialog>
  );
}
