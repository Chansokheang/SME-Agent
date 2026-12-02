"use client";

import { BookmarkSimple, Check, FileText, Lock, MagnifyingGlass, Plus, SealCheck, Lightning, X, LinkBreak } from "@phosphor-icons/react";
import { useState } from "react";
import McpServers from "./McpServers";
import {
  AGENT_COLORS,
  AGENT_ICONS,
  type AgentView,
  type Approval,
  BUILT_IN,
  type CustomAgent,
  HELPERS,
  LEAD,
  type Model,
  type Prefs,
  type Tool,
  TOOLS,
} from "./agents";

/** An added bot's tools until it has a job of its own in the pipeline. */
const CUSTOM_TOOLS: Tool[] = [
  { id: "files", name: "Project files", does: "read the plan and the website", icon: FileText, required: true, on: true },
  { id: "web", name: "Web search", does: "look things up on its own", icon: MagnifyingGlass, on: false },
];

const MODELS: { id: Model; name: string; note: string }[] = [
  { id: "opus", name: "Opus", note: "Most careful" },
  { id: "sonnet", name: "Sonnet", note: "Faster" },
  { id: "haiku", name: "Haiku", note: "Quickest" },
];

const APPROVAL: { id: Approval; name: string; note: string; icon: typeof SealCheck }[] = [
  { id: "ask", name: "Wait for my approval", note: "The lead lets you know and waits.", icon: SealCheck },
  { id: "auto", name: "Approve automatically", note: "The lead approves it and moves on.", icon: Lightning },
];

