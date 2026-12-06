"use client";

import { Check, CircleNotch, Code, Plug, Plus, Terminal, Trash, Warning } from "@phosphor-icons/react";
import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/shell/AppShell";
import { type Brand, BrandTile } from "@/components/ui/brands";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { btn, SearchBox } from "@/components/ui/kit";
import { api, type Connector, type ConnectorDetails } from "@/lib/api";
import { CATALOG, CATEGORIES, type CatalogItem, type Category, catalogFor, keyList, looksLikeSecret, parseMcpConfig, TRANSPORT } from "./catalog";

type Open = { kind: "catalog"; item: CatalogItem } | { kind: "manage"; id: string } | { kind: "custom" } | null;

/** Grey pill buttons, as in an app directory. */
const pill = "inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-surface-2 px-3.5 text-[13px] font-medium text-ink transition hover:bg-[#e8e8e8] active:scale-[0.97]";

const input =
  "h-9 w-full rounded-md border border-line bg-surface px-2.5 text-[13px] outline-none transition placeholder:text-faint focus:border-primary focus:ring-2 focus:ring-primary/15";

/** What a connector still needs before a bot can use it. */
export const missingKeys = (c: Connector) => c.keys.filter((k) => !c.set.includes(k));

/** A connector's logo: the service's own, or a plug (remote) or terminal (local). */
export function ConnectorTile({ brand, transport, size = 36 }: { brand?: string | null; transport: Connector["transport"]; size?: number }) {
  const known = CATALOG.some((i) => i.brand === brand);
  if (known) return <BrandTile brand={brand as Brand} size={size} />;
  return (
    <span className="grid shrink-0 place-items-center rounded-[9px] bg-surface-2 text-muted-foreground" style={{ width: size, height: size }}>
      {transport === "stdio" ? <Terminal size={Math.round(size * 0.45)} /> : <Plug size={Math.round(size * 0.45)} />}
    </span>
  );
}

/**
 * Connectors: the services bots can reach (MCP servers), set up once here with their tokens. A bot
 * gets one only when the owner attaches it in that bot's settings. Laid out like an app directory:
 * search, categories, what's connected, and well-known services to connect in one click.
 */
