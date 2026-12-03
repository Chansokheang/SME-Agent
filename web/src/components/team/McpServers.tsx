"use client";

import { Code, Key, Plug, Plus, Terminal, Trash, Warning } from "@phosphor-icons/react";
import { useState } from "react";
import { btn } from "@/components/ui/table";
import { mcpKeys, mcpState, type McpServer } from "./agents";

type Draft = { name: string; transport: McpServer["transport"]; url: string; command: string; keys: string };

/** Well-known services, to fill the form in one click. Any other server works the same way. */
const QUICK: (Omit<Draft, "keys"> & { keys?: string })[] = [
  { name: "GitHub", transport: "http", url: "https://api.githubcopilot.com/mcp/", command: "", keys: "GITHUB_TOKEN" },
  { name: "Notion", transport: "http", url: "https://mcp.notion.com/mcp", command: "" },
  { name: "Linear", transport: "http", url: "https://mcp.linear.app/mcp", command: "" },
  { name: "Supabase", transport: "http", url: "https://mcp.supabase.com/mcp", command: "", keys: "SUPABASE_ACCESS_TOKEN" },
  { name: "Stripe", transport: "http", url: "https://mcp.stripe.com", command: "", keys: "STRIPE_SECRET_KEY" },
  { name: "Sentry", transport: "http", url: "https://mcp.sentry.dev/mcp", command: "" },
  { name: "Figma (desktop)", transport: "http", url: "http://127.0.0.1:3845/mcp", command: "" },
  { name: "Playwright", transport: "stdio", url: "", command: "npx @playwright/mcp@latest" },
];

const TRANSPORT: Record<McpServer["transport"], string> = { http: "HTTP", sse: "SSE", stdio: "Local" };
const blank: Draft = { name: "", transport: "http", url: "", command: "", keys: "" };
const newId = () => `mcp-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const keyList = (text: string) =>
  [...new Set(text.split(/[\s,]+/).map((k) => k.replace(/[^A-Za-z0-9_]/g, "").toUpperCase()).filter(Boolean))];

const input =
  "h-9 w-full rounded-md border border-line bg-surface px-2.5 text-[13px] outline-none transition placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent/15";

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
}: {
  value: McpServer[];
  onChange: (servers: McpServer[]) => void;
  /** The project's keys that have a value (null: unknown, as in the Bots library). */
  setKeys?: Set<string> | null;
}) {
  const [mode, setMode] = useState<"form" | "paste" | null>(null);
  const [draft, setDraft] = useState<Draft>(blank);
  const [pasted, setPasted] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const set = (change: Partial<Draft>) => setDraft((d) => ({ ...d, ...change }));
  const valid =
    draft.name.trim() &&
    (draft.transport === "stdio" ? draft.command.trim() : /^https?:\/\/\S+$/.test(draft.url.trim()));
  const parsed = pasted.trim() ? parseMcpConfig(pasted) : null;

  const close = () => {
    setMode(null);
    setDraft(blank);
    setPasted("");
  };
  const addForm = () => {
    if (!valid) return;
    const keys = keyList(draft.keys);
    onChange([
      ...value,
      {
        id: newId(),
        name: draft.name.trim(),
        transport: draft.transport,
        url: draft.transport === "stdio" ? undefined : draft.url.trim(),
        command: draft.transport === "stdio" ? draft.command.trim() : undefined,
        keys: keys.length ? keys : undefined,
        enabled: true,
      },
    ]);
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
              <li key={s.id} className="flex items-center gap-3 px-3 py-2.5">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface-2 text-muted">
                  {s.transport === "stdio" ? <Terminal size={15} /> : <Plug size={15} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-medium">{s.name}</span>
                    <span className="rounded bg-surface-2 px-1 font-mono text-[10px] text-muted">{TRANSPORT[s.transport]}</span>
                    <StatePill state={st.state} />
                  </span>
                  <span className="block truncate font-mono text-[11px] text-faint">{s.url ?? s.command}</span>
                  {keys.length > 0 && (
                    <span className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-muted">
                      <Key size={10} /> project key{keys.length === 1 ? "" : "s"}:
                      {keys.map((k) => (
                        <span key={k} className={`font-mono ${st.missing.includes(k) ? "text-[#b45309]" : ""}`}>
                          {k}
                          {st.missing.includes(k) ? " (not set)" : ""}
                        </span>
                      ))}
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={s.enabled}
                  aria-label={`Use ${s.name}`}
                  onClick={() => onChange(value.map((x) => (x.id === s.id ? { ...x, enabled: !x.enabled } : x)))}
                  className={`relative h-5 w-8 shrink-0 rounded-full transition-colors ${s.enabled ? "bg-accent" : "bg-line-strong"}`}
                >
                  <span className={`absolute top-0.5 size-4 rounded-full bg-white shadow transition-[left] ${s.enabled ? "left-[14px]" : "left-0.5"}`} />
                </button>
                <button
                  type="button"
                  onClick={() => onChange(value.filter((x) => x.id !== s.id))}
                  aria-label={`Remove ${s.name}`}
                  className="grid size-7 shrink-0 place-items-center rounded-md text-faint hover:bg-danger-soft hover:text-danger"
                >
                  <Trash size={13} />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        !mode && <p className="text-[13px] text-muted">No MCP servers yet. Any server works: a remote address, a local command, or a config from its docs.</p>
      )}
      {note && <p className="rounded-md bg-[#fdf3e4] px-3 py-2 text-xs text-[#94570f]">{note}</p>}

      {mode ? (
        <div className="rounded-lg border border-line bg-surface">
          <div className="flex gap-4 border-b border-line px-3" role="tablist">
            {(["form", "paste"] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                onClick={() => setMode(m)}
                className={`-mb-px border-b-2 py-2 text-[13px] font-medium ${mode === m ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink"}`}
              >
                {m === "form" ? "Enter details" : "Paste a config"}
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
                placeholder="Project keys it needs (optional), e.g. CRM_TOKEN, CRM_ACCOUNT"
                aria-label="Project keys that hold its tokens"
                className={`${input} font-mono`}
              />
              <div>
                <p className="mb-1.5 text-[11px] text-faint">Or start from a known service:</p>
                <div className="flex flex-wrap gap-1">
                  {QUICK.map((q) => (
                    <button
                      key={q.name}
                      type="button"
                      onClick={() => setDraft({ ...blank, ...q, keys: q.keys ?? "" })}
                      className={`h-6 rounded border px-2 text-xs transition ${
                        draft.name === q.name ? "border-accent bg-accent-soft text-accent-ink" : "border-line bg-surface text-muted hover:text-ink"
                      }`}
                    >
                      {q.name}
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-[11px] leading-relaxed text-faint">Never paste a token here. Add it once as a project key, and name the key above.</p>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={close} className={btn.ghost}>
                  Cancel
                </button>
                <button type="button" onClick={addForm} disabled={!valid} className={btn.primary}>
                  Add server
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
                className="w-full resize-y rounded-md border border-line bg-surface px-2.5 py-2 font-mono text-[12px] leading-relaxed outline-none placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent/15"
              />
              {parsed?.error ? (
                <p className="text-xs text-danger">{parsed.error}</p>
              ) : parsed ? (
                <p className="text-xs text-muted">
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
          <button type="button" onClick={() => setMode("form")} className={btn.secondary}>
            <Plus size={13} weight="bold" /> Add MCP server
          </button>
          <button type="button" onClick={() => setMode("paste")} className={btn.ghost}>
            <Code size={13} /> Paste a config
          </button>
        </div>
      )}
    </div>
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
