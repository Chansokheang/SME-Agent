"use client";

import { type Icon } from "@phosphor-icons/react";
import { useId } from "react";
import Logo from "@/components/Logo";
import { useT } from "@/lib/i18n";
import { type AgentState, STATE_LABEL } from "./agents";

/** The characters a bot can be: the same face (eyes, cheeks, mouth) on a different body. */
export const CHARACTERS = [
  { id: "fuzz", name: "Fuzz" },
  { id: "pebble", name: "Pebble" },
  { id: "pearl", name: "Pearl" },
  { id: "bolt", name: "Bolt" },
  { id: "wisp", name: "Wisp" },
  { id: "mochi", name: "Mochi" },
  { id: "sprout", name: "Sprout" },
] as const;

const at = (n: number) => Math.round(n * 100) / 100;

/** A character's body, in the 64x64 box with the face around (32, 33). Unfilled: the caller fills it or clips with it. */
function Body({ character, small = false }: { character?: string; small?: boolean }) {
  switch (character) {
    case "pebble":
      return <circle cx="32" cy="33" r="26" />;
    case "pearl":
      return <circle cx="32" cy="33" r="25" />;
    case "bolt":
      return (
        <>
          <rect x="30.6" y="5" width="2.8" height="9" rx="1.4" />
          <circle cx="32" cy="5.5" r="4" />
          <rect x="4" y="27" width="6" height="14" rx="3" />
          <rect x="54" y="27" width="6" height="14" rx="3" />
          <rect x="8" y="12" width="48" height="44" rx="14" />
        </>
      );
    case "wisp":
      return <path d="M8 33 A24 24 0 0 1 56 33 V53 q-4 6 -8 0 q-4 -6 -8 0 q-4 6 -8 0 q-4 -6 -8 0 q-4 6 -8 0 q-4 -6 -8 0 Z" />;
    case "mochi":
      return (
        <>
          <path d="M12 26 Q10 9 15 6 Q20 5 29 13 Z" />
          <path d="M52 26 Q54 9 49 6 Q44 5 35 13 Z" />
          <circle cx="32" cy="35" r="24" />
        </>
      );
    case "sprout":
      return (
        <>
          <rect x="30.8" y="6" width="2.4" height="8" rx="1.2" />
          <path d="M32 8 C27 1 19 2 17 7 C22 11 28 11 32 8 Z" />
          <path d="M32 8 C37 1 45 2 47 7 C42 11 36 11 32 8 Z" />
          <circle cx="32" cy="35" r="24" />
        </>
      );
    default: {
      // Fuzz: a round body ringed with soft bumps. Small, fewer and bigger ones: 18 tiny bumps
      // a pixel or two wide blur into a fuzzy edge.
      const bumps = small ? 10 : 18;
      const ring = small ? 22 : 24;
      return (
        <>
          <circle cx="32" cy="33" r={ring} />
          {Array.from({ length: bumps }, (_, i) => {
            const a = (i / bumps) * Math.PI * 2;
            // Rounded: the server and the browser disagree in the last digits of cos/sin,
            // which React reports as a hydration mismatch.
            return <circle key={i} cx={at(32 + Math.cos(a) * ring)} cy={at(33 + Math.sin(a) * ring)} r={small ? 6.6 : 4.6} />;
          })}
        </>
      );
    }
  }
}

/**
 * Every character in one glossy white style, the Pearl's: lit from the top left, a shine, a shadow on
 * the ground, a faint glow of the bot's colour and two pill eyes in that colour. Only the shape differs.
 * The eyes tell the state.
 */