export default function ConnectorsPanel() {
  const [list, setList] = useState<Connector[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Category | "All">("All");
  const [open, setOpen] = useState<Open>(null);

  useEffect(() => {
    api
      .getServices()
      .then((r) => setList(r.connectors))
      .catch((e) => setError((e as Error).message));
  }, []);

  const q = query.trim().toLowerCase();
  const matches = (text: string) => !q || text.toLowerCase().includes(q);
  const connectedFor = (item: CatalogItem) => list?.find((c) => catalogFor(c) === item);
  const groups = useMemo(
    () =>
      CATEGORIES.filter((cat) => category === "All" || category === cat)
        .map((cat) => ({ cat, items: CATALOG.filter((i) => i.category === cat && matches(`${i.name} ${i.does} ${i.category}`)) }))
        .filter((g) => g.items.length),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [category, q],
  );
  const connected = (list ?? []).filter((c) => matches(`${c.name} ${c.url} ${c.command}`) && (category === "All" || catalogFor(c)?.category === category));
  const managing = open?.kind === "manage" ? list?.find((c) => c.id === open.id) : undefined;

  return (
    <>
      <PageHeader
        title="Connectors"
        description="Services your bots can reach. Connect one here once, then attach it to a bot in that bot's settings."
        actions={list && <span className="text-[13px] text-muted-foreground">{list.length} connected</span>}
      />
      {error && <p className="mt-4 rounded-lg bg-danger-soft px-3 py-2 text-[13px] text-danger">{error}</p>}

      <div className="mt-5 space-y-3">
        <SearchBox value={query} onChange={setQuery} placeholder="Search services" />
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Categories">
          {(["All", ...CATEGORIES] as const).map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={category === c}
              onClick={() => setCategory(c)}
              className={`h-8 rounded-full px-3.5 text-[13px] font-medium transition ${
                category === c ? "bg-ink text-white" : "bg-surface-2 text-[#404040] hover:bg-[#e8e8e8]"
              }`}
            >
              {c}
            </button>
          ))}
        </div>
      </div>

      {!list ? (
        <div className="mt-6 grid gap-3 sm:grid-cols-2" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-[68px] animate-pulse rounded-xl bg-surface-2" />
          ))}
        </div>
      ) : (
        <div className="mt-7 space-y-8">
          {connected.length > 0 && (
            <Group title="Connected">
              {connected.map((c) => {
                const need = missingKeys(c);
                const bots = c.used_by.length;
                return (
                  <Row
                    key={c.id}
                    tile={<ConnectorTile brand={c.brand ?? catalogFor(c)?.brand} transport={c.transport} />}
                    name={c.name}
                    line={
                      need.length ? (
                        <span className="inline-flex items-center gap-1 text-[#94570f]">
                          <Warning size={11} weight="bold" /> Needs {need.join(", ")}
                        </span>
                      ) : bots ? (
                        `On ${bots} bot${bots === 1 ? "" : "s"}`
                      ) : (
                        "Ready, not on a bot yet"
                      )
                    }
                    action={
                      <button type="button" onClick={() => setOpen({ kind: "manage", id: c.id })} className={pill}>
                        Manage
                      </button>
                    }
                  />
                );
              })}
            </Group>
          )}

          {groups.map((g) => (
            <Group key={g.cat} title={g.cat}>
              {g.items.map((item) => {
                const have = connectedFor(item);
                return (
                  <Row
                    key={item.name}
                    tile={<BrandTile brand={item.brand} size={36} />}
                    name={item.name}
                    line={item.does}
                    action={
                      have ? (
                        <button type="button" onClick={() => setOpen({ kind: "manage", id: have.id })} className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-[13px] font-medium text-[#16714a] hover:bg-surface-2">
                          <Check size={13} weight="bold" /> Connected
                        </button>
                      ) : (
                        <button type="button" onClick={() => setOpen({ kind: "catalog", item })} className={pill}>
                          Connect
                        </button>
                      )
                    }
                  />
                );
              })}
            </Group>
          ))}

          {category === "All" && matches("other custom mcp server") && (
            <Group title="Other">
              <Row
                tile={
                  <span className="grid size-9 shrink-0 place-items-center rounded-[9px] border border-dashed border-line-strong text-muted-foreground">
                    <Plus size={15} weight="bold" />
                  </span>
                }
                name="Any MCP server"
                line="By its address or command, or paste a config"
                action={
                  <button type="button" onClick={() => setOpen({ kind: "custom" })} className={pill}>
                    Add
                  </button>
                }
              />
            </Group>
          )}
          {q && !connected.length && !groups.length && <p className="text-[13px] text-muted-foreground">No services match &ldquo;{query}&rdquo;.</p>}
        </div>
      )}

      {open && (open.kind !== "manage" || managing) && (
        <Dialog open onOpenChange={(o) => !o && setOpen(null)}>
          <DialogContent className="max-h-[min(720px,calc(100vh-2rem))] gap-0 overflow-y-auto p-0 sm:max-w-[520px]">
            {open.kind === "catalog" ? (
              <ConnectCatalog
                item={open.item}
                onDone={(next, id) => {
                  setList(next);
                  setOpen(id ? { kind: "manage", id } : null);
                }}
              />
            ) : open.kind === "custom" ? (
              <AddCustom
                onDone={(next, id) => {
                  setList(next);
                  setOpen(id ? { kind: "manage", id } : null);
                }}
              />
            ) : (
              <Manage
                c={managing!}
                onChange={setList}
                onRemoved={(next) => {
                  setList(next);
                  setOpen(null);
                }}
              />
            )}
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 text-[14px] font-semibold">{title}</h2>
      <ul className="grid gap-x-8 gap-y-1 xl:grid-cols-2">{children}</ul>
    </section>
  );
}

function Row({ tile, name, line, action }: { tile: React.ReactNode; name: string; line: React.ReactNode; action: React.ReactNode }) {
  return (
    <li className="anim-in flex min-w-0 items-center gap-3 rounded-lg py-2">
      {tile}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-medium">{name}</span>
        <span className="block truncate text-xs text-muted-foreground">{line}</span>
      </span>
      {action}
    </li>
  );
}

/** The id of the connector a call added (the one that wasn't there before). */
const added = (before: Connector[] | undefined, after: Connector[]) => after.find((c) => !before?.some((b) => b.id === c.id))?.id;

