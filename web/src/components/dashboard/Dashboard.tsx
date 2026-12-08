"use client";

import { ArrowRight, ArrowSquareOut, Copy, FolderOpen, Plus, Rows, Stack, Trash, X, type Icon } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import RemoveProjectDialog from "@/components/home/RemoveProjectDialog";
import AppShell, { ChatAvatar, PageHeader } from "@/components/shell/AppShell";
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
} from "@/components/ui/kit";
import { api, type Project, type ProjectDetail, type Template } from "@/lib/api";
import { useT } from "@/lib/i18n";
import SaveTemplateDialog from "@/components/templates/SaveTemplateDialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import FolderField, { useProjectFolder } from "./FolderField";

interface Member {
  key: string;
  name: string;
  color: string;
  icon: Icon;
  state: AgentState;
}

type Status = "working" | "needs_you" | "in_progress" | "complete" | "not_started" | "loading";
type Filter = "all" | "needs_you" | "working" | "complete";
type SortKey = "name" | "created" | "progress";

const STATUS: Record<Status, { label: string; tone: Tone }> = {
  working: { label: "Working", tone: "blue" },
  needs_you: { label: "Needs you", tone: "amber" },
  in_progress: { label: "In progress", tone: "gray" },
  complete: { label: "Complete", tone: "green" },
  not_started: { label: "Not started", tone: "gray" },
  loading: { label: "Loading", tone: "gray" },
};

const stateOf = (detail: ProjectDetail, s: { key: string; status: string }): AgentState =>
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
      if (s) {
        const look = lookFor(s);
        return [{ key: s.key, name: b.name || look.name, color: look.color, icon: look.icon, state: stateOf(detail, s) }];
      }
      // A bot the owner made: its look and state come with the project's own bots.
      const made = detail.bots?.find((x) => x.key === b.key);
      if (!made) return [];
      const look = customLook({ id: made.key, name: b.name || made.name, does: made.does, color: made.color || "#64748b", icon: made.icon || "", after: "" });
      return [{ key: made.key, name: look.name, color: look.color, icon: look.icon, state: stateOf(detail, made) }];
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

// The loading rows hide the same columns as the real ones (Progress, Team, Live site, Created).
const SKELETON_HIDE: Record<number, string> = {
  2: "hidden @2xl:table-cell",
  3: "hidden @5xl:table-cell",
  4: "hidden @5xl:table-cell",
  5: "hidden @lg:table-cell",
};

const host = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

