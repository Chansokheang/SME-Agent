"use client";

import { Copy, PencilSimple, Plus, Trash, X } from "@phosphor-icons/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import AppShell, { PageHeader } from "@/components/shell/AppShell";
import { AGENT_COLORS, AGENT_ICONS, AGENTS, CUSTOM_TOOLS, STAGE_ICON } from "@/components/team/agents";
import { addToLibrary, LIBRARY_EVENT, libraryUsage, loadLibrary, removeFromLibrary, type SavedAgent, updateInLibrary } from "@/components/team/library";
import NewAgentDialog from "@/components/team/NewAgentDialog";
import { OrbFace } from "@/components/team/Orb";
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
} from "@/components/ui/table";

type SortKey = "name" | "saved" | "used";
type Kind = "all" | "builtin" | "custom";

interface BotRow {
  id: string;
  builtIn: boolean;
  bot: SavedAgent;
}

/** Gagesite's own five bots, listed beside the ones you made. */
const BUILT_IN: BotRow[] = Object.entries(AGENTS).map(([key, look]) => ({
  id: key,
  builtIn: true,
  bot: { id: key, name: look.name, does: look.does, color: look.color, icon: STAGE_ICON[key] ?? "sparkle", savedAt: "" },
}));

/**
 * Bots: every bot that can join a project's team. Gagesite's built-in bots are on every new
 * project; your own bots are defined once here, with their model, instructions and MCP servers,
 * and added to any project.
 */