/** Connect a well-known service: its address is known; its token, if it needs one, goes in here. */
function ConnectCatalog({ item, onDone }: { item: CatalogItem; onDone: (list: Connector[], id?: string) => void }) {
  const keys = item.keys ?? [];
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const connect = async () => {
    setBusy(true);
    setError(null);
    try {
      const before = (await api.getServices()).connectors;
      let after = (
        await api.addService({ name: item.name, brand: item.brand, transport: item.transport, url: item.url, command: item.command, keys })
      ).connectors;
      const id = added(before, after);
      const typed = Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim()));
      if (id && Object.keys(typed).length) after = (await api.setServiceValues(id, typed)).connectors;
      onDone(after, id);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div className="p-6">
      <div className="flex items-center gap-3">
        <BrandTile brand={item.brand} size={44} />
        <div className="min-w-0">
          <DialogTitle>Connect {item.name}</DialogTitle>
          <DialogDescription className="mt-0.5 text-[13px]">{item.does}</DialogDescription>
        </div>
      </div>
      <p className="mt-4 truncate rounded-md bg-surface-2 px-2.5 py-1.5 font-mono text-[11.5px] text-muted-foreground" title={item.url ?? item.command}>
        {item.url ?? item.command}
      </p>
      {keys.length > 0 ? (
        <div className="mt-4 space-y-2.5">
          {keys.map((k) => (
            <label key={k} className="block">
              <span className="mb-1 block font-mono text-[12px] font-medium">{k}</span>
              <input
                type="password"
                value={values[k] ?? ""}
                onChange={(e) => setValues((v) => ({ ...v, [k]: e.target.value }))}
                placeholder={`Paste your ${item.name} token`}
                autoComplete="off"
                spellCheck={false}
                className={`${input} font-mono`}
              />
            </label>
          ))}
          <p className="text-[11px] leading-relaxed text-faint">Kept encrypted on this computer. A bot gets it only while it runs, never in its instructions. You can add it later too.</p>
        </div>
      ) : (
        <p className="mt-4 text-[13px] text-muted-foreground">No token to paste here. Once it&apos;s connected, attach it to a bot in that bot&apos;s settings.</p>
      )}
      {error && <p className="mt-3 text-xs text-danger">{error}</p>}
      <div className="mt-5 flex justify-end">
        <button type="button" onClick={connect} disabled={busy} className={btn.primary}>
          {busy && <CircleNotch size={14} className="animate-spin" />} Connect
        </button>
      </div>
    </div>
  );
}

type Draft = { name: string; transport: Connector["transport"]; url: string; command: string; keys: string };

function DetailsForm({ draft, set }: { draft: Draft; set: (change: Partial<Draft>) => void }) {
  const secret = looksLikeSecret(draft.keys);
  return (
    <div className="space-y-2.5">
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_160px]">
        <input value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder="Name, e.g. My CRM" aria-label="Name" className={input} />
        <select value={draft.transport} onChange={(e) => set({ transport: e.target.value as Draft["transport"] })} aria-label="Connection" className={input}>
          <option value="http">Remote (HTTP)</option>
          <option value="sse">Remote (SSE)</option>
          <option value="stdio">Local command</option>
        </select>
      </div>
      {draft.transport === "stdio" ? (
        <input value={draft.command} onChange={(e) => set({ command: e.target.value })} placeholder="npx -y some-mcp-server --flag" aria-label="Command" className={`${input} font-mono`} />
      ) : (
        <input value={draft.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://example.com/mcp" aria-label="Address" className={`${input} font-mono`} />
      )}
      <input
        value={draft.keys}
        onChange={(e) => set({ keys: e.target.value })}
        placeholder="Names of the keys it needs (optional), e.g. CRM_TOKEN"
        aria-label="Names of the keys that hold its tokens"
        aria-invalid={secret}
        className={`${input} font-mono ${secret ? "border-danger focus:border-danger" : ""}`}
      />
      {secret ? (
        <p className="rounded-md bg-danger-soft px-2.5 py-1.5 text-xs text-danger">
          That looks like a token itself. Write only a name here (e.g. CRM_TOKEN); the token goes in the field that appears once it&apos;s added. If you pasted a real token, revoke it and make a new one.
        </p>
      ) : (
        <p className="text-[11px] leading-relaxed text-faint">Only the key&apos;s name here. Its value goes in a field you get once the connector is added.</p>
      )}
    </div>
  );
}

const draftValid = (d: Draft) => !looksLikeSecret(d.keys) && d.name.trim() && (d.transport === "stdio" ? d.command.trim() : /^https?:\/\/\S+$/.test(d.url.trim()));
const detailsOf = (d: Draft, brand?: string | null): ConnectorDetails => ({
  name: d.name.trim(),
  brand: brand ?? null,
  transport: d.transport,
  url: d.transport === "stdio" ? "" : d.url.trim(),
  command: d.transport === "stdio" ? d.command.trim() : "",
  keys: keyList(d.keys),
});

