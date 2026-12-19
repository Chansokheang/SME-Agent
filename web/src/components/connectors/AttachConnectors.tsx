"use client";

import { ArrowRight, Warning } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Toggle } from "@/components/ui/motion";
import { btn } from "@/components/ui/kit";
import { api, type Connector } from "@/lib/api";
import { useT } from "@/lib/i18n";
import type { McpServer } from "@/components/team/agents";
import { catalogFor } from "./catalog";
import { ConnectorTile, missingKeys, stillNeeds } from "./ConnectorsPanel";

/** Sent when a connector's keys change outside its own page (the chat, the map): lists read it again. */
export const CONNECTORS_CHANGED = "stackee:connectors";

/** Every connector set up on the Connections page (null while loading). */
export function useConnectors(): Connector[] | null {
  const [list, setList] = useState<Connector[] | null>(null);
  useEffect(() => {
    let live = true;
    const load = () =>
      api
        .getServices()
        .then((r) => live && setList(r.connectors))
        .catch(() => live && setList((was) => was ?? []));
    load();
    window.addEventListener(CONNECTORS_CHANGED, load);
    return () => {
      live = false;
      window.removeEventListener(CONNECTORS_CHANGED, load);
    };
  }, []);
  return list;
}

/**
 * The connectors attached to each bot, in the shape the canvas shows on a bot's card. A key the
 * connector doesn't hold itself is looked for in the project's keys, as a run does.
 */
export function attachedServers(connectors: Connector[] | null, attached: Record<string, string[]> | undefined): Record<string, McpServer[]> {
  if (!connectors) return {};
  return Object.fromEntries(
    Object.entries(attached ?? {}).map(([bot, ids]) => [
      bot,
      ids
        .map((id) => connectors.find((c) => c.id === id))
        .filter((c): c is Connector => Boolean(c))
        .map((c) => ({ id: c.id, name: c.name, transport: c.transport, url: c.url, command: c.command, keys: missingKeys(c), enabled: true })),
    ]),
  );
}

/**
 * A bot's connectors: switch on the ones it may use. They're set up, with their tokens, on the
 * Connections page; nothing is added or configured here.
 */
export default function AttachConnectors({
  connectors,
  value,
  onChange,
  setKeys,
}: {
  connectors: Connector[] | null;
  /** The ids attached to this bot. */
  value: string[];
  onChange: (ids: string[]) => void;
  /** The project's keys that have a value (for a key a connector doesn't hold itself). */
  setKeys: Set<string> | null;
}) {
  const t = useT();
  if (!connectors) return <div className="h-16 animate-pulse rounded-lg bg-surface-2" aria-hidden />;
  if (!connectors.length)
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-line-strong px-3 py-3">
        <p className="text-[11.5px] text-muted-foreground">{t("No connectors yet. Connect GitHub, Notion, Supabase and more once, then switch them on here.")}</p>
        <Link href="/settings/connectors" className={btn.secondary}>
          {t("Add connectors")} <ArrowRight size={13} />
        </Link>
      </div>
    );
  return (
    <div className="space-y-2">
      <ul className="divide-y divide-line rounded-lg border border-line">
        {connectors.map((c) => {
          const on = value.includes(c.id);
          const lacking = stillNeeds(c, setKeys);
          return (
            <li key={c.id} className="row-hover flex items-center gap-3 px-3 py-2.5">
              <ConnectorTile brand={c.brand ?? catalogFor(c)?.brand} transport={c.transport} size={32} />
              <span className="min-w-0 flex-1">
                <span className={`block truncate text-sm font-medium transition-colors duration-200 ${on ? "" : "text-muted-foreground"}`}>{c.name}</span>
                {lacking.length > 0 ? (
                  <span className="flex items-center gap-1 text-xs text-[#94570f]">
                    <Warning size={11} weight="bold" /> {t("Needs {keys} on the Connections page", { keys: lacking.join(", ") })}
                  </span>
                ) : (
                  <span className="block truncate font-mono text-[10px] text-faint">{c.url || c.command}</span>
                )}
              </span>
              <Toggle on={on} label={t("Use {name}", { name: c.name })} onClick={() => onChange(on ? value.filter((x) => x !== c.id) : [...value, c.id])} />
            </li>
          );
        })}
      </ul>
      <Link href="/settings/connectors" className="inline-flex items-center gap-1 text-xs font-medium text-accent-foreground hover:underline">
        {t("Manage connectors")} <ArrowRight size={11} />
      </Link>
    </div>
  );
}
