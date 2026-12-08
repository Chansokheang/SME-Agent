"use client";

import { Copy, Lock, PencilSimple, Plus, Trash, X } from "@phosphor-icons/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import AppShell, { PageHeader } from "@/components/shell/AppShell";
import { AGENT_ICONS, AGENTS, CUSTOM_TOOLS, STAGE_ICON } from "@/components/team/agents";
import { addToLibrary, LIBRARY_EVENT, libraryUsage, loadLibrary, removeFromLibrary, type SavedAgent, updateInLibrary } from "@/components/team/library";
import NewAgentDialog from "@/components/team/NewAgentDialog";
import Skills from "@/components/team/Skills";
import LookPicker from "@/components/team/LookPicker";
import { OrbFace } from "@/components/team/Orb";
import { Toggle } from "@/components/ui/motion";
import {
  Badge,
  btn,
  FilterTabs,
  Pagination,
  RowMenu,
  SearchBox,
  type SortDir,
  SortHeader,
  tableClass,
  tableWrap,
  tdClass,
  thClass,
} from "@/components/ui/kit";
import { useT } from "@/lib/i18n";

type SortKey = "name" | "saved" | "used";
type Kind = "all" | "builtin" | "custom";

export interface BotRow {
  id: string;
  builtIn: boolean;
  bot: SavedAgent;
}

/** Stackee's own five bots, listed beside the ones you made. */
const BUILT_IN: BotRow[] = Object.entries(AGENTS).map(([key, look]) => ({
  id: key,
  builtIn: true,
  bot: { id: key, name: look.name, does: look.does, color: look.color, icon: STAGE_ICON[key] ?? "sparkle", savedAt: "" },
}));

/**
 * Bots: every bot that can join a project's team. Stackee's built-in bots are on every new
 * project; your own bots are defined once here, with their model, instructions and MCP servers,
 * and added to any project.
 */
