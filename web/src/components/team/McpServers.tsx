"use client";

import { Key, Plug, Plus, Terminal, Trash } from "@phosphor-icons/react";
import { useState } from "react";
import { btn } from "@/components/ui/table";
import type { McpServer } from "./agents";

type Draft = Omit<McpServer, "id" | "enabled">;

/** Common servers, to start from. Addresses can change: check the provider's docs. */
const PRESETS: Draft[] = [
  { name: "GitHub", transport: "http", url: "https://api.githubcopilot.com/mcp/", keyName: "GITHUB_TOKEN" },
  { name: "Notion", transport: "http", url: "https://mcp.notion.com/mcp" },
  { name: "Linear", transport: "http", url: "https://mcp.linear.app/mcp" },
  { name: "Supabase", transport: "http", url: "https://mcp.supabase.com/mcp", keyName: "SUPABASE_ACCESS_TOKEN" },
  { name: "Stripe", transport: "http", url: "https://mcp.stripe.com", keyName: "STRIPE_SECRET_KEY" },
  { name: "Sentry", transport: "http", url: "https://mcp.sentry.dev/mcp" },
  { name: "Figma (desktop)", transport: "http", url: "http://127.0.0.1:3845/mcp" },
  { name: "Playwright", transport: "stdio", command: "npx @playwright/mcp@latest" },
];

const TRANSPORT: Record<McpServer["transport"], string> = { http: "HTTP", sse: "SSE", stdio: "Local" };
const empty: Draft = { name: "", transport: "http", url: "", command: "", keyName: "" };

const input =
  "h-8 w-full rounded-md border border-line bg-surface px-2.5 text-[13px] outline-none transition placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent/15";

/**
 * A bot's MCP servers: the tools and data sources it can reach. Tokens are never typed here;
 * a server that needs one names the project key that holds it.
 */
export default function McpServers({ value, onChange }: { value: McpServer[]; onChange: (servers: McpServer[]) => void }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const set = (change: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...change } : d));
  const valid =
    draft &&
    draft.name.trim() &&
    (draft.transport === "stdio" ? draft.command?.trim() : /^https?:\/\/\S+$/.test(draft.url?.trim() ?? ""));

  const add = () => {
    if (!draft || !valid) return;
    const server: McpServer = {
      id: `mcp-${Date.now().toString(36)}`,
      name: draft.name.trim(),
      transport: draft.transport,
      url: draft.transport === "stdio" ? undefined : draft.url?.trim(),
      command: draft.transport === "stdio" ? draft.command?.trim() : undefined,
      keyName: draft.keyName?.trim() || undefined,
      enabled: true,
    };
    onChange([...value, server]);
    setDraft(null);
  };

  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <ul className="divide-y divide-line rounded-md border border-line">
          {value.map((s) => (
            <li key={s.id} className="flex items-center gap-2.5 px-3 py-2">
              <span className="grid size-7 shrink-0 place-items-center rounded-md bg-surface-2 text-muted">
                {s.transport === "stdio" ? <Terminal size={14} /> : <Plug size={14} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate text-[13px] font-medium">{s.name}</span>
                  <span className="rounded bg-surface-2 px-1 font-mono text-[10px] text-muted">{TRANSPORT[s.transport]}</span>
                </span>
                <span className="block truncate font-mono text-[11px] text-faint">{s.url ?? s.command}</span>
                {s.keyName && (
                  <span className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-muted">
                    <Key size={10} /> token from project key <span className="font-mono">{s.keyName}</span>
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
          ))}
        </ul>
      )}

      {draft ? (
        <div className="space-y-2.5 rounded-md border border-line bg-surface-2/40 p-3">
          <div className="flex flex-wrap gap-1">
            {PRESETS.map((p) => (
              <button
                key={p.name}
                type="button"
                onClick={() => setDraft({ ...empty, ...p })}
                className={`h-6 rounded border px-2 text-xs transition ${
                  draft.name === p.name ? "border-accent bg-accent-soft text-accent-ink" : "border-line bg-surface text-muted hover:text-ink"
                }`}
              >
                {p.name}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-[1fr_120px] gap-2">
            <input value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder="Name" aria-label="Server name" className={input} />
            <select
              value={draft.transport}
              onChange={(e) => set({ transport: e.target.value as McpServer["transport"] })}
              aria-label="Connection"
              className={input}
            >
              <option value="http">Remote (HTTP)</option>
              <option value="sse">Remote (SSE)</option>
              <option value="stdio">Local command</option>
            </select>
          </div>
          {draft.transport === "stdio" ? (
            <input
              value={draft.command ?? ""}
              onChange={(e) => set({ command: e.target.value })}
              placeholder="npx some-mcp-server"
              aria-label="Command"
              className={`${input} font-mono`}
            />
          ) : (
            <input
              value={draft.url ?? ""}
              onChange={(e) => set({ url: e.target.value })}
              placeholder="https://example.com/mcp"
              aria-label="Server address"
              className={`${input} font-mono`}
            />
          )}
          <input
            value={draft.keyName ?? ""}
            onChange={(e) => set({ keyName: e.target.value.replace(/[^A-Za-z0-9_]/g, "").toUpperCase() })}
            placeholder="Project key with its token (optional), e.g. GITHUB_TOKEN"
            aria-label="Project key that holds the token"
            className={`${input} font-mono`}
          />
          <p className="text-[11px] leading-relaxed text-faint">
            Never paste a token here. Add it once as a project key, and name the key above. Check addresses in the provider&apos;s docs.
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setDraft(null)} className={btn.ghost}>
              Cancel
            </button>
            <button type="button" onClick={add} disabled={!valid} className={btn.primary}>
              Add server
            </button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setDraft({ ...empty })} className={btn.secondary}>
          <Plus size={13} weight="bold" /> Add MCP server
        </button>
      )}
    </div>
  );
}
