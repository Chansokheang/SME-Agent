"use client";

import { BookmarkSimple, Plus } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { AGENT_COLORS, type AgentView, type CustomAgent } from "./agents";
import { loadLibrary, type SavedAgent } from "./library";
import { AnyColour } from "./LookPicker";
import { CHARACTERS, OrbFace } from "./Orb";
import { useT } from "@/lib/i18n";

/**
 * Adds a bot: pick its character and colour (a large preview shows it as it will look), then
 * name it, say what it does and how it should work.
 */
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
  /** The new bot, and its instructions ("" when none were written). */
  onCreate: (agent: Omit<CustomAgent, "id">, notes: string) => void;
  /** Adds a saved agent from the library, with its settings, after the chosen agent. */
  onPick?: (saved: SavedAgent, after: string) => void;
}) {
  const t = useT();
  const [library, setLibrary] = useState<SavedAgent[]>([]);
  useEffect(() => setLibrary(loadLibrary()), []);
  const [draft, setDraft] = useState<Omit<CustomAgent, "id">>({
    name: "",
    does: "",
    color: AGENT_COLORS[0],
    icon: "sparkle",
    character: "fuzz",
    after: agents[agents.length - 1]?.stage.key ?? "",
  });
  const [notes, setNotes] = useState("");
  const set = (change: Partial<Omit<CustomAgent, "id">>) => setDraft((d) => ({ ...d, ...change }));
  const ready = draft.name.trim().length > 0;
  const picks = mode === "team" && onPick && library.length > 0;

  const label = "mb-2 block text-[11.5px] font-medium text-muted-foreground";
  const field =
    "h-10 w-full rounded-lg border border-line bg-surface px-3 text-[13px] outline-none transition focus:border-transparent focus:ring-2 focus:ring-primary";

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="block max-h-[92dvh] overflow-y-auto p-0 sm:max-w-[600px]">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (ready) onCreate({ ...draft, name: draft.name.trim(), does: draft.does.trim() }, notes.trim());
          }}
        >
          <div className="px-5 pt-5 md:px-6 md:pt-6">
            <DialogTitle className="text-lg font-semibold tracking-tight">{mode === "team" ? t("Add a bot") : t("New bot")}</DialogTitle>
            <DialogDescription className="mt-1">
              {mode === "library"
                ? t("Define it once, then add it to any team.")
                : mode === "project"
                  ? t("It goes on this team's canvas. Save it to Bots later to reuse it.")
                  : t("It joins the team at the place you choose.")}
            </DialogDescription>
          </div>

          {/* The bot as it will look: its character in its colour, with its name and job. */}
          <div
            className="mx-5 mt-5 flex flex-col items-center rounded-2xl px-4 pb-5 pt-6 text-center transition-colors md:mx-6"
            style={{ background: `linear-gradient(180deg, ${draft.color}22, ${draft.color}08)` }}
          >
            <span key={draft.character} className="anim-in">
              <OrbFace color={draft.color} character={draft.character} state="idle" size={112} />
            </span>
            <p className="mt-3 max-w-full truncate text-[15px] font-semibold tracking-tight">{draft.name.trim() || t("Your new bot")}</p>
            <p className="max-w-full truncate text-[12px] text-muted-foreground">{draft.does.trim() || t("Say what it does below")}</p>
          </div>

          <div className="px-5 pb-5 md:px-6 md:pb-6">
            <p className={`${label} mt-5`}>{t("Character")}</p>
            <div className="grid grid-cols-5 gap-2" role="radiogroup" aria-label={t("Character")}>
              {CHARACTERS.map((c) => {
                const on = (draft.character ?? "fuzz") === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => set({ character: c.id })}
                    className="flex flex-col items-center gap-1.5 rounded-xl border px-1 pb-2 pt-3 transition hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    style={
                      on
                        ? { borderColor: draft.color, background: `${draft.color}12`, boxShadow: `0 0 0 1px ${draft.color}` }
                        : { borderColor: "var(--color-line)" }
                    }
                  >
                    <OrbFace color={draft.color} character={c.id} state="idle" size={40} />
                    <span className="text-[11.5px] font-medium" style={on ? { color: draft.color } : undefined}>
                      {t(c.name)}
                    </span>
                  </button>
                );
              })}
            </div>

            <p className={`${label} mt-5`}>{t("Colour")}</p>
            <div className="flex flex-wrap gap-2.5" role="radiogroup" aria-label={t("Colour")}>
              {AGENT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  onClick={() => set({ color: c })}
                  aria-label={t("Colour {c}", { c })}
                  aria-checked={draft.color === c}
                  className="size-7 rounded-full transition-transform hover:scale-110"
                  style={{ background: c, boxShadow: draft.color === c ? `0 0 0 2px var(--color-surface), 0 0 0 4px ${c}` : undefined }}
                />
              ))}
              <AnyColour color={draft.color} size={28} ring={4} onColor={(color) => set({ color })} />
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className={label}>{t("Name")}</span>
                <input value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder={t("e.g. Content writer")} autoFocus className={field} />
              </label>
              <label className="block">
                <span className={label}>{t("What it does")}</span>
                <input value={draft.does} onChange={(e) => set({ does: e.target.value })} placeholder={t("e.g. writes every page's text")} className={field} />
              </label>
              {mode === "team" && (
                <label className="block sm:col-span-2">
                  <span className={label}>{t("Runs after")}</span>
                  <select value={draft.after} onChange={(e) => set({ after: e.target.value })} className={field}>
                    <option value="">{t("Your idea (first)")}</option>
                    {agents.map((a) => (
                      <option key={a.stage.key} value={a.stage.key}>
                        {t(a.look.name)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            <label className="mt-5 block">
              <span className={label}>{t("Instructions")}</span>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={4}
                maxLength={8000}
                placeholder={t("How it should work, e.g. friendly tone, prices in won, always check the menu page first")}
                className="block w-full resize-y rounded-lg border border-line bg-surface px-3 py-2.5 text-[13px] leading-relaxed outline-none transition focus:border-transparent focus:ring-2 focus:ring-primary"
              />
              <span className="mt-1.5 block text-[11.5px] text-faint">{t("Added to every run. You can change them later in its settings.")}</span>
            </label>

            {picks && (
              <>
                <p className={`${label} mt-5 inline-flex items-center gap-1.5`}>
                  <BookmarkSimple size={14} /> {t("Or add one of your bots")}
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {library.map((saved) => (
                    <button
                      key={saved.id}
                      type="button"
                      onClick={() => onPick(saved, draft.after)}
                      className="flex items-center gap-3 rounded-xl border border-line px-3 py-2.5 text-left transition hover:bg-surface-2"
                    >
                      <OrbFace color={saved.color} character={saved.character} state="idle" size={36} />
                      <span className="min-w-0">
                        <span className="block truncate text-[13px] font-medium">{t(saved.name)}</span>
                        <span className="block truncate text-[11.5px] text-muted-foreground">
                          {t(saved.does)}
                          {saved.from ? t(" · from {project}", { project: saved.from }) : ""}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
                <p className="mt-1.5 text-[11.5px] text-faint">{t("Joins after the bot chosen in \u201cRuns after\u201d, with its saved settings.")}</p>
              </>
            )}

            <div className="mt-6 flex items-center justify-end gap-2 border-t border-line pt-4">
              <button
                type="button"
                onClick={onClose}
                className="h-10 rounded-lg px-4 text-[13px] font-medium text-muted-foreground transition hover:bg-surface-2 hover:text-ink"
              >
                {t("Cancel")}
              </button>
              <button
                type="submit"
                disabled={!ready}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg px-4 text-[13px] font-semibold text-white transition disabled:opacity-40"
                style={{ background: draft.color }}
              >
                <Plus size={15} weight="bold" /> {mode === "team" ? t("Add to team") : t("Create bot")}
              </button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
