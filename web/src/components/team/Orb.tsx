"use client";

import { type Icon } from "@phosphor-icons/react";
import { useId } from "react";
import { type AgentState, STATE_LABEL } from "./agents";

/**
 * A bot's face: a soft, fuzzy character in the bot's colour, wearing its job's icon as a badge.
 * Its eyes tell the state: looking around while it works, wide when it needs you, smiling when
 * it's done, sleepy when it isn't wired in or waits for its turn.
 */
export function OrbFace({
  color,
  icon: IconMark,
  state,
  size = 96,
  selected = false,
}: {
  color: string;
  icon: Icon;
  state: AgentState;
  size?: number;
  selected?: boolean;
}) {
  const id = useId().replace(/:/g, "");
  const sleepy = state === "new" || state === "skipped";
  const bumps = 18;
  return (
    <span className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      {selected && (
        <span className="absolute -inset-1 rounded-full blur-md" style={{ background: `${color}55` }} aria-hidden />
      )}
      <svg
        viewBox="0 0 64 64"
        width={size}
        height={size}
        className="relative overflow-visible"
        style={{ animation: state === "working" ? "bot-bob 1.6s ease-in-out infinite" : undefined }}
        aria-hidden
      >
        <defs>
          <radialGradient id={`body-${id}`} cx="36%" cy="30%" r="75%">
            <stop offset="0%" stopColor="#fff" stopOpacity="0.38" />
            <stop offset="55%" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
        </defs>
        {/* fuzzy body */}
        <g fill={color} opacity={sleepy ? 0.55 : 1}>
          <circle cx="32" cy="33" r="24" />
          {Array.from({ length: bumps }, (_, i) => {
            const a = (i / bumps) * Math.PI * 2;
            return <circle key={i} cx={32 + Math.cos(a) * 24} cy={33 + Math.sin(a) * 24} r="4.6" />;
          })}
        </g>
        <circle cx="32" cy="33" r="27" fill={`url(#body-${id})`} />
        {/* cheeks */}
        <circle cx="19" cy="41" r="3.4" fill="#fff" opacity="0.22" />
        <circle cx="45" cy="41" r="3.4" fill="#fff" opacity="0.22" />
        {/* eyes */}
        {state === "done" ? (
          <g fill="none" stroke="#0e1b2c" strokeWidth="2.6" strokeLinecap="round">
            <path d="M20 33 q5 -6 10 0" />
            <path d="M34 33 q5 -6 10 0" />
          </g>
        ) : sleepy || state === "waiting" ? (
          <g fill="none" stroke="#0e1b2c" strokeWidth="2.6" strokeLinecap="round">
            <path d={sleepy ? "M20 33 h9" : "M20 32 q5 4 10 0"} />
            <path d={sleepy ? "M35 33 h9" : "M34 32 q5 4 10 0"} />
          </g>
        ) : (
          <g style={{ animation: "bot-blink 4.2s ease-in-out infinite", transformBox: "fill-box", transformOrigin: "center" }}>
            <ellipse cx="25" cy="31" rx={state === "your_turn" ? 6.4 : 5.6} ry={state === "your_turn" ? 7.4 : 6.6} fill="#fff" />
            <ellipse cx="39" cy="31" rx={state === "your_turn" ? 6.4 : 5.6} ry={state === "your_turn" ? 7.4 : 6.6} fill="#fff" />
            <g fill="#0e1b2c">
              <circle cx="26" cy="32.5" r="2.9" />
              <circle cx="40" cy="32.5" r="2.9" />
              {state === "working" && (
                <animateTransform attributeName="transform" type="translate" values="-2 0; 2 0; 2 0; -2 0; -2 0" dur="3s" repeatCount="indefinite" />
              )}
            </g>
            <circle cx="27.4" cy="30.6" r="1" fill="#fff" />
            <circle cx="41.4" cy="30.6" r="1" fill="#fff" />
          </g>
        )}
        {/* mouth */}
        {state === "your_turn" ? (
          <ellipse cx="32" cy="45" rx="2.6" ry="3" fill="#0e1b2c" />
        ) : !sleepy ? (
          <path d="M28.5 44 q3.5 3 7 0" fill="none" stroke="#0e1b2c" strokeWidth="2.2" strokeLinecap="round" />
        ) : null}
      </svg>
      {/* the job badge */}
      <span
        className="absolute grid place-items-center rounded-full bg-surface"
        style={{
          width: Math.max(14, size * 0.36),
          height: Math.max(14, size * 0.36),
          right: -size * 0.04,
          bottom: -size * 0.02,
          color,
          boxShadow: "0 0 0 1.5px var(--color-surface), 0 1px 3px rgba(14,27,44,0.18)",
        }}
      >
        <IconMark size={Math.max(9, size * 0.2)} weight="bold" />
      </span>
    </span>
  );
}

export function StateChip({ state, color }: { state: AgentState; color: string }) {
  const strong = state === "working" || state === "your_turn";
  return (
    <span
      className="inline-flex h-5 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2 text-[11px] font-semibold"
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
