"use client";

import { ArrowRight, BookOpenText, CaretDown, ChatCircleDots, ChatCircleText, FileText, Globe, MagnifyingGlass, PencilSimple, Plus, Trash, X } from "@phosphor-icons/react";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { BotEditor, type BotRow } from "@/components/dashboard/AgentLibrary";
import { AGENTS, BUILT_IN_SKILLS, CUSTOM_TOOLS, type Tool, TOOLS } from "@/components/team/agents";
import { api, type InstructionFile, type StageInstructions } from "@/lib/api";
import { addToLibrary, LIBRARY_EVENT, libraryUsage, loadLibrary, removeFromLibrary, type SavedAgent } from "@/components/team/library";
import NewAgentDialog from "@/components/team/NewAgentDialog";
import { CHARACTERS, OrbFace } from "@/components/team/Orb";
import { useT } from "@/lib/i18n";

type Category = "all" | "yours" | "dev" | "website";

/** A bot as the page shows it: who it is, what kind, and what it can use. */
export interface Bot {
  id: string;
  kind: "Your bot" | "Developer" | "Ready-made" | "Built in" | "On this team";
  name: string;
  does: string;
  color: string;
  character?: string;
  /** Its icon name (AGENT_ICONS), kept when it joins a workflow. */
  icon?: string;
  /** Its tools, each on or off as it starts. */
  tools: Tool[];
  /** Its own instructions (your bots). */
  notes?: string;
  /** The skills it comes with: each a SKILL.md, named, with what it's for. */
  skills?: { name: string; description: string; body?: string }[];
  meta: string;
  /** A saved bot of yours: opens its settings. */
  saved?: SavedAgent;
  /** A developer team's bot: the team (template) and its id there, to read its tools and instructions. */
  from?: { template: string; id: string };
}

/**
 * A bot as a card: its character big on a band of its colour, its name, and what it does. Click: its details.
 * On a phone a compact row instead (the face on a tint of its colour, then the words), so more fit on a screen.
 */
function BotCard({ bot, onOpen }: { bot: Bot; onOpen: () => void }) {
  const t = useT();
  const { name, does, color, character } = bot;
  const kind = CHARACTERS.find((c) => c.id === character)?.name ?? "Fuzz";
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={t("{name}: see what it does", { name })}
      className="group relative flex flex-col overflow-hidden rounded-2xl border border-line bg-surface text-left transition duration-300 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-[0_22px_44px_-28px_rgba(15,23,42,0.45)] max-sm:flex-row max-sm:items-center max-sm:gap-3.5 max-sm:p-3 max-sm:hover:translate-y-0"
      style={{ "--tint": `${color}24` } as React.CSSProperties}
    >
      <div className="relative h-[104px] w-full overflow-hidden max-sm:hidden" style={{ background: `linear-gradient(150deg, ${color}33, ${color}0d 75%)` }}>
        <div
          aria-hidden
          className="absolute inset-0 [mask-image:linear-gradient(to_bottom,black,transparent_90%)]"
          style={{ backgroundImage: `radial-gradient(${color}40 1px, transparent 1.3px)`, backgroundSize: "11px 11px" }}
        />
        {/* The bot's name, large and faint, behind its face. */}
        <span
          aria-hidden
          className="absolute -right-1 bottom-1 max-w-[85%] select-none truncate text-[44px] font-bold leading-none tracking-tighter"
          style={{ color: `${color}24` }}
        >
          {name.split(/\s+/)[0]}
        </span>
        <span className="absolute left-3 top-3 inline-flex h-5 items-center rounded-full bg-surface/85 px-2 text-[10px] font-medium text-ink backdrop-blur-sm">{t(bot.kind)}</span>
        <span className="absolute right-3 top-3 text-[10px] font-medium" style={{ color }}>
          {kind}
        </span>
      </div>
      <span className="absolute left-4 top-[104px] -translate-y-1/2 max-sm:static max-sm:shrink-0 max-sm:translate-y-0">
        <span className="grid size-[68px] place-items-center overflow-hidden rounded-full bg-surface shadow-[0_6px_16px_-8px_rgba(15,23,42,0.35)] transition duration-300 group-hover:-rotate-6 group-hover:scale-105 max-sm:size-16 max-sm:bg-[var(--tint)] max-sm:shadow-none">
          <OrbFace color={color} character={character} state="idle" size={58} />
        </span>
      </span>
      <span className="flex w-full flex-1 flex-col px-4 pb-4 pt-10 max-sm:min-w-0 max-sm:p-0">
        <span className="truncate text-[14px] font-semibold tracking-tight text-ink max-sm:text-[15px]">{name}</span>
        <span className="mt-0.5 line-clamp-2 min-h-[2.6em] text-[11.5px] leading-snug text-muted-foreground max-sm:min-h-0 max-sm:text-[12.5px]">{does || t("No description yet")}</span>
        <span className="mt-auto flex min-h-8 items-center justify-between gap-2 pt-3 max-sm:min-h-0 max-sm:pt-1.5">
          <span className="min-w-0 truncate text-[11px] text-faint">{bot.meta}</span>
          <span className="inline-flex shrink-0 items-center gap-1 text-[11.5px] font-medium text-muted-foreground transition group-hover:text-ink">
            {t("Details")} <ArrowRight size={13} weight="bold" className="transition group-hover:translate-x-0.5" />
          </span>
        </span>
      </span>
    </button>
  );
}