export default function AgentLibrary() {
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
          title="Bots"
          description="Every bot that can join a project's team. Define a bot once, then add it to any project."
          actions={
            <button type="button" onClick={() => setCreating(true)} className={btn.primary}>
              <Plus size={14} weight="bold" /> New bot
            </button>
          }
        />

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
          <FilterTabs<Kind>
            value={kind}
            onChange={setKind}
            options={[
              { id: "all", label: "All", count: BUILT_IN.length + custom },
              { id: "builtin", label: "Built-in", count: BUILT_IN.length },
              { id: "custom", label: "Your bots", count: custom },
            ]}
          />
          <SearchBox value={query} onChange={setQuery} placeholder="Search bots" />
        </div>

        <div className={`mt-3 ${tableWrap}`}>
          <div className="overflow-x-auto">
            <table className={`${tableClass} min-w-[960px] table-fixed`}>
              <colgroup>
                <col />
                <col className="w-[104px]" />
                <col className="w-[90px]" />
                <col className="w-[110px]" />
                <col className="w-[170px]" />
                <col className="w-[110px]" />
                <col className="w-[48px]" />
              </colgroup>
              <thead>
                <tr>
                  <SortHeader label="Bot" column="name" sort={sort} onSort={onSort} />
                  <th scope="col" className={thClass}>
                    Type
                  </th>
                  <th scope="col" className={thClass}>
                    Instructions
                  </th>
                  <th scope="col" className={thClass}>
                    Tools
                  </th>
                  <th scope="col" className={thClass}>
                    Source
                  </th>
                  <SortHeader label="Used in" column="used" sort={sort} onSort={onSort} align="right" />
                  <th scope="col" className={thClass}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const { bot, builtIn } = row;
                  const Icon = AGENT_ICONS[bot.icon] ?? AGENT_ICONS.sparkle;
                  const used = usage[bot.id] ?? 0;
                  const tools = CUSTOM_TOOLS.filter((t) => t.required || (bot.tools?.[t.id] ?? t.on));
                  return (
                    <tr key={row.id} onClick={() => setEditing(row)} className="cursor-pointer transition-colors hover:bg-surface-2/50">
                      <td className={tdClass}>
                        <div className="flex min-w-0 items-center gap-2.5">
                          <OrbFace color={bot.color} icon={Icon} state="idle" size={28} />
                          <div className="min-w-0">
                            <p className="truncate font-medium">{bot.name}</p>
                            <p className="truncate text-xs text-muted">{bot.does || "No description"}</p>
                          </div>
                        </div>
                      </td>
                      <td className={tdClass}>{builtIn ? <Badge tone="blue">Built-in</Badge> : <Badge tone="gray">Custom</Badge>}</td>
                      <td className={`${tdClass} max-w-[240px] truncate text-xs text-muted`} title={bot.notes}>
                        {builtIn ? <span className="text-faint">Gagesite&apos;s own</span> : bot.notes?.trim() ? firstLine(bot.notes) : <span className="text-faint">—</span>}
                      </td>
                      <td className={`${tdClass} truncate text-xs text-muted`}>
                        {builtIn ? <span className="text-faint">Per project</span> : tools.map((t) => t.name).join(", ")}
                      </td>
                      <td className={`${tdClass} truncate text-muted`}>{builtIn ? "Gagesite" : (bot.from ?? "Made here")}</td>
                      <td className={`${tdClass} text-right tabular-nums text-muted`}>
                        {builtIn ? "Every project" : `${used} project${used === 1 ? "" : "s"}`}
                      </td>
                      <td className={`${tdClass} px-2 text-right`} onClick={(e) => e.stopPropagation()}>
                        <RowMenu
                          label={`Actions for ${bot.name}`}
                          items={[
                            { label: builtIn ? "View" : "Edit", icon: PencilSimple, onClick: () => setEditing(row) },
                            {
                              label: "Duplicate as a new bot",
                              icon: Copy,
                              onClick: () => {
                                const { id: _id, savedAt: _at, ...rest } = bot;
                                void _id;
                                void _at;
                                addToLibrary({ ...rest, name: `${bot.name} copy`, from: undefined });
                              },
                            },
                            ...(builtIn ? [] : [{ label: "Delete bot", icon: Trash, danger: true, onClick: () => removeFromLibrary(bot.id) }]),
                          ]}
                        />
                      </td>
                    </tr>
                  );
                })}
                {visible.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-14 text-center">
                      <p className="text-sm font-medium">{kind === "custom" && !custom ? "No bots of your own yet" : "No matching bots"}</p>
                      {kind === "custom" && !custom && (
                        <button type="button" onClick={() => setCreating(true)} className={`mt-4 ${btn.primary}`}>
                          <Plus size={14} weight="bold" /> New bot
                        </button>
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {visible.length > 0 && <Pagination page={page} pageSize={pageSize} total={visible.length} onPage={setPage} onPageSize={setPageSize} noun="bots" />}
        </div>
        <p className="mt-3 text-xs text-faint">Your bots are kept in this browser for now. Drag one from a project&apos;s Bots tray onto its team to add it.</p>
      </main>

      {current && <BotEditor row={current} onClose={() => setEditing(null)} />}
      {creating && (
        <NewAgentDialog
          mode="library"
          agents={[]}
          onClose={() => setCreating(false)}
          onCreate={({ name, does, color, icon }) => {
            addToLibrary({ name, does, color, icon });
            setCreating(false);
          }}
        />
      )}
    </AppShell>
  );
}

const firstLine = (text: string) => text.trim().split(/\r?\n/)[0];

const field =
  "h-8 w-full rounded-md border border-line bg-surface px-2.5 text-[13px] outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/15";

/** One saved bot: who it is, its instructions and its tools. Everything else is set per project. */
function BotEditor({ row, onClose }: { row: BotRow; onClose: () => void }) {
  const { bot, builtIn } = row;
  const Icon = AGENT_ICONS[bot.icon] ?? AGENT_ICONS.sparkle;
  const save = (change: Partial<SavedAgent>) => !builtIn && updateInLibrary(bot.id, change);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={bot.name}>
      <button type="button" className="absolute inset-0 bg-ink/20" style={{ animation: "overlay-in 160ms ease-out" }} onClick={onClose} aria-label="Close" />
      <aside
        className="relative flex h-full w-full max-w-[460px] flex-col border-l border-line bg-surface shadow-[-24px_0_48px_-28px_rgba(14,27,44,0.4)]"
        style={{ animation: "drawer-in 220ms cubic-bezier(.2,.8,.2,1)" }}
      >
        <header className="flex items-start gap-3 border-b border-line px-5 py-4">
          <OrbFace color={bot.color} icon={Icon} state="idle" size={40} />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-base font-semibold">{bot.name}</h2>
            <p className="truncate text-[13px] text-muted">{bot.does}</p>
          </div>
          {builtIn ? <Badge tone="blue">Built-in</Badge> : <Badge tone="gray">Custom</Badge>}
          <button type="button" onClick={onClose} className="grid size-7 place-items-center rounded-md text-muted hover:bg-surface-2" aria-label="Close">
            <X size={14} />
          </button>
        </header>

        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
          {builtIn ? (
            <p className="rounded-md bg-surface-2 px-3 py-2.5 text-[13px] leading-relaxed text-muted">
              A built-in bot is on every new project. Change its instructions, tools, skills and MCP servers per project, in that project&apos;s
              bot settings, or duplicate it to make a bot of your own.
            </p>
          ) : (
            <>
              <Group title="Identity">
                <div className="space-y-2">
                  <input value={bot.name} onChange={(e) => save({ name: e.target.value })} aria-label="Name" className={field} />
                  <input value={bot.does} onChange={(e) => save({ does: e.target.value })} aria-label="What it does" placeholder="What it does" className={field} />
                  <div className="flex flex-wrap gap-1.5">
                    {AGENT_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => save({ color: c })}
                        aria-label={`Colour ${c}`}
                        aria-pressed={bot.color === c}
                        className="size-6 rounded-full"
                        style={{ background: c, boxShadow: bot.color === c ? `0 0 0 2px var(--color-surface), 0 0 0 3.5px ${c}` : undefined }}
                      />
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {Object.entries(AGENT_ICONS).map(([id, I]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => save({ icon: id })}
                        aria-label={id}
                        aria-pressed={bot.icon === id}
                        className="grid size-7 place-items-center rounded-md border transition"
                        style={bot.icon === id ? { borderColor: bot.color, color: bot.color } : { borderColor: "var(--color-line)", color: "var(--color-muted)" }}
                      >
                        <I size={14} />
                      </button>
                    ))}
                  </div>
                </div>
              </Group>

              <Group title="Instructions">
                <textarea
                  value={bot.notes ?? ""}
                  onChange={(e) => save({ notes: e.target.value })}
                  rows={4}
                  placeholder="How this bot should work, in every project it joins."
                  className="w-full resize-y rounded-md border border-line bg-surface px-2.5 py-2 text-[13px] outline-none focus:border-accent focus:ring-2 focus:ring-accent/15"
                />
              </Group>

              <Group title="Tools">
                <ul className="divide-y divide-line rounded-md border border-line">
                  {CUSTOM_TOOLS.map((t) => {
                    const on = t.required || (bot.tools?.[t.id] ?? t.on);
                    return (
                      <li key={t.id} className="flex items-center gap-2.5 px-3 py-2">
                        <t.icon size={14} className="shrink-0 text-muted" />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] font-medium">{t.name}</span>
                          <span className="block text-[11px] text-muted">{t.does}</span>
                        </span>
                        {t.required ? (
                          <span className="text-[11px] text-faint">Needed</span>
                        ) : (
                          <button
                            type="button"
                            role="switch"
                            aria-checked={on}
                            aria-label={t.name}
                            onClick={() => save({ tools: { ...(bot.tools ?? {}), [t.id]: !on } })}
                            className={`relative h-5 w-8 shrink-0 rounded-full transition-colors ${on ? "bg-accent" : "bg-line-strong"}`}
                          >
                            <span className={`absolute top-0.5 size-4 rounded-full bg-white shadow transition-[left] ${on ? "left-[14px]" : "left-0.5"}`} />
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </Group>
            </>
          )}

        </div>
        {!builtIn && (
          <footer className="border-t border-line px-5 py-3 text-xs text-faint">
            A saved bot keeps its instructions and tools. Model, skills, MCP servers and its account are set in each project. Changes save as you type;
            projects that already use this bot keep their copy.
          </footer>
        )}
      </aside>
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-medium text-muted">{title}</h3>
      {children}
    </section>
  );
}