/** One bot's settings, shown in its side panel next to its chat. */
export default function BotSettings({
  agent,
  prefs,
  isApi,
  update,
  attach,
  detach,
  who,
  onDisconnect,
  onRemove,
  onSave,
  onEdit,
}: {
  agent: AgentView;
  prefs: Prefs;
  isApi: boolean;
  update: (change: (p: Prefs) => Prefs) => void;
  attach: (helper: string) => void;
  detach: (helper: string) => void;
  /** A connected bot's name and colour (or the lead's). */
  who: (key: string) => { name: string; color: string };
  onDisconnect: (from: string, to: string) => void;
  onRemove: () => void;
  onSave: () => void;
  /** Only for bots the owner added: their name, job and colour. */
  onEdit?: (change: Partial<CustomAgent>) => void;
}) {
  const { look, stage } = agent;
  const key = stage.key;
  const [saved, setSaved] = useState(false);
  const model = prefs.models[key] ?? "opus";
  const turns = prefs.turns[key] ?? look.turns;
  const notes = prefs.notes[key] ?? "";
  const toolPrefs = prefs.tools[key] ?? {};
  const attached = prefs.helpers[key] ?? [];
  const approval = prefs.approval[key] ?? "ask";
  const builtIn = (BUILT_IN[key] ?? []).filter((m) => !m.apiOnly || isApi);
  const fitting = agent.custom ? HELPERS : HELPERS.filter((h) => h.stages.includes(key));
  const tools = TOOLS[key] ?? CUSTOM_TOOLS;
  const edges = prefs.canvas?.edges ?? [];
  const from = edges.filter((e) => e.to === key);
  const to = edges.filter((e) => e.from === key);
  const onTeam = Boolean(prefs.canvas?.nodes[key]);

  const set = <K extends "models" | "turns" | "notes" | "tools" | "approval">(field: K, value: Prefs[K][string]) =>
    update((p) => ({ ...p, [field]: { ...p[field], [key]: value } }));
  const resetAgent = () =>
    update((p) => {
      const drop = <T,>(record: Record<string, T>) => Object.fromEntries(Object.entries(record).filter(([k]) => k !== key));
      return { ...p, models: drop(p.models), turns: drop(p.turns), notes: drop(p.notes), tools: drop(p.tools), helpers: drop(p.helpers), mcp: drop(p.mcp), approval: drop(p.approval) };
    });

  return (
    <div>
      {agent.custom && onEdit && (
        <Section title="Bot" description="Its name, what it does, and how it looks on the team.">
          <div className="space-y-2">
            <input
              value={agent.custom.name}
              onChange={(e) => onEdit({ name: e.target.value })}
              aria-label="Name"
              className="w-full rounded-lg border border-line px-3 py-2 text-sm font-semibold outline-none focus:ring-2"
              style={{ ["--tw-ring-color" as string]: look.color }}
            />
            <input
              value={agent.custom.does}
              onChange={(e) => onEdit({ does: e.target.value })}
              aria-label="What it does"
              placeholder="What it does"
              className="w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:ring-2"
              style={{ ["--tw-ring-color" as string]: look.color }}
            />
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex gap-1.5">
                {AGENT_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => onEdit({ color: c })}
                    aria-label={`Colour ${c}`}
                    className="size-5 rounded-full"
                    style={{ background: c, boxShadow: agent.custom?.color === c ? `0 0 0 2px var(--color-surface), 0 0 0 3.5px ${c}` : undefined }}
                  />
                ))}
              </div>
              <div className="flex flex-wrap gap-1">
                {Object.entries(AGENT_ICONS).map(([id, Mark]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onEdit({ icon: id })}
                    aria-label={`Icon ${id}`}
                    aria-pressed={agent.custom?.icon === id}
                    className="grid size-7 place-items-center rounded-md border transition"
                    style={agent.custom?.icon === id ? { borderColor: look.color, color: look.color, background: look.soft } : { borderColor: "var(--color-line)", color: "var(--color-muted)" }}
                  >
                    <Mark size={14} weight="bold" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        </Section>
      )}

      <Section title="When its work is ready" description="Either way it reports to the Gagesite lead when it finishes.">
        <div className="grid gap-2 sm:grid-cols-2">
          {APPROVAL.map((a) => (
            <button
              key={a.id}
              type="button"
              aria-pressed={approval === a.id}
              onClick={() => set("approval", a.id)}
              className="flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left transition"
              style={approval === a.id ? { borderColor: look.color, background: look.soft, boxShadow: `0 0 0 3px ${look.color}1f` } : { borderColor: "var(--color-line)" }}
            >
              <a.icon size={16} weight={approval === a.id ? "fill" : "regular"} className="mt-0.5 shrink-0" style={{ color: approval === a.id ? look.color : "var(--color-muted)" }} />
              <span>
                <span className="block text-sm font-semibold">{a.name}</span>
                <span className="block text-xs text-muted">{a.note}</span>
              </span>
            </button>
          ))}
        </div>
      </Section>

      <Section title="Connections" description="Who hands it work, and who it hands work to. Draw or remove lines on the canvas, or remove them here." hint={agent.connected ? `step ${agent.wave}` : onTeam ? "not connected" : "not on the team"}>
        {!onTeam ? (
          <p className="text-xs text-muted">Add it to the team from Add bot, then connect it on the canvas.</p>
        ) : (
          <div className="space-y-2.5">
            <ConnRow label="Gets work from" keys={from.map((e) => e.from)} who={who} onCut={(k) => onDisconnect(k, key)} empty="Nobody yet: drag from the lead's dot, or another bot's, to this bot." />
            <ConnRow label="Hands work to" keys={to.map((e) => e.to)} who={who} onCut={(k) => onDisconnect(key, k)} empty="Nobody: the lead gets its report and you decide what's next." />
          </div>
        )}
      </Section>

      <Section title="Model" description="The Claude model it runs on.">
        <div className="grid grid-cols-3 gap-2">
          {MODELS.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => set("models", m.id)}
              aria-pressed={model === m.id}
              className="rounded-lg border px-3 py-2 text-left transition"
              style={model === m.id ? { borderColor: look.color, background: look.soft, boxShadow: `0 0 0 3px ${look.color}1f` } : { borderColor: "var(--color-line)" }}
            >
              <span className="block text-sm font-semibold" style={{ color: model === m.id ? look.color : "var(--color-ink)" }}>
                {m.name}
              </span>
              <span className="block text-[11px] text-muted">{m.note}</span>
            </button>
          ))}
        </div>
      </Section>

      <Section title="Turns per run" description="How many steps it may take before it stops and reports back." hint={`${turns} (usual ${look.turns})`}>
        <input
          type="range"
          min={5}
          max={look.turns * 2}
          step={5}
          value={turns}
          onChange={(e) => set("turns", Number(e.target.value))}
          className="w-full"
          style={{ accentColor: look.color }}
          aria-label="Turns per run"
        />
      </Section>

      <Section title="Extra instructions" description="Added to its own instructions on every run.">
        <textarea
          value={notes}
          onChange={(e) => set("notes", e.target.value)}
          rows={3}
          placeholder="e.g. Keep the tone friendly. Prices are in won."
          className="w-full resize-y rounded-lg border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-transparent focus:ring-2"
          style={{ ["--tw-ring-color" as string]: look.color }}
        />
      </Section>

      <Section title="Tools" description="What it may use. Some are needed for its job and stay on.">
        <ul className="divide-y divide-line rounded-lg border border-line">
          {tools.map((tool) => {
            const on = tool.required ? true : (toolPrefs[tool.id] ?? tool.on);
            return (
              <li key={tool.id} className="flex items-center gap-3 px-3 py-2.5">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg" style={{ background: look.soft, color: look.color }}>
                  <tool.icon size={15} weight="bold" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{tool.name}</span>
                  <span className="block text-xs text-muted">{tool.does}</span>
                </span>
                {tool.required ? (
                  <span className="inline-flex items-center gap-1 text-[11px] text-faint">
                    <Lock size={11} /> Needed
                  </span>
                ) : (
                  <Switch on={on} color={look.color} label={tool.name} onClick={() => set("tools", { ...toolPrefs, [tool.id]: !on })} />
                )}
              </li>
            );
          })}
        </ul>
      </Section>

      <Section title="MCP servers" description="Outside services it can reach. Tokens stay in the project's keys, never here." hint={`${(prefs.mcp[key] ?? []).filter((m) => m.enabled).length} on`}>
        <McpServers value={prefs.mcp[key] ?? []} onChange={(servers) => update((p) => ({ ...p, mcp: { ...p.mcp, [key]: servers } }))} />
      </Section>

      <Section title="Helpers" description="Smaller bots that work under it on part of its job." hint={`${attached.length + builtIn.length} on this bot`}>
        <ul className="space-y-1.5">
          {builtIn.map((m) => (
            <li key={m.name} className="flex items-center gap-3 rounded-lg bg-surface-2 px-3 py-2">
              <m.icon size={15} weight="bold" className="text-muted" />
              <span className="flex-1 text-sm">{m.name}</span>
              <span className="inline-flex items-center gap-1 text-[11px] text-faint">
                <Lock size={11} /> Built in
              </span>
            </li>
          ))}
          {fitting.map((h) => {
            const on = attached.includes(h.id);
            return (
              <li
                key={h.id}
                className="flex items-center gap-3 rounded-lg border px-3 py-2 transition-colors"
                style={on ? { borderColor: `${look.color}66`, background: look.soft } : { borderColor: "var(--color-line)" }}
              >
                <h.icon size={15} weight="bold" style={{ color: on ? look.color : "var(--color-muted)" }} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{h.name}</span>
                  <span className="block text-xs text-muted">{h.does}</span>
                </span>
                <button
                  type="button"
                  onClick={() => (on ? detach(h.id) : attach(h.id))}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold transition"
                  style={on ? { color: look.color } : { color: "var(--color-muted)", border: "1px solid var(--color-line)" }}
                >
                  {on ? <Check size={12} weight="bold" /> : <Plus size={12} weight="bold" />} {on ? "Attached" : "Attach"}
                </button>
              </li>
            );
          })}
        </ul>
      </Section>

      <div className="flex flex-wrap items-center justify-between gap-2 py-6">
        {onTeam ? (
          <button type="button" onClick={onRemove} className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-danger hover:bg-danger-soft">
            <LinkBreak size={13} weight="bold" /> Take off the team
          </button>
        ) : (
          <span />
        )}
        <span className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              onSave();
              setSaved(true);
            }}
            className="inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium hover:bg-surface-2"
            style={{ color: saved ? look.color : "var(--color-muted)" }}
          >
            {saved ? <Check size={13} weight="bold" /> : <BookmarkSimple size={13} />} {saved ? "Saved to Bots" : "Save to Bots"}
          </button>
          <button type="button" onClick={resetAgent} className="rounded-md px-2.5 py-1.5 text-xs text-muted hover:bg-surface-2 hover:text-ink">
            Reset settings
          </button>
        </span>
      </div>
    </div>
  );
}

