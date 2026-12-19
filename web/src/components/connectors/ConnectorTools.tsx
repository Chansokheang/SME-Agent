"use client";

import { ArrowClockwise, CaretRight, CircleNotch, MagnifyingGlass, Play, Warning } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";
import { api, type Connector, type ConnectorCheck, type ConnectorTool } from "@/lib/api";
import { useT, useTText } from "@/lib/i18n";
import { CONNECTORS_CHANGED } from "./AttachConnectors";

/** How long ago, in a few words. */
function ago(seconds: number, t: (text: string, vars?: Record<string, string | number>) => string): string {
  const s = Math.max(0, Math.round(Date.now() / 1000 - seconds));
  if (s < 45) return t("just now");
  if (s < 3600) return t("{n} min ago", { n: Math.round(s / 60) });
  return t("{n} h ago", { n: Math.round(s / 3600) });
}

/**
 * A connector's connection and its tools: Stackee connects to the service the way a bot's run would
 * (its tokens, its sign-in) and lists what a bot can call there. A remote service is checked when its
 * page opens; a local one (a command on this computer) only when the owner asks, since it has to start.
 */
export default function ConnectorTools({ c }: { c: Connector }) {
  const t = useT();
  const tText = useTText();
  const local = c.transport === "stdio";
  const [check, setCheck] = useState<ConnectorCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  const run = useCallback(
    async (fresh: boolean) => {
      setBusy(true);
      setProblem(null);
      try {
        setCheck(await api.serviceTools(c.id, fresh));
        // The lists show what the check found ("Not working: ..."), so they read it again.
        window.dispatchEvent(new Event(CONNECTORS_CHANGED));
      } catch (e) {
        setProblem(e instanceof Error ? e.message : "Couldn't check it");
      } finally {
        setBusy(false);
      }
    },
    [c.id],
  );

  // A remote service: checked on opening, and again after its address, tokens or sign-in change.
  useEffect(() => {
    if (!local) run(false);
  }, [local, run]);
  const [seen, setSeen] = useState(c.updated_at + String(c.signed_in));
  useEffect(() => {
    const now = c.updated_at + String(c.signed_in);
    if (now === seen) return;
    setSeen(now);
    if (!local || check) run(true);
  }, [c.updated_at, c.signed_in, seen, local, check, run]);

  const q = query.trim().toLowerCase();
  const tools = (check?.tools ?? []).filter((tool) => !q || `${tool.name} ${tool.title} ${tool.description}`.toLowerCase().includes(q));

  return (
    // Its width comes from the dialog, never from a long tool description (which only truncates).
    <section className="mt-5 [contain:inline-size]">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[11.5px] font-semibold">{t("Connection and tools")}</h3>
        {check && (
          <button
            type="button"
            onClick={() => run(true)}
            disabled={busy}
            className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-ink disabled:opacity-50"
          >
            <ArrowClockwise size={12} weight="bold" className={busy ? "animate-spin" : ""} /> {t("Check again")}
          </button>
        )}
      </div>

      <div className="mt-2 rounded-lg border border-line px-3 py-2.5">
        {!check && !busy ? (
          <div className="flex items-center gap-2">
            <span className="min-w-0 flex-1 text-[11.5px] text-muted-foreground">
              {local ? t("Start it on this computer to see that it works and what it offers.") : t("Not checked yet.")}
            </span>
            <button
              type="button"
              onClick={() => run(true)}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-ink px-3.5 text-[11.5px] font-medium text-white transition hover:bg-ink/85"
            >
              <Play size={11} weight="fill" /> {local ? t("Start and check") : t("Check")}
            </button>
          </div>
        ) : busy && !check ? (
          <p className="inline-flex items-center gap-2 text-[11.5px] text-muted-foreground">
            <CircleNotch size={13} className="animate-spin" /> {local ? t("Starting it and asking what it offers...") : t("Connecting to {name}...", { name: c.name })}
          </p>
        ) : check?.ok ? (
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px]">
            <span className="inline-flex items-center gap-1.5 font-medium text-[#16714a]">
              <span className="size-1.5 rounded-full bg-[#1c9b62]" /> {t("Connected")}
            </span>
            {check.server?.name && (
              <span className="text-muted-foreground">
                · {check.server.name}
                {check.server.version ? ` ${check.server.version}` : ""}
              </span>
            )}
            <span className="text-muted-foreground">
              · {check.tools.length === 1 ? t("1 tool") : t("{n} tools", { n: check.tools.length })} · {t("checked {when}", { when: ago(check.checked_at, t) })}
            </span>
          </p>
        ) : check ? (
          <p className="flex items-start gap-1.5 text-[11.5px] text-[#94570f]">
            <Warning size={13} weight="bold" className="mt-px shrink-0" /> {check.error ? tText(check.error) : t("It didn't answer.")}
          </p>
        ) : null}
        {problem && <p className="mt-1 text-[11.5px] text-danger">{tText(problem)}</p>}
        {check?.ok && check.server?.instructions && (
          <p className="mt-2 line-clamp-3 text-[10.5px] leading-relaxed text-muted-foreground" title={check.server.instructions}>
            {check.server.instructions}
          </p>
        )}
      </div>

      {check?.ok && check.tools.length > 0 && (
        <div className="mt-2.5">
          {check.tools.length > 6 && (
            <label className="mb-2 flex h-8 items-center gap-2 rounded-md border border-line bg-surface px-2.5 text-muted-foreground focus-within:border-primary">
              <MagnifyingGlass size={13} className="shrink-0" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("Search {n} tools", { n: check.tools.length })}
                aria-label={t("Search tools")}
                className="min-w-0 flex-1 bg-transparent text-[11.5px] text-ink outline-none placeholder:text-faint"
              />
            </label>
          )}
          <ul className="max-h-[300px] divide-y divide-line overflow-y-auto rounded-lg border border-line">
            {tools.map((tool) => (
              <ToolRow key={tool.name} t={tool} open={open === tool.name} onToggle={() => setOpen(open === tool.name ? null : tool.name)} />
            ))}
            {!tools.length && <li className="px-3 py-2.5 text-[11.5px] text-muted-foreground">{t("No tools match “{query}”.", { query })}</li>}
          </ul>
          <p className="mt-1.5 text-[10px] leading-relaxed text-faint">
            {t("A bot it's attached to can call these while it runs. Stackee asks the service each time, so the list stays current.")}
          </p>
        </div>
      )}
      {check?.ok && check.tools.length === 0 && <p className="mt-2 text-[11.5px] text-muted-foreground">{t("It answered, but offers no tools.")}</p>}
    </section>
  );
}