/** One bot's details: what it does and what it can use. Your own bots can be edited from here. */
export function BotDetail({
  bot: given,
  onClose,
  onEdit,
  chatHref,
  onDelete,
  note = "To put it on a team, open the team in Chat and add it there.",
  editLabel = "Edit",
}: {
  bot: Bot;
  onClose: () => void;
  onEdit?: () => void;
  /** Its own chat (one of your bots, run on its own outside any team). */
  chatHref?: string;
  /** One of your bots: takes it out of Bots (asks first). Throws when it can't. */
  onDelete?: () => Promise<void>;
  /** The line at the bottom. */
  note?: string;
  editLabel?: string;
}) {
  const t = useT();
  const [deleting, setDeleting] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [deleteProblem, setDeleteProblem] = useState<string | null>(null);
  // A developer bot's tools and instructions are set in its team: read them from there.
  const [team, setTeam] = useState<{ tools?: Tool[]; notes?: string; skills?: Bot["skills"] } | null>(null);
  useEffect(() => {
    if (!given.from) return;
    let live = true;
    const { template, id } = given.from;
    api
      .getTemplateView(template)
      .then(({ view }) => {
        const v = view as {
          tools?: Record<string, Record<string, boolean>>;
          notes?: Record<string, string>;
          skills?: Record<string, { name: string; description?: string; body?: string }[]>;
        };
        const own = v.tools?.[id];
        if (live)
          setTeam({
            tools: own ? CUSTOM_TOOLS.map((t) => ({ ...t, on: t.required || Boolean(own[t.id] ?? t.on) })) : undefined,
            notes: v.notes?.[id],
            skills: (v.skills?.[id] ?? []).map((k) => ({ name: k.name, description: k.description ?? "", body: k.body })),
          });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [given.from]);
  const bot: Bot = team ? { ...given, tools: team.tools ?? given.tools, notes: team.notes ?? given.notes, skills: team.skills ?? given.skills } : given;
  // One of Stackee's website bots: the instructions it runs with, from pipeline/stages/<key>/.
  const stageKey = given.id in AGENTS ? given.id : null;
  const [stack, setStack] = useState<StageInstructions | null>(null);
  useEffect(() => {
    if (!stageKey) return;
    let live = true;
    api
      .stageInstructions(stageKey)
      .then((r) => live && setStack(r))
      .catch(() => live && setStack({ files: [], helpers: [] }));
    return () => {
      live = false;
    };
  }, [stageKey]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const kind = CHARACTERS.find((c) => c.id === bot.character)?.name ?? "Fuzz";
  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={bot.name}>
      <button type="button" className="absolute inset-0 bg-ink/20" style={{ animation: "overlay-in 160ms ease-out" }} onClick={onClose} aria-label={t("Close")} />
      <aside
        className="relative flex h-full w-full max-w-[440px] flex-col overflow-hidden bg-surface shadow-[-24px_0_48px_-28px_rgba(14,27,44,0.4)]"
        style={{ animation: "drawer-in 220ms cubic-bezier(.2,.8,.2,1)" }}
      >
        <div className="relative h-[132px] shrink-0 overflow-hidden" style={{ background: `linear-gradient(150deg, ${bot.color}38, ${bot.color}0d 75%)` }}>
          <div
            aria-hidden
            className="absolute inset-0 [mask-image:linear-gradient(to_bottom,black,transparent_90%)]"
            style={{ backgroundImage: `radial-gradient(${bot.color}40 1px, transparent 1.3px)`, backgroundSize: "11px 11px" }}
          />
          <span aria-hidden className="absolute -right-1 bottom-1 select-none text-[64px] font-bold leading-none tracking-tighter" style={{ color: `${bot.color}22` }}>
            {bot.name.split(/\s+/)[0]}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("Close")}
            className="absolute right-3 top-3 grid size-8 place-items-center rounded-full bg-surface/80 text-muted-foreground backdrop-blur-sm transition hover:text-ink"
          >
            <X size={15} weight="bold" />
          </button>
        </div>
        <div className="relative -mt-11 shrink-0 px-6">
          <span className="grid size-[90px] place-items-center overflow-hidden rounded-full bg-surface shadow-[0_8px_20px_-10px_rgba(15,23,42,0.4)]">
            <OrbFace color={bot.color} character={bot.character} state="idle" size={76} />
          </span>
          <div className="mt-2 flex items-center gap-2">
            <h2 className="truncate text-[17.5px] font-semibold tracking-tight text-ink">{bot.name}</h2>
            <span className="inline-flex h-5 shrink-0 items-center rounded-full bg-surface-2 px-2 text-[10px] font-medium text-muted-foreground">{t(bot.kind)}</span>
          </div>
          <p className="mt-0.5 text-[12.5px] text-muted-foreground">{bot.does || t("No description yet")}</p>
          <p className="mt-1 text-[10.5px] font-medium" style={{ color: bot.color }}>
            {kind}
          </p>
        </div>

        <div className="mt-5 min-h-0 flex-1 space-y-6 overflow-y-auto border-t border-line px-6 py-5">
          {stageKey && (
            <section>
              <h3 className="mb-2 text-[11.5px] font-medium text-muted-foreground">{t("Stackee's instructions")}</h3>
              {stack === null ? (
                <p className="text-[11px] text-faint">{t("Loading…")}</p>
              ) : (
                <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
                  {stack.files.map((f) => (
                    <InstructionRow key={f.file} f={f} color={bot.color} />
                  ))}
                </ul>
              )}
              {stack && stack.helpers.length > 0 && (
                <>
                  <h4 className="mb-2 mt-4 text-[11px] font-medium text-muted-foreground">{t("Helpers that run for it")}</h4>
                  <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
                    {stack.helpers.flatMap((h) =>
                      h.files.map((f) => <InstructionRow key={`${h.title}-${f.file}`} f={f} color={bot.color} helper={h} />),
                    )}
                  </ul>
                </>
              )}
            </section>
          )}
          {(!stageKey || bot.notes?.trim() || bot.kind === "On this team") && (
            <section>
              <h3 className="mb-2 text-[11.5px] font-medium text-muted-foreground">{stageKey ? t("Your extra instructions") : t("Instructions")}</h3>
              <p className="max-h-[280px] overflow-y-auto whitespace-pre-wrap rounded-xl bg-surface-2 px-3.5 py-3 text-[11.5px] leading-relaxed text-ink">
                {bot.notes?.trim() || <span className="text-faint">{bot.from && !team ? t("Loading…") : t("None yet.")}</span>}
              </p>
            </section>
          )}
          <section>
            <h3 className="mb-2 flex items-baseline gap-1.5 text-[11.5px] font-medium text-muted-foreground">
              {t("Skills")} {bot.skills && <span className="tabular-nums text-faint">{bot.skills.length}</span>}
            </h3>
            {bot.from && !team ? (
              <p className="text-[11px] text-faint">{t("Loading…")}</p>
            ) : bot.skills?.length ? (
              <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
                {bot.skills.map((k) => (
                  <li key={k.name} className="flex items-start gap-3 px-3 py-2.5">
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg" style={{ background: `${bot.color}17`, color: bot.color }}>
                      <BookOpenText size={16} weight="bold" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block break-words font-mono text-[11px] font-medium text-ink">{k.name}</span>
                      <span className="mt-0.5 block text-[10.5px] leading-snug text-muted-foreground">{k.description || skillSummary(k.body)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-xl border border-dashed border-line-strong px-3 py-3 text-[11px] text-muted-foreground">
                {bot.saved || bot.kind === "On this team" ? t("None yet. Add one with {button}.", { button: t(editLabel) }) : t("None yet.")}
              </p>
            )}
          </section>
        </div>

        {onDelete && (
          <div className="shrink-0 border-t border-line px-6 py-3">
            {!deleting ? (
              <button
                type="button"
                onClick={() => setDeleting(true)}
                className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-danger transition hover:underline"
              >
                <Trash size={13} /> {t("Delete bot")}
              </button>
            ) : (
              <div className="space-y-2">
                <p className="text-[11.5px] leading-snug text-ink">
                  {t("Delete {name}? Its own chat and files go too. Teams that have a copy keep theirs.", { name: bot.name })}
                </p>
                {deleteProblem && <p className="text-[11.5px] text-danger">{deleteProblem}</p>}
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={removing}
                    onClick={async () => {
                      setRemoving(true);
                      setDeleteProblem(null);
                      try {
                        await onDelete();
                      } catch (e) {
                        setDeleteProblem(e instanceof Error ? e.message : t("Couldn't delete it"));
                        setRemoving(false);
                      }
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full bg-danger px-3.5 text-[11.5px] font-medium text-white transition hover:bg-danger/85 disabled:opacity-60"
                  >
                    {removing ? t("Deleting…") : t("Delete")}
                  </button>
                  <button
                    type="button"
                    disabled={removing}
                    onClick={() => {
                      setDeleting(false);
                      setDeleteProblem(null);
                    }}
                    className="inline-flex h-8 items-center rounded-full border border-line px-3.5 text-[11.5px] font-medium text-ink transition hover:bg-surface-2"
                  >
                    {t("Keep it")}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        <footer className="flex shrink-0 items-center gap-3 border-t border-line px-6 py-4">
          <p className="flex min-w-0 flex-1 items-start gap-2 text-[11px] leading-snug text-muted-foreground">
            <ChatCircleDots size={15} className="mt-px shrink-0" />
            {t(note)}
          </p>
          {onEdit && (
            <button
              type="button"
              onClick={onEdit}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-line px-4 text-[11.5px] font-medium text-ink transition hover:bg-surface-2"
            >
              <PencilSimple size={14} /> {t(editLabel)}
            </button>
          )}
          {chatHref && (
            <Link
              href={chatHref}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-ink px-4 text-[11.5px] font-medium text-white transition hover:bg-ink/85"
            >
              <ChatCircleText size={14} weight="bold" /> {t("Chat")}
            </Link>
          )}
        </footer>
      </aside>
    </div>
  );
}

/** The first paragraph of an instructions file, under its heading. */
function firstParagraph(text: string): string {
  const para = text
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.trim())
    .find((p) => p && !p.startsWith("#"));
  return (para ?? "").replace(/\s+/g, " ").replace(/[*`_]/g, "");
}

/** One instructions file: its title and first lines, open to read all of it. */
function InstructionRow({ f, color, helper }: { f: InstructionFile; color: string; helper?: StageInstructions["helpers"][number] }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-start gap-3 px-3 py-2.5 text-left transition hover:bg-surface-2/60">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg" style={{ background: `${color}17`, color }}>
          {helper?.web ? <Globe size={16} weight="bold" /> : <FileText size={16} weight="bold" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-[11.5px] font-medium text-ink">{helper ? helper.title : f.title}</span>
            {helper?.web && <span className="shrink-0 rounded-full bg-surface-2 px-1.5 py-px text-[9.5px] font-medium text-muted-foreground">{t("Searches the web")}</span>}
          </span>
          <span className="mt-0.5 line-clamp-2 block text-[10.5px] leading-snug text-muted-foreground">{helper ? helper.description : firstParagraph(f.text)}</span>
          <span className="mt-0.5 block font-mono text-[9.5px] text-faint">{f.file}</span>
        </span>
        <CaretDown size={13} className={`mt-1 shrink-0 text-faint transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="prose prose-sm max-h-[360px] max-w-none overflow-y-auto border-t border-line bg-surface-2/50 px-4 py-3 text-[11.5px]">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{f.text}</ReactMarkdown>
        </div>
      )}
    </li>
  );
}

/** The developer teams' bots (GitHub bot, System mapper, Bug fixer...): each once, with the teams it is in. Null while loading. */
export function useDevBots(): Bot[] | null {
  const t = useT();
  const [dev, setDev] = useState<(Bot & { teams: string[] })[] | null>(null);
  useEffect(() => {
    let live = true;
    api
      .listTemplates()
      .then((list) => {
        const byName = new Map<string, Bot & { teams: string[] }>();
        for (const t of list.filter((x) => x.harness)) {
          for (const c of t.custom as (typeof t.custom[number] & { character?: string })[]) {
            const had = byName.get(c.name);
            if (had) {
              had.teams.push(t.name);
              continue;
            }
            byName.set(c.name, {
              id: `dev-${c.name}`,
              kind: "Developer",
              name: c.name,
              does: c.does,
              color: c.color,
              character: c.character,
              icon: c.icon,
              tools: CUSTOM_TOOLS,
              meta: "",
              from: { template: t.id, id: c.id },
              teams: [t.name],
            });
          }
        }
        if (live) setDev([...byName.values()]);
      })
      .catch(() => live && setDev([]));
    return () => {
      live = false;
    };
  }, []);
  // Which teams it's in, in the owner's language.
  return (
    dev?.map(({ teams, ...b }) => ({
      ...b,
      meta: teams.length === 1 ? t("In {team}", { team: teams[0] }) : t("In {n} teams", { n: teams.length }),
    })) ?? null
  );
}

/** A skill's own description, from its SKILL.md front matter, when none was given. */
function skillSummary(body?: string): string {
  const found = body?.match(/^description:\s*(.+)$/m);
  return found ? found[1].trim().replace(/^["']|["']$/g, "") : "";
}

/** A saved bot's tools as it starts: each of CUSTOM_TOOLS, on or off as it was saved. */
const savedTools = (b: SavedAgent): Tool[] => CUSTOM_TOOLS.map((t) => ({ ...t, on: t.required || (b.tools?.[t.id] ?? t.on) }));

/**
 * Bots: what each bot can do, and New bot. Your saved bots, the developer teams' bots and Stackee's
 * website team. A bot joins a project's team from that project, in Chat.
 */
export default function BotsHub() {
  const t = useT();
  const [library, setLibrary] = useState<SavedAgent[]>([]);
  const [usage, setUsage] = useState<Record<string, number>>({});
  const [category, setCategory] = useState<Category>("all");
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<BotRow | null>(null);
  // Switching the kind while scrolled down: the bar stays at the top and the new list starts under it,
  // instead of the page jumping (a shorter list) or landing halfway down the new one.
  const scroller = useRef<HTMLDivElement>(null);
  const barAt = useRef<HTMLDivElement>(null);
  const [keepAt, setKeepAt] = useState<{ top: number; height: number } | null>(null);
  const pick = (id: Category) => {
    const box = scroller.current;
    const top = barAt.current?.offsetTop ?? 0;
    setKeepAt(box && top > 0 && box.scrollTop >= top - 2 ? { top, height: box.clientHeight } : null);
    setCategory(id);
  };
  useLayoutEffect(() => {
    if (keepAt) scroller.current?.scrollTo({ top: keepAt.top });
  }, [keepAt, category]);

  const load = useCallback(() => {
    setLibrary(loadLibrary());
    setUsage(libraryUsage());
  }, []);
  const dev = useDevBots();
  useEffect(() => {
    load();
    window.addEventListener(LIBRARY_EVENT, load);
    return () => window.removeEventListener(LIBRARY_EVENT, load);
  }, [load]);

  const yours: Bot[] = library.map((b) => {
    const used = usage[b.id] ?? 0;
    return {
      id: b.id,
      kind: "Your bot",
      name: b.name,
      does: b.does,
      color: b.color,
      character: b.character,
      tools: savedTools(b),
      notes: b.notes,
      skills: (b.skills ?? []).map((k) => ({ name: k.name, description: k.description, body: k.body })),
      meta: b.from ? t("From {name}", { name: b.from }) : used === 1 ? t("In 1 team") : t("In {n} teams", { n: used }),
      saved: b,
    };
  });
  const website: Bot[] = Object.entries(AGENTS).map(([key, l]) => ({
    id: key,
    kind: "Built in",
    name: t(l.name),
    does: t(l.does),
    color: l.color,
    character: l.character,
    tools: TOOLS[key] ?? CUSTOM_TOOLS,
    skills: (BUILT_IN_SKILLS[key] ?? []).map((k) => ({ name: k.name, description: k.description })),
    meta: t("Every website team"),
  }));

  const q = query.trim().toLowerCase();
  const match = (b: Bot) => !q || `${b.name} ${b.does}`.toLowerCase().includes(q);
  const sections: { id: Exclude<Category, "all">; title: string; hint: string; bots: Bot[]; empty: string }[] = [
    {
      id: "yours",
      title: t("Your bots"),
      hint: t("Bots you made. Open one to see what it does, or to change it."),
      bots: yours.filter(match),
      empty: q ? t("None match.") : t("None yet."),
    },
    {
      id: "dev",
      title: t("Developer bots"),
      hint: t("The bots in Stackee's developer teams: they map, fix, change, test and review code."),
      bots: (dev ?? []).filter(match),
      empty: dev === null ? t("Loading…") : t("None match."),
    },
    {
      id: "website",
      title: t("Stackee's website team"),
      hint: t("On every website team, one after another."),
      bots: website.filter(match),
      empty: t("None match."),
    },
  ];
  const shown = sections.filter((s) => category === "all" || s.id === category);
  const all = [...yours, ...(dev ?? []), ...website];
  const detail = open ? all.find((b) => b.id === open) : undefined;

  return (
    <div ref={scroller} className="relative min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[1180px] px-6 py-6 max-sm:px-4 max-sm:py-4">
        {/* On a phone the title and New bot share one row: New bot as a round + beside the title. */}
        <header className="flex flex-wrap items-end justify-between gap-4 max-sm:flex-nowrap max-sm:items-start max-sm:gap-3">
          <div className="min-w-0">
            <h1 className="text-[21px] font-semibold tracking-tight text-ink max-sm:text-[24px]">{t("Bots")}</h1>
            <p className="mt-1 text-[12.5px] text-muted-foreground">{t("What each bot can do. Open one for its details, or make a new one.")}</p>
          </div>
          <button
            type="button"
            onClick={() => setCreating(true)}
            aria-label={t("New bot")}
            className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full bg-ink px-5 text-[12.5px] font-medium text-white transition hover:bg-ink/85 max-sm:w-10 max-sm:justify-center max-sm:px-0 max-sm:active:scale-95"
          >
            <Plus size={15} weight="bold" className="max-sm:size-[18px]" /> <span className="max-sm:sr-only">{t("New bot")}</span>
          </button>
        </header>

        <div ref={barAt} aria-hidden />
        {/* On a phone: the kinds in one row that scrolls sideways, the search under them at full width. */}
        <div className="sticky top-0 z-10 -mx-6 mt-5 flex flex-wrap items-center justify-between gap-3 bg-canvas/90 px-6 py-3 backdrop-blur-md max-sm:-mx-4 max-sm:mt-3 max-sm:gap-2.5 max-sm:px-4 max-sm:py-2.5">
          <div
            role="tablist"
            aria-label={t("Kind of bot")}
            className="flex flex-wrap gap-1.5 max-sm:-mx-4 max-sm:w-[calc(100%+2rem)] max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:px-4 max-sm:[scrollbar-width:none]"
          >
            {(
              [
                ["all", t("All"), sections.reduce((n, s) => n + s.bots.length, 0)],
                ...sections.map((s) => [s.id, s.title, s.bots.length] as const),
              ] as const
            ).map(([id, label, count]) => {
              const on = category === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => pick(id as Category)}
                  className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[11.5px] font-medium transition ${
                    on ? "bg-ink text-white" : "bg-surface text-muted-foreground ring-1 ring-line hover:text-ink"
                  }`}
                >
                  {label}
                  <span className={`tabular-nums ${on ? "text-white/70" : "text-faint"}`}>{count}</span>
                </button>
              );
            })}
          </div>
          <label className="flex h-9 w-[240px] items-center gap-2 rounded-full bg-surface px-3 text-muted-foreground ring-1 ring-line focus-within:ring-line-strong max-sm:h-10 max-sm:w-full">
            <MagnifyingGlass size={15} className="shrink-0" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("Search bots")} aria-label={t("Search bots")} className="min-w-0 flex-1 bg-transparent text-[12px] text-ink outline-none placeholder:text-faint" />
            {query && (
              <button type="button" onClick={() => setQuery("")} aria-label={t("Clear search")} className="text-faint hover:text-ink">
                <X size={13} weight="bold" />
              </button>
            )}
          </label>
        </div>

        <div className="space-y-9 pb-10 pt-3 max-sm:space-y-7" style={keepAt ? { minHeight: keepAt.height } : undefined}>
          {shown.map((s) => (
            <section key={s.id} aria-label={s.title}>
              <div className="mb-3 flex items-baseline gap-2">
                <h2 className="text-[14px] font-semibold text-ink">{s.title}</h2>
                <span className="text-[11.5px] tabular-nums text-faint">{s.bots.length}</span>
              </div>
              <p className="-mt-2 mb-3 text-[11.5px] text-muted-foreground">{s.hint}</p>
              {s.bots.length ? (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3 max-sm:gap-2">
                  {s.bots.map((b) => (
                    <BotCard key={b.id} bot={b} onOpen={() => setOpen(b.id)} />
                  ))}
                </div>
              ) : (
                <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line-strong px-4 py-6 text-center text-[11.5px] text-muted-foreground">
                  {s.empty}
                  {/* Your own bots, none yet: the way to make one, right here (a phone's header shows only a +). */}
                  {s.id === "yours" && !q && (
                    <button
                      type="button"
                      onClick={() => setCreating(true)}
                      className="hidden h-9 max-sm:inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-surface px-4 text-[12px] font-medium text-ink transition hover:bg-surface-2"
                    >
                      <Plus size={13} weight="bold" /> {t("New bot")}
                    </button>
                  )}
                </div>
              )}
            </section>
          ))}
        </div>
      </div>

      {detail && !editing && (
        <BotDetail
          bot={detail}
          onClose={() => setOpen(null)}
          onEdit={detail.saved ? () => setEditing({ id: detail.id, builtIn: false, bot: detail.saved! }) : undefined}
          chatHref={detail.saved ? `/v2/bot/${encodeURIComponent(detail.id)}` : undefined}
          note={detail.saved ? "Chat with it on its own here, or add it to a team from that team's chat." : undefined}
          onDelete={
            detail.saved
              ? async () => {
                  // Its own workspace (made the first time it ran on its own) goes with it; copies in teams stay.
                  const own = (await api.soloChats()).find((c) => c.bot_id === detail.id);
                  if (own) await api.deleteProject(own.project_id);
                  removeFromLibrary(detail.id);
                  setOpen(null);
                }
              : undefined
          }
        />
      )}
      {editing && (
        <BotEditor
          row={{ ...editing, bot: library.find((b) => b.id === editing.id) ?? editing.bot }}
          onClose={() => setEditing(null)}
        />
      )}
      {creating && (
        <NewAgentDialog
          mode="library"
          agents={[]}
          onClose={() => setCreating(false)}
          onCreate={({ name, does, color, icon, character }, notes) => {
            addToLibrary({ name, does, color, icon, character, notes: notes || undefined });
            setCreating(false);
            setCategory("yours");
          }}
        />
      )}
    </div>
  );
}