function ConnRow({ label, keys, who, onCut, empty }: { label: string; keys: string[]; who: (key: string) => { name: string; color: string }; onCut: (key: string) => void; empty: string }) {
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-muted">{label}</p>
      {keys.length ? (
        <div className="flex flex-wrap gap-1.5">
          {keys.map((k) => {
            const w = who(k);
            return (
              <span key={k} className="inline-flex h-7 items-center gap-1.5 rounded-md border pl-2 pr-1 text-xs font-medium" style={{ borderColor: `${w.color}55`, color: w.color, background: `${w.color}0f` }}>
                {k === LEAD ? "Gagesite lead" : w.name}
                <button type="button" onClick={() => onCut(k)} aria-label={`Disconnect ${w.name}`} className="grid size-5 place-items-center rounded text-muted hover:bg-surface hover:text-danger">
                  <X size={11} weight="bold" />
                </button>
              </span>
            );
          })}
        </div>
      ) : (
        <p className="text-xs text-faint">{empty}</p>
      )}
    </div>
  );
}

function Switch({ on, color, label, onClick }: { on: boolean; color: string; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onClick}
      className="relative h-6 w-10 shrink-0 rounded-full transition-colors"
      style={{ background: on ? color : "var(--color-line-strong)" }}
    >
      <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-[left] ${on ? "left-[18px]" : "left-0.5"}`} />
    </button>
  );
}

function Section({ title, description, hint, children }: { title: string; description?: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-4 border-b border-line py-7 md:grid-cols-[260px_minmax(0,1fr)] md:gap-10">
      <div>
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        {description && <p className="mt-1 text-[13px] leading-relaxed text-muted">{description}</p>}
        {hint && <p className="mt-2 font-mono text-xs text-faint">{hint}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}