/** Any other MCP server: by its details, or from a config pasted from its docs. */
function AddCustom({ onDone }: { onDone: (list: Connector[], id?: string) => void }) {
  const [mode, setMode] = useState<"form" | "paste">("form");
  const [draft, setDraft] = useState<Draft>({ name: "", transport: "http", url: "", command: "", keys: "" });
  const [pasted, setPasted] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const parsed = pasted.trim() ? parseMcpConfig(pasted) : null;
  const ready = mode === "form" ? Boolean(draftValid(draft)) : Boolean(parsed && !parsed.error && parsed.servers.length);

  const add = async () => {
    setBusy(true);
    setError(null);
    try {
      const before = (await api.getServices()).connectors;
      let after = before;
      for (const details of mode === "form" ? [detailsOf(draft)] : parsed!.servers) after = (await api.addService(details)).connectors;
      const fresh = after.filter((c) => !before.some((b) => b.id === c.id));
      onDone(after, fresh.length === 1 ? fresh[0].id : undefined);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="p-6">
      <DialogTitle>Add an MCP server</DialogTitle>
      <DialogDescription className="mt-0.5 text-[13px]">Any service with an MCP server, remote or on this computer.</DialogDescription>
      <div className="mt-4 flex gap-4 border-b border-line" role="tablist">
        {(["form", "paste"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => setMode(m)}
            className={`-mb-px inline-flex items-center gap-1.5 border-b-2 pb-2 text-[13px] font-medium ${mode === m ? "border-ink text-ink" : "border-transparent text-muted-foreground hover:text-ink"}`}
          >
            {m === "paste" && <Code size={12} />}
            {m === "form" ? "Enter details" : "Paste a config"}
          </button>
        ))}
      </div>
      <div className="mt-4">
        {mode === "form" ? (
          <DetailsForm draft={draft} set={(change) => setDraft((d) => ({ ...d, ...change }))} />
        ) : (
          <div className="space-y-2">
            <textarea
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              rows={8}
              spellCheck={false}
              aria-label="MCP config JSON"
              placeholder={'{\n  "mcpServers": {\n    "my-service": { "command": "npx", "args": ["-y", "my-mcp-server"], "env": { "MY_TOKEN": "..." } }\n  }\n}'}
              className="w-full resize-y rounded-md border border-line bg-surface px-2.5 py-2 font-mono text-[12px] leading-relaxed outline-none placeholder:text-faint focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
            {parsed?.error ? (
              <p className="text-xs text-danger">{parsed.error}</p>
            ) : parsed ? (
              <p className="text-xs text-muted-foreground">
                Found {parsed.servers.map((s) => s.name).join(", ")}.
                {parsed.dropped > 0 && " Token values in it are left out: you set them on the connector afterwards."}
              </p>
            ) : (
              <p className="text-[11px] leading-relaxed text-faint">Paste the JSON from the service&apos;s docs (Claude, Cursor or VS Code format). Token values are left out; you set them on the connector.</p>
            )}
          </div>
        )}
      </div>
      {error && <p className="mt-3 text-xs text-danger">{error}</p>}
      <div className="mt-5 flex justify-end">
        <button type="button" onClick={add} disabled={!ready || busy} className={btn.primary}>
          {busy && <CircleNotch size={14} className="animate-spin" />} Add
        </button>
      </div>
    </div>
  );
}

