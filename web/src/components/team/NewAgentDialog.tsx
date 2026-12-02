"use client";

import { Plus, X } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { AGENT_COLORS, AGENT_ICONS, AGENT_TEMPLATES, type AgentView, type CustomAgent } from "./agents";

/** Adds an agent to the team: start from a template or describe your own. */
export default function NewAgentDialog({
  agents,
  onClose,
  onCreate,
}: {
  agents: AgentView[];
  onClose: () => void;
  onCreate: (agent: Omit<CustomAgent, "id">) => void;
}) {
  const [draft, setDraft] = useState<Omit<CustomAgent, "id">>({
    name: "",
    does: "",
    color: AGENT_COLORS[0],
    icon: "sparkle",
    after: agents[agents.length - 1]?.stage.key ?? "",
  });
  const set = (change: Partial<Omit<CustomAgent, "id">>) => setDraft((d) => ({ ...d, ...change }));
  const Mark = AGENT_ICONS[draft.icon];
  const ready = draft.name.trim().length > 0;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true" aria-label="Add an agent">
      <button type="button" className="absolute inset-0 bg-ink/30 backdrop-blur-[2px]" style={{ animation: "overlay-in 160ms ease-out" }} onClick={onClose} aria-label="Close" />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) onCreate({ ...draft, name: draft.name.trim(), does: draft.does.trim() });
        }}
        className="relative max-h-[92dvh] w-full max-w-[560px] overflow-y-auto rounded-3xl bg-surface p-5 shadow-[0_40px_80px_-40px_rgba(14,27,44,0.55)] md:p-6"
        style={{ animation: "rise-in 220ms cubic-bezier(.2,.8,.2,1)" }}
      >
        <div className="flex items-start gap-3">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl text-white transition-colors" style={{ background: draft.color }}>
            <Mark size={22} weight="fill" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-xl font-bold tracking-tight">Add an agent</h2>
            <p className="text-sm text-muted">It joins the team at the place you choose.</p>
          </div>
          <button type="button" onClick={onClose} className="grid size-8 place-items-center rounded-lg text-muted hover:bg-surface-2" aria-label="Close">
            <X size={16} weight="bold" />
          </button>
        </div>

        <p className="mb-2 mt-5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Start from</p>
        <div className="flex flex-wrap gap-2">
          {AGENT_TEMPLATES.map((t) => {
            const Icon = AGENT_ICONS[t.icon];
            const picked = draft.name === t.name;
            return (
              <button
                key={t.name}
                type="button"
                onClick={() => set(t)}
                className="inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition"
                style={picked ? { borderColor: t.color, background: `${t.color}14`, color: t.color } : { borderColor: "var(--color-line)" }}
              >
                <Icon size={13} weight="bold" style={{ color: t.color }} /> {t.name}
              </button>
            );
          })}
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Name</span>
            <input
              value={draft.name}
              onChange={(e) => set({ name: e.target.value })}
              placeholder="e.g. Content writer"
              autoFocus
              className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-transparent focus:ring-2 focus:ring-accent"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Runs after</span>
            <select
              value={draft.after}
              onChange={(e) => set({ after: e.target.value })}
              className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
            >
              <option value="">Your idea (first)</option>
              {agents.map((a) => (
                <option key={a.stage.key} value={a.stage.key}>
                  {a.look.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="mt-3 block">
          <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">What it does</span>
          <input
            value={draft.does}
            onChange={(e) => set({ does: e.target.value })}
            placeholder="e.g. writes every page's text"
            className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-transparent focus:ring-2 focus:ring-accent"
          />
        </label>

        <div className="mt-4 grid gap-4 sm:grid-cols-[auto_1fr]">
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Colour</p>
            <div className="grid grid-cols-4 gap-1.5">
              {AGENT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => set({ color: c })}
                  aria-label={`Colour ${c}`}
                  aria-pressed={draft.color === c}
                  className="size-7 rounded-full transition-transform hover:scale-110"
                  style={{ background: c, boxShadow: draft.color === c ? `0 0 0 2px var(--color-surface), 0 0 0 4px ${c}` : undefined }}
                />
              ))}
            </div>
          </div>
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Icon</p>
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(AGENT_ICONS).map(([id, Icon]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => set({ icon: id })}
                  aria-label={id}
                  aria-pressed={draft.icon === id}
                  className="grid size-8 place-items-center rounded-lg border transition"
                  style={draft.icon === id ? { borderColor: draft.color, background: `${draft.color}14`, color: draft.color } : { borderColor: "var(--color-line)", color: "var(--color-muted)" }}
                >
                  <Icon size={15} weight="bold" />
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-between gap-3">
          <p className="text-xs text-faint">A preview: the new agent shows on the team but doesn&apos;t run yet.</p>
          <button
            type="submit"
            disabled={!ready}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold text-white transition disabled:opacity-40"
            style={{ background: draft.color }}
          >
            <Plus size={14} weight="bold" /> Add to team
          </button>
        </div>
      </form>
    </div>
  );
}
