"use client";

import { CircleNotch, Code, Key, PencilSimple, Plug, Plus, Terminal, Trash, Warning } from "@phosphor-icons/react";
import { useState } from "react";
import { api } from "@/lib/api";
import { type Brand, BrandTile } from "@/components/ui/brands";
import { Swap, Toggle } from "@/components/ui/motion";
import { btn } from "@/components/ui/kit";
import { mcpKeys, mcpState, type McpServer } from "./agents";

type Draft = { name: string; transport: McpServer["transport"]; url: string; command: string; keys: string };

/** Well-known services, to fill the form in one click. Any other server works the same way. */
const QUICK: (Omit<Draft, "keys"> & { keys?: string; brand: Brand })[] = [
  { brand: "notion", name: "Notion", transport: "http", url: "https://mcp.notion.com/mcp", command: "" },
  { brand: "linear", name: "Linear", transport: "http", url: "https://mcp.linear.app/mcp", command: "" },
  { brand: "supabase", name: "Supabase", transport: "http", url: "https://mcp.supabase.com/mcp", command: "", keys: "SUPABASE_ACCESS_TOKEN" },
  { brand: "stripe", name: "Stripe", transport: "http", url: "https://mcp.stripe.com", command: "", keys: "STRIPE_SECRET_KEY" },
  { brand: "sentry", name: "Sentry", transport: "http", url: "https://mcp.sentry.dev/mcp", command: "" },
  { brand: "figma", name: "Figma (desktop)", transport: "http", url: "http://127.0.0.1:3845/mcp", command: "" },
  { brand: "playwright", name: "Playwright", transport: "stdio", url: "", command: "npx @playwright/mcp@latest" },
];

