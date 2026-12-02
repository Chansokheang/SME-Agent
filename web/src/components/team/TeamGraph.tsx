"use client";

import { ArrowUUpLeft, DotsSixVertical, Lightbulb, Plus, Trash } from "@phosphor-icons/react";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import Logo from "@/components/Logo";
import type { ProjectDetail } from "@/lib/api";
import AgentCard from "./AgentCard";
import { type AgentView, HELPERS, type Prefs } from "./agents";

interface Line {
  d: string;
  /** Where the line's label sits (the curve's middle). */
  mx: number;
  my: number;
}

/** A point on the cubic curve from (sx,sy) to (ex,ey) used for every line. */
function curve(sx: number, sy: number, ex: number, ey: number): Line {
  const c1y = sy + (ey - sy) * 0.6;
  const c2y = sy + (ey - sy) * 0.3;
  const t = 0.5;
  const u = 1 - t;
  const mx = u * u * u * sx + 3 * u * u * t * sx + 3 * u * t * t * ex + t * t * t * ex;
  const my = u * u * u * sy + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * ey;
  return { d: `M ${sx} ${sy} C ${sx} ${c1y}, ${ex} ${c2y}, ${ex} ${ey}`, mx, my };
}

export default function TeamGraph({
  detail,
  agents,
  prefs,
  idea,
  isApi,
  offTeam,
  onOpenStage,
  onOpenAgent,
  attach,
  detach,
  onAddAgent,
  onDetachAgent,
  onReattachAgent,
  onDeleteAgent,
}: {
  detail: ProjectDetail;
  agents: AgentView[];
  offTeam: AgentView[];
  onAddAgent: () => void;
  onDetachAgent: (key: string) => void;
  onReattachAgent: (key: string) => void;
  onDeleteAgent: (id: string) => void;
  prefs: Prefs;
  idea: string | null;
  isApi: boolean;
  onOpenStage: (key: string) => void;
  onOpenAgent: (key: string) => void;
  attach: (stage: string, helper: string) => void;
  detach: (stage: string, helper: string) => void;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const lead = useRef<HTMLDivElement>(null);
  const cards = useRef<(HTMLDivElement | null)[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [dragging, setDragging] = useState<string | null>(null);

  // The lines are measured from the real layout, so they follow any screen width.
  const measure = useCallback(() => {
    const box = wrap.current?.getBoundingClientRect();
    const from = lead.current?.getBoundingClientRect();
    if (!box || !from) return;
    const sx = from.left + from.width / 2 - box.left;
    const sy = from.bottom - box.top + 4;
    setLines(
      cards.current.map((el) => {
        if (!el) return { d: "", mx: 0, my: 0 };
        const r = el.getBoundingClientRect();
        return curve(sx, sy, r.left + r.width / 2 - box.left, r.top - box.top);
      }),
    );
  }, []);

  useLayoutEffect(() => {
    measure();
    const observer = new ResizeObserver(measure);
    if (wrap.current) observer.observe(wrap.current);
    return () => observer.disconnect();
  }, [measure, agents.length]);

  const working = agents.find((a) => a.state === "working");
  const current = working ?? agents.find((a) => a.state === "your_turn");
  const finished = agents.filter((a) => a.state === "done" || a.state === "skipped").length;
  const helperCount = Object.values(prefs.helpers).reduce((n, l) => n + l.length, 0);
  const kind = detail.kind === "landing" ? "Landing page" : isApi ? "Website + its own API" : "Website";
  const ring = `conic-gradient(${agents.map((a) => a.look.color).join(", ")}, ${agents[0]?.look.color ?? "#2266d4"})`;
  const dragged = HELPERS.find((h) => h.id === dragging);

  return (
    <section
      className="relative rounded-[28px] border border-line bg-surface p-4 shadow-[0_30px_60px_-40px_rgba(14,27,44,0.35)] md:p-6"
      style={{
        backgroundImage:
          "radial-gradient(circle at 50% 0%, rgba(34,102,212,0.08), transparent 55%), radial-gradient(rgba(14,27,44,0.07) 1px, transparent 1px)",
        backgroundSize: "100% 100%, 18px 18px",
      }}
    >
      <div className="mb-4 flex items-center justify-between gap-3 text-[11px] font-semibold uppercase tracking-[0.14em]">
        <span className="inline-flex items-center gap-2 text-accent-ink">
          <span className="size-1.5 rounded-full bg-accent" /> The team
        </span>
        <span className="font-mono normal-case tracking-normal text-faint">
          1 lead · {agents.length} agents{helperCount ? ` · ${helperCount} helper${helperCount === 1 ? "" : "s"}` : ""}
        </span>
      </div>

      <div ref={wrap} className="relative">
        <svg className="pointer-events-none absolute inset-0 hidden h-full w-full overflow-visible lg:block" aria-hidden>
          {lines.map((line, i) => {
            const agent = agents[i];
            if (!agent || !line.d) return null;
            const { color } = agent.look;
            const live = agent.state === "working";
            const quiet = agent.state === "waiting" || agent.state === "skipped";
            return (
              <g key={agent.stage.key}>
                <path d={line.d} fill="none" stroke={color} strokeOpacity={quiet ? 0.16 : 0.42} strokeWidth={1.6} />
                {live && (
                  <path d={line.d} fill="none" stroke={color} strokeWidth={2.4} strokeDasharray="5 9" strokeLinecap="round">
                    <animate attributeName="stroke-dashoffset" from="28" to="0" dur="0.8s" repeatCount="indefinite" />
                  </path>
                )}
                {/* Messages travelling from the lead: a stream while working, now and then otherwise. */}
                {!quiet &&
                  (live ? [0, 0.55, 1.1] : [i * 0.7]).map((begin) => (
                    <circle key={begin} r={live ? 3.6 : 2.8} fill={color} opacity={live ? 1 : 0.75}>
                      <animateMotion dur={live ? "1.65s" : "4.2s"} begin={`${begin}s`} repeatCount="indefinite" path={line.d} />
                    </circle>
                  ))}
              </g>
            );
          })}
        </svg>

        {/* Labels on the lines, like "+12 tasks". */}
        {lines.map((line, i) => {
          const agent = agents[i];
          if (!agent?.badge || !line.d) return null;
          const quiet = agent.state === "waiting" || agent.state === "skipped";
          return (
            <span
              key={agent.stage.key}
              className="absolute z-10 hidden -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full border-2 border-surface px-2.5 py-0.5 font-mono text-[11px] font-semibold text-white shadow-sm lg:block"
              style={{ left: line.mx, top: line.my, background: agent.look.color, opacity: quiet ? 0.45 : 1 }}
            >
              {agent.badge}
            </span>
          );
        })}

        {/* Top row: your idea, the lead, and what's happening now. */}
        <div className="relative grid items-center gap-4 lg:grid-cols-[1fr_auto_1fr] lg:gap-10">
          <div className="rounded-2xl border border-line bg-surface/90 p-4 shadow-[0_10px_30px_-24px_rgba(14,27,44,0.5)] backdrop-blur">
            <div className="flex items-center gap-2.5">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#fff3e9] text-[#ec7a2f]">
                <Lightbulb size={17} weight="fill" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#ec7a2f]">Your idea</p>
                <p className="truncate text-xs text-muted">{kind}</p>
              </div>
            </div>
            <p className="mt-2.5 line-clamp-2 font-display text-[17px] font-bold leading-snug tracking-tight">
              {idea ?? detail.project.name}
            </p>
          </div>

          <div ref={lead} className="flex flex-col items-center text-center">
            <div className="relative grid size-[116px] place-items-center">
              <span
                className="absolute inset-0 rounded-full opacity-90"
                style={{ background: ring, animation: working ? "orbit 6s linear infinite" : "orbit 40s linear infinite" }}
                aria-hidden
              />
              <span className="absolute inset-[4px] rounded-full bg-surface" aria-hidden />
              <span
                className="absolute -inset-3 rounded-full opacity-60 blur-xl"
                style={{ background: ring }}
                aria-hidden
              />
              <span className="relative grid size-[96px] place-items-center rounded-full bg-surface shadow-[inset_0_0_0_1px_var(--color-line)]">
                <Logo size={52} />
              </span>
            </div>
            <p className="mt-3 font-display text-lg font-bold tracking-tight">Gagesite lead</p>
            <p className="font-mono text-xs text-muted">
              stage {Math.min(finished + 1, agents.length)} of {agents.length}
            </p>
          </div>

          <button
            type="button"
            onClick={() => current && onOpenStage(current.stage.key)}
            disabled={!current}
            className="group rounded-2xl border border-line bg-surface/90 p-4 text-left shadow-[0_10px_30px_-24px_rgba(14,27,44,0.5)] backdrop-blur transition hover:border-line-strong"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-2xl font-bold leading-none" style={{ color: current?.look.color ?? "var(--color-accent)" }}>
                /{current ? current.look.short.toLowerCase() : "ship"}
              </span>
              <span className="text-[11px] text-faint">by {current ? current.look.name : "the team"}</span>
            </div>
            <p className="mt-2.5 font-mono text-[15px] font-semibold text-ink">
              {!current ? "all stages approved" : current.state === "working" ? `${current.look.does}…` : "your turn: reply or approve"}
              <span className="ml-0.5 inline-block h-4 w-[7px] translate-y-0.5 bg-ink" style={{ animation: "caret-blink 1s steps(1) infinite" }} />
            </p>
            {current && <p className="mt-1 text-xs text-accent group-hover:underline">Open {current.stage.title}</p>}
          </button>
        </div>

        {/* The agents. */}
        <div
          className="relative mt-8 grid gap-4 sm:grid-cols-2 lg:mt-20 lg:gap-3.5 lg:[grid-template-columns:repeat(var(--cols),minmax(0,1fr))]"
          style={{ ["--cols" as string]: Math.min(agents.length + 1, 7) }}
        >
          {agents.map((agent, i) => {
            // Added agents take any helper; the five stages take the helpers made for them.
            const fits = dragged ? Boolean(agent.custom) || dragged.stages.includes(agent.stage.key) : false;
            return (
              <div key={agent.stage.key} ref={(el) => void (cards.current[i] = el)} className="relative min-w-0">
                <AgentCard
                  agent={agent}
                  index={i}
                  helpers={prefs.helpers[agent.stage.key] ?? []}
                  model={prefs.models[agent.stage.key] ?? "opus"}
                  isApi={isApi}
                  drop={dragged ? (fits ? "fits" : "no") : "none"}
                  onDropHelper={(id) => attach(agent.stage.key, id)}
                  onOpenStage={() => onOpenStage(agent.stage.key)}
                  onOpenAgent={() => onOpenAgent(agent.stage.key)}
                  detach={(id) => detach(agent.stage.key, id)}
                  onDetachAgent={() => onDetachAgent(agent.stage.key)}
                />
              </div>
            );
          })}
          <button
            type="button"
            onClick={onAddAgent}
            className="group flex min-h-[180px] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line-strong bg-surface/60 p-4 text-center text-muted transition hover:border-accent hover:bg-accent-soft/40 hover:text-accent-ink"
            style={{ animation: `rise-in 520ms ${agents.length * 90}ms backwards cubic-bezier(.2,.8,.2,1)` }}
          >
            <span className="grid size-11 place-items-center rounded-full border border-dashed border-current transition-transform group-hover:rotate-90">
              <Plus size={18} weight="bold" />
            </span>
            <span className="font-display text-[15px] font-bold tracking-tight text-ink">Add an agent</span>
            <span className="text-xs">A writer, tester, marketer, or your own</span>
          </button>
        </div>
      </div>

      {/* Agents taken off the team: put them back, or delete the ones you added. */}
      {offTeam.length > 0 && (
        <div className="mt-6 rounded-2xl border border-line bg-surface-2/60 p-3">
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Off the team</p>
            <p className="text-xs text-faint">Detached agents keep their work and settings</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {offTeam.map((agent) => (
              <span
                key={agent.stage.key}
                className="inline-flex items-center gap-2 rounded-xl border border-line bg-surface py-1.5 pl-1.5 pr-1.5 text-xs"
                style={{ animation: "rise-in 240ms ease-out" }}
              >
                <span className="grid size-6 place-items-center rounded-lg text-white opacity-70" style={{ background: agent.look.color }}>
                  <agent.look.icon size={13} weight="fill" />
                </span>
                <span className="font-medium text-muted line-through decoration-faint/60">{agent.look.name}</span>
                <button
                  type="button"
                  onClick={() => onReattachAgent(agent.stage.key)}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold hover:bg-surface-2"
                  style={{ color: agent.look.color }}
                >
                  <ArrowUUpLeft size={12} weight="bold" /> Attach
                </button>
                {agent.custom && (
                  <button
                    type="button"
                    onClick={() => onDeleteAgent(agent.stage.key)}
                    aria-label={`Delete ${agent.look.name}`}
                    className="grid size-6 place-items-center rounded-lg text-faint hover:bg-danger-soft hover:text-danger"
                  >
                    <Trash size={12} />
                  </button>
                )}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Helpers to drag onto an agent. */}
      <div className="mt-6 rounded-2xl border border-dashed border-line-strong bg-surface-2/60 p-3">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Helper library</p>
          <p className="text-xs text-faint">
            {dragged ? `Drop ${dragged.name} on a highlighted agent` : "Drag a helper onto an agent, or use the agent's settings"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {HELPERS.map((h) => (
            <span
              key={h.id}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData("text/gagesite-helper", h.id);
                e.dataTransfer.effectAllowed = "copy";
                setDragging(h.id);
              }}
              onDragEnd={() => setDragging(null)}
              title={`${h.does}. Works with: ${h.stages.map((s) => agents.find((a) => a.stage.key === s)?.look.name ?? s).join(", ")}`}
              className="inline-flex cursor-grab select-none items-center gap-1.5 rounded-xl border border-line bg-surface py-1.5 pl-1.5 pr-3 text-xs shadow-[0_1px_2px_rgba(14,27,44,0.06)] transition hover:-translate-y-0.5 hover:border-line-strong active:cursor-grabbing"
            >
              <DotsSixVertical size={13} className="text-faint" />
              <span className="flex -space-x-1">
                {h.stages.map((s) => (
                  <span
                    key={s}
                    className="size-2 rounded-full ring-2 ring-surface"
                    style={{ background: agents.find((a) => a.stage.key === s)?.look.color }}
                  />
                ))}
              </span>
              <h.icon size={13} weight="bold" className="text-muted" />
              <span className="font-medium text-ink">{h.name}</span>
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