function GlossArt({ id, color, character, state, mood, sleepy, dozing, small }: {
  id: string; color: string; character?: string; state: AgentState; mood?: Mood; sleepy: boolean; dozing: boolean; small: boolean;
}) {
  const eye = color;
  const wide = state === "your_turn";
  const w = small ? 8 : wide ? 7 : 6.2;
  const h = small ? 13 : wide ? 13 : 11;
  const line = small ? 3.6 : 2.8;
  const clip = `url(#shape-${id})`;
  // Where the eyes go, as translations over a loop (keyTimes say when each position is reached).
  const look: { values: string; keyTimes: string; dur: string } | null =
    mood === "searching"
      ? { values: "-3 -1; 3 -1; -3 1; 3 1; -3 -1", keyTimes: "0; 0.3; 0.45; 0.85; 1", dur: "2.4s" }
      : mood === "thinking"
        ? { values: "0 0; 2.5 -2.5; 2.5 -2.5; -1.5 -2; 0 0", keyTimes: "0; 0.2; 0.55; 0.8; 1", dur: "4s" }
        : state === "working"
          ? { values: "-2 0; 2 0; 2 0; -2 0; -2 0", keyTimes: "0; 0.35; 0.5; 0.85; 1", dur: "3s" }
          : state === "idle"
            ? { values: "0 0; 0 0; -2.5 0; -2.5 0; 0 0; 0 0; 2.5 0.5; 2.5 0.5; 0 0", keyTimes: "0; 0.3; 0.36; 0.5; 0.56; 0.72; 0.78; 0.92; 1", dur: "9s" }
            : null;
  return (
    <>
      <defs>
        <clipPath id={`shape-${id}`}>
          <Body character={character} small={small} />
        </clipPath>
        <radialGradient id={`pearl-${id}`} cx="38%" cy="30%" r="72%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="50%" stopColor="#f5f7fa" />
          <stop offset="82%" stopColor="#e4e8ef" />
          <stop offset="100%" stopColor="#d3d9e3" />
        </radialGradient>
        <radialGradient id={`glow-${id}`} cx="66%" cy="88%" r="78%">
          <stop offset="0%" stopColor={color} stopOpacity="0.62" />
          <stop offset="55%" stopColor={color} stopOpacity="0.24" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </radialGradient>
        {/* the far side in shade, so it reads as round */}
        <radialGradient id={`shade-${id}`} cx="40%" cy="34%" r="66%">
          <stop offset="70%" stopColor={color} stopOpacity="0" />
          <stop offset="100%" stopColor={color} stopOpacity="0.32" />
        </radialGradient>
        <linearGradient id={`eye-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff" stopOpacity="0.38" />
          <stop offset="45%" stopColor="#fff" stopOpacity="0" />
          <stop offset="100%" stopColor="#0e1b2c" stopOpacity="0.32" />
        </linearGradient>
        <filter id={`blur-${id}`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="2" />
        </filter>
        <filter id={`soft-${id}`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="1.1" />
        </filter>
      </defs>
      {/* the shadow on the ground */}
      <ellipse cx="32" cy="59.4" rx="14" ry="2.4" fill="#0e1b2c" opacity="0.16" filter={small ? undefined : `url(#blur-${id})`} />
      <g opacity={sleepy ? 0.6 : 1}>
        {/* the body: pearl white with a glow of the bot's colour low right */}
        <g fill={`url(#pearl-${id})`}>
          <Body character={character} small={small} />
        </g>
        <rect width="64" height="64" fill={`url(#glow-${id})`} clipPath={clip} />
        <rect width="64" height="64" fill={`url(#shade-${id})`} clipPath={clip} />
        <g fill="none" stroke="#0e1b2c" strokeOpacity="0.08" strokeWidth="0.8">
          <Body character={character} small={small} />
        </g>
        {/* the shine, top left */}
        <ellipse cx="23.5" cy="19" rx={small ? 6 : 8.5} ry={small ? 3.5 : 5} fill="#fff" opacity="0.95"
          transform="rotate(-32 23.5 19)" clipPath={clip} filter={small ? undefined : `url(#soft-${id})`} />
      </g>
      {/* eyes: two pills; arches when done, lines when waiting or not wired in, closed while resting */}
      {dozing ? (
        <g fill="none" stroke={eye} strokeWidth={line} strokeLinecap="round">
          <path d="M21 33 q4 4 8 0" />
          <path d="M35 33 q4 4 8 0" />
        </g>
      ) : state === "done" ? (
        <g fill="none" stroke={eye} strokeWidth={line} strokeLinecap="round">
          <path d="M21 34 q4 -6 8 0" />
          <path d="M35 34 q4 -6 8 0" />
        </g>
      ) : sleepy || state === "waiting" ? (
        <g fill="none" stroke={eye} strokeWidth={line} strokeLinecap="round">
          <path d={sleepy ? "M21 33 h8" : "M21 32 q4 3.5 8 0"} />
          <path d={sleepy ? "M35 33 h8" : "M35 32 q4 3.5 8 0"} />
        </g>
      ) : (
        <g style={{ animation: "bot-blink 4.2s ease-in-out infinite", transformBox: "fill-box", transformOrigin: "center" }}>
          <g>
            {[25, 39].map((x) => (
              <g key={x}>
                <rect x={x - w / 2} y={32 - h / 2} width={w} height={h} rx={w / 2} fill={eye} />
                {!small && <rect x={x - w / 2} y={32 - h / 2} width={w} height={h} rx={w / 2} fill={`url(#eye-${id})`} />}
                {!small && <ellipse cx={x - w * 0.12} cy={32 - h * 0.24} rx={w * 0.2} ry={h * 0.13} fill="#fff" opacity="0.85" />}
              </g>
            ))}
            {/* where it looks: reading a page line by line, up and aside while it thinks, side to side
                while it works, at you when it needs you, and now and then a glance around at rest */}
            {look && <animateTransform attributeName="transform" type="translate" values={look.values} keyTimes={look.keyTimes} dur={look.dur} repeatCount="indefinite" />}
          </g>
        </g>
      )}
      {/* only when it needs you: a small open mouth */}
      {wide && !dozing && <ellipse cx="32" cy="44.5" rx="2" ry="2.4" fill="#0e1b2c" opacity="0.7" />}
      {!small && !dozing && mood === "thinking" && (
        // three dots rising one after another, top right
        <g fill={color}>
          {[0, 1, 2].map((i) => (
            <circle key={i} cx={47 + i * 5.5} cy={9 - i * 2} r={1.9 + i * 0.3} opacity="0.2">
              <animate attributeName="opacity" values="0.2;1;0.2" dur="1.2s" begin={`${i * 0.2}s`} repeatCount="indefinite" />
            </circle>
          ))}
        </g>
      )}
      {!small && !dozing && mood === "searching" && (
        // a magnifying glass sweeping in front of it
        <g>
          <circle cx="47" cy="45" r="6" fill="#fff" fillOpacity="0.55" stroke="#0e1b2c" strokeOpacity="0.75" strokeWidth="2.2" />
          <path d="M51.3 49.3 l5 5" stroke="#0e1b2c" strokeOpacity="0.75" strokeWidth="3" strokeLinecap="round" />
          <animateTransform attributeName="transform" type="translate" values="-6 0; 2 -3; 4 1; -2 2; -6 0" dur="2.6s" repeatCount="indefinite" />
        </g>
      )}
      {!small && !dozing && state === "your_turn" && (
        // a small "!" bubble, top right, pulsing
        <g>
          <circle cx="53" cy="9" r="6.5" fill="#f59e0b" />
          <path d="M53 5.6 v4.2" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="53" cy="12.6" r="1.25" fill="#fff" />
          <animateTransform attributeName="transform" type="scale" additive="sum" values="1;1.08;1" dur="1.4s" repeatCount="indefinite" />
        </g>
      )}
      {!small && state === "done" && (
        // a twinkle beside it
        <path d="M54 8 l1.4 3.6 3.6 1.4 -3.6 1.4 -1.4 3.6 -1.4 -3.6 -3.6 -1.4 3.6 -1.4 z" fill="#f5b81b">
          <animate attributeName="opacity" values="0;1;0" dur="2s" repeatCount="indefinite" />
        </path>
      )}
    </>
  );
}

/** What a working face is busy with, when its owner knows: on a web page, or thinking it over. */
export type Mood = "searching" | "thinking";

/** How the whole body moves for each state (keyframes in globals.css). */
function bodyMotion(state: AgentState, mood: Mood | undefined, dozing: boolean): string | undefined {
  if (dozing) return "bot-breathe 4s ease-in-out infinite";
  if (state === "your_turn") return "bot-hop 1.8s ease-in-out infinite";
  if (mood === "searching") return "bot-bob 1.1s ease-in-out infinite";
  if (mood === "thinking") return "bot-tilt 3.2s ease-in-out infinite";
  if (state === "working") return "bot-bob 1.6s ease-in-out infinite";
  if (state === "done") return "bot-hop 2.6s ease-in-out 2";
  if (state === "waiting") return "bot-tilt 5s ease-in-out infinite";
  return undefined;
}

/**
 * A bot's face: a glossy character (Fuzz unless the owner picked another) in the bot's colour.
 * Its eyes tell the state: looking around while it works, wide when it needs you, smiling when
 * it's done, sleepy when it isn't wired in or waits for its turn.
 */
export function OrbFace({
  color,
  character,
  badge,
  state,
  size = 96,
  selected = false,
  asleep = false,
  mood,
}: {
  color: string;
  /** One of CHARACTERS (Fuzz when unset). */
  character?: string;
  /** The bot's job icon: no longer drawn (faces carry no badges); kept so callers needn't change. */
  icon?: Icon;
  /** A badge in the corner, where a caller asks for one. */
  badge?: React.ReactNode;
  state: AgentState;
  size?: number;
  selected?: boolean;
  /** Resting (a project with nothing running): eyes closed, slow breaths and a drifting "z". */
  asleep?: boolean;
  /** While working: searching the web (eyes read a page, a magnifying glass) or thinking (eyes up, dots). */
  mood?: Mood;
}) {
  const id = useId().replace(/:/g, "");
  const sleepy = state === "new" || state === "skipped";
  const dozing = asleep && state === "idle";
  // Drawn small (a card's or a list's faces), the face is simpler and bolder: details a pixel
  // wide (bumps, cheeks, the soft light, the eyes' shine, whiskers) only blur at that size.
  const small = size < 32;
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
          animation: bodyMotion(state, mood, dozing),
          transformOrigin: "center bottom",
        }}
        aria-hidden
      >
        <GlossArt id={id} color={color} character={character} state={state} mood={state === "working" ? mood : undefined} sleepy={sleepy} dozing={dozing} small={small} />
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
      {/* a badge only where a caller asks for one: the job icons are gone (the character says who it is) */}
      {badge && (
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
        {badge}
      </span>
      )}
    </span>
  );
}

export function StateChip({ state, color }: { state: AgentState; color: string }) {
  const t = useT();
  const strong = state === "working" || state === "your_turn";
  return (
    <span
      className="inline-flex h-5 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2 text-[10px] font-semibold"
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
      {t(STATE_LABEL[state])}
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
  mark = false,
  asleep = false,
}: {
  projectId: string;
  /** Sleep while idle (project lists): eyes closed, slow breaths and a drifting "z". */
  asleep?: boolean;
  /** Wear the Stackee mark as a badge. Off by default: faces carry no badges now. */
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
