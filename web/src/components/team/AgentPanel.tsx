"use client";

import { ArrowSquareOut, Check, FileText, LinkBreak, Lock, MagnifyingGlass, Plus, X } from "@phosphor-icons/react";
import { useEffect } from "react";
import { StateChip } from "./AgentCard";
import { AGENT_COLORS, type AgentView, BUILT_IN, type CustomAgent, HELPERS, type Model, type Prefs, type Tool, TOOLS } from "./agents";

/** An added agent's tools until it has a job of its own in the pipeline. */
const CUSTOM_TOOLS: Tool[] = [
  { id: "files", name: "Project files", does: "read the plan and the website", icon: FileText, required: true, on: true },
  { id: "web", name: "Web search", does: "look things up on its own", icon: MagnifyingGlass, on: false },
];

const MODELS: { id: Model; name: string; note: string }[] = [
  { id: "opus", name: "Opus", note: "Most careful" },
  { id: "sonnet", name: "Sonnet", note: "Faster" },
  { id: "haiku", name: "Haiku", note: "Quickest" },
];

/** One agent's settings: model, turns, extra instructions, tools and helpers. */
export default function AgentPanel({
  agent,
  prefs,
  isApi,
  onClose,
  update,
  attach,
  detach,
  onOpenStage,
  agents,
  onDetach,
  onEdit,
}: {
  agents: AgentView[];
  onDetach: () => void;
  /** Only for agents the owner added: their name, job, place and colour. */
  onEdit?: (change: Partial<CustomAgent>) => void;
  agent: AgentView;
  prefs: Prefs;
  isApi: boolean;
  onClose: () => void;
  update: (change: (p: Prefs) => Prefs) => void;
  attach: (helper: string) => void;
  detach: (helper: string) => void;
  onOpenStage?: () => void;
}) {
  const { look, stage } = agent;
  const key = stage.key;
  const IconMark = look.icon;
  const model = prefs.models[key] ?? "opus";
  const turns = prefs.turns[key] ?? look.turns;
  const notes = prefs.notes[key] ?? "";
  const toolPrefs = prefs.tools[key] ?? {};
  const attached = prefs.helpers[key] ?? [];
  const builtIn = (BUILT_IN[key] ?? []).filter((m) => !m.apiOnly || isApi);
  const fitting = agent.custom ? HELPERS : HELPERS.filter((h) => h.stages.includes(key));
  const tools = TOOLS[key] ?? CUSTOM_TOOLS;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const set = <K extends "models" | "turns" | "notes" | "tools">(field: K, value: Prefs[K][string]) =>
    update((p) => ({ ...p, [field]: { ...p[field], [key]: value } }));
  const resetAgent = () =>
    update((p) => {
      const drop = <T,>(record: Record<string, T>) => Object.fromEntries(Object.entries(record).filter(([k]) => k !== key));
      return { ...p, models: drop(p.models), turns: drop(p.turns), notes: drop(p.notes), tools: drop(p.tools), helpers: drop(p.helpers) };
    });

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={`${look.name} settings`}>
      <button type="button" className="absolute inset-0 bg-ink/25 backdrop-blur-[2px]" style={{ animation: "overlay-in 160ms ease-out" }} onClick={onClose} aria-label="Close" />
      <aside
        className="relative flex h-full w-full max-w-[440px] flex-col overflow-hidden bg-surface shadow-[-30px_0_60px_-30px_rgba(14,27,44,0.45)]"
        style={{ animation: "drawer-in 220ms cubic-bezier(.2,.8,.2,1)" }}
      >
        <header className="px-5 pb-4 pt-5 text-white" style={{ background: `linear-gradient(135deg, ${look.color}, ${look.color}c0)` }}>
          <div className="flex items-start gap-3">
            <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-white/20">
              <IconMark size={24} weight="fill" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-white/80">
                {look.short} · stage {stage.order}
              </p>
              <h2 className="font-display text-xl font-bold tracking-tight">{look.name}</h2>
              <p className="text-sm text-white/85">{look.does}</p>
            </div>
            <button type="button" onClick={onClose} className="grid size-8 place-items-center rounded-lg hover:bg-white/20" aria-label="Close">
              <X size={16} weight="bold" />
            </button>
          </div>
        </header>

        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
          <div className="flex items-center justify-between">
            <StateChip state={agent.state} color={look.color} />
            {onOpenStage ? (
              <button type="button" onClick={onOpenStage} className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">
                Open {stage.title} <ArrowSquareOut size={13} />
              </button>
            ) : (
              <span className="text-xs text-faint">No stage page yet</span>
            )}
          </div>

          {agent.custom && onEdit && (
            <Section title="Agent">
              <div className="space-y-2">
                <input
                  value={agent.custom.name}
                  onChange={(e) => onEdit({ name: e.target.value })}
                  aria-label="Name"
                  className="w-full rounded-xl border border-line px-3 py-2 text-sm font-semibold outline-none focus:ring-2"
                  style={{ ["--tw-ring-color" as string]: look.color }}
                />
                <input
                  value={agent.custom.does}
                  onChange={(e) => onEdit({ does: e.target.value })}
                  aria-label="What it does"
                  placeholder="What it does"
                  className="w-full rounded-xl border border-line px-3 py-2 text-sm outline-none focus:ring-2"
                  style={{ ["--tw-ring-color" as string]: look.color }}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={agent.custom.after}
                    onChange={(e) => onEdit({ after: e.target.value })}
                    aria-label="Runs after"
                    className="min-w-0 flex-1 rounded-xl border border-line px-3 py-2 text-sm outline-none"
                  >
                    <option value="">Runs first</option>
                    {agents
                      .filter((a) => a.stage.key !== key)
                      .map((a) => (
                        <option key={a.stage.key} value={a.stage.key}>
                          Runs after {a.look.name}
                        </option>
                      ))}
                  </select>
                  <div className="flex gap-1">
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
                </div>
              </div>
            </Section>
          )}

          <Section title="Model">
            <div className="grid grid-cols-3 gap-2">
              {MODELS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => set("models", m.id)}
                  aria-pressed={model === m.id}
                  className="rounded-xl border px-3 py-2 text-left transition"
                  style={
                    model === m.id
                      ? { borderColor: look.color, background: look.soft, boxShadow: `0 0 0 3px ${look.color}1f` }
                      : { borderColor: "var(--color-line)" }
                  }
                >
                  <span className="block text-sm font-semibold" style={{ color: model === m.id ? look.color : "var(--color-ink)" }}>
                    {m.name}
                  </span>
                  <span className="block text-[11px] text-muted">{m.note}</span>
                </button>
              ))}
            </div>
          </Section>

          <Section title="Turns per run" hint={`${turns} (usual ${look.turns})`}>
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
            <p className="mt-1 text-xs text-faint">How many steps the agent may take before it stops and reports back.</p>
          </Section>

          <Section title="Extra instructions">
            <textarea
              value={notes}
              onChange={(e) => set("notes", e.target.value)}
              rows={3}
              placeholder="e.g. Keep the tone friendly. Prices are in won."
              className="w-full resize-y rounded-xl border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-transparent focus:ring-2"
              style={{ ["--tw-ring-color" as string]: look.color }}
            />
          </Section>

          <Section title="Tools">
            <ul className="divide-y divide-line rounded-xl border border-line">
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
                      <button
                        type="button"
                        role="switch"
                        aria-checked={on}
                        aria-label={tool.name}
                        onClick={() => set("tools", { ...toolPrefs, [tool.id]: !on })}
                        className="relative h-6 w-10 shrink-0 rounded-full transition-colors"
                        style={{ background: on ? look.color : "var(--color-line-strong)" }}
                      >
                        <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-[left] ${on ? "left-[18px]" : "left-0.5"}`} />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </Section>

          <Section title="Helpers" hint={`${attached.length + builtIn.length} on this agent`}>
            <ul className="space-y-1.5">
              {builtIn.map((m) => (
                <li key={m.name} className="flex items-center gap-3 rounded-xl bg-surface-2 px-3 py-2">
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
                    className="flex items-center gap-3 rounded-xl border px-3 py-2 transition-colors"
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
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold transition"
                      style={on ? { color: look.color } : { color: "var(--color-muted)", border: "1px solid var(--color-line)" }}
                    >
                      {on ? (
                        <>
                          <Check size={12} weight="bold" /> Attached
                        </>
                      ) : (
                        <>
                          <Plus size={12} weight="bold" /> Attach
                        </>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </Section>
        </div>

        <footer className="flex items-center justify-between gap-3 border-t border-line px-5 py-3">
          <button
            type="button"
            onClick={onDetach}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-danger hover:bg-danger-soft"
          >
            <LinkBreak size={13} weight="bold" /> Detach from team
          </button>
          <button type="button" onClick={resetAgent} className="rounded-lg px-2.5 py-1.5 text-xs text-muted hover:bg-surface-2 hover:text-ink">
            Reset settings
          </button>
        </footer>
      </aside>
    </div>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex items-baseline justify-between">
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{title}</h3>
        {hint && <span className="font-mono text-xs text-faint">{hint}</span>}
      </div>
      {children}
    </section>
  );
}
