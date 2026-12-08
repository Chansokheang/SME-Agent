"use client";

import { ArrowDown, ArrowRight, ArrowUp, CircleNotch, Plus, X } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { CUSTOM_TOOLS } from "@/components/team/agents";
import { LIBRARY_EVENT, loadLibrary, type SavedAgent } from "@/components/team/library";
import { OrbFace } from "@/components/team/Orb";
import { api, type Template } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { type Bot, useDevBots } from "./BotsHub";
import { Popup } from "./Harnesses";

/** A bot the dialog can put in a workflow, with where its settings come from. */
type Pick = Bot & { key: string };

const defaults = (): Record<string, boolean> => Object.fromEntries(CUSTOM_TOOLS.map((t) => [t.id, t.required || t.on]));

/** Your saved bots, as the dialog lists them. */
function useOtherBots(): { yours: Pick[] } {
  const [library, setLibrary] = useState<SavedAgent[]>([]);
  useEffect(() => {
    const load = () => setLibrary(loadLibrary());
    load();
    window.addEventListener(LIBRARY_EVENT, load);
    return () => window.removeEventListener(LIBRARY_EVENT, load);
  }, []);
  return {
    yours: library.map((b) => ({
      key: b.id,
      id: b.id,
      kind: "Your bot",
      name: b.name,
      does: b.does,
      color: b.color,
      character: b.character,
      icon: b.icon,
      tools: CUSTOM_TOOLS,
      meta: "",
      saved: b,
    })),
  };
}

/**
 * Create workflow: a name, then the bots one after another, picked from the developer teams' bots,
 * and your bots. Each keeps its instructions, tools and skills.
 */
