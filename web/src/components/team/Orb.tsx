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
  { id: "bolt", name: "Bolt" },
  { id: "wisp", name: "Wisp" },
  { id: "mochi", name: "Mochi" },
  { id: "sprout", name: "Sprout" },
  { id: "fox", name: "Fox" },
  { id: "panda", name: "Panda" },
  { id: "owl", name: "Owl" },
  { id: "cat", name: "Cat" },
] as const;

/** The light fur of the animals' muzzles, bellies and the panda's face. */
const CREAM = "#fbf3e8";

const at = (n: number) => Math.round(n * 100) / 100;

/** A character's body, in the 64x64 box with the face around (32, 33). Unfilled: the caller fills it or clips with it. */
function Body({ character, small = false }: { character?: string; small?: boolean }) {
  switch (character) {
    case "pebble":
      return <circle cx="32" cy="33" r="26" />;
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
    case "fox":
      return (
        <>
          {/* tall ears and a wide face with pointed cheek fur: not the cat's round head */}
          <path d="M9 30 Q6 9 12 2 Q22 6 29 14 Z" />
          <path d="M55 30 Q58 9 52 2 Q42 6 35 14 Z" />
          <path d="M32 12 C44 12 54 20 56 31 L62 43 L52 45 C47 54 40 57 32 57 C24 57 17 54 12 45 L2 43 L8 31 C10 20 20 12 32 12 Z" />
        </>
      );
    case "panda":
      return <circle cx="32" cy="35" r="24" />;
    case "owl":
      return (
        <>
          <path d="M12 22 Q9 10 11 4 Q19 8 25 13 Z" />
          <path d="M52 22 Q55 10 53 4 Q45 8 39 13 Z" />
          <circle cx="32" cy="35" r="24" />
        </>
      );
    case "cat":
      return (
        <>
          <path d="M11 27 Q9 12 13 5 Q21 9 28 14 Z" />
          <path d="M53 27 Q55 12 51 5 Q43 9 36 14 Z" />
          <circle cx="32" cy="35" r="23" />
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

/** What sits behind an animal's body: the panda's ears, in the bot's colour. */
function Behind({ character, color }: { character?: string; color: string }) {
  if (character !== "panda") return null;
  return (
    <g fill={color}>
      <circle cx="13" cy="14" r="8" />
      <circle cx="51" cy="14" r="8" />
    </g>
  );
}

/** An animal's markings, over its body and under the face: muzzles, inner ears, eye patches, whiskers. */
function Markings({ character, color, small = false }: { character?: string; color: string; small?: boolean }) {
  switch (character) {
    case "fox":
      return (
        <>
          {/* dark ear tips */}
          <path d="M12 2 Q9 7 9.4 13 L20 5.4 Q16 3 12 2 Z" fill="#0e1b2c" opacity="0.75" />
          <path d="M52 2 Q55 7 54.6 13 L44 5.4 Q48 3 52 2 Z" fill="#0e1b2c" opacity="0.75" />
          {/* the white lower face, from cheek tip to cheek tip, rising to a point at the nose */}
          <path
            d="M2 43 L12 38 Q22 35 27 39.5 Q30 42 32 42 Q34 42 37 39.5 Q42 35 52 38 L62 43 L52 45 C47 54 40 57 32 57 C24 57 17 54 12 45 Z"
            fill={CREAM}
          />
          <ellipse cx="32" cy="41.4" rx="2.6" ry="1.8" fill="#0e1b2c" />
        </>
      );
    case "panda":
      return (
        <>
          <ellipse cx="24" cy="31" rx="7.5" ry="9" fill={color} transform="rotate(-18 24 31)" />
          <ellipse cx="40" cy="31" rx="7.5" ry="9" fill={color} transform="rotate(18 40 31)" />
          <ellipse cx="32" cy="40.6" rx="2.4" ry="1.7" fill="#0e1b2c" />
        </>
      );
    case "owl":
      return (
        <>
          <ellipse cx="32" cy="48" rx="13" ry="8.5" fill={CREAM} opacity="0.9" />
          <circle cx="25" cy="31" r="9" fill={CREAM} />
          <circle cx="39" cy="31" r="9" fill={CREAM} />
          <path d="M29.5 38 L34.5 38 L32 42.5 Z" fill="#f2a93b" />
        </>
      );
    case "cat":
      return (
        <>
          <path d="M14 12 L15 22 L22 16 Z" fill="#f6b3c4" />
          <path d="M50 12 L49 22 L42 16 Z" fill="#f6b3c4" />
          <path d="M30.4 40 h3.2 l-1.6 2 z" fill="#f08aa6" />
          {!small && (
          <g stroke="#0e1b2c" strokeWidth="1.2" strokeLinecap="round" opacity="0.35">
            <path d="M5 40 l10 1.5" />
            <path d="M5 45 l10 -1" />
            <path d="M59 40 l-10 1.5" />
            <path d="M59 45 l-10 -1" />
          </g>
          )}
        </>
      );
    default:
      return null;
  }
}

/**
 * A bot's face: a soft character (Fuzz unless the owner picked another) in the bot's colour.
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
}) {
  const id = useId().replace(/:/g, "");
  const sleepy = state === "new" || state === "skipped";
  const dozing = asleep && state === "idle";
  // Drawn small (a card's or a list's faces), the face is simpler and bolder: details a pixel
  // wide (bumps, cheeks, the soft light, the eyes' shine, whiskers) only blur at that size.
  const small = size < 32;
  const line = small ? 3.6 : 2.6;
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
          <clipPath id={`shape-${id}`}>
            <Body character={character} small={small} />
          </clipPath>
        </defs>
        {/* the body, with a soft light from the top left; a panda's face is cream, its ears and patches the colour */}
        <g opacity={sleepy ? 0.55 : 1}>
          <Behind character={character} color={color} />
          <g fill={character === "panda" ? CREAM : color}>
            <Body character={character} small={small} />
          </g>
          {!small && <rect width="64" height="64" fill={`url(#body-${id})`} clipPath={`url(#shape-${id})`} />}
          <Markings character={character} color={color} small={small} />
        </g>
        {/* cheeks */}
        {!small && (
          <>
            <circle cx="19" cy="41" r="3.4" fill="#fff" opacity="0.22" />
            <circle cx="45" cy="41" r="3.4" fill="#fff" opacity="0.22" />
          </>
        )}
        {/* eyes */}
        {dozing ? (
          // closed, resting lids
          <g fill="none" stroke="#0e1b2c" strokeWidth={line} strokeLinecap="round">
            <path d="M20 32 q5 4.5 10 0" />
            <path d="M34 32 q5 4.5 10 0" />
          </g>
        ) : state === "done" ? (
          <g fill="none" stroke="#0e1b2c" strokeWidth={line} strokeLinecap="round">
            <path d="M20 33 q5 -6 10 0" />
            <path d="M34 33 q5 -6 10 0" />
          </g>
        ) : sleepy || state === "waiting" ? (
          <g fill="none" stroke="#0e1b2c" strokeWidth={line} strokeLinecap="round">
            <path d={sleepy ? "M20 33 h9" : "M20 32 q5 4 10 0"} />
            <path d={sleepy ? "M35 33 h9" : "M34 32 q5 4 10 0"} />
          </g>
        ) : (
          <g style={{ animation: "bot-blink 4.2s ease-in-out infinite", transformBox: "fill-box", transformOrigin: "center" }}>
            <ellipse cx="25" cy="31" rx={(state === "your_turn" ? 6.4 : 5.6) + (small ? 1 : 0)} ry={(state === "your_turn" ? 7.4 : 6.6) + (small ? 1 : 0)} fill="#fff" />
            <ellipse cx="39" cy="31" rx={(state === "your_turn" ? 6.4 : 5.6) + (small ? 1 : 0)} ry={(state === "your_turn" ? 7.4 : 6.6) + (small ? 1 : 0)} fill="#fff" />
            <g fill="#0e1b2c">
              <circle cx="26" cy="32.5" r={small ? 3.8 : 2.9} />
              <circle cx="40" cy="32.5" r={small ? 3.8 : 2.9} />
              {state === "working" && (
                <animateTransform attributeName="transform" type="translate" values="-2 0; 2 0; 2 0; -2 0; -2 0" dur="3s" repeatCount="indefinite" />
              )}
            </g>
            {!small && (
              <>
                <circle cx="27.4" cy="30.6" r="1" fill="#fff" />
                <circle cx="41.4" cy="30.6" r="1" fill="#fff" />
              </>
            )}
          </g>
        )}
        {/* mouth (an owl has its beak instead) */}
        {character === "owl" ? null : dozing ? (
          <ellipse cx="32" cy="44.5" rx="1.8" ry="1.5" fill="#0e1b2c" />
        ) : state === "your_turn" ? (
          <ellipse cx="32" cy="45" rx="2.6" ry="3" fill="#0e1b2c" />
        ) : !sleepy ? (
          <path d={small ? "M27.5 43.5 q4.5 4 9 0" : "M28.5 44 q3.5 3 7 0"} fill="none" stroke="#0e1b2c" strokeWidth={small ? 3.2 : 2.2} strokeLinecap="round" />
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
