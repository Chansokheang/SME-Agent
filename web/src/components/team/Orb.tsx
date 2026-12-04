"use client";

import { type Icon } from "@phosphor-icons/react";
import { useId } from "react";
import Logo from "@/components/Logo";
import { type AgentState, STATE_LABEL } from "./agents";

/**
 * A bot's face: a soft, fuzzy character in the bot's colour, wearing its job's icon as a badge.
 * Its eyes tell the state: looking around while it works, wide when it needs you, smiling when
 * it's done, sleepy when it isn't wired in or waits for its turn.
 */
export function OrbFace({
  color,
  icon: IconMark,
  badge,
  state,
  size = 96,
  selected = false,
  asleep = false,
}: {
  color: string;
  icon?: Icon;
  /** In place of the job icon: another mark for the badge (the lead wears the Stackee mark). */
  badge?: React.ReactNode;
  state: AgentState;
  size?: number;
  selected?: boolean;
  /** Resting (a project with nothing running): eyes closed, slow breaths and a drifting "z". */
  asleep?: boolean;
}) {
  const id = useId().replace(/:/g, "");
  const sleepy = state === "new" || state === "skipped";
  const dozing = asleep && state === "idle";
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
        style={{
          animation:
            state === "working" ? "bot-bob 1.6s ease-in-out infinite" : dozing ? "bot-breathe 4s ease-in-out infinite" : undefined,
          transformOrigin: "center bottom",
        }}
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
            // Rounded: the server and the browser disagree in the last digits of cos/sin,
            // which React reports as a hydration mismatch.
            const at = (n: number) => Math.round(n * 100) / 100;
            return <circle key={i} cx={at(32 + Math.cos(a) * 24)} cy={at(33 + Math.sin(a) * 24)} r="4.6" />;
          })}
        </g>
        <circle cx="32" cy="33" r="27" fill={`url(#body-${id})`} />
        {/* cheeks */}
        <circle cx="19" cy="41" r="3.4" fill="#fff" opacity="0.22" />
        <circle cx="45" cy="41" r="3.4" fill="#fff" opacity="0.22" />
        {/* eyes */}
        {dozing ? (
          // closed, resting lids
          <g fill="none" stroke="#0e1b2c" strokeWidth="2.6" strokeLinecap="round">
            <path d="M20 32 q5 4.5 10 0" />
            <path d="M34 32 q5 4.5 10 0" />
          </g>
        ) : state === "done" ? (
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
        {dozing ? (
          <ellipse cx="32" cy="44.5" rx="1.8" ry="1.5" fill="#0e1b2c" />
        ) : state === "your_turn" ? (
          <ellipse cx="32" cy="45" rx="2.6" ry="3" fill="#0e1b2c" />
        ) : !sleepy ? (
          <path d="M28.5 44 q3.5 3 7 0" fill="none" stroke="#0e1b2c" strokeWidth="2.2" strokeLinecap="round" />
        ) : null}
        {dozing && (
          // a small "z" drifting up from the top right
          <path
            d="M50 4 h6 l-6 7 h6"
            fill="none"
            stroke={color}
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ animation: "bot-snooze 3s ease-out infinite", transformBox: "fill-box" }}
          />
        )}
      </svg>
      {/* the job badge (none when there's no mark to wear) */}
      {(badge || IconMark) && (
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
        {badge ?? (IconMark && <IconMark size={Math.max(9, size * 0.2)} weight="bold" />)}
      </span>
      )}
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

/** The colours a project's lead can have: apart from the bots' own, so the lead never looks like one of them. */
const LEAD_COLORS = ["#7c5cf0", "#4f46e5", "#0891b2", "#e11d48", "#d97706", "#c026d3", "#0d9488", "#6366f1"];

export function leadColor(projectId: string): string {
  let h = 2166136261;
  for (let i = 0; i < projectId.length; i++) h = Math.imul(h ^ projectId.charCodeAt(i), 16777619);
  return LEAD_COLORS[(h >>> 0) % LEAD_COLORS.length];
}

/**
 * A project's lead, drawn like its bots: a fluffy orb in the project's own colour (the same on
 * the canvas, in the lead chat and in the sidebar), wearing the Stackee mark as its badge.
 */
export function LeadOrb({
  projectId,
  state = "idle",
  size = 40,
  mark = true,
  asleep = false,
}: {
  projectId: string;
  /** Sleep while idle (project lists): eyes closed, slow breaths and a drifting "z". */
  asleep?: boolean;
  /** Wear the Stackee mark as the badge. Off where the orb stands for the project (lead chats list, Projects). */
  mark?: boolean;
  /** working: thinking or running bots; your_turn: needs the owner; idle otherwise. */
  state?: AgentState;
  size?: number;
}) {
  return (
    <OrbFace
      color={leadColor(projectId)}
      state={state}
      size={size}
      asleep={asleep}
      badge={mark ? <Logo size={Math.max(9, size * 0.24)} /> : undefined}
    />
  );;
}