const TRANSPORT: Record<McpServer["transport"], string> = { http: "HTTP", sse: "SSE", stdio: "Local" };
const blank: Draft = { name: "", transport: "http", url: "", command: "", keys: "" };
const newId = () => `mcp-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
/** A value that is a token itself, not the name of the project key that holds one. */
const looksLikeSecret = (text: string) =>
  /(ghp_|gho_|github_pat_|sk-|sk_live|sk_test|rk_live|xox[abp]-|eyJ)|[A-Za-z0-9_-]{32,}/.test(text);
const keyList = (text: string) =>
  [...new Set(text.split(/[\s,]+/).map((k) => k.replace(/[^A-Za-z0-9_]/g, "").toUpperCase()).filter(Boolean))];

const input =
  "h-9 w-full rounded-md border border-line bg-surface px-2.5 text-[13px] outline-none transition placeholder:text-faint focus:border-primary focus:ring-2 focus:ring-primary/15";

/**
 * Reads an MCP config as providers publish it ({"mcpServers": {...}}, VS Code's {"servers": {...}},
 * one named server, or a bare server). Token values in env or headers are dropped: only their
 * names are kept, as the project keys the server needs.
 */
export function parseMcpConfig(text: string): { servers: McpServer[]; dropped: number; error?: string } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { servers: [], dropped: 0, error: "That isn't valid JSON. Paste the config exactly as the service's docs show it." };
  }
  if (!data || typeof data !== "object") return { servers: [], dropped: 0, error: "Paste a JSON object." };
  const root = data as Record<string, unknown>;
  const looksLikeServer = (v: unknown) => Boolean(v && typeof v === "object" && ("command" in v || "url" in v || "serverUrl" in v));
  const entries: [string, Record<string, unknown>][] = looksLikeServer(root)
    ? [["MCP server", root]]
    : Object.entries((root.mcpServers ?? root.servers ?? root) as Record<string, unknown>).filter(([, v]) => looksLikeServer(v)) as [
        string,
        Record<string, unknown>,
      ][];
  if (!entries.length) return { servers: [], dropped: 0, error: "No servers found. A server needs a \"command\" or a \"url\"." };

  let dropped = 0;
  const quote = (a: string) => (/\s/.test(a) ? `"${a}"` : a);
  const servers = entries.map(([name, s]) => {
    const env = (s.env ?? {}) as Record<string, unknown>;
    const headers = (s.headers ?? {}) as Record<string, unknown>;
    const keys = new Set<string>();
    for (const [k, v] of Object.entries(env)) {
      keys.add(k.replace(/[^A-Za-z0-9_]/g, "").toUpperCase());
      if (typeof v === "string" && v && !/^\$\{?[A-Z0-9_]+\}?$/i.test(v)) dropped++;
    }
    for (const [h, v] of Object.entries(headers)) {
      const named = typeof v === "string" ? v.match(/\$\{?([A-Z0-9_]+)\}?/i) : null;
      keys.add(named ? named[1].toUpperCase() : `${name}_${h}`.replace(/[^A-Za-z0-9_]/g, "_").toUpperCase());
      if (!named) dropped++;
    }
    const url = (s.url ?? s.serverUrl) as string | undefined;
    const kind = String(s.type ?? s.transport ?? "").toLowerCase();
    const server: McpServer = url
      ? { id: newId(), name, transport: kind === "sse" ? "sse" : "http", url, enabled: true }
      : {
          id: newId(),
          name,
          transport: "stdio",
          command: [String(s.command ?? ""), ...((s.args as unknown[]) ?? []).map((a) => quote(String(a)))].join(" ").trim(),
          enabled: true,
        };
    if (keys.size) server.keys = [...keys].filter(Boolean);
    return server;
  });
  return { servers, dropped };
}

/**
 * A bot's MCP servers: any service it can reach, added by hand or from a pasted config. Tokens
 * are never typed or kept here; a server that needs one names the project keys that hold it.
 */
export default function McpServers({
  value,
  onChange,
  setKeys = null,
  projectId,
  onKeysChanged,
}: {
  value: McpServer[];
  onChange: (servers: McpServer[]) => void;
  /** The project's keys that have a value (null: unknown, as in the Bots library). */
  setKeys?: Set<string> | null;
  /** In a project: a token a server needs can be set right here (kept encrypted on the server). */
  projectId?: string;
  onKeysChanged?: () => void;
}) {
  const [mode, setMode] = useState<"pick" | "form" | "paste" | null>(null);
  const [draft, setDraft] = useState<Draft>(blank);
  const [pasted, setPasted] = useState("");
  const [note, setNote] = useState<string | null>(null);
  // The server being edited (its form replaces it on save), and the last one removed (for Undo).
  const [editing, setEditing] = useState<string | null>(null);
  const [removed, setRemoved] = useState<{ server: McpServer; at: number } | null>(null);
  const set = (change: Partial<Draft>) => setDraft((d) => ({ ...d, ...change }));
  const secret = looksLikeSecret(draft.keys);
  const pick = (q: (typeof QUICK)[number]) => {
    setDraft({ ...blank, ...q, keys: q.keys ?? "" });
    setMode("form");
  };
  const valid =
    !secret &&
    draft.name.trim() &&
    (draft.transport === "stdio" ? draft.command.trim() : /^https?:\/\/\S+$/.test(draft.url.trim()));
  const parsed = pasted.trim() ? parseMcpConfig(pasted) : null;

  const close = () => {
    setMode(null);
    setDraft(blank);
    setPasted("");
    setEditing(null);
  };
  const edit = (s: McpServer) => {
    setDraft({ name: s.name, transport: s.transport, url: s.url ?? "", command: s.command ?? "", keys: (s.keys ?? []).join(", ") });
    setEditing(s.id);
    setMode("form");
    setRemoved(null);
  };
  const remove = (s: McpServer) => {
    setRemoved({ server: s, at: value.findIndex((x) => x.id === s.id) });
    onChange(value.filter((x) => x.id !== s.id));
    if (editing === s.id) close();
  };
  const undo = () => {
    if (!removed) return;
    const next = [...value];
    next.splice(Math.min(removed.at, next.length), 0, removed.server);
    onChange(next);
    setRemoved(null);
  };
  const addForm = () => {
    if (!valid) return;
    const keys = keyList(draft.keys);
    const server: McpServer = {
      id: editing ?? newId(),
      name: draft.name.trim(),
      transport: draft.transport,
      url: draft.transport === "stdio" ? undefined : draft.url.trim(),
      command: draft.transport === "stdio" ? draft.command.trim() : undefined,
      keys: keys.length ? keys : undefined,
      enabled: value.find((x) => x.id === editing)?.enabled ?? true,
    };
    onChange(editing ? value.map((x) => (x.id === editing ? server : x)) : [...value, server]);
    setNote(null);
    close();
  };
  const addPasted = () => {
    if (!parsed || parsed.error || !parsed.servers.length) return;
    onChange([...value, ...parsed.servers]);
    setNote(
      parsed.dropped
        ? `Added ${parsed.servers.length} server${parsed.servers.length === 1 ? "" : "s"}. ${parsed.dropped} token value${parsed.dropped === 1 ? " was" : "s were"} left out: add ${parsed.dropped === 1 ? "it" : "them"} as project keys with the names shown.`
        : null,
    );
    close();
  };

  return (
    <div className="space-y-3">
      {value.length > 0 ? (
        <ul className="divide-y divide-line rounded-lg border border-line">
          {value.map((s) => {
            const st = mcpState(s, setKeys);
            const keys = mcpKeys(s);
            return (
              <li key={s.id} className="row-hover anim-in flex items-center gap-3 px-3 py-2.5">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface-2 text-muted-foreground">
                  {s.transport === "stdio" ? <Terminal size={15} /> : <Plug size={15} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-medium">{s.name}</span>
                    <span className="rounded bg-surface-2 px-1 font-mono text-[10px] text-muted-foreground">{TRANSPORT[s.transport]}</span>
                    <StatePill state={st.state} />
                  </span>
                  <span className="block truncate font-mono text-[11px] text-faint">{s.url ?? s.command}</span>
                  {keys.length > 0 && (
                    <span className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
                      <Key size={10} /> project key{keys.length === 1 ? "" : "s"}:
                      {keys.map((k) => (
                        <span key={k} className={`font-mono ${st.missing.includes(k) ? "text-[#b45309]" : ""}`}>
                          {k}
                          {st.missing.includes(k) ? " (not set)" : ""}
                        </span>
                      ))}
                    </span>
                  )}
                  {projectId && s.enabled && st.missing.map((k) => (
                    <KeyField key={k} projectId={projectId} name={k} server={s.name} onSaved={() => onKeysChanged?.()} />
                  ))}
                </span>
                <Toggle on={s.enabled} label={`Use ${s.name}`} onClick={() => onChange(value.map((x) => (x.id === s.id ? { ...x, enabled: !x.enabled } : x)))} />
                <button
                  type="button"
                  onClick={() => edit(s)}
                  aria-label={`Edit ${s.name}`}
                  title="Edit"
                  className={`grid size-7 shrink-0 place-items-center rounded-md hover:bg-surface-2 hover:text-ink ${editing === s.id ? "bg-surface-2 text-ink" : "text-faint"}`}
                >
                  <PencilSimple size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => remove(s)}
                  aria-label={`Remove ${s.name}`}
                  title="Remove"
                  className="grid size-7 shrink-0 place-items-center rounded-md text-faint hover:bg-danger-soft hover:text-danger"
                >
                  <Trash size={13} />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        !mode && <p className="text-[13px] text-muted-foreground">None yet. Optional: extra tools this bot can use while it works.</p>
      )}
      {removed && (
        <p className="anim-in flex items-center gap-2 rounded-md bg-surface-2 px-3 py-2 text-xs text-muted-foreground">
          <span className="flex-1">Removed {removed.server.name}.</span>
          <button type="button" onClick={undo} className="font-semibold text-accent-foreground hover:underline">
            Undo
          </button>
        </p>
      )}
      {note && <p className="rounded-md bg-[#fdf3e4] px-3 py-2 text-xs text-[#94570f]">{note}</p>}

      <Swap id={mode ?? "idle"}>
      {mode === "pick" ? (
        <div className="rounded-lg border border-line bg-surface p-3">
          <p className="mb-2.5 text-[13px] font-medium">Choose a service</p>
          {/* Seven services and "Other": two full rows of four, no empty cell. */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {QUICK.map((q) => (
              <button
                key={q.name}
                type="button"
                onClick={() => pick(q)}
                className="lift flex h-11 items-center gap-2.5 rounded-md border border-line bg-surface px-2 text-left text-[13px] font-medium"
              >
                <span className="lift-mark">
                  <BrandTile brand={q.brand} size={26} />
                </span>
                <span className="truncate">{q.name.replace(" (desktop)", "")}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setDraft(blank);
                setMode("form");
              }}
              aria-label="Other MCP server"
              title="Any other MCP server, by its URL or command"
              className="lift flex h-11 items-center gap-2.5 rounded-md border border-dashed border-line-strong px-2 text-left text-[13px] font-medium text-muted-foreground hover:text-ink"
            >
              <span className="grid size-[26px] shrink-0 place-items-center rounded-[7px] bg-surface-2">
                <Plus size={13} weight="bold" />
              </span>
              <span className="truncate">Other</span>
            </button>
          </div>
          <div className="mt-3 flex items-center justify-between">
            <button type="button" onClick={() => setMode("paste")} className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-ink">
              <Code size={12} /> Paste a config instead
            </button>
            <button type="button" onClick={close} className={btn.ghost}>
              Cancel
            </button>
          </div>
        </div>
      ) : mode ? (
        <div className="rounded-lg border border-line bg-surface">
          <div className="flex gap-4 border-b border-line px-3" role="tablist">
            {(editing ? (["form"] as const) : (["form", "paste"] as const)).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                onClick={() => setMode(m)}
                className={`-mb-px border-b-2 py-2 text-[13px] font-medium ${mode === m ? "border-ink text-ink" : "border-transparent text-muted-foreground hover:text-ink"}`}
              >
                {m === "form" ? (editing ? `Edit ${draft.name || "server"}` : "Enter details") : "Paste a config"}
              </button>
            ))}
          </div>

          {mode === "form" ? (
            <div className="space-y-2.5 p-3">
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_170px]">
                <input value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder="Name, e.g. My CRM" aria-label="Server name" className={input} />
                <select value={draft.transport} onChange={(e) => set({ transport: e.target.value as McpServer["transport"] })} aria-label="Connection" className={input}>
                  <option value="http">Remote (HTTP)</option>
                  <option value="sse">Remote (SSE)</option>
                  <option value="stdio">Local command</option>
                </select>
              </div>
              {draft.transport === "stdio" ? (
                <input value={draft.command} onChange={(e) => set({ command: e.target.value })} placeholder="npx -y some-mcp-server --flag" aria-label="Command" className={`${input} font-mono`} />
              ) : (
                <input value={draft.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://example.com/mcp" aria-label="Server address" className={`${input} font-mono`} />
              )}
              <input
                value={draft.keys}
                onChange={(e) => set({ keys: e.target.value })}
                placeholder="Names of the project keys it needs (optional), e.g. CRM_TOKEN"
                aria-label="Names of the project keys that hold its tokens"
                aria-invalid={secret}
                className={`${input} font-mono ${secret ? "border-danger focus:border-danger" : ""}`}
              />
              {secret && (
                <p className="anim-in rounded-md bg-danger-soft px-2.5 py-1.5 text-xs text-danger">
                  That looks like a token itself. Write only a key name here (e.g. GITHUB_TOKEN); the token goes in the field that appears under the service once it&apos;s added. If you pasted a real token, revoke it and make a new one.
                </p>
              )}
              <p className="text-[11px] leading-relaxed text-faint">Write only the key&apos;s name here. Once the service is added, a field under it takes the token itself, kept encrypted in this project&apos;s keys.</p>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={close} className={btn.ghost}>
                  Cancel
                </button>
                <button type="button" onClick={addForm} disabled={!valid} className={btn.primary}>
                  {editing ? "Save" : "Add server"}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5 p-3">
              <textarea
                value={pasted}
                onChange={(e) => setPasted(e.target.value)}
                rows={7}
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
                  {parsed.dropped > 0 && " Token values in it won't be kept: only their names, as project keys."}
                </p>
              ) : (
                <p className="text-[11px] leading-relaxed text-faint">
                  Paste the JSON from the service&apos;s docs (Claude, Cursor or VS Code format). Token values are left out; their names become the project keys to add.
                </p>
              )}
              <div className="flex justify-end gap-2">
                <button type="button" onClick={close} className={btn.ghost}>
                  Cancel
                </button>
                <button type="button" onClick={addPasted} disabled={!parsed || Boolean(parsed.error)} className={btn.primary}>
                  Add {parsed && !parsed.error && parsed.servers.length > 1 ? `${parsed.servers.length} servers` : "server"}
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setMode("pick")} className={btn.line}>
            <Plus size={13} weight="bold" /> Add MCP server
          </button>
          <button type="button" onClick={() => setMode("paste")} className={btn.ghost}>
            <Code size={13} /> Paste a config
          </button>
        </div>
      )}
      </Swap>
    </div>
  );
}

/**
 * A token a server needs, set where the server is: added as a project key (encrypted on the server)
 * and never shown again. The bot gets it in its environment when it runs, never in its prompt.
 */
function KeyField({ projectId, name, server, onSaved }: { projectId: string; name: string; server: string; onSaved: () => void }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    if (!value.trim()) return;
    setBusy(true);
    setError("");
    try {
      const info = await api.getKeys(projectId);
      if (info.keys.some((k) => k.name === name)) await api.setKeys(projectId, { [name]: value.trim() });
      else await api.addKey(projectId, { name, purpose: `Token for ${server} (MCP)`, secret: true, value: value.trim() });
      setValue("");
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save it");
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="mt-1.5 block">
      <span className="flex items-center gap-1.5">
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
          placeholder={`Paste ${name}`}
          aria-label={`${name} for ${server}`}
          autoComplete="off"
          spellCheck={false}
          className="h-7 min-w-0 flex-1 rounded-md border border-line bg-surface px-2 font-mono text-[11.5px] outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
        />
        <button
          type="button"
          onClick={save}
          disabled={!value.trim() || busy}
          className="inline-flex h-7 items-center gap-1 rounded-md bg-ink px-2.5 text-[11px] font-semibold text-white disabled:opacity-40"
        >
          {busy && <CircleNotch size={11} className="animate-spin" />} Save
        </button>
      </span>
      {error ? (
        <span className="mt-1 block text-[11px] text-danger">{error}</span>
      ) : (
        <span className="mt-0.5 block text-[10.5px] text-faint">Kept encrypted on the server; the bot gets it only while it runs.</span>
      )}
    </span>
  );
}

function StatePill({ state }: { state: ReturnType<typeof mcpState>["state"] }) {
  if (state === "off") return <span className="rounded bg-surface-2 px-1.5 text-[10px] font-medium text-faint">Off</span>;
  if (state === "needs_key")
    return (
      <span className="inline-flex items-center gap-0.5 rounded bg-[#fdf3e4] px-1.5 text-[10px] font-medium text-[#94570f]">
        <Warning size={10} weight="bold" /> Needs a key
      </span>
    );
  if (state === "ready") return <span className="rounded bg-[#e6f5ee] px-1.5 text-[10px] font-medium text-[#16714a]">Ready</span>;
  return null;
}