/** One connector: its tokens, which bots have it, its details, and removing it. */
function Manage({ c, onChange, onRemoved }: { c: Connector; onChange: (list: Connector[]) => void; onRemoved: (list: Connector[]) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft>({ name: c.name, transport: c.transport, url: c.url, command: c.command, keys: c.keys.join(", ") });
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const brand = c.brand ?? catalogFor(c)?.brand;

  const run = async (work: () => Promise<{ connectors: Connector[] }>, after?: (list: Connector[]) => void) => {
    setBusy(true);
    setError(null);
    try {
      const r = await work();
      (after ?? onChange)(r.connectors);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-6">
      <div className="flex items-center gap-3">
        <ConnectorTile brand={brand} transport={c.transport} size={44} />
        <div className="min-w-0 flex-1">
          <DialogTitle className="truncate">{c.name}</DialogTitle>
          <DialogDescription className="mt-0.5 truncate font-mono text-[11.5px]" title={c.url || c.command}>
            {TRANSPORT[c.transport]} · {c.url || c.command}
          </DialogDescription>
        </div>
      </div>

      {c.keys.length > 0 && (
        <section className="mt-5">
          <h3 className="text-[13px] font-semibold">Tokens</h3>
          <ul className="mt-2 space-y-2">
            {c.keys.map((k) => (
              <TokenRow
                key={k}
                name={k}
                set={c.set.includes(k)}
                busy={busy}
                onSave={(value) => run(() => api.setServiceValues(c.id, { [k]: value }))}
                onClear={() => run(() => api.setServiceValues(c.id, { [k]: null }))}
              />
            ))}
          </ul>
          <p className="mt-1.5 text-[11px] text-faint">Kept encrypted on this computer. A bot gets them only while it runs.</p>
        </section>
      )}

      <section className="mt-5">
        <h3 className="text-[13px] font-semibold">On these bots</h3>
        {c.used_by.length ? (
          <ul className="mt-1.5 space-y-1 text-[13px]">
            {c.used_by.map((u) => (
              <li key={`${u.project_id}-${u.bot}`} className="flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-[#1c9b62]" />
                <span className="font-medium">{u.bot_name}</span>
                <span className="text-muted-foreground">in {u.project}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-[13px] text-muted-foreground">None yet. Open a bot&apos;s settings and switch it on under Connectors.</p>
        )}
      </section>

      <section className="mt-5">
        {editing ? (
          <div className="space-y-2.5">
            <h3 className="text-[13px] font-semibold">Details</h3>
            <DetailsForm draft={draft} set={(change) => setDraft((d) => ({ ...d, ...change }))} />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(false)} className={btn.ghost}>
                Cancel
              </button>
              <button
                type="button"
                disabled={!draftValid(draft) || busy}
                onClick={async () => (await run(() => api.changeService(c.id, detailsOf(draft, c.brand)))) && setEditing(false)}
                className={btn.primary}
              >
                Save
              </button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setEditing(true)} className={btn.ghost}>
            Edit details
          </button>
        )}
      </section>

      {error && <p className="mt-3 text-xs text-danger">{error}</p>}

      <div className="mt-6 border-t border-line pt-4">
        {confirm ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[13px] text-danger">
              {c.used_by.length ? `It comes off ${c.used_by.length} bot${c.used_by.length === 1 ? "" : "s"}, and its tokens are deleted.` : "Its tokens are deleted."}
            </p>
            <span className="flex gap-2">
              <button type="button" onClick={() => setConfirm(false)} className={btn.ghost}>
                Keep it
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => run(() => api.removeService(c.id), onRemoved)}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-danger px-3 text-[13px] font-semibold text-white disabled:opacity-50"
              >
                Remove
              </button>
            </span>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirm(true)} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-danger hover:underline">
            <Trash size={13} /> Remove connector
          </button>
        )}
      </div>
    </div>
  );
}

export function TokenRow({ name, set, busy, onSave, onClear }: { name: string; set: boolean; busy: boolean; onSave: (value: string) => Promise<boolean>; onClear: () => void }) {
  const [replacing, setReplacing] = useState(!set);
  const [value, setValue] = useState("");
  useEffect(() => setReplacing(!set), [set]);
  return (
    <li className="rounded-lg border border-line px-3 py-2">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-mono text-[12px] font-medium">{name}</span>
        {set ? (
          <span className="rounded bg-[#e6f5ee] px-1.5 text-[10.5px] font-medium text-[#16714a]">Set</span>
        ) : (
          <span className="rounded bg-[#fdf3e4] px-1.5 text-[10.5px] font-medium text-[#94570f]">Not set</span>
        )}
        {set && !replacing && (
          <>
            <button type="button" onClick={() => setReplacing(true)} className="text-xs font-medium text-muted-foreground hover:text-ink">
              Replace
            </button>
            <button type="button" onClick={onClear} disabled={busy} className="text-xs font-medium text-muted-foreground hover:text-danger">
              Remove
            </button>
          </>
        )}
      </div>
      {replacing && (
        <div className="mt-2 flex gap-1.5">
          <input
            type="password"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={async (e) => {
              if (e.key === "Enter" && value.trim()) {
                e.preventDefault();
                if (await onSave(value.trim())) setValue("");
              }
            }}
            placeholder={`Paste ${name}`}
            aria-label={name}
            autoComplete="off"
            spellCheck={false}
            className={`${input} h-8 font-mono`}
          />
          <button
            type="button"
            disabled={!value.trim() || busy}
            onClick={async () => (await onSave(value.trim())) && setValue("")}
            className="h-8 shrink-0 rounded-md bg-ink px-3 text-[12px] font-semibold text-white disabled:opacity-40"
          >
            Save
          </button>
        </div>
      )}
    </li>
  );
}
