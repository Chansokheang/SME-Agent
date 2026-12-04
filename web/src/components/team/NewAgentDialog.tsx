"use client";

import { BookmarkSimple, Plus } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { AGENT_COLORS, AGENT_ICONS, AGENT_TEMPLATES, type AgentView, type CustomAgent } from "./agents";
import { loadLibrary, type SavedAgent } from "./library";

/** Adds an agent to the team: start from a template or describe your own. */
export default function NewAgentDialog({
  agents,
  onClose,
  onCreate,
  onPick,
  mode = "team",
}: {
  /** "library": a new agent for the library (no place on a team, no picks from the library). */
  /** "project": a new bot placed straight on this project's canvas. */
  mode?: "team" | "library" | "project";
  agents: AgentView[];
  onClose: () => void;
  onCreate: (agent: Omit<CustomAgent, "id">) => void;
  /** Adds a saved agent from the library, with its settings, after the chosen agent. */
  onPick?: (saved: SavedAgent, after: string) => void;
}) {
  const [library, setLibrary] = useState<SavedAgent[]>([]);
  useEffect(() => setLibrary(loadLibrary()), []);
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

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="block max-h-[92dvh] overflow-y-auto p-5 sm:max-w-[560px] md:p-6">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) onCreate({ ...draft, name: draft.name.trim(), does: draft.does.trim() });
        }}
      >
        <div className="flex items-start gap-3">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl text-white transition-colors" style={{ background: draft.color }}>
            <Mark size={22} weight="fill" />
          </span>
          <div className="min-w-0 flex-1">
            <DialogTitle className="text-lg font-semibold tracking-tight">{mode === "team" ? "Add a bot" : "New bot"}</DialogTitle>
            <DialogDescription>
              {mode === "library"
                ? "Define it once, then add it to any project's team."
                : mode === "project"
                  ? "It goes on this project's canvas. Save it to Bots later to reuse it."
                  : "It joins the team at the place you choose."}
            </DialogDescription>
          </div>
        </div>

        {mode === "team" && onPick && library.length > 0 && (
          <>
            <p className="mb-2 mt-5 inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              <BookmarkSimple size={12} weight="bold" /> From your bots
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {library.map((saved) => {
                const Icon = AGENT_ICONS[saved.icon] ?? AGENT_ICONS.sparkle;
                return (
                  <button
                    key={saved.id}
                    type="button"
                    onClick={() => onPick(saved, draft.after)}
                    className="flex items-center gap-3 rounded-2xl border border-line px-3 py-2.5 text-left transition hover:-translate-y-0.5 hover:shadow-[0_12px_24px_-18px_rgba(14,27,44,0.5)]"
                    style={{ ["--c" as string]: saved.color }}
                  >
                    <span
                      className="grid size-10 shrink-0 place-items-center rounded-full bg-surface"
                      style={{ boxShadow: `0 0 0 3px ${saved.color}, 0 6px 16px -6px ${saved.color}`, color: saved.color }}
                    >
                      <Icon size={17} weight="duotone" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold">{saved.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {saved.does}
                        {saved.from ? ` · from ${saved.from}` : ""}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="mt-1.5 text-xs text-faint">Joins after the bot chosen in &ldquo;Runs after&rdquo; below, with its saved settings.</p>
          </>
        )}

        <p className="mb-2 mt-5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          {mode === "team" && onPick && library.length > 0 ? "Or start from" : "Start from"}
        </p>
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
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Name</span>
            <input
              value={draft.name}
              onChange={(e) => set({ name: e.target.value })}
              placeholder="e.g. Content writer"
              autoFocus
              className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-transparent focus:ring-2 focus:ring-primary"
            />
          </label>
          <label className={mode === "team" ? "block" : "hidden"}>
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Runs after</span>
            <select
              value={draft.after}
              onChange={(e) => set({ after: e.target.value })}
              className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary"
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
          <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">What it does</span>
          <input
            value={draft.does}
            onChange={(e) => set({ does: e.target.value })}
            placeholder="e.g. writes every page's text"
            className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-transparent focus:ring-2 focus:ring-primary"
          />
        </label>

        <div className="mt-4 grid gap-4 sm:grid-cols-[auto_1fr]">
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Colour</p>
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
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Icon</p>
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(AGENT_ICONS).map(([id, Icon]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => set({ icon: id })}
                  aria-label={id}
                  aria-pressed={draft.icon === id}
                  className="grid size-8 place-items-center rounded-lg border transition"
                  style={draft.icon === id ? { borderColor: draft.color, background: `${draft.color}14`, color: draft.color } : { borderColor: "var(--color-line)", color: "var(--color-muted-foreground)" }}
                >
                  <Icon size={15} weight="bold" />
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-between gap-3">
          <p className="text-xs text-faint">A preview: the new bot shows on the team but doesn&apos;t run yet.</p>
          <button
            type="submit"
            disabled={!ready}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold text-white transition disabled:opacity-40"
            style={{ background: draft.color }}
          >
            <Plus size={14} weight="bold" /> {mode === "library" ? "Create bot" : "Add to team"}
          </button>
        </div>
      </form>
      </DialogContent>
    </Dialog>
  );
}