export default function CreateWorkflowDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (t: Template) => void }) {
  const t = useT();
  const dev = useDevBots();
  const { yours } = useOtherBots();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [steps, setSteps] = useState<Pick[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const add = (b: Pick) => setSteps((s) => [...s, { ...b, key: `${b.id}-${Date.now().toString(36)}${s.length}` }]);
  const move = (i: number, by: -1 | 1) =>
    setSteps((s) => {
      const next = [...s];
      const j = i + by;
      if (j < 0 || j >= next.length) return s;
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const remove = (i: number) => setSteps((s) => s.filter((_, k) => k !== i));

  const create = async () => {
    if (!name.trim() || !steps.length || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      // A developer bot's instructions, tools and skills live in its team: read each team once.
      const views = new Map<string, Record<string, unknown>>();
      for (const s of steps) {
        if (s.from && !views.has(s.from.template)) views.set(s.from.template, (await api.getTemplateView(s.from.template)).view);
      }
      const bots = steps.map((s) => {
        const base = { name: s.name, does: s.does, color: s.color, icon: s.icon || "sparkle", character: s.character };
        if (s.from) {
          const v = views.get(s.from.template) as {
            notes?: Record<string, string>;
            tools?: Record<string, Record<string, boolean>>;
            skills?: Record<string, { name: string; description?: string; body: string }[]>;
          };
          const id = s.from.id;
          return {
            ...base,
            id,
            notes: v.notes?.[id] ?? "",
            tools: v.tools?.[id] ?? defaults(),
            skills: (v.skills?.[id] ?? []).map((k) => ({ name: k.name, description: k.description ?? "", body: k.body })),
          };
        }
        if (s.saved)
          return {
            ...base,
            notes: s.saved.notes ?? "",
            tools: { ...defaults(), ...(s.saved.tools ?? {}) },
            skills: (s.saved.skills ?? []).map((k) => ({ name: k.name, description: k.description, body: k.body })),
          };
        return { ...base, notes: "", tools: defaults(), skills: [] };
      });
      onCreated(await api.createWorkflow({ name: name.trim(), description: description.trim(), bots }));
    } catch (e) {
      setProblem(e instanceof Error ? e.message : t("Couldn't create the workflow"));
      setBusy(false);
    }
  };

  const group = (title: string, bots: Pick[] | null, empty: string) => (
    <section>
      <p className="mb-2 text-[11.5px] font-medium text-ink">{title}</p>
      {bots === null ? (
        <div className="grid grid-cols-2 gap-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-[58px] animate-pulse rounded-xl bg-surface-2" />
          ))}
        </div>
      ) : bots.length ? (
        <div className="grid grid-cols-2 gap-2">
          {bots.map((b) => (
            <button
              key={b.key}
              type="button"
              onClick={() => add(b)}
              title={t("Add {name}", { name: b.name })}
              className="group flex items-center gap-2.5 rounded-xl border border-line bg-surface px-2.5 py-2 text-left transition hover:border-line-strong"
            >
              <OrbFace color={b.color} character={b.character} state="idle" size={34} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12px] font-medium text-ink">{b.name}</span>
                <span className="block truncate text-[10.5px] text-muted-foreground">{b.does}</span>
              </span>
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-surface-2 text-muted-foreground transition group-hover:bg-ink group-hover:text-white">
                <Plus size={12} weight="bold" />
              </span>
            </button>
          ))}
        </div>
      ) : (
        <p className="text-[11px] text-faint">{empty}</p>
      )}
    </section>
  );

  return (
    <Popup
      title={t("Create workflow")}
      subtitle={t("Pick the bots in the order they work. Each keeps its instructions, tools and skills.")}
      onClose={onClose}
      footer={
        <>
          {problem && <p className="mr-auto text-[11.5px] text-danger">{problem}</p>}
          <button type="button" onClick={onClose} className="h-10 rounded-full px-4 text-[12.5px] font-medium text-muted-foreground transition hover:bg-surface-2 hover:text-ink">
            {t("Cancel")}
          </button>
          <button
            type="button"
            onClick={create}
            disabled={!name.trim() || !steps.length || busy}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-ink px-5 text-[12.5px] font-medium text-white transition hover:bg-ink/85 disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-faint"
          >
            {busy && <CircleNotch size={16} className="animate-spin" />}
            {t("Create workflow")}
            {!busy && <ArrowRight size={15} weight="bold" />}
          </button>
        </>
      }
    >
      <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        {/* The workflow: its name and its bots, in order. */}
        <div className="space-y-4">
          <label className="block">
            <span className="text-[12px] font-medium text-ink">{t("Name")}</span>
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={120}
              placeholder={t("e.g. Review, fix and ship")}
              className="mt-1.5 h-11 w-full rounded-xl border border-line bg-surface px-3.5 text-[13px] outline-none transition placeholder:text-faint focus:border-line-strong"
            />
          </label>
          <label className="block">
            <span className="text-[12px] font-medium text-ink">
              {t("What it's for")} <span className="font-normal text-muted-foreground">{t("(optional)")}</span>
            </span>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={500}
              rows={2}
              placeholder={t("e.g. Reviews a repository, fixes what it finds, then checks the fixes.")}
              className="mt-1.5 w-full resize-none rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[12.5px] outline-none transition placeholder:text-faint focus:border-line-strong"
            />
          </label>
          <div>
            <p className="mb-2 flex items-baseline gap-1.5 text-[12px] font-medium text-ink">
              {t("Bots, in order")} <span className="tabular-nums text-faint">{steps.length}</span>
            </p>
            {steps.length ? (
              <ol className="space-y-1.5">
                {steps.map((s, i) => (
                  <li key={s.key} className="flex items-center gap-2.5 rounded-xl border border-line bg-surface px-2.5 py-2">
                    <span className="grid size-5 shrink-0 place-items-center rounded-full bg-ink text-[10px] font-semibold text-white tabular-nums">{i + 1}</span>
                    <OrbFace color={s.color} character={s.character} state="idle" size={30} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12px] font-medium text-ink">{s.name}</span>
                      <span className="block truncate text-[10.5px] text-muted-foreground">{i === 0 ? t("Starts") : t("After {name}", { name: steps[i - 1].name })}</span>
                    </span>
                    <span className="flex shrink-0 items-center">
                      <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={t("Move {name} up", { name: s.name })} className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-surface-2 hover:text-ink disabled:opacity-30">
                        <ArrowUp size={13} />
                      </button>
                      <button type="button" onClick={() => move(i, 1)} disabled={i === steps.length - 1} aria-label={t("Move {name} down", { name: s.name })} className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-surface-2 hover:text-ink disabled:opacity-30">
                        <ArrowDown size={13} />
                      </button>
                      <button type="button" onClick={() => remove(i)} aria-label={t("Remove {name}", { name: s.name })} className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-danger-soft hover:text-danger">
                        <X size={13} weight="bold" />
                      </button>
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="rounded-xl border border-dashed border-line-strong px-4 py-6 text-center text-[11.5px] text-muted-foreground">
                {t("Pick bots on the right. They work one after another, in the order you add them.")}
              </p>
            )}
          </div>
        </div>

        {/* Bots to pick from. */}
        <div className="space-y-5 md:max-h-[520px] md:overflow-y-auto md:pr-1">
          {group(t("Developer bots"), dev?.map((b) => ({ ...b, key: b.id })) ?? null, t("None."))}
          {group(t("Your bots"), yours, t("None yet. Make one on the Bots page."))}
        </div>
      </div>
    </Popup>
  );
}
