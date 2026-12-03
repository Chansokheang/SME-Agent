"use client";

import { ArrowRight, ArrowSquareOut, Copy, FolderOpen, Plus, Rows, Trash, X, type Icon } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import RemoveProjectDialog from "@/components/home/RemoveProjectDialog";
import AppShell, { PageHeader } from "@/components/shell/AppShell";
import { type AgentState, customLook, loadPrefs, lookFor } from "@/components/team/agents";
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
  type Tone,
} from "@/components/ui/table";
import { api, type Project, type ProjectDetail } from "@/lib/api";
import FolderField, { useProjectFolder } from "./FolderField";

interface Member {
  key: string;
  name: string;
  color: string;
  icon: Icon;
  state: AgentState;
}

type Status = "working" | "needs_you" | "complete" | "not_started" | "loading";
type Filter = "all" | "needs_you" | "working" | "complete";
type SortKey = "name" | "created" | "progress";

const STATUS: Record<Status, { label: string; tone: Tone }> = {
  working: { label: "Working", tone: "blue" },
  needs_you: { label: "Needs you", tone: "amber" },
  complete: { label: "Complete", tone: "green" },
  not_started: { label: "Not started", tone: "gray" },
  loading: { label: "Loading", tone: "gray" },
};

const stateOf = (detail: ProjectDetail, s: ProjectDetail["stages"][number]): AgentState =>
  (detail.active_runs ?? []).some((r) => r.stage_key === s.key) || detail.active_run?.stage_key === s.key
    ? "working"
    : s.status === "approved"
      ? "done"
      : s.status === "active"
        ? "your_turn"
        : "waiting";

/**
 * A project's team: the bots wired on its canvas (saved on the server, the same in every browser),
 * or, for a project without one yet, the stages this browser kept and the agents it added.
 */
function teamOf(detail: ProjectDetail, wired: Project["team"]): Member[] {
  if (wired?.length) {
    return wired.flatMap((b) => {
      const s = detail.stages.find((x) => x.key === b.key);
      if (!s) return [];
      const look = lookFor(s);
      return [{ key: s.key, name: b.name || look.name, color: look.color, icon: look.icon, state: stateOf(detail, s) }];
    });
  }
  const prefs = loadPrefs(detail.project.id);
  const off = new Set(prefs.detached);
  const members: Member[] = detail.stages
    .filter((s) => !off.has(s.key))
    .map((s) => {
      const look = lookFor(s);
      return { key: s.key, name: look.name, color: look.color, icon: look.icon, state: stateOf(detail, s) };
    });
  for (const c of prefs.custom.filter((c) => !off.has(c.id))) {
    const look = customLook(c);
    const at = c.after ? members.findIndex((m) => m.key === c.after) : -1;
    const member = { key: c.id, name: look.name, color: look.color, icon: look.icon, state: "new" as const };
    if (c.after && at < 0) members.push(member);
    else members.splice(at + 1, 0, member);
  }
  return members;
}

interface Row {
  project: Project;
  team: Member[] | null;
  status: Status;
  now: Member | undefined;
  done: number;
}

const host = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