/** Every project in one table: where each stands, who is on it, and what needs you. */
export default function Dashboard() {
  const t = useT();
  const router = useRouter();
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [details, setDetails] = useState<Record<string, ProjectDetail>>({});
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  // "Use template" on Templates opens New project with that template picked.
  const [startTemplate, setStartTemplate] = useState<string | null>(null);
  const [savingTemplate, setSavingTemplate] = useState<Project | null>(null);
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
    const params = new URLSearchParams(window.location.search);
    if (params.get("new") === "1") {
      setStartTemplate(params.get("template"));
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

  // While Stackee can't be reached, keep trying, so the list comes back by itself once it's up.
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
        // With a team, only its bots count (Stackee's and the owner's own): a step nobody on it does
        // isn't waiting for anything.
        const steps = [...detail.stages, ...(detail.bots ?? [])];
        const counted = project.team?.length ? steps.filter((s) => team.some((m) => m.key === s.key)) : detail.stages;
        // Waiting on the owner wins over "complete": a finished site can still have changes to put online.
        const status: Status = detail.active_run || detail.active_runs?.length
          ? "working"
          : project.needs_you
            ? "needs_you"
            : counted.length && counted.every((s) => s.status === "approved")
              ? "complete"
              : counted.some((s) => s.status === "approved")
                ? "in_progress"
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
          title={t("Teams")}
          description={t("Each team has its own bots, run by the Stackee lead.")}
          actions={
            <button type="button" onClick={() => setCreating(true)} className={btn.primary}>
              <Plus size={14} weight="bold" /> {t("New team")}
            </button>
          }
        />

        <dl className="mt-5 grid grid-cols-2 overflow-hidden rounded-lg border border-line bg-surface md:grid-cols-4">
          <Metric label={t("Teams")} value={counts.all} />
          <Metric label={t("Needs your input")} value={counts.needs_you} accent={counts.needs_you > 0 ? "#b4690e" : undefined} />
          <Metric label={t("Bots working")} value={counts.working} />
          <Metric label={t("Live sites")} value={counts.live} />
        </dl>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
          <FilterTabs<Filter>
            value={filter}
            onChange={setFilter}
            options={[
              { id: "all", label: t("All"), count: counts.all },
              { id: "needs_you", label: t("Needs you"), count: counts.needs_you },
              { id: "working", label: t("Working"), count: counts.working },
              { id: "complete", label: t("Complete"), count: counts.complete },
            ]}
          />
          <SearchBox value={query} onChange={setQuery} placeholder={t("Search by name or ID")} />
        </div>

        {error && <p className="mt-3 rounded-md border border-danger/20 bg-danger-soft px-3 py-2 text-[11.5px] text-danger">{error}</p>}

        <div className={`mt-3 ${tableWrap}`}>
          {/* Columns come and go with the table's own width, so it always fits: no scroll bar. */}
          <div className="@container">
            <table className={`${tableClass} table-fixed`}>
              <colgroup>
                <col />
                <col className="w-[112px]" />
                <col className="hidden w-[200px] @2xl:table-column" />
                <col className="hidden w-[150px] @5xl:table-column" />
                <col className="hidden w-[150px] @5xl:table-column" />
                <col className="hidden w-[116px] @lg:table-column" />
                <col className="w-[48px]" />
              </colgroup>
              <thead>
                <tr>
                  <SortHeader label={t("Team")} column="name" sort={sort} onSort={onSort} />
                  <th scope="col" className={thClass}>
                    {t("Status")}
                  </th>
                  <SortHeader label={t("Progress")} column="progress" sort={sort} onSort={onSort} className="hidden @2xl:table-cell" />
                  <th scope="col" className={`${thClass} hidden @5xl:table-cell`}>
                    {t("Team")}
                  </th>
                  <th scope="col" className={`${thClass} hidden @5xl:table-cell`}>
                    {t("Live site")}
                  </th>
                  <SortHeader label={t("Created")} column="created" sort={sort} onSort={onSort} align="right" className="hidden @lg:table-cell" />
                  <th scope="col" className={thClass}>
                    <span className="sr-only">{t("Actions")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {projects === null &&
                  [0, 1, 2, 3].map((i) => (
                    <tr key={i} aria-hidden>
                      {[180, 70, 150, 110, 90, 70, 20].map((w, j) => (
                        <td key={j} className={`${tdClass} ${SKELETON_HIDE[j] ?? ""}`}>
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
                        {/* The project's lead: the same orb as in the sidebar and the lead chat. */}
                        <ChatAvatar id={project.id} busy={status === "working"} needsYou={status === "needs_you"} />
                        <div className="min-w-0">
                          <p className="truncate font-medium text-ink">{project.name}</p>
                        </div>
                      </div>
                    </td>
                    <td className={tdClass}>
                      <Badge tone={STATUS[status].tone} pulse={status === "working"}>
                        {t(STATUS[status].label)}
                      </Badge>
                    </td>
                    <td className={`${tdClass} hidden @2xl:table-cell`}>
                      {team ? (
                        <div className="min-w-0">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="truncate text-muted-foreground">{now ? t(now.name) : status === "complete" ? t("All approved") : "—"}</span>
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
                    <td className={`${tdClass} hidden @5xl:table-cell`}>
                      {team && (
                        <div className="flex -space-x-1.5">
                          {team.slice(0, 6).map((m) => (
                            <span key={m.key} title={`${t(m.name)}: ${t(m.state.replace("_", " "))}`} className="rounded-full ring-2 ring-surface">
                              <OrbFace color={m.color} icon={m.icon} state={m.state === "new" ? "new" : "idle"} size={24} />
                            </span>
                          ))}
                          {team.length > 6 && (
                            <span className="grid size-6 place-items-center rounded-full bg-surface-2 text-[10px] font-medium text-muted-foreground ring-2 ring-surface">
                              +{team.length - 6}
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className={`${tdClass} hidden @5xl:table-cell`}>
                      {project.live_url ? (
                        <a
                          href={project.live_url}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex max-w-full items-center gap-1 text-primary hover:underline"
                        >
                          <span className="truncate">{host(project.live_url)}</span>
                          <ArrowSquareOut size={11} className="shrink-0" />
                        </a>
                      ) : (
                        <span className="text-faint">—</span>
                      )}
                    </td>
                    <td className={`${tdClass} hidden text-right tabular-nums text-muted-foreground @lg:table-cell`}>
                      {new Date(project.created_at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}
                    </td>
                    <td className={`${tdClass} px-2 text-right`} onClick={(e) => e.stopPropagation()}>
                      <RowMenu
                        label={t("Actions for {name}", { name: project.name })}
                        items={[
                          { label: t("Open"), icon: FolderOpen, onClick: () => router.push(`/projects/${project.id}`) },
                          {
                            label: t("Open stage view"),
                            icon: Rows,
                            onClick: () => {
                              const d = details[project.id];
                              const stage = d?.stages.find((s) => s.status === "active") ?? d?.stages[0];
                              router.push(`/projects/${project.id}/${stage?.key ?? "01-scope"}`);
                            },
                          },
                          { label: copied === project.id ? t("Copied") : t("Copy team ID"), icon: Copy, onClick: () => copy(project.id) },
                          ...(project.team?.length
                            ? [{ label: t("Save as template"), icon: Stack, onClick: () => setSavingTemplate(project) }]
                            : []),
                          { label: t("Delete team"), icon: Trash, danger: true, onClick: () => setRemoving(project) },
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
                          <p className="text-sm font-medium">{t("Your teams couldn't load")}</p>
                          <p className="mt-1 text-[11.5px] text-muted-foreground">{t("Trying again every few seconds.")}</p>
                          <button type="button" onClick={load} className={`mt-4 ${btn.secondary}`}>
                            {t("Try now")}
                          </button>
                        </>
                      ) : rows.length === 0 ? (
                        <>
                          <p className="text-sm font-medium">{t("No teams yet")}</p>
                          <p className="mt-1 text-[11.5px] text-muted-foreground">{t("Create one and the Stackee lead puts a team of bots on it.")}</p>
                          <button type="button" onClick={() => setCreating(true)} className={`mt-4 ${btn.primary}`}>
                            <Plus size={14} weight="bold" /> {t("New team")}
                          </button>
                        </>
                      ) : (
                        <>
                          <p className="text-sm font-medium">{t("No matching teams")}</p>
                          <button
                            type="button"
                            onClick={() => {
                              setQuery("");
                              setFilter("all");
                            }}
                            className={`mt-3 ${btn.secondary}`}
                          >
                            {t("Clear filters")}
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
            <Pagination page={page} pageSize={pageSize} total={visible.length} onPage={setPage} onPageSize={setPageSize} noun={t("teams")} />
          )}
        </div>
      </main>

      {creating && (
        <NewProjectDialog
          template={startTemplate}
          onClose={() => {
            setCreating(false);
            setStartTemplate(null);
          }}
          onCreated={(id) => router.push(`/projects/${id}`)}
        />
      )}
      {savingTemplate && (
        <SaveTemplateDialog
          project={savingTemplate}
          onClose={() => setSavingTemplate(null)}
          onSaved={() => {
            setSavingTemplate(null);
            router.push("/templates");
          }}
        />
      )}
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
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tabular-nums tracking-tight" style={accent ? { color: accent } : undefined}>
        {value}
      </dd>
    </div>
  );
}

const NO_TEMPLATE = "none";

/**
 * A new project needs only its name: its team is shaped afterwards, on the project's page, or
 * comes ready from a template (a pipeline saved from another project).
 */
function NewProjectDialog({
  template: initialTemplate,
  onClose,
  onCreated,
}: {
  template?: string | null;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const t = useT();
  const [name, setName] = useState("");
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [template, setTemplate] = useState(initialTemplate || NO_TEMPLATE);
  const picked = templates?.find((tpl) => tpl.id === template);
  useEffect(() => {
    api
      .listTemplates()
      .then(setTemplates)
      .catch(() => setTemplates([]));
  }, []);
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
      <button type="button" className="absolute inset-0 bg-ink/30" style={{ animation: "overlay-in 140ms ease-out" }} onClick={onClose} aria-label={t("Close")} />
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          setBusy(true);
          setError(null);
          try {
            const project = await api.createProject(
              name.trim(),
              "website",
              "unsure",
              folder.folder,
              template === NO_TEMPLATE ? null : template,
            );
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
              {t("New team")}
            </h2>
            <p className="mt-0.5 text-[11.5px] text-muted-foreground">
              {picked
                ? t("It starts with the team from “{name}”, already wired and set up.", { name: picked.name })
                : t("It starts with Stackee’s five built-in bots. You can change the team afterwards.")}
            </p>
          </div>
          <button type="button" onClick={onClose} className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-surface-2" aria-label={t("Close")}>
            <X size={14} />
          </button>
        </div>
        <div className="space-y-4 px-5 py-4">
          <div>
            <label htmlFor="new-project-name" className="text-[11.5px] font-medium">
              {t("Business or team name")}
            </label>
            <input
              id="new-project-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("e.g. Bean There Café")}
              autoFocus
              className="mt-1.5 h-9 w-full rounded-md border border-line bg-surface px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
          </div>
          {templates && templates.length > 0 && (
            <div>
              <label htmlFor="new-project-template" className="text-[11.5px] font-medium">
                {t("Start from")}
              </label>
              <Select value={template} onValueChange={setTemplate}>
                <SelectTrigger id="new-project-template" className="mt-1.5 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_TEMPLATE}>{t("No team yet: set it up later")}</SelectItem>
                  {templates.map((tpl) => (
                    <SelectItem key={tpl.id} value={tpl.id}>
                      {tpl.name}
                      <span className="text-muted-foreground">
                        {" "}
                        · {t("{n} bots", { n: tpl.bots.length + tpl.custom.length })}{tpl.kind === "landing" ? ` · ${t("landing page")}` : ""}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {picked && (
                <p className="mt-1.5 text-[10.5px] text-muted-foreground">
                  {[...picked.bots.map((b) => t(b.name)), ...picked.custom.map((c) => c.name)].join(" → ")}
                </p>
              )}
            </div>
          )}
          <FolderField state={folder} />
          {error && <p className="rounded-md bg-danger-soft px-3 py-2 text-[11.5px] text-danger">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
          <button type="button" onClick={onClose} className={btn.secondary}>
            {t("Cancel")}
          </button>
          <button disabled={busy || !name.trim()} className={btn.primary}>
            {busy ? t("Creating…") : t("Create team")} <ArrowRight size={13} weight="bold" />
          </button>
        </div>
      </form>
    </div>
  );
}
