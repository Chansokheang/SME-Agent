"use client";

import {
  ArrowCounterClockwise,
  ArrowLeft,
  ArrowRight,
  Binoculars,
  Bug,
  ClipboardText,
  Code,
  Database,
  Eye,
  Gauge,
  ImageSquare,
  Kanban,
  Lightbulb,
  Lock,
  MagnifyingGlass,
  PaintBrush,
  PencilLine,
  Plus,
  RocketLaunch,
  ShieldCheck,
  Table,
  Translate,
  X,
  type Icon,
} from "@phosphor-icons/react";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Logo from "@/components/Logo";
import { api, type BuildSetup, type Message, type ProjectDetail, type StageInfo, type TeamInfo } from "@/lib/api";

/* ------------------------------------------------------------------------------------------------
 * The team view: each stage is an agent with its own colour, job and recent work, all reporting to
 * Gagesite's lead. Helpers can be attached to or detached from an agent, and each agent's model
 * can be changed. This is a design preview: those choices are kept in this browser only and don't
 * change how the stages run yet.
 * ---------------------------------------------------------------------------------------------- */

type Model = "opus" | "sonnet" | "haiku";

interface AgentLook {
  short: string;
  name: string;
  does: string;
  icon: Icon;
  color: string;
  soft: string;
  turns: number;
}

const AGENTS: Record<string, AgentLook> = {
  "01-scope": { short: "Scope", name: "Scope analyst", does: "agrees what to build", icon: Lightbulb, color: "#ec7a2f", soft: "#fff3e9", turns: 20 },
  "02-database": { short: "Data", name: "Data architect", does: "designs the database", icon: Database, color: "#0f9fb0", soft: "#e4f7f9", turns: 30 },
  "03-design": { short: "Design", name: "UI designer", does: "designs every page", icon: PaintBrush, color: "#d9478f", soft: "#fdecf5", turns: 80 },
  "04-build": { short: "Build", name: "Build team", does: "builds the website", icon: Code, color: "#3466e0", soft: "#e9effd", turns: 250 },
  "05-deploy": { short: "Deploy", name: "Release manager", does: "puts it online", icon: RocketLaunch, color: "#1c9b62", soft: "#e5f6ed", turns: 120 },
};

interface Helper {
  id: string;
  name: string;
  does: string;
  icon: Icon;
  /** The agents this helper can work under. */
  stages: string[];
}

const HELPERS: Helper[] = [
  { id: "research", name: "Market scout", does: "looks at similar businesses", icon: Binoculars, stages: ["01-scope"] },
  { id: "copy", name: "Copywriter", does: "writes headlines and page text", icon: PencilLine, stages: ["01-scope", "03-design", "04-build"] },
  { id: "seed", name: "Sample data", does: "fills the database with realistic rows", icon: Table, stages: ["02-database"] },
  { id: "photos", name: "Photo scout", does: "finds openly licensed photos", icon: ImageSquare, stages: ["03-design"] },
  { id: "a11y", name: "Accessibility", does: "contrast, labels, keyboard use", icon: Eye, stages: ["03-design", "04-build"] },
  { id: "i18n", name: "Translator", does: "Korean and English versions", icon: Translate, stages: ["04-build"] },
  { id: "security", name: "Security review", does: "logins, secrets, permissions", icon: ShieldCheck, stages: ["04-build", "05-deploy"] },
  { id: "seo", name: "SEO check", does: "titles, descriptions, sitemap", icon: MagnifyingGlass, stages: ["04-build", "05-deploy"] },
  { id: "speed", name: "Speed check", does: "page speed and image sizes", icon: Gauge, stages: ["05-deploy"] },
];

/** The build stage's own team: always there, so they can't be detached. */
const BUILT_IN: Record<string, { name: string; icon: Icon; apiOnly?: boolean }[]> = {
  "04-build": [
    { name: "Advisor", icon: Kanban },
    { name: "Developer", icon: Code },
    { name: "API developer", icon: Database, apiOnly: true },
    { name: "QA", icon: Bug },
  ],
};

const DEFAULT_HELPERS: Record<string, string[]> = { "03-design": ["photos"] };

interface Prefs {
  helpers: Record<string, string[]>;
  models: Record<string, Model>;
}