function ToolRow({ t: tool, open, onToggle }: { t: ConnectorTool; open: boolean; onToggle: () => void }) {
  const t = useT();
  return (
    <li>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-start gap-2 px-3 py-2 text-left transition hover:bg-surface-2">
        <CaretRight size={11} weight="bold" className={`mt-[3px] shrink-0 text-faint transition-transform ${open ? "rotate-90" : ""}`} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate font-mono text-[11px] font-medium text-ink">{tool.name}</span>
            {tool.read_only && <span className="shrink-0 rounded bg-surface-2 px-1 text-[9.5px] font-medium text-muted-foreground">{t("Reads only")}</span>}
            {tool.destructive && <span className="shrink-0 rounded bg-danger-soft px-1 text-[9.5px] font-medium text-danger">{t("Can delete")}</span>}
          </span>
          {tool.description && <span className={`block text-[11px] leading-snug text-muted-foreground ${open ? "" : "truncate"}`}>{tool.description}</span>}
        </span>
      </button>
      {open && (
        <div className="px-3 pb-2.5 pl-8">
          {tool.params.length ? (
            <ul className="space-y-1">
              {tool.params.map((p) => (
                <li key={p.name} className="text-[10.5px] leading-snug">
                  <span className="font-mono font-medium text-ink">{p.name}</span>
                  {p.type && <span className="text-faint"> {p.type}</span>}
                  {p.required && <span className="text-[#94570f]"> {t("required")}</span>}
                  {p.description && <span className="text-muted-foreground"> · {p.description}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[10.5px] text-muted-foreground">{t("Takes nothing.")}</p>
          )}
        </div>
      )}
    </li>
  );
}