/** Every project in one table: where each stands, who is on it, and what needs you. */
export default function Dashboard() {
  const router = useRouter();
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [details, setDetails] = useState<Record<string, ProjectDetail>>({});
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [removing, setRemoving] = useState<Project | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: "created", dir: "desc" });
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [copied, setCopied] = useState<string | null>(null);

  // "Start a project" on the landing page links here with ?new=1: open the New project dialog once,
  // then drop the flag so a reload or Back doesn't open it again.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("new") === "1") {
      setCreating(true);
      router.replace("/projects", { scroll: false });
    }
  }, [router]);

  const load = useCallback(async () => {
    try {
      const list = await api.listProjects();
      setProjects(list);
      setError(null);
      // Each project's progress loads on its own, so the table shows at once.
      list.forEach((p) =>
        api
          .getProject(p.id)
          .then((d) => setDetails((all) => ({ ...all, [p.id]: d })))
          .catch(() => undefined),
      );
    } catch (e) {
      // Keep what was already shown: a moment offline shouldn't empty the list.
      setProjects((shown) => shown ?? []);
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // While Gagesite can't be reached, keep trying, so the list comes back by itself once it's up.
  const offline = Boolean(error);
  useEffect(() => {
    if (!offline) return;
    const timer = window.setInterval(load, 5000);
    return () => window.clearInterval(timer);
  }, [offline, load]);

  const rows: Row[] = useMemo(
    () =>
      (projects ?? []).map((project) => {
        const detail = details[project.id];
        if (!detail) return { project, team: null, status: "loading", now: undefined, done: 0 };
        const team = teamOf(detail, project.team);
        const done = team.filter((m) => m.state === "done").length;
        const now = team.find((m) => m.state === "working") ?? team.find((m) => m.state === "your_turn");
        // With a team, only its bots count: a step nobody on it does isn't waiting for anything.
        const counted = project.team?.length ? detail.stages.filter((s) => team.some((m) => m.key === s.key)) : detail.stages;
        const status: Status = detail.active_run || detail.active_runs?.length
          ? "working"
          : counted.length && counted.every((s) => s.status === "approved")
            ? "complete"
            : counted.some((s) => s.status === "approved")
              ? "needs_you"
              : "not_started";
        return { project, team, status, now, done };
      }),
    [projects, details],
  );

  const counts = useMemo(
    () => ({
      all: rows.length,
      needs_you: rows.filter((r) => r.status === "needs_you").length,
      working: rows.filter((r) => r.status === "working").length,
      complete: rows.filter((r) => r.status === "complete").length,
      live: rows.filter((r) => r.project.live_url).length,
    }),
    [rows],
  );

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = rows.filter((r) => {
      if (q && !r.project.name.toLowerCase().includes(q) && !r.project.id.includes(q)) return false;
      if (filter === "needs_you") return r.status === "needs_you";
      if (filter !== "all") return r.status === filter;
      return true;
    });
    const dir = sort.dir === "asc" ? 1 : -1;
    const progress = (r: Row) => (r.team?.length ? r.done / r.team.length : -1);
    return list.sort((a, b) => {
      if (sort.key === "name") return dir * a.project.name.localeCompare(b.project.name);
      if (sort.key === "progress") return dir * (progress(a) - progress(b));
      return dir * a.project.created_at.localeCompare(b.project.created_at);
    });
  }, [rows, query, filter, sort]);

  // Back to the first page whenever the list itself changes.
  useEffect(() => setPage(0), [query, filter, sort, pageSize]);
  const pageRows = visible.slice(page * pageSize, (page + 1) * pageSize);

  const onSort = (key: SortKey) => setSort((s) => ({ key, dir: s.key === key && s.dir === "asc" ? "desc" : "asc" }));
  const copy = (id: string) => {
    navigator.clipboard?.writeText(id).catch(() => undefined);
    setCopied(id);
    window.setTimeout(() => setCopied(null), 1500);
  };

  return (
    <AppShell>
      <main className="mx-auto w-full max-w-[1280px] px-4 py-6 md:px-8">
        <PageHeader
          title="Projects"
          description="Each project has its own team of bots, run by the Gagesite lead."
          actions={
            <button type="button" onClick={() => setCreating(true)} className={btn.primary}>
              <Plus size={14} weight="bold" /> New project
            </button>
          }
        />

        <dl className="mt-5 grid grid-cols-2 overflow-hidden rounded-lg border border-line bg-surface md:grid-cols-4">
          <Metric label="Projects" value={counts.all} />
          <Metric label="Needs your input" value={counts.needs_you} accent={counts.needs_you > 0 ? "#b4690e" : undefined} />
          <Metric label="Bots working" value={counts.working} />
          <Metric label="Live sites" value={counts.live} />
        </dl>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
          <FilterTabs<Filter>
            value={filter}
            onChange={setFilter}
            options={[
              { id: "all", label: "All", count: counts.all },
              { id: "needs_you", label: "Needs you", count: counts.needs_you },
              { id: "working", label: "Working", count: counts.working },
              { id: "complete", label: "Complete", count: counts.complete },
            ]}
          />
          <SearchBox value={query} onChange={setQuery} placeholder="Search by name or ID" />
        </div>

        {error && <p className="mt-3 rounded-md border border-danger/20 bg-danger-soft px-3 py-2 text-[13px] text-danger">{error}</p>}

        <div className={`mt-3 ${tableWrap}`}>
          <div className="overflow-x-auto">
            <table className={`${tableClass} min-w-[720px] table-fixed xl:min-w-[960px]`}>
              <colgroup>
                <col />
                <col className="w-[112px]" />
                <col className="w-[200px]" />
                <col className="hidden w-[150px] xl:table-column" />
                <col className="hidden w-[150px] xl:table-column" />
                <col className="w-[116px]" />
                <col className="w-[48px]" />
              </colgroup>
              <thead>
                <tr>
                  <SortHeader label="Project" column="name" sort={sort} onSort={onSort} />
                  <th scope="col" className={thClass}>
                    Status
                  </th>
                  <SortHeader label="Progress" column="progress" sort={sort} onSort={onSort} />
                  <th scope="col" className={`${thClass} hidden xl:table-cell`}>
                    Team
                  </th>
                  <th scope="col" className={`${thClass} hidden xl:table-cell`}>
                    Live site
                  </th>
                  <SortHeader label="Created" column="created" sort={sort} onSort={onSort} align="right" />
                  <th scope="col" className={thClass}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {projects === null &&
                  [0, 1, 2, 3].map((i) => (
                    <tr key={i} aria-hidden>
                      {[180, 70, 150, 110, 90, 70, 20].map((w, j) => (
                        <td key={j} className={j === 3 || j === 4 ? `${tdClass} hidden xl:table-cell` : tdClass}>
                          <div className="h-3.5 max-w-full animate-pulse rounded bg-surface-2" style={{ width: w }} />
                        </td>
                      ))}
                    </tr>
                  ))}

                {pageRows.map(({ project, team, status, now, done }) => (
                  <tr
                    key={project.id}
                    onClick={() => router.push(`/projects/${project.id}`)}
                    className="cursor-pointer transition-colors hover:bg-surface-2/50"
                  >
                    <td className={tdClass}>
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="grid size-7 shrink-0 place-items-center rounded-md bg-accent-soft text-xs font-semibold text-accent-ink">
                          {project.name.charAt(0).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-medium text-ink">{project.name}</p>
                          <p className="font-mono text-[11px] text-faint">{project.id}</p>
                        </div>
                      </div>
                    </td>
                    <td className={tdClass}>
                      <Badge tone={STATUS[status].tone} pulse={status === "working"}>
                        {STATUS[status].label}
                      </Badge>
                    </td>
                    <td className={tdClass}>
                      {team ? (
                        <div className="min-w-0">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="truncate text-muted">{now ? now.name : status === "complete" ? "All approved" : "—"}</span>
                            <span className="font-mono tabular-nums text-faint">
                              {done}/{team.length}
                            </span>
                          </div>
                          <div className="mt-1.5 flex h-1 gap-0.5 overflow-hidden rounded-full">
                            {team.map((m) => (
                              <span
                                key={m.key}
                                className="flex-1"
                                style={{ background: m.state === "done" ? m.color : m === now ? `${m.color}80` : "var(--color-line)" }}
                              />
                            ))}
                          </div>
                        </div>
                      ) : (
                        <div className="h-3.5 w-36 animate-pulse rounded bg-surface-2" />
                      )}
                    </td>
                    <td className={`${tdClass} hidden xl:table-cell`}>
                      {team && (
                        <div className="flex -space-x-1.5">
                          {team.slice(0, 6).map((m) => (
                            <span key={m.key} title={`${m.name}: ${m.state.replace("_", " ")}`} className="rounded-full ring-2 ring-surface">
                              <OrbFace color={m.color} icon={m.icon} state={m.state === "new" ? "new" : "idle"} size={24} />
                            </span>
                          ))}
                          {team.length > 6 && (
                            <span className="grid size-6 place-items-center rounded-full bg-surface-2 text-[10px] font-medium text-muted ring-2 ring-surface">
                              +{team.length - 6}
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className={`${tdClass} hidden xl:table-cell`}>
                      {project.live_url ? (
                        <a
                          href={project.live_url}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex max-w-full items-center gap-1 text-accent hover:underline"
                        >
                          <span className="truncate">{host(project.live_url)}</span>
                          <ArrowSquareOut size={11} className="shrink-0" />
                        </a>
                      ) : (
                        <span className="text-faint">—</span>
                      )}
                    </td>
                    <td className={`${tdClass} text-right tabular-nums text-muted`}>
                      {new Date(project.created_at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}
                    </td>
                    <td className={`${tdClass} px-2 text-right`} onClick={(e) => e.stopPropagation()}>
                      <RowMenu
                        label={`Actions for ${project.name}`}
                        items={[
                          { label: "Open", icon: FolderOpen, onClick: () => router.push(`/projects/${project.id}`) },
                          {
                            label: "Open stage view",
                            icon: Rows,
                            onClick: () => {
                              const d = details[project.id];
                              const stage = d?.stages.find((s) => s.status === "active") ?? d?.stages[0];
                              router.push(`/projects/${project.id}/${stage?.key ?? "01-scope"}`);
                            },
                          },
                          { label: copied === project.id ? "Copied" : "Copy project ID", icon: Copy, onClick: () => copy(project.id) },
                          { label: "Delete project", icon: Trash, danger: true, onClick: () => setRemoving(project) },
                        ]}
                      />
                    </td>
                  </tr>
                ))}

                {projects !== null && visible.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-14 text-center">
                      {rows.length === 0 && error ? (
                        <>
                          <p className="text-sm font-medium">Your projects couldn&apos;t load</p>
                          <p className="mt-1 text-[13px] text-muted">Trying again every few seconds.</p>
                          <button type="button" onClick={load} className={`mt-4 ${btn.secondary}`}>
                            Try now
                          </button>
                        </>
                      ) : rows.length === 0 ? (
                        <>
                          <p className="text-sm font-medium">No projects yet</p>
                          <p className="mt-1 text-[13px] text-muted">Create one and the Gagesite lead puts a team of bots on it.</p>
                          <button type="button" onClick={() => setCreating(true)} className={`mt-4 ${btn.primary}`}>
                            <Plus size={14} weight="bold" /> New project
                          </button>
                        </>
                      ) : (
                        <>
                          <p className="text-sm font-medium">No matching projects</p>
                          <button
                            type="button"
                            onClick={() => {
                              setQuery("");
                              setFilter("all");
                            }}
                            className={`mt-3 ${btn.secondary}`}
                          >
                            Clear filters
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {visible.length > 0 && (
            <Pagination page={page} pageSize={pageSize} total={visible.length} onPage={setPage} onPageSize={setPageSize} noun="projects" />
          )}
        </div>
      </main>

      {creating && <NewProjectDialog onClose={() => setCreating(false)} onCreated={(id) => router.push(`/projects/${id}`)} />}
      {removing && (
        <RemoveProjectDialog
          project={removing}
          onClose={() => setRemoving(null)}
          onRemoved={() => {
            const id = removing.id;
            setRemoving(null);
            setProjects((list) => list?.filter((p) => p.id !== id) ?? null);
          }}
        />
      )}
    </AppShell>
  );
}

function Metric({ label, value, accent }: { label: string; value: number; accent?: string }) {
  return (
    <div className="border-line px-4 py-3 [&:not(:last-child)]:border-r max-md:[&:nth-child(2)]:border-r-0 max-md:[&:nth-child(-n+2)]:border-b">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tabular-nums tracking-tight" style={accent ? { color: accent } : undefined}>
        {value}
      </dd>
    </div>
  );
}

/** A new project needs only its name: its team is shaped afterwards, on the project's page. */
function NewProjectDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const [name, setName] = useState("");
  const folder = useProjectFolder(name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true" aria-labelledby="new-project-title">
      <button type="button" className="absolute inset-0 bg-ink/30" style={{ animation: "overlay-in 140ms ease-out" }} onClick={onClose} aria-label="Close" />
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          setBusy(true);
          setError(null);
          try {
            const project = await api.createProject(name.trim(), "website", "unsure", folder.folder);
            onCreated(project.id);
          } catch (err) {
            setError((err as Error).message);
            setBusy(false);
          }
        }}
        className="relative w-full max-w-[520px] rounded-xl border border-line bg-surface shadow-[0_24px_64px_-24px_rgba(14,27,44,0.45)]"
        style={{ animation: "rise-in 180ms cubic-bezier(.2,.8,.2,1)" }}
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h2 id="new-project-title" className="text-base font-semibold">
              New project
            </h2>
            <p className="mt-0.5 text-[13px] text-muted">It starts with Gagesite&apos;s five built-in bots. You can change the team afterwards.</p>
          </div>
          <button type="button" onClick={onClose} className="grid size-7 shrink-0 place-items-center rounded-md text-muted hover:bg-surface-2" aria-label="Close">
            <X size={14} />
          </button>
        </div>
        <div className="space-y-4 px-5 py-4">
          <div>
            <label htmlFor="new-project-name" className="text-[13px] font-medium">
              Business or project name
            </label>
            <input
              id="new-project-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Bean There Café"
              autoFocus
              className="mt-1.5 h-9 w-full rounded-md border border-line bg-surface px-3 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/15"
            />
          </div>
          <FolderField state={folder} />
          {error && <p className="rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
          <button type="button" onClick={onClose} className={btn.secondary}>
            Cancel
          </button>
          <button disabled={busy || !name.trim()} className={btn.primary}>
            {busy ? "Creating…" : "Create project"} <ArrowRight size={13} weight="bold" />
          </button>
        </div>
      </form>
    </div>
  );
}