const storeKey = (id: string) => `gagesite:team-preview:${id}`;

function loadPrefs(id: string): Prefs {
  try {
    const raw = window.localStorage.getItem(storeKey(id));
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Prefs>;
      return { helpers: parsed.helpers ?? DEFAULT_HELPERS, models: parsed.models ?? {} };
    }
  } catch {
    /* private window or blocked storage: start from the defaults */
  }
  return { helpers: DEFAULT_HELPERS, models: {} };
}

function savePrefs(id: string, prefs: Prefs) {
  try {
    window.localStorage.setItem(storeKey(id), JSON.stringify(prefs));
  } catch {
    /* not saved: the view still works for this visit */
  }
}

type AgentState = "working" | "your_turn" | "done" | "waiting" | "skipped";

const STATE_LABEL: Record<AgentState, string> = {
  working: "Working",
  your_turn: "Your turn",
  done: "Done",
  waiting: "Waiting",
  skipped: "Skipped",
};

/** The first readable line of a chat reply, without Markdown marks. */
function firstLine(text: string): string {
  const line =
    text
      .split("\n")
      .map((l) => l.replace(/[#>*_`|]/g, "").replace(/^\s*[-\d.]+\s+/, "").trim())
      .find((l) => l.length > 3) ?? "";
  return line.length > 46 ? `${line.slice(0, 45).trimEnd()}…` : line;
}

function shortDate(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

interface AgentView {
  stage: StageInfo;
  look: AgentLook;
  state: AgentState;
  log: string[];
  badge: string | null;
}

export default function TeamBoard({ projectId }: { projectId: string }) {
  const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [messages, setMessages] = useState<Record<string, Message[]>>({});
  const [team, setTeam] = useState<TeamInfo | null>(null);
  const [setup, setSetup] = useState<BuildSetup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<Prefs>({ helpers: DEFAULT_HELPERS, models: {} });
  const [menu, setMenu] = useState<string | null>(null);

  useEffect(() => setPrefs(loadPrefs(projectId)), [projectId]);

  const refresh = useCallback(async () => {
    try {
      const d = await api.getProject(projectId);
      setDetail(d);
      const open = d.stages.filter((s) => s.status !== "locked");
      const lists = await Promise.all(open.map((s) => api.getMessages(projectId, s.key).catch(() => [])));
      setMessages(Object.fromEntries(open.map((s, i) => [s.key, lists[i]])));
      if (open.some((s) => s.key === "04-build")) {
        api.getTeam(projectId).then(setTeam).catch(() => undefined);
        api.getBuildSetup(projectId).then(setSetup).catch(() => undefined);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load the project");
    }
  }, [projectId]);

  useEffect(() => {
    refresh();
    const timer = window.setInterval(() => document.visibilityState === "visible" && refresh(), 8000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  // Close the add-helper menu on any click outside it.
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest("[data-helper-menu]")) setMenu(null);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menu]);

  const update = (next: Prefs) => {
    setPrefs(next);
    savePrefs(projectId, next);
  };
  const attach = (stage: string, helper: string) =>
    update({ ...prefs, helpers: { ...prefs.helpers, [stage]: [...(prefs.helpers[stage] ?? []), helper] } });
  const detach = (stage: string, helper: string) =>
    update({ ...prefs, helpers: { ...prefs.helpers, [stage]: (prefs.helpers[stage] ?? []).filter((h) => h !== helper) } });
  const setModel = (stage: string, model: Model) => update({ ...prefs, models: { ...prefs.models, [stage]: model } });
  const reset = () => update({ helpers: DEFAULT_HELPERS, models: {} });

  const agents: AgentView[] = useMemo(() => {
    if (!detail) return [];
    const skipped = new Set(detail.handled_by_brief ?? []);
    return detail.stages.map((stage, i) => {
      const look = AGENTS[stage.key] ?? { ...AGENTS["01-scope"], short: stage.title, name: stage.title, does: stage.description };
      const teamRunning = stage.key === "04-build" && team?.state === "running";
      let state: AgentState = "waiting";
      if (skipped.has(stage.key)) state = "skipped";
      else if (detail.active_run?.stage_key === stage.key || teamRunning) state = "working";
      else if (stage.status === "approved") state = "done";
      else if (stage.status === "active") state = "your_turn";

      const log: string[] = [];
      let badge: string | null = null;
      if (stage.key === "04-build" && team && team.tasks.length) {
        const passed = team.tasks.filter((t) => t.status === "passed").length;
        const bugs = team.tasks.reduce((n, t) => n + t.bugs.filter((b) => b.status === "open").length, 0);
        badge = `${passed}/${team.tasks.length} tasks`;
        log.push(`${passed} of ${team.tasks.length} tasks passed`);
        if (bugs) log.push(`${bugs} open bug${bugs === 1 ? "" : "s"}`);
        if (team.current?.title) log.push(`${team.current.role ?? "team"}: ${firstLine(team.current.title)}`);
      }
      const replies = (messages[stage.key] ?? []).filter((m) => m.role === "assistant");
      if (replies.length && !badge) badge = `${replies.length} repl${replies.length === 1 ? "y" : "ies"}`;
      for (const m of replies.slice(-(4 - log.length)).reverse()) {
        const line = firstLine(m.content);
        if (line && log.length < 3) log.push(line);
      }
      if (state === "done") log.push(`approved ${shortDate(stage.approved_at)}`);
      else if (state === "working") log.push("working…");
      else if (state === "your_turn") log.push("waiting for your reply");
      else if (state === "skipped") log.push("covered by the landing brief");
      else log.push(`starts after ${(AGENTS[detail.stages[i - 1]?.key]?.short ?? "the last stage").toLowerCase()}`);
      return { stage, look, state, log: log.slice(-4), badge };
    });
  }, [detail, messages, team]);

  if (error) {
    return (
      <main className="grid min-h-[100dvh] place-items-center px-4">
        <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger">{error}</p>
      </main>
    );
  }
  if (!detail) {
    return (
      <main className="mx-auto max-w-[1320px] animate-pulse px-4 py-6 md:px-6" aria-label="Loading the team">
        <div className="h-6 w-56 rounded bg-surface-2" />
        <div className="mt-5 h-[520px] rounded-3xl bg-surface-2" />
      </main>
    );
  }

  const current = agents.find((a) => a.state === "working") ?? agents.find((a) => a.state === "your_turn");
  const doneCount = agents.filter((a) => a.state === "done" || a.state === "skipped").length;
  const helperCount = Object.values(prefs.helpers).reduce((n, list) => n + list.length, 0);
  const isApi = setup?.setup === "api_service";

  return (
    <main className="mx-auto max-w-[1320px] overflow-x-hidden px-4 py-5 md:px-6 md:py-7">
      <header className="mb-5 flex flex-wrap items-center gap-3">
        <Link
          href={`/projects/${projectId}`}
          className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-sm text-muted hover:bg-surface-2 hover:text-ink"
        >
          <ArrowLeft size={14} /> Stages
        </Link>
        <div className="min-w-0">
          <h1 className="truncate font-display text-xl font-bold tracking-tight">{detail.project.name}</h1>
        </div>
        <span className="rounded-full border border-dashed border-line-strong px-2.5 py-0.5 text-xs text-muted">
          Team view · preview
        </span>
        <button
          type="button"
          onClick={reset}
          className="ml-auto inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs text-muted hover:bg-surface-2 hover:text-ink"
        >
          <ArrowCounterClockwise size={13} /> Reset helpers
        </button>
      </header>

      <TeamPanel
        projectId={projectId}
        detail={detail}
        agents={agents}
        current={current}
        doneCount={doneCount}
        helperCount={helperCount}
        prefs={prefs}
        isApi={isApi}
        menu={menu}
        setMenu={setMenu}
        attach={attach}
        detach={detach}
        setModel={setModel}
      />

      <Pipeline agents={agents} />

      <p className="mt-4 text-center text-xs text-faint">
        Helpers and models chosen here are a preview, kept in this browser only. The stages still run as before.
      </p>
    </main>
  );
}

/* ---------------------------------------------- the team ---------------------------------------------- */

function TeamPanel({
  projectId,
  detail,
  agents,
  current,
  doneCount,
  helperCount,
  prefs,
  isApi,
  menu,
  setMenu,
  attach,
  detach,
  setModel,
}: {
  projectId: string;
  detail: ProjectDetail;
  agents: AgentView[];
  current: AgentView | undefined;
  doneCount: number;
  helperCount: number;
  prefs: Prefs;
  isApi: boolean;
  menu: string | null;
  setMenu: (key: string | null) => void;
  attach: (stage: string, helper: string) => void;
  detach: (stage: string, helper: string) => void;
  setModel: (stage: string, model: Model) => void;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const lead = useRef<HTMLDivElement>(null);
  const cards = useRef<(HTMLDivElement | null)[]>([]);
  const [lines, setLines] = useState<{ d: string; x: number; y: number }[]>([]);

  // Curves from the lead down to each agent, measured from the real layout.
  const measure = useCallback(() => {
    const box = wrap.current?.getBoundingClientRect();
    const from = lead.current?.getBoundingClientRect();
    if (!box || !from) return;
    const sx = from.left + from.width / 2 - box.left;
    const sy = from.bottom - box.top;
    setLines(
      cards.current.map((el) => {
        if (!el) return { d: "", x: 0, y: 0 };
        const r = el.getBoundingClientRect();
        const ex = r.left + r.width / 2 - box.left;
        const ey = r.top - box.top;
        const mid = sy + (ey - sy) * 0.55;
        return { d: `M ${sx} ${sy} C ${sx} ${mid}, ${ex} ${sy + (ey - sy) * 0.35}, ${ex} ${ey}`, x: ex, y: ey };
      }),
    );
  }, []);

  useLayoutEffect(() => {
    measure();
    const observer = new ResizeObserver(measure);
    if (wrap.current) observer.observe(wrap.current);
    return () => observer.disconnect();
  }, [measure, agents.length]);

  const kind = detail.kind === "landing" ? "Landing page" : isApi ? "Website with its own API" : "Website";
  const scopeState = agents[0]?.state === "done" ? "scope agreed" : "agreeing the scope";

  return (
    <section
      className="relative rounded-[28px] border border-line bg-surface p-4 shadow-[0_30px_60px_-40px_rgba(14,27,44,0.35)] md:p-6"
      style={{
        backgroundImage:
          "radial-gradient(circle at 50% 0%, rgba(34,102,212,0.07), transparent 55%), radial-gradient(rgba(14,27,44,0.06) 1px, transparent 1px)",
        backgroundSize: "100% 100%, 18px 18px",
      }}
    >
      <div className="mb-4 flex items-center justify-between gap-3 text-[11px] font-semibold uppercase tracking-[0.14em]">
        <span className="inline-flex items-center gap-2 text-accent-ink">
          <span className="size-1.5 rounded-full bg-accent" /> The team
        </span>
        <span className="text-faint normal-case tracking-normal">
          1 lead · {agents.length} agents{helperCount ? ` · ${helperCount} helper${helperCount === 1 ? "" : "s"}` : ""}
        </span>
      </div>

      <div ref={wrap} className="relative">
        <svg className="pointer-events-none absolute inset-0 hidden h-full w-full overflow-visible lg:block" aria-hidden>
          {lines.map((line, i) => {
            const agent = agents[i];
            if (!agent || !line.d) return null;
            const live = agent.state === "working";
            const faded = agent.state === "waiting";
            return (
              <g key={agent.stage.key}>
                <path d={line.d} fill="none" stroke={agent.look.color} strokeOpacity={faded ? 0.18 : 0.45} strokeWidth={1.6} />
                {live && (
                  <path d={line.d} fill="none" stroke={agent.look.color} strokeWidth={2.2} strokeDasharray="6 10" strokeLinecap="round">
                    <animate attributeName="stroke-dashoffset" from="32" to="0" dur="0.9s" repeatCount="indefinite" />
                  </path>
                )}
              </g>
            );
          })}
        </svg>

        {/* Top row: the idea, the lead, and what's happening now. */}
        <div className="relative grid items-center gap-4 lg:grid-cols-[1fr_auto_1fr] lg:gap-8">
          <div className="rounded-2xl border border-line bg-surface/90 p-4 backdrop-blur">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#ec7a2f]">
              <Lightbulb size={14} weight="fill" /> Your idea
            </div>
            <p className="mt-1.5 font-display text-[17px] font-bold leading-snug tracking-tight">{detail.project.name}</p>
            <p className="mt-0.5 truncate text-sm text-muted">
              {kind} · {scopeState}
            </p>
          </div>

          <div ref={lead} className="flex flex-col items-center pb-1 text-center">
            <div className="relative grid size-[88px] place-items-center rounded-full bg-surface shadow-[0_0_0_8px_rgba(34,102,212,0.07),0_18px_40px_-18px_rgba(34,102,212,0.6)] ring-1 ring-line">
              {current?.state === "working" && (
                <span className="absolute inset-0 animate-ping rounded-full ring-2 ring-accent/25" aria-hidden />
              )}
              <Logo size={46} />
            </div>
            <p className="mt-3 font-display text-base font-bold tracking-tight">Gagesite lead</p>
            <p className="text-xs text-muted">
              Stage {Math.min(doneCount + 1, agents.length)} of {agents.length}
            </p>
          </div>

          <div className="rounded-2xl border border-line bg-surface/90 p-4 backdrop-blur">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[13px] font-semibold" style={{ color: current?.look.color ?? "var(--color-accent)" }}>
                /{current ? current.look.short.toLowerCase() : "done"}
              </span>
              <span className="text-[11px] text-faint">{current ? current.look.name : "all agents"}</span>
            </div>
            <p className="mt-1.5 font-display text-[17px] font-bold leading-snug tracking-tight">
              {!current
                ? "Everything is approved"
                : current.state === "working"
                  ? `${current.look.name} is working`
                  : `Waiting for you in ${current.stage.title}`}
            </p>
            {current && (
              <Link
                href={`/projects/${projectId}/${current.stage.key}`}
                className="mt-1 inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline"
              >
                Open {current.stage.title} <ArrowRight size={13} />
              </Link>
            )}
          </div>
        </div>

        {/* The agents. */}
        <div className="relative mt-8 grid gap-4 sm:grid-cols-2 lg:mt-16 lg:grid-cols-5 lg:gap-3.5">
          {agents.map((agent, i) => (
            <div key={agent.stage.key} ref={(el) => void (cards.current[i] = el)} className="relative min-w-0">
              {agent.badge && lines[i] && (
                <span
                  className="absolute -top-9 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-white shadow-sm lg:block"
                  style={{ background: agent.look.color, opacity: agent.state === "waiting" ? 0.5 : 1 }}
                >
                  {agent.badge}
                </span>
              )}
              <AgentCard
                projectId={projectId}
                agent={agent}
                helpers={prefs.helpers[agent.stage.key] ?? []}
                model={prefs.models[agent.stage.key] ?? "opus"}
                isApi={isApi}
                menuOpen={menu === agent.stage.key}
                toggleMenu={() => setMenu(menu === agent.stage.key ? null : agent.stage.key)}
                attach={(h) => {
                  attach(agent.stage.key, h);
                  setMenu(null);
                }}
                detach={(h) => detach(agent.stage.key, h)}
                setModel={(m) => setModel(agent.stage.key, m)}
              />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function AgentCard({
  projectId,
  agent,
  helpers,
  model,
  isApi,
  menuOpen,
  toggleMenu,
  attach,
  detach,
  setModel,
}: {
  projectId: string;
  agent: AgentView;
  helpers: string[];
  model: Model;
  isApi: boolean;
  menuOpen: boolean;
  toggleMenu: () => void;
  attach: (helper: string) => void;
  detach: (helper: string) => void;
  setModel: (model: Model) => void;
}) {
  const { look, stage, state } = agent;
  const IconMark = look.icon;
  const builtIn = (BUILT_IN[stage.key] ?? []).filter((m) => !m.apiOnly || isApi);
  const available = HELPERS.filter((h) => h.stages.includes(stage.key) && !helpers.includes(h.id));
  const dim = state === "waiting" || state === "skipped";

  return (
    <article
      className={`flex h-full flex-col overflow-hidden rounded-2xl border bg-surface transition-[transform,box-shadow] duration-300 hover:-translate-y-0.5 hover:shadow-[0_22px_40px_-28px_rgba(14,27,44,0.45)] ${
        state === "working" ? "shadow-[0_0_0_3px_var(--glow)]" : ""
      }`}
      style={{ borderColor: dim ? "var(--color-line)" : `${look.color}55`, ["--glow" as string]: `${look.color}26` }}
    >
      <div className="flex items-center justify-between px-3 py-2 text-white" style={{ background: dim ? `${look.color}99` : look.color }}>
        <span className="text-[11px] font-bold uppercase tracking-[0.14em]">{look.short}</span>
        <span className="grid size-5 place-items-center rounded-md bg-white/25 text-[11px] font-bold">{stage.order}</span>
      </div>

      <div className="flex flex-1 flex-col gap-3 p-3">
        <div className="flex items-start gap-2.5">
          <span
            className="grid size-10 shrink-0 place-items-center rounded-xl text-white"
            style={{ background: `linear-gradient(145deg, ${look.color}, ${look.color}bb)` }}
          >
            <IconMark size={20} weight="fill" />
          </span>
          <div className="min-w-0">
            <p className="font-display text-[15px] font-bold leading-tight tracking-tight">{look.does}</p>
            <p className="mt-0.5 truncate text-xs" style={{ color: look.color }}>
              {look.name}
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <StateChip state={state} color={look.color} />
          <ModelPicker model={model} setModel={setModel} color={look.color} />
        </div>

        <div className="rounded-xl bg-[#101826] px-2.5 py-2 font-mono text-[11px] leading-[1.7] text-[#cfe0f5]">
          {agent.log.map((line, i) => (
            <p key={i} className="truncate">
              <span style={{ color: look.color }}>&gt;</span> {line}
            </p>
          ))}
        </div>

        {/* Who works under this agent: the build team's own members, then attached helpers. */}
        <div className="flex flex-wrap gap-1.5">
          {builtIn.map((m) => (
            <span
              key={m.name}
              title="Part of this agent's team"
              className="inline-flex items-center gap-1 rounded-full border border-line bg-surface-2 px-2 py-0.5 text-[11px] text-muted"
            >
              <m.icon size={11} weight="bold" /> {m.name}
              <Lock size={9} className="text-faint" />
            </span>
          ))}
          {helpers.map((id) => {
            const h = HELPERS.find((x) => x.id === id);
            if (!h) return null;
            return (
              <span
                key={id}
                title={h.does}
                className="inline-flex items-center gap-1 rounded-full py-0.5 pl-2 pr-1 text-[11px] font-medium"
                style={{ background: look.soft, color: look.color }}
              >
                <h.icon size={11} weight="bold" /> {h.name}
                <button
                  type="button"
                  onClick={() => detach(id)}
                  aria-label={`Detach ${h.name}`}
                  className="grid size-4 place-items-center rounded-full hover:bg-white/80"
                >
                  <X size={9} weight="bold" />
                </button>
              </span>
            );
          })}
          {available.length > 0 && (
            <div className="relative" data-helper-menu>
              <button
                type="button"
                onClick={toggleMenu}
                aria-expanded={menuOpen}
                className="inline-flex items-center gap-1 rounded-full border border-dashed border-line-strong px-2 py-0.5 text-[11px] text-muted hover:border-current hover:text-ink"
              >
                <Plus size={10} weight="bold" /> Helper
              </button>
              {menuOpen && (
                <div
                  className="absolute left-0 top-full z-30 mt-1.5 w-60 rounded-xl border border-line bg-surface p-1.5 shadow-[0_20px_40px_-20px_rgba(14,27,44,0.45)]"
                  style={{ animation: "rise-in 160ms ease-out" }}
                >
                  <p className="px-2 pb-1 pt-0.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">Attach a helper</p>
                  {available.map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => attach(h.id)}
                      className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-surface-2"
                    >
                      <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md" style={{ background: look.soft, color: look.color }}>
                        <h.icon size={13} weight="bold" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[13px] font-medium text-ink">{h.name}</span>
                        <span className="block text-[11px] text-muted">{h.does}</span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <Link
          href={`/projects/${projectId}/${stage.key}`}
          className="mt-auto inline-flex items-center gap-1 self-start text-xs font-medium text-muted hover:text-ink"
        >
          <ClipboardText size={12} /> Open {stage.title}
        </Link>
      </div>
    </article>
  );
}

function StateChip({ state, color }: { state: AgentState; color: string }) {
  const strong = state === "working" || state === "your_turn";
  return (
    <span
      className="inline-flex items-center gap-1.5 self-start whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold"
      style={
        strong
          ? { background: `${color}1f`, color }
          : { background: "var(--color-surface-2)", color: state === "done" ? "var(--color-ink)" : "var(--color-faint)" }
      }
    >
      <span
        className={`size-1.5 rounded-full ${state === "working" ? "animate-pulse" : ""}`}
        style={{ background: state === "done" ? "#1c9b62" : strong ? color : "var(--color-line-strong)" }}
      />
      {STATE_LABEL[state]}
    </span>
  );
}

function ModelPicker({ model, setModel, color }: { model: Model; setModel: (m: Model) => void; color: string }) {
  return (
    <div className="flex rounded-lg bg-surface-2 p-0.5" role="group" aria-label="Model">
      {(["opus", "sonnet", "haiku"] as Model[]).map((m) => (
        <button
          key={m}
          type="button"
          onClick={() => setModel(m)}
          aria-pressed={model === m}
          className="flex-1 rounded-md px-1 py-0.5 text-[10px] font-semibold capitalize transition-colors"
          style={model === m ? { background: "var(--color-surface)", color, boxShadow: "0 1px 2px rgba(14,27,44,0.12)" } : { color: "var(--color-faint)" }}
        >
          {m}
        </button>
      ))}
    </div>
  );
}

/* --------------------------------------------- the pipeline --------------------------------------------- */

function Pipeline({ agents }: { agents: AgentView[] }) {
  const finished = agents.filter((a) => a.state === "done" || a.state === "skipped").length;
  const currentIndex = agents.findIndex((a) => a.state === "working" || a.state === "your_turn");
  const reach = currentIndex >= 0 ? currentIndex : finished >= agents.length ? agents.length - 1 : 0;
  const span = Math.max(agents.length - 1, 1);
  const fill = (reach / span) * 100;
  const current = currentIndex >= 0 ? agents[currentIndex] : null;

  return (
    <section className="mt-5 rounded-[24px] border border-line bg-surface px-4 pb-5 pt-4 md:px-6">
      <div className="mb-6 flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.14em]">
        <span className="inline-flex items-center gap-2 text-accent-ink">
          <span className="size-1.5 rounded-full bg-accent" /> Build pipeline
        </span>
        <span className="font-mono normal-case tracking-normal text-faint">
          {finished} / {agents.length}
        </span>
      </div>

      <div className="relative mx-3 h-16 md:mx-8">
        <div className="absolute left-0 right-0 top-[22px] h-1.5 rounded-full bg-surface-2" />
        <div
          className="absolute left-0 top-[22px] h-1.5 rounded-full transition-[width] duration-700"
          style={{
            width: `${fill}%`,
            background: `linear-gradient(90deg, ${agents
              .slice(0, reach + 1)
              .map((a) => a.look.color)
              .join(", ")}${reach === 0 ? `, ${agents[0]?.look.color}` : ""})`,
          }}
        />
        {agents.map((agent, i) => {
          const left = (i / span) * 100;
          const reached = i <= reach;
          const isCurrent = agent === current;
          return (
            <div key={agent.stage.key} className="absolute top-0 flex -translate-x-1/2 flex-col items-center" style={{ left: `${left}%` }}>
              {isCurrent && (
                <span
                  className="absolute -top-7 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-white shadow-sm"
                  style={{ background: agent.look.color }}
                >
                  {agent.badge ?? STATE_LABEL[agent.state]}
                </span>
              )}
              <span
                className={`relative grid size-[50px] place-items-center rounded-full border-[3px] bg-surface transition-colors ${isCurrent ? "shadow-[0_0_0_6px_var(--ring)]" : ""}`}
                style={{
                  borderColor: reached ? agent.look.color : "var(--color-line)",
                  ["--ring" as string]: `${agent.look.color}22`,
                }}
              >
                <span
                  className="grid size-[30px] place-items-center rounded-full"
                  style={{ background: reached ? agent.look.soft : "var(--color-surface-2)", color: reached ? agent.look.color : "var(--color-faint)" }}
                >
                  <agent.look.icon size={15} weight="bold" />
                </span>
              </span>
              <span
                className="mt-1.5 text-[10px] font-bold uppercase tracking-[0.14em]"
                style={{ color: reached ? agent.look.color : "var(--color-faint)" }}
              >
                {agent.look.short}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
