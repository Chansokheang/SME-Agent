"use client";

import { Check } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { type AgentView, STATE_LABEL } from "./agents";

/** The five stages on one track, filled up to where the project is. A node opens its stage. */
export default function Pipeline({ agents, onOpenStage }: { agents: AgentView[]; onOpenStage: (key: string) => void }) {
  const finished = agents.filter((a) => a.state === "done" || a.state === "skipped").length;
  const currentIndex = agents.findIndex((a) => a.state === "working" || a.state === "your_turn");
  const reach = currentIndex >= 0 ? currentIndex : finished >= agents.length ? agents.length - 1 : 0;
  const span = Math.max(agents.length - 1, 1);
  const current = currentIndex >= 0 ? agents[currentIndex] : null;
  // Fill from empty on first show, so the progress reads as movement.
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const t = window.setTimeout(() => setShown((reach / span) * 100), 150);
    return () => window.clearTimeout(t);
  }, [reach, span]);
  const colors = agents.slice(0, reach + 1).map((a) => a.look.color);

  return (
    <section className="mt-5 rounded-[24px] border border-line bg-surface px-4 pb-4 pt-4 md:px-6">
      <div className="mb-9 flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.14em]">
        <span className="inline-flex items-center gap-2 text-accent-ink">
          <span className="size-1.5 rounded-full bg-accent" /> Build pipeline
        </span>
        <span className="font-mono normal-case tracking-normal text-faint">
          {finished} / {agents.length}
        </span>
      </div>

      <div className="relative mx-5 h-[76px] md:mx-10">
        <div className="absolute left-0 right-0 top-[23px] h-1.5 rounded-full bg-surface-2" />
        <div
          className="absolute left-0 top-[23px] h-1.5 overflow-hidden rounded-full transition-[width] duration-[1400ms] ease-out"
          style={{ width: `${shown}%`, background: `linear-gradient(90deg, ${colors.length > 1 ? colors.join(", ") : `${colors[0]}, ${colors[0]}`})` }}
        >
          <span className="absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/70 to-transparent" style={{ animation: "shimmer 2.6s ease-in-out infinite" }} />
        </div>
        {agents.map((agent, i) => {
          const reached = i <= reach;
          const isCurrent = agent === current;
          const done = agent.state === "done" || agent.state === "skipped";
          return (
            <button
              key={agent.stage.key}
              type="button"
              onClick={() => onOpenStage(agent.stage.key)}
              className="group absolute top-0 flex -translate-x-1/2 flex-col items-center"
              style={{ left: `${(i / span) * 100}%` }}
              aria-label={`Open ${agent.stage.title}`}
            >
              {isCurrent && (
                <span
                  className="absolute -top-8 whitespace-nowrap rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold text-white shadow-sm"
                  style={{ background: agent.look.color, animation: "rise-in 400ms 900ms backwards ease-out" }}
                >
                  {agent.badge ?? STATE_LABEL[agent.state]}
                </span>
              )}
              <span className="relative grid size-[52px] place-items-center">
                {isCurrent && (
                  <span className="absolute inset-0 animate-ping rounded-full opacity-40" style={{ background: agent.look.color, animationDuration: "2s" }} />
                )}
                <span
                  className="relative grid size-[52px] place-items-center rounded-full border-[3px] bg-surface transition-[transform,border-color] duration-500 group-hover:scale-110"
                  style={{ borderColor: reached ? agent.look.color : "var(--color-line)", transitionDelay: `${i * 220}ms` }}
                >
                  <span
                    className="grid size-[32px] place-items-center rounded-full transition-colors duration-500"
                    style={{
                      background: done ? agent.look.color : reached ? agent.look.soft : "var(--color-surface-2)",
                      color: done ? "white" : reached ? agent.look.color : "var(--color-faint)",
                      transitionDelay: `${i * 220}ms`,
                    }}
                  >
                    {done ? <Check size={15} weight="bold" /> : <agent.look.icon size={15} weight="bold" />}
                  </span>
                </span>
              </span>
              <span
                className="mt-1.5 text-[10px] font-bold uppercase tracking-[0.14em]"
                style={{ color: reached ? agent.look.color : "var(--color-faint)" }}
              >
                {agent.look.short}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