export default function AgentLibrary() {
  const t = useT();
  const [library, setLibrary] = useState<SavedAgent[] | null>(null);
  const [usage, setUsage] = useState<Record<string, number>>({});
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<BotRow | null>(null);
  const [kind, setKind] = useState<Kind>("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: "saved", dir: "desc" });
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(10);

  const load = useCallback(() => {
    setLibrary(loadLibrary());
    setUsage(libraryUsage());
  }, []);
  useEffect(() => {
    load();
    window.addEventListener(LIBRARY_EVENT, load);
    return () => window.removeEventListener(LIBRARY_EVENT, load);
  }, [load]);

  const all: BotRow[] = useMemo(() => [...BUILT_IN, ...(library ?? []).map((bot) => ({ id: bot.id, builtIn: false, bot }))], [library]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = all.filter(
      (r) => (kind === "all" || (kind === "builtin") === r.builtIn) && (!q || `${r.bot.name} ${r.bot.does} ${r.bot.from ?? ""}`.toLowerCase().includes(q)),
    );
    const dir = sort.dir === "asc" ? 1 : -1;
    return list.sort((a, b) => {
      if (a.builtIn !== b.builtIn) return a.builtIn ? -1 : 1;
      if (sort.key === "name") return dir * a.bot.name.localeCompare(b.bot.name);
      if (sort.key === "used") return dir * ((usage[a.id] ?? 0) - (usage[b.id] ?? 0));
      return dir * a.bot.savedAt.localeCompare(b.bot.savedAt);
    });
  }, [all, usage, query, sort, kind]);
  useEffect(() => setPage(0), [query, sort, pageSize, kind]);
  const rows = visible.slice(page * pageSize, (page + 1) * pageSize);
  const onSort = (key: SortKey) => setSort((s) => ({ key, dir: s.key === key && s.dir === "asc" ? "desc" : "asc" }));
  const custom = library?.length ?? 0;
  const current = editing && (editing.builtIn ? editing : all.find((r) => r.id === editing.id) ?? null);

  return (
    <AppShell>
      <main className="mx-auto w-full max-w-[1280px] px-4 py-6 md:px-8">
        <PageHeader
          title={t("Bots")}
          description={t("Every bot that can join a team. Define a bot once, then add it to any team.")}
          actions={
            <button type="button" onClick={() => setCreating(true)} className={btn.primary}>
              <Plus size={14} weight="bold" /> {t("New bot")}
            </button>
          }
        />

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
          <FilterTabs<Kind>
            value={kind}
            onChange={setKind}
            options={[
              { id: "all", label: t("All"), count: BUILT_IN.length + custom },
              { id: "builtin", label: t("Built-in"), count: BUILT_IN.length },
              { id: "custom", label: t("Your bots"), count: custom },
            ]}
          />
          <SearchBox value={query} onChange={setQuery} placeholder={t("Search bots")} />
        </div>

        <div className={`mt-3 ${tableWrap}`}>
          {/* Columns come and go with the table's own width, so it always fits: no scroll bar. */}
          <div className="@container">
            <table className={`${tableClass} table-fixed`}>
              <colgroup>
                <col />
                <col className="hidden w-[104px] @lg:table-column" />
                <col className="hidden w-[90px] @2xl:table-column" />
                <col className="hidden w-[110px] @3xl:table-column" />
                <col className="hidden w-[170px] @4xl:table-column" />
                <col className="hidden w-[110px] @xl:table-column" />
                <col className="w-[48px]" />
              </colgroup>
              <thead>
                <tr>
                  <SortHeader label={t("Bot")} column="name" sort={sort} onSort={onSort} />
                  <th scope="col" className={`${thClass} hidden @lg:table-cell`}>
                    {t("Type")}
                  </th>
                  <th scope="col" className={`${thClass} hidden @2xl:table-cell`}>
                    {t("Instructions")}
                  </th>
                  <th scope="col" className={`${thClass} hidden @3xl:table-cell`}>
                    {t("Tools")}
                  </th>
                  <th scope="col" className={`${thClass} hidden @4xl:table-cell`}>
                    {t("Source")}
                  </th>
                  <SortHeader label={t("Used in")} column="used" sort={sort} onSort={onSort} align="right" className="hidden @xl:table-cell" />
                  <th scope="col" className={thClass}>
                    <span className="sr-only">{t("Actions")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const { bot, builtIn } = row;
                  const Icon = AGENT_ICONS[bot.icon] ?? AGENT_ICONS.sparkle;
                  const used = usage[bot.id] ?? 0;
                  const tools = CUSTOM_TOOLS.filter((tool) => tool.required || (bot.tools?.[tool.id] ?? tool.on));
                  return (
                    <tr key={row.id} onClick={() => setEditing(row)} className="cursor-pointer transition-colors hover:bg-surface-2/50">
                      <td className={tdClass}>
                        <div className="flex min-w-0 items-center gap-2.5">
                          <OrbFace color={bot.color} character={bot.character} icon={Icon} state="idle" size={28} />
                          <div className="min-w-0">
                            <p className="truncate font-medium">{builtIn ? t(bot.name) : bot.name}</p>
                            <p className="truncate text-xs text-muted-foreground">{builtIn ? t(bot.does) : bot.does || t("No description")}</p>
                          </div>
                        </div>
                      </td>
                      <td className={`${tdClass} hidden @lg:table-cell`}>{builtIn ? <Badge tone="blue">{t("Built-in")}</Badge> : <Badge tone="gray">{t("Custom")}</Badge>}</td>
                      <td className={`${tdClass} hidden max-w-[240px] truncate text-xs text-muted-foreground @2xl:table-cell`} title={bot.notes}>
                        {builtIn ? <span className="text-faint">{t("Stackee's own")}</span> : bot.notes?.trim() ? firstLine(bot.notes) : <span className="text-faint">—</span>}
                      </td>
                      <td className={`${tdClass} hidden truncate text-xs text-muted-foreground @3xl:table-cell`}>
                        {builtIn ? <span className="text-faint">{t("Per team")}</span> : tools.map((tool) => t(tool.name)).join(", ")}
                        {!builtIn && (bot.skills?.length ?? 0) > 0 && (
                          <span className="ml-1.5 text-faint">
                            · {bot.skills!.length === 1 ? t("1 skill") : t("{n} skills", { n: bot.skills!.length })}
                          </span>
                        )}
                      </td>
                      <td className={`${tdClass} hidden truncate text-muted-foreground @4xl:table-cell`}>{builtIn ? "Stackee" : (bot.from ?? t("Made here"))}</td>
                      <td className={`${tdClass} hidden text-right tabular-nums text-muted-foreground @xl:table-cell`}>
                        {builtIn ? t("Every team") : used === 1 ? t("1 team") : t("{n} teams", { n: used })}
                      </td>
                      <td className={`${tdClass} px-2 text-right`} onClick={(e) => e.stopPropagation()}>
                        <RowMenu
                          label={t("Actions for {name}", { name: builtIn ? t(bot.name) : bot.name })}
                          items={[
                            { label: builtIn ? t("View") : t("Edit"), icon: PencilSimple, onClick: () => setEditing(row) },
                            {
                              label: t("Duplicate as a new bot"),
                              icon: Copy,
                              onClick: () => {
                                const { id: _id, savedAt: _at, ...rest } = bot;
                                void _id;
                                void _at;
                                addToLibrary({ ...rest, name: `${bot.name} copy`, from: undefined });
                              },
                            },
                            ...(builtIn ? [] : [{ label: t("Delete bot"), icon: Trash, danger: true, onClick: () => removeFromLibrary(bot.id) }]),
                          ]}
                        />
                      </td>
                    </tr>
                  );
                })}
                {visible.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-14 text-center">
                      <p className="text-sm font-medium">{kind === "custom" && !custom ? t("No bots of your own yet") : t("No matching bots")}</p>
                      {kind === "custom" && !custom && (
                        <button type="button" onClick={() => setCreating(true)} className={`mt-4 ${btn.primary}`}>
                          <Plus size={14} weight="bold" /> {t("New bot")}
                        </button>
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {visible.length > 0 && <Pagination page={page} pageSize={pageSize} total={visible.length} onPage={setPage} onPageSize={setPageSize} noun={t("bots")} />}
        </div>
        <p className="mt-3 text-xs text-faint">{t("Your bots are kept in this browser for now. Drag one from a team's Bots tray onto its canvas to add it.")}</p>
      </main>

      {current && <BotEditor row={current} onClose={() => setEditing(null)} />}
      {creating && (
        <NewAgentDialog
          mode="library"
          agents={[]}
          onClose={() => setCreating(false)}
          onCreate={({ name, does, color, icon, character }, notes) => {
            addToLibrary({ name, does, color, icon, character, notes: notes || undefined });
            setCreating(false);
          }}
        />
      )}
    </AppShell>
  );
}

const firstLine = (text: string) => text.trim().split(/\r?\n/)[0];

const field =
  "h-8 w-full rounded-md border border-line bg-surface px-2.5 text-[11.5px] outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15";

/** One saved bot: who it is, its instructions, tools and skills. Everything else is set per project. */
export function BotEditor({ row, onClose }: { row: BotRow; onClose: () => void }) {
  const t = useT();
  const { bot, builtIn } = row;
  const Icon = AGENT_ICONS[bot.icon] ?? AGENT_ICONS.sparkle;
  const save = (change: Partial<SavedAgent>) => !builtIn && updateInLibrary(bot.id, change);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={builtIn ? t(bot.name) : bot.name}>
      <button type="button" className="absolute inset-0 bg-ink/20" style={{ animation: "overlay-in 160ms ease-out" }} onClick={onClose} aria-label={t("Close")} />
      <aside
        className="relative flex h-full w-full max-w-[460px] flex-col border-l border-line bg-surface shadow-[-24px_0_48px_-28px_rgba(14,27,44,0.4)]"
        style={{ animation: "drawer-in 220ms cubic-bezier(.2,.8,.2,1)" }}
      >
        <header className="flex items-start gap-3 border-b border-line px-5 py-4">
          <OrbFace color={bot.color} character={bot.character} icon={Icon} state="idle" size={40} />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-base font-semibold">{builtIn ? t(bot.name) : bot.name}</h2>
            <p className="truncate text-[11.5px] text-muted-foreground">{builtIn ? t(bot.does) : bot.does}</p>
          </div>
          {builtIn ? <Badge tone="blue">{t("Built-in")}</Badge> : <Badge tone="gray">{t("Custom")}</Badge>}
          <button type="button" onClick={onClose} className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-surface-2" aria-label={t("Close")}>
            <X size={14} />
          </button>
        </header>

        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
          {builtIn ? (
            <p className="rounded-md bg-surface-2 px-3 py-2.5 text-[11.5px] leading-relaxed text-muted-foreground">
              {t("A built-in bot is on every new team. Change its instructions, tools, skills and MCP servers per team, in that team's bot settings, or duplicate it to make a bot of your own.")}
            </p>
          ) : (
            <>
              <Group title={t("Identity")}>
                <div className="space-y-2">
                  <input value={bot.name} onChange={(e) => save({ name: e.target.value })} aria-label={t("Name")} className={field} />
                  <input value={bot.does} onChange={(e) => save({ does: e.target.value })} aria-label={t("What it does")} placeholder={t("What it does")} className={field} />
                  <div className="pt-2">
                    <LookPicker color={bot.color} character={bot.character} onColor={(color) => save({ color })} onCharacter={(character) => save({ character })} />
                  </div>
                </div>
              </Group>

              <Group title={t("Instructions")}>
                <textarea
                  value={bot.notes ?? ""}
                  onChange={(e) => save({ notes: e.target.value })}
                  rows={4}
                  placeholder={t("How this bot should work, in every team it joins.")}
                  className="w-full resize-y rounded-md border border-line bg-surface px-2.5 py-2 text-[11.5px] outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                />
              </Group>

              <Group title={t("Tools")}>
                <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line">
                  {CUSTOM_TOOLS.map((tool) => {
                    const on = tool.required || (bot.tools?.[tool.id] ?? tool.on);
                    return (
                      <li key={tool.id} className="row-hover flex items-center gap-3 px-3 py-2.5">
                        <span
                          className="grid size-8 shrink-0 place-items-center rounded-lg transition-colors duration-200"
                          style={on ? { background: `${bot.color}17`, color: bot.color } : { background: "var(--color-surface-2)", color: "var(--color-muted-foreground)" }}
                        >
                          <tool.icon size={16} weight={on ? "bold" : "regular"} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[11.5px] font-medium">{t(tool.name)}</span>
                          <span className="block text-[10px] text-muted-foreground">{t(tool.does)}</span>
                        </span>
                        {tool.required ? (
                          <span className="inline-flex w-8 justify-center text-[10px] text-faint" title={t("Part of its job, so it stays on")}>
                            <Lock size={13} />
                          </span>
                        ) : (
                          <Toggle on={on} label={t(tool.name)} onClick={() => save({ tools: { ...(bot.tools ?? {}), [tool.id]: !on } })} />
                        )}
                      </li>
                    );
                  })}
                </ul>
              </Group>

              <Group title={t("Skills")}>
                <p className="mb-2 text-[10.5px] leading-relaxed text-muted-foreground">
                  {t("A skill is a SKILL.md the bot follows when the work calls for it. Each team this bot joins gets its own copy.")}
                </p>
                <Skills value={bot.skills ?? []} onChange={(skills) => save({ skills })} />
              </Group>
            </>
          )}

        </div>
        {!builtIn && (
          <footer className="border-t border-line px-5 py-3 text-xs text-faint">
            {t("A saved bot keeps its instructions, tools and skills. Model, MCP servers and its account are set in each team. Changes save as you type; teams that already use this bot keep their copy.")}
          </footer>
        )}
      </aside>
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-medium text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}
