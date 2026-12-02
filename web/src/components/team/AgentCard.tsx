"use client";

import { ArrowSquareOut, GearSix, LinkBreak, Lock, X } from "@phosphor-icons/react";
import { useState } from "react";
import { type AgentState, type AgentView, BUILT_IN, helperById, type Model, STATE_LABEL } from "./agents";

const MODEL_LABEL: Record<Model, string> = { opus: "Opus", sonnet: "Sonnet", haiku: "Haiku" };

export default function AgentCard({
  agent,
  index,
  helpers,
  model,
  isApi,
  drop,
  onDropHelper,
  onOpenStage,
  onOpenAgent,
  detach,
  onDetachAgent,
}: {
  onDetachAgent: () => void;
  agent: AgentView;
  index: number;
  helpers: string[];
  model: Model;
  isApi: boolean;
  /** While a helper is being dragged: whether it can work under this agent. */
  drop: "none" | "fits" | "no";
  onDropHelper: (id: string) => void;
  onOpenStage: () => void;
  onOpenAgent: () => void;
  detach: (id: string) => void;
}) {
  const { look, stage, state } = agent;
  const [over, setOver] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const IconMark = look.icon;
  const builtIn = (BUILT_IN[stage.key] ?? []).filter((m) => !m.apiOnly || isApi);
  const quiet = state === "waiting" || state === "skipped";
  const live = state === "working";

  return (
    <article
      onDragOver={(e) => {
        if (drop !== "fits") return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false);
        const id = e.dataTransfer.getData("text/gagesite-helper");
        if (id && drop === "fits") onDropHelper(id);
      }}
      className="group/card relative flex h-full flex-col overflow-hidden rounded-2xl border bg-surface transition-[transform,box-shadow,opacity,border-color] duration-300 hover:-translate-y-1 hover:shadow-[0_24px_44px_-28px_rgba(14,27,44,0.5)]"
      style={{
        borderColor: over || drop === "fits" ? look.color : quiet ? "var(--color-line)" : `${look.color}55`,
        borderStyle: drop === "fits" ? "dashed" : "solid",
        opacity: drop === "no" ? 0.4 : 1,
        transform: over ? "translateY(-4px) scale(1.02)" : undefined,
        animation: `rise-in 520ms ${index * 90}ms backwards cubic-bezier(.2,.8,.2,1)${live ? ", glow-pulse 2.2s ease-in-out infinite" : ""}`,
        ["--glow" as string]: `${look.color}24`,
        ["--glow-strong" as string]: `${look.color}66`,
      }}
    >
      <div
        className="flex items-center justify-between px-3 py-2 text-white"
        style={{ background: quiet ? `linear-gradient(90deg, ${look.color}88, ${look.color}66)` : `linear-gradient(90deg, ${look.color}, ${look.color}d0)` }}
      >
        <span className="text-[11px] font-bold uppercase tracking-[0.16em]">{look.short}</span>
        <span className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setConfirming(true)}
            aria-label={`Take ${look.name} off the team`}
            title="Detach from the team"
            className="grid size-5 place-items-center rounded-md bg-white/0 text-white/80 opacity-100 transition hover:bg-white/25 hover:text-white lg:opacity-0 lg:group-hover/card:opacity-100 lg:focus-visible:opacity-100"
          >
            <LinkBreak size={12} weight="bold" />
          </button>
          <span className="grid min-w-5 place-items-center rounded-md bg-white/25 px-1 text-[11px] font-bold">{stage.order}</span>
        </span>
      </div>

      {confirming && (
        <div
          className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-surface/95 p-4 text-center backdrop-blur-sm"
          style={{ animation: "overlay-in 140ms ease-out" }}
        >
          <span className="grid size-10 place-items-center rounded-full" style={{ background: look.soft, color: look.color }}>
            <LinkBreak size={18} weight="bold" />
          </span>
          <p className="text-sm font-semibold">Take {look.name} off the team?</p>
          <p className="text-xs text-muted">
            {agent.custom
              ? "You can attach it again from Off the team."
              : "Its work stays. Later agents build on it, so attach it again before they run."}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setConfirming(false);
                onDetachAgent();
              }}
              className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white"
              style={{ background: look.color }}
            >
              Detach
            </button>
            <button type="button" onClick={() => setConfirming(false)} className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium">
              Keep
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-1 flex-col gap-3 p-3">
        <button type="button" onClick={onOpenStage} className="flex items-start gap-2.5 text-left">
          <span
            className="grid size-11 shrink-0 place-items-center rounded-xl text-white shadow-[0_8px_16px_-10px_var(--glow-strong)]"
            style={{ background: `linear-gradient(145deg, ${look.color}, ${look.color}aa)` }}
          >
            <IconMark size={21} weight="fill" />
          </span>
          <span className="min-w-0">
            <span className="block font-display text-[15px] font-bold leading-tight tracking-tight text-ink">{look.does}</span>
            <span className="mt-0.5 block truncate text-xs" style={{ color: look.color }}>
              {look.name} · {MODEL_LABEL[model]}
            </span>
          </span>
        </button>

        <StateChip state={state} color={look.color} />

        <button
          type="button"
          onClick={onOpenStage}
          className="rounded-xl bg-[#0f1724] px-2.5 py-2 text-left font-mono text-[11px] leading-[1.75] text-[#cfe0f5] ring-1 ring-black/5 transition hover:ring-2"
          style={{ ["--tw-ring-color" as string]: `${look.color}66` }}
          aria-label={`Open ${stage.title}`}
        >
          {agent.log.map((line, i) => (
            <span key={i} className="block truncate">
              <span style={{ color: look.color }}>&gt;</span> {line}
              {live && i === agent.log.length - 1 && (
                <span className="ml-0.5 inline-block h-3 w-[6px] translate-y-0.5" style={{ background: look.color, animation: "caret-blink 1s steps(1) infinite" }} />
              )}
            </span>
          ))}
        </button>

        <div className="flex flex-wrap gap-1.5">
          {builtIn.map((m) => (
            <span
              key={m.name}
              title="Part of this agent's own team"
              className="inline-flex items-center gap-1 rounded-full border border-line bg-surface-2 px-2 py-0.5 text-[11px] text-muted"
            >
              <m.icon size={11} weight="bold" /> {m.name}
              <Lock size={9} className="text-faint" />
            </span>
          ))}
          {helpers.map((id) => {
            const h = helperById(id);
            if (!h) return null;
            return (
              <span
                key={id}
                title={h.does}
                className="inline-flex items-center gap-1 rounded-full py-0.5 pl-2 pr-1 text-[11px] font-medium"
                style={{ background: look.soft, color: look.color, animation: "rise-in 240ms ease-out" }}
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
          {drop === "fits" && (
            <span className="rounded-full border border-dashed px-2 py-0.5 text-[11px]" style={{ borderColor: look.color, color: look.color }}>
              Drop here
            </span>
          )}
        </div>

        <div className="mt-auto flex items-center justify-between gap-2 border-t border-line pt-2">
          <button
            type="button"
            onClick={onOpenStage}
            className="inline-flex items-center gap-1 text-xs font-medium text-muted transition hover:text-ink"
          >
            <ArrowSquareOut size={12} /> Open
          </button>
          <button
            type="button"
            onClick={onOpenAgent}
            aria-label={`${look.name} settings`}
            className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs text-muted transition hover:bg-surface-2 hover:text-ink"
          >
            <GearSix size={14} /> Customize
          </button>
        </div>
      </div>
    </article>
  );
}

export function StateChip({ state, color }: { state: AgentState; color: string }) {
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
