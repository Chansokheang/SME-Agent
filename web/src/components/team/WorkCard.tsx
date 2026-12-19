"use client";

import { Browser, CaretDown, CaretLeft, CaretRight, CaretUp, Check, CircleNotch, Globe, HandPointing, LockSimple, MagnifyingGlass, Warning, X } from "@phosphor-icons/react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import LiveBrowser, { useBotBrowser } from "@/components/bots/LiveBrowser";
import { api, type LeadTask, type Message, messageSteps, type ReplyStep, type RunEvent } from "@/lib/api";
import { tr, useT, useTText } from "@/lib/i18n";
import { type AgentView, BROWSER_BOTS, browserKeys, joinNames, localNames } from "./agents";
import { LeadOrb, OrbFace } from "./Orb";
import WorkScreen, { type WorkStep } from "./WorkScreen";

/** What the team chat knows about the team's work, for the cards that show it. */
export interface WorkContext {
  projectId: string;
  tasks: LeadTask[];
  messages: Record<string, Message[]>;
  activeRuns: { id: string; stage_key: string }[];
  /** The bot's own chat (what it's doing now). */
  openBot: (key: string) => void;
}

export interface Talk {
  at: number;
  text: string;
  full?: string;
}

type Status = "working" | "queued" | "waiting" | "done" | "stopped";

const STATUS: Record<Status, { label: string; tone: string }> = {
  working: { label: "Working", tone: "bg-blue-50 text-blue-700" },
  queued: { label: "Up next", tone: "bg-surface-2 text-muted-foreground" },
  waiting: { label: "Needs you", tone: "bg-amber-50 text-amber-800" },
  done: { label: "Done", tone: "bg-emerald-50 text-emerald-700" },
  stopped: { label: "Stopped", tone: "bg-danger-soft text-danger" },
};

const time = (iso: string) => new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`).getTime();

/**
 * The board's task this handoff belongs to: the bot's task under way when the lead wrote it (a
 * follow-up, like an answer to its question, joins the task it's for), else the one begun closest to it.
 */
function taskFor(tasks: LeadTask[], key: string, at: number): LeadTask | undefined {
  const mine = tasks.filter((t) => t.bot === key && t.started_at);
  const during = mine.filter((t) => time(t.started_at as string) <= at + 60_000 && (!t.finished_at || time(t.finished_at) >= at - 60_000));
  if (during.length) return during[during.length - 1];
  let best: LeadTask | undefined;
  let gap = 3 * 60_000;
  for (const t of mine) {
    const d = Math.abs(time(t.started_at as string) - at);
    if (d < gap) [best, gap] = [t, d];
  }
  return best;
}

function domain(url: string): string | null {
  try {
    return new URL(url.trim()).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** What a bot looked up: its web searches, and the sites it read or opened in its browser. */
export function webActivity(steps: ReplyStep[]) {
  const searches: string[] = [];
  const sites: string[] = [];
  let browser = 0;
  for (const s of steps) {
    if (s.t !== "tool") continue;
    if (s.name === "WebSearch") {
      const q = s.summary.replace(/^WebSearch\s*/, "").trim();
      if (q && !searches.includes(q)) searches.push(q);
    } else if (s.name === "WebFetch") {
      const d = domain(s.summary.replace(/^WebFetch\s*/, ""));
      if (d && !sites.includes(d)) sites.push(d);
    } else if (s.name.startsWith("mcp__browser__")) {
      browser += 1;
      const url = /^Opened (\S+)/.exec(s.summary)?.[1];
      const d = url ? domain(url) : null;
      if (d && !sites.includes(d)) sites.push(d);
    }
  }
  return { searches, sites, browser };
}

/** One step of a live run, for the list of what the bot did and is doing. */
export interface LiveStep {
  id: string;
  name: string;
  summary: string;
  /** Its result came back (a step with no result yet is still going). */
  done: boolean;
  failed: boolean;
}

/**
 * A bot's live run: its steps as they come, and the line it's on now. `trail` is every step in order
 * (each marked done when its result comes back); `said` is the bot's latest words while it writes them,
 * cleared when it starts its next step.
 */
export function useRunSteps(runId: string | null) {
  const [steps, setSteps] = useState<ReplyStep[]>([]);
  const [now, setNow] = useState<string | null>(null);
  const [works, setWorks] = useState<WorkStep[]>([]);
  const [trail, setTrail] = useState<LiveStep[]>([]);
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    setSteps([]);
    setNow(null);
    setWorks([]);
    setTrail([]);
    setSaid(null);
    if (!runId) return;
    const source = new EventSource(api.eventsUrl(runId));
    let text = "";
    let n = 0;
    source.onmessage = (message) => {
      const event = JSON.parse(message.data) as RunEvent;
      if (event.type === "message_start") text = "";
      else if (event.type === "text_delta") {
        text += event.text;
        const line = (text.trim().split(/\n+/).pop() ?? "").replace(/[#*_`>]/g, "").slice(0, 160);
        if (line) setNow(line);
        // The whole message so far, kept as paragraphs (the newest part if it runs long).
        const words = text.replace(/[#*_`>]/g, "").replace(/\n{3,}/g, "\n\n").trim();
        if (words) setSaid(words.length > 1500 ? `...${words.slice(-1500)}` : words);
      } else if (event.type === "tool_use") {
        setSteps((s) => [...s, { t: "tool", name: event.name ?? "", summary: event.summary ?? "" }]);
        setNow(nowLine(event.name ?? "", event.summary ?? ""));
        setSaid(null);
        text = "";
        const step = { id: event.id ?? `step-${n++}`, name: event.name ?? "", summary: event.summary ?? "", done: false, failed: false };
        setTrail((t) => [...t.slice(-199), step]);
        const { id, view } = event;
        if (id && view) setWorks((w) => [...w.slice(-59), { id, name: event.name, summary: event.summary, view }]);
      } else if (event.type === "tool_result") {
        setWorks((w) => w.map((x) => (x.id === event.id ? { ...x, output: event.text, failed: event.is_error } : x)));
        setTrail((t) => t.map((x) => (x.id === event.id ? { ...x, done: true, failed: Boolean(event.is_error) && String(event.is_error) !== "False" } : x)));
      } else if (event.type === "done") source.close();
    };
    source.onerror = () => source.close();
    return () => source.close();
  }, [runId]);
  return { steps, now, works, trail, said };
}

/** A step in words, as it runs ("Reading page.tsx") or once done ("Read page.tsx"), and what it was on. */
function stepWords(
  name: string,
  summary: string,
  going: boolean,
  t: (text: string, vars?: Record<string, string | number>) => string,
): { label: string; detail?: string } {
  const rest = summary.replace(new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*`), "").trim();
  const say = (now: string, then: string, vars?: Record<string, string | number>) => t(going ? now : then, vars);
  if (name === "Read") return { label: say("Reading {what}", "Read {what}", { what: rest }) };
  if (name === "Write") return { label: say("Writing {what}", "Wrote {what}", { what: rest }) };
  if (name === "Edit" || name === "MultiEdit") return { label: say("Editing {what}", "Edited {what}", { what: rest }) };
  if (name === "Glob") return { label: say("Looking for files", "Looked for files"), detail: rest };
  if (name === "Grep") return { label: say("Searching the code", "Searched the code"), detail: rest };
  if (name === "Bash" || name === "PowerShell") return { label: say("Running a command", "Ran a command"), detail: rest };
  if (name === "WebSearch") return { label: say('Searching the web for "{query}"', 'Searched the web for "{query}"', { query: rest }) };
  if (name === "WebFetch") return { label: say("Reading {what}", "Read {what}", { what: domain(rest) ?? t("a page") }) };
  if (name === "TodoWrite") return { label: say("Updating its checklist", "Updated its checklist") };
  if (name.startsWith("mcp__browser__")) return { label: summary };
  const tool = name.split("__").pop() || name;
  return { label: say("Using {tool}", "Used {tool}", { tool }), detail: rest && rest !== tool ? rest : undefined };
}

/** The words a bot is writing, as they come: a quoted block that keeps its newest line in view. */
function Said({ text }: { text: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [text]);
  return (
    <div
      ref={box}
      className="ml-[7px] mt-1.5 max-h-40 overflow-y-auto whitespace-pre-line border-l-2 border-line py-0.5 pl-[15px] text-[12.5px] leading-relaxed text-muted-foreground"
    >
      {text}
    </div>
  );
}

/** How long since `since` (ms), ticking every second: "48s", "3m 05s", "1h 12m". */
function useElapsed(since: number): string {
  const t = useT();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const s = Math.max(0, Math.floor((now - since) / 1000));
  if (s < 60) return t("{s}s", { s });
  if (s < 3600) return t("{m}m {s}s", { m: Math.floor(s / 60), s: String(s % 60).padStart(2, "0") });
  return t("{h}h {m}m", { h: Math.floor(s / 3600), m: Math.floor((s % 3600) / 60) });
}

/**
 * What a working bot is doing, as a coding assistant shows it: its steps in order, the one going now
 * at the bottom with a spinner (or its words, while it writes), the earlier ones ticked off, and how
 * long it has been at it.
 */
function LiveSteps({ run, name, color, since }: { run: ReturnType<typeof useRunSteps>; name: string; color: string; since: number }) {
  const t = useT();
  const tText = useTText();
  const elapsed = useElapsed(since);
  const [all, setAll] = useState(false);
  const { trail, said } = run;
  const last = trail[trail.length - 1];
  // Its words after its last step mean it's thinking or answering: every step so far is behind it.
  const writing = said !== null;
  const past = writing ? trail : trail.slice(0, -1);
  const shown = all ? past : past.slice(-4);
  const earlier = past.length - shown.length;
  const row = (s: LiveStep, going: boolean) => {
    const words = stepWords(s.name, s.summary, going, t);
    return (
      <li key={s.id} className="flex min-w-0 items-start gap-2">
        <span className="mt-[2px] grid size-3.5 shrink-0 place-items-center">
          {going ? (
            <CircleNotch size={13} weight="bold" className="animate-spin" style={{ color }} />
          ) : s.failed ? (
            <Warning size={12} weight="fill" className="text-amber-600" />
          ) : (
            <Check size={12} weight="bold" className="text-emerald-600" />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block truncate ${going ? "font-medium text-ink" : "text-muted-foreground"}`}>{words.label}</span>
          {words.detail && <span className="block truncate font-mono text-[10.5px] text-faint">{words.detail}</span>}
        </span>
      </li>
    );
  };
  return (
    <div className="min-w-0 flex-1 overflow-hidden rounded-[18px] rounded-bl-[6px] bg-surface text-[12px]">
      <div className="flex items-center justify-between gap-3 border-b border-line/70 px-3.5 py-1.5 text-[10.5px] text-faint">
        <span>
          {trail.length === 1
            ? t("1 step")
            : trail.length > 1
              ? t("{n} steps", { n: trail.length })
              : writing
                ? t("Working")
                : t("{name} is getting started", { name: t(name) })}
        </span>
        <span className="tabular-nums" aria-label={t("Working for {time}", { time: elapsed })}>
          {elapsed}
        </span>
      </div>
      <ol className={`space-y-1.5 px-3.5 py-2.5 ${all ? "max-h-64 overflow-y-auto" : ""}`} aria-live="polite">
        {earlier > 0 && (
          <li>
            <button type="button" onClick={() => setAll(true)} className="text-[11px] font-medium text-muted-foreground underline-offset-2 hover:text-ink hover:underline">
              {earlier === 1 ? t("Show 1 earlier step") : t("Show {n} earlier steps", { n: earlier })}
            </button>
          </li>
        )}
        {all && past.length > 4 && (
          <li>
            <button type="button" onClick={() => setAll(false)} className="text-[11px] font-medium text-muted-foreground underline-offset-2 hover:text-ink hover:underline">
              {t("Show fewer")}
            </button>
          </li>
        )}
        {shown.map((s) => row(s, false))}
        {writing ? (
          // Writing: a status row of its own, then what it has written so far as a paragraph under it.
          <li className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="grid size-3.5 shrink-0 place-items-center">
                <CircleNotch size={13} weight="bold" className="animate-spin" style={{ color }} />
              </span>
              <span className="font-medium text-ink">{t("Writing a message")}</span>
            </div>
            <Said text={tText(said ?? "")} />
          </li>
        ) : last ? (
          row(last, !last.done)
        ) : (
          <li className="flex items-center gap-2 text-muted-foreground">
            <CircleNotch size={13} weight="bold" className="animate-spin" style={{ color }} />
            {t("Getting started")}
          </li>
        )}
      </ol>
    </div>
  );
}

/** A tool step in words, for the line under a working bot. */
function nowLine(name: string, summary: string): string {
  const rest = summary.replace(new RegExp(`^${name}\\s*`), "");
  // Called as the run's events come in: the words in the language picked now.
  if (name === "WebSearch") return tr('Searching the web for "{query}"', { query: rest });
  if (name === "WebFetch") return tr("Reading {what}", { what: domain(rest) ?? tr("a page") });
  if (name.startsWith("mcp__browser__")) return summary;
  if (name === "Read") return tr("Reading {what}", { what: rest });
  if (name === "Write" || name === "Edit") return tr("Writing {what}", { what: rest });
  if (name === "Bash" || name === "PowerShell") return tr("Running a command");
  if (name === "Glob" || name === "Grep") return tr("Looking through the files");
  return tr("Working on it");
}

/** Pages a bot's browser shows that the chat keeps blurred: sign-ins, accounts and payments. */
const PRIVATE = /log-?in|sign-?in|sign-?up|auth|passw|account|checkout|payment|billing|wallet/i;

/** One task of the team's work: the lead's task to a bot, and the bot's answer when it comes. */
export interface WorkPiece {
  id: string;
  bot: AgentView;
  task: Talk;
  reply?: Talk;
  /** The talk after its first answer: the answers to its questions, each with its reply. */
  more?: { task: Talk; reply?: Talk }[];
  /** The bot's newest task in the chat: only that one can be the run going on now. */
  latest: boolean;
}

/** Where a task stands, from the board (and the bot's state for its newest task). */
function workStatus({ bot, task, reply: first, more, latest }: WorkPiece, ctx: WorkContext): { status: Status; live: boolean; title: string } {
  const reply = more?.length ? more[more.length - 1].reply : first;
  const row = taskFor(ctx.tasks, bot.stage.key, task.at);
  const status: Status = (() => {
    if (row?.status === "waiting") return "waiting";
    if (row?.status === "failed") return "stopped";
    if (reply || row?.status === "done") return "done";
    if (row?.status === "doing" || (latest && bot.state === "working")) return "working";
    if (row?.status === "todo") return "queued";
    return latest && bot.state === "your_turn" ? "waiting" : "stopped";
  })();
  return { status, live: latest && status === "working", title: row?.title || task.text.split(/(?<=[.!?])\s/)[0].slice(0, 90) };
}

/** Each bot once, in the order they came in. */
const uniqueBots = (bots: AgentView[]) => bots.filter((b, i) => bots.findIndex((x) => x.stage.key === b.stage.key) === i);

/**
 * The team at work in the chat: the lead's tasks to its bots and their answers in one panel, as one
 * conversation, each task addressed to its bot with @. Tasks the lead hands out in a row (to one bot or
 * several at once) share the panel. While a bot works it shows what it's doing now, what it searched and
 * read, and (for a bot with "Use a browser") a small live view of its browser.
 */
export default function WorkCard({ pieces, ctx, leadName = "Stackee" }: { pieces: WorkPiece[]; ctx: WorkContext; leadName?: string }) {
  const t = useT();
  const tText = useTText();
  const states = pieces.map((piece) => ({ piece, ...workStatus(piece, ctx) }));
  const by = (status: Status) => states.filter((s) => s.status === status);
  const names = (list: typeof states) => joinNames(uniqueBots(list.map((s) => s.piece.bot)).map((b) => t(b.look.name)), t("and"));
  const newest = states[states.length - 1];
  // The panel's headline: who needs you first, then who's working, else how the newest task ended.
  const [status, focus]: [Status, typeof states] = by("waiting").length
    ? ["waiting", by("waiting")]
    : by("working").length
      ? ["working", by("working")]
      : by("queued").length
        ? ["queued", by("queued")]
        : [newest.status, newest.status === "stopped" ? [newest] : states];
  const who = names(focus);
  const several = uniqueBots(focus.map((s) => s.piece.bot)).length > 1;
  const heading =
    status === "working"
      ? t("Working with {who}", { who })
      : status === "waiting"
        ? several
          ? t("{who} need you", { who })
          : t("{who} needs you", { who })
        : status === "done"
          ? t("{who} reported back", { who })
          : status === "queued"
            ? several
              ? t("{who} are up next", { who })
              : t("{who} is up next", { who })
            : t("{who} stopped", { who });
  const lead = focus[focus.length - 1];
  const faces = uniqueBots(states.map((s) => s.piece.bot)).slice(0, 3);
  const [shut, setShut] = useState(false);
  const botName = t(lead.piece.bot.look.name);

  // Finished work needs no flag; the rest says where it stands.
  const flag =
    status !== "done" ? (
      <span
        title={t(STATUS[status].label)}
        className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 max-sm:py-1 text-[10px] font-medium ${STATUS[status].tone}`}
      >
        {status === "working" && <CircleNotch size={10} className="animate-spin" />}
        {status === "waiting" && <HandPointing size={10} weight="fill" />}
        {status === "stopped" && <Warning size={10} weight="fill" />}
        <span className="max-sm:sr-only">{t(STATUS[status].label)}</span>
      </span>
    ) : null;

  return (
    <div className="rounded-2xl border border-line bg-surface p-3 shadow-xs" style={{ animation: "rise-in 260ms ease-out" }}>
      {/* Who's talking, about what, and where it stands; the arrow folds the conversation away. */}
      <button
        type="button"
        onClick={() => setShut(!shut)}
        aria-expanded={!shut}
        title={shut ? t("Show the conversation") : t("Hide the conversation")}
        className="group -m-1.5 flex w-[calc(100%+0.75rem)] items-center gap-2.5 rounded-xl p-1.5 text-left transition hover:bg-surface-2/70"
      >
        <span className="flex shrink-0 items-center">
          <LeadOrb projectId={ctx.projectId} state="idle" size={24} />
          {faces.map((b) => (
            <span key={b.stage.key} className="-ml-2 rounded-full ring-2 ring-surface">
              <OrbFace
                color={b.look.color}
                character={b.look.character}
                icon={b.look.icon}
                state={states.some((s) => s.live && s.piece.bot.stage.key === b.stage.key) ? "working" : "idle"}
                size={24}
              />
            </span>
          ))}
        </span>
        <span className="block min-w-0 flex-1">
          <span className="block truncate text-[12.5px] font-semibold leading-tight text-ink">{heading}</span>
          <span className="block truncate text-[11px] leading-tight text-muted-foreground">{localNames(tText(lead.title), t)}</span>
        </span>
        {flag}
        {shut ? (
          <CaretDown size={12} weight="bold" className="shrink-0 text-faint transition group-hover:text-ink" />
        ) : (
          <CaretUp size={12} weight="bold" className="shrink-0 text-faint transition group-hover:text-ink" />
        )}
      </button>

      {/* The conversation: each task, then its bot's answer (or its typing while it works). Clicking it
          (not a button or picture in it) opens the bot's own chat. */}
      {!shut && (
        <div
          className="mt-2.5 cursor-pointer space-y-3 rounded-xl bg-surface-2 p-2.5"
          title={t("Open {name}'s chat", { name: botName })}
          onClick={(e) => {
            if ((e.target as HTMLElement).closest("button, a, input, textarea, img, video, iframe, [role=dialog]")) return;
            if (window.getSelection()?.toString()) return; // selecting text, not opening
            ctx.openBot(lead.piece.bot.stage.key);
          }}
        >
          {states.map((s) => (
            <Exchange key={s.piece.id} piece={s.piece} live={s.live} ctx={ctx} leadName={leadName} />
          ))}
        </div>
      )}
    </div>
  );
}

/** One task in the panel: the lead's message to the bot (@ it), the bot's answer or typing, and its extras. */
function Exchange({ piece, live, ctx, leadName }: { piece: WorkPiece; live: boolean; ctx: WorkContext; leadName: string }) {
  const t = useT();
  const { bot } = piece;
  // The talk in turns: the task and its answer, then each follow-up and its answer. The last one plays
  // out live (its answer, or the bot working on it); the earlier ones just show.
  const turns = [{ task: piece.task, reply: piece.reply }, ...(piece.more ?? [])];
  const { task, reply } = turns[turns.length - 1];
  const earlier = turns.slice(0, -1);
  const key = bot.stage.key;
  const { look } = bot;
  const runId = live ? (ctx.activeRuns.find((r) => r.stage_key === key)?.id ?? null) : null;
  const run = useRunSteps(runId);
  const reduce = useReducedMotion();
  // Seen as it starts: the exchange plays out (the lead asks, then the bot starts typing). Work from
  // before, opened later, just shows; a reply that comes in while you watch still pops in.
  const [playing] = useState(() => live && !reply);

  // Finished work: the steps of the bot's replies between the task and its answer.
  const saved = useMemo(() => {
    if (live) return [];
    const until = reply ? reply.at + 15_000 : Infinity;
    return (ctx.messages[key] ?? [])
      .filter((m) => m.role === "assistant" && time(m.created_at) >= piece.task.at - 5_000 && time(m.created_at) <= until)
      .flatMap(messageSteps);
  }, [live, reply, ctx.messages, key, piece.task.at]);
  const web = webActivity(live ? run.steps : saved);

  return (
    <div>
      {/* The exchange */}
      <div className="space-y-2">
        {earlier.map((turn, i) => (
          <div key={turn.task.at} className="space-y-2">
            <Bubble
              side="right"
              avatar={<LeadOrb projectId={ctx.projectId} state="idle" size={18} />}
              label={t("{from} to {to}", { from: t(leadName), to: t(look.name) })}
              talk={turn.task}
              more={t("Full task")}
              to={i === 0 ? { name: look.name, color: look.color, onClick: () => ctx.openBot(key) } : undefined}
            />
            {turn.reply && (
              <Bubble
                side="left"
                avatar={<OrbFace color={look.color} character={look.character} icon={look.icon} state="idle" size={18} />}
                label={t("{from} to {to}", { from: t(look.name), to: t(leadName) })}
                talk={turn.reply}
                more={t("Full report")}
              />
            )}
          </div>
        ))}
        <motion.div
          initial={playing && !reduce ? { opacity: 0, x: 16, y: 6, scale: 0.96 } : false}
          animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
          transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
          style={{ transformOrigin: "bottom right" }}
        >
          <Bubble
            side="right"
            avatar={<LeadOrb projectId={ctx.projectId} state="idle" size={18} />}
            label={t("{from} to {to}", { from: t(leadName), to: t(look.name) })}
            talk={task}
            more={t("Full task")}
            to={earlier.length ? undefined : { name: look.name, color: look.color, onClick: () => ctx.openBot(key) }}
          />
        </motion.div>
        <AnimatePresence mode="popLayout" initial={false}>
          {reply ? (
            <motion.div
              key="reply"
              initial={reduce ? false : { opacity: 0, x: -12, y: 8, scale: 0.96 }}
              animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
              transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
              style={{ transformOrigin: "bottom left" }}
            >
              <Bubble
                side="left"
                avatar={<OrbFace color={look.color} character={look.character} icon={look.icon} state="idle" size={18} />}
                label={t("{from} to {to}", { from: t(look.name), to: t(leadName) })}
                talk={reply}
                more={t("Full report")}
              />
            </motion.div>
          ) : live ? (
            // The bot answering: typing dots, and what it's doing right now, changing as it goes.
            <motion.div
              key="typing"
              initial={reduce ? false : { opacity: 0, x: -12, y: 6, scale: 0.96 }}
              animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
              exit={reduce ? undefined : { opacity: 0, scale: 0.96, transition: { duration: 0.14 } }}
              transition={{ duration: 0.32, delay: playing ? 0.5 : 0, ease: [0.22, 1, 0.36, 1] }}
              className="flex items-end gap-2"
              style={{ transformOrigin: "bottom left" }}
            >
              <OrbFace color={look.color} character={look.character} icon={look.icon} state="working" size={18} />
              {/* Its steps as they happen: the one going now, the ones done, and the time it has taken. */}
              <div className="flex min-w-0 max-w-[min(560px,92%)] flex-1">
                <LiveSteps run={run} name={look.name} color={look.color} since={task.at} />
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>

      {/* The images its run saved show once, under the lead's message (its work card), not here too. */}
      {runId && run.works.length > 0 && <WorkScreen runId={runId} steps={run.works} name={look.name} />}
      {(web.searches.length > 0 || web.sites.length > 0) && <WebRow searches={web.searches} sites={web.sites} live={live} />}
      {live &&
        (bot.custom || BROWSER_BOTS.has(key)) &&
        browserKeys(key).map((k) => (
          // Only once it uses its browser in this piece of work: its browser starts with every run, blank.
          <BrowserPeek key={k} projectId={ctx.projectId} botKey={k} name={k.endsWith("-ui") ? `${t(look.name)} (UI)` : k.endsWith("-api") ? `${t(look.name)} (API)` : t(look.name)} fresh />
        ))}
    </div>
  );
}

export function Bubble({
  side,
  avatar,
  label,
  talk,
  more,
  tint,
  children,
  to,
  tone,
}: {
  side: "left" | "right";
  avatar: React.ReactNode;
  label: string;
  talk: Talk;
  /** The label that unfolds the whole message; without it the bubble shows its short text only. */
  more?: string;
  /** Who's talking, as a colour: the bubble takes a light wash of it (the team chat's bubbles are plain). */
  tint?: string;
  /** Something sent with the message (a picture of a page), under the bubble as in a messaging app. */
  children?: React.ReactNode;
  /** Who the message is for: an @ chip before it (the lead's task to a bot). */
  to?: { name: string; color: string; onClick?: () => void };
  /** The bubble's own colours, as in the team chat: "lead" grey, "mine" dark (the owner's side). */
  tone?: "lead" | "mine";
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const right = side === "right";
  return (
    <div className={`flex items-end gap-2 ${right ? "flex-row-reverse" : ""}`}>
      <span className="shrink-0" title={label}>
        {avatar}
      </span>
      <div className={`flex min-w-0 max-w-[85%] flex-col gap-1 ${right ? "items-end" : "items-start"}`}>
      <div
        className={`min-w-0 max-w-full rounded-[20px] px-3.5 py-2 text-[13.5px] leading-relaxed ${
          tone === "mine" ? "bg-ink text-white" : tone === "lead" ? "bg-surface-2 text-ink" : tint ? "text-ink" : "bg-surface text-ink"
        } ${right ? "rounded-br-[6px]" : "rounded-bl-[6px]"}`}
        style={tint && !tone ? { background: `${tint}1c` } : undefined}
      >
        <p className="whitespace-pre-wrap break-words">
          {to && (
            <button
              type="button"
              onClick={to.onClick}
              disabled={!to.onClick}
              title={to.onClick ? t("Open {name}'s chat", { name: t(to.name) }) : undefined}
              className="mention mr-1 inline rounded-md px-1 py-px font-semibold transition enabled:hover:brightness-95"
              style={{ color: to.color, background: `${to.color}1f` }}
            >
              @{t(to.name)}
            </button>
          )}
          {talk.text}
        </p>
        {talk.full && more && (
          <>
            <button
              type="button"
              onClick={() => setOpen(!open)}
              aria-expanded={open}
              className={`mt-0.5 text-[11px] font-medium underline-offset-2 transition hover:underline ${tone === "mine" ? "text-white/70 hover:text-white" : "text-muted-foreground/80 hover:text-ink"}`}
            >
              {open ? t("Hide") : more}
            </button>
            <AnimatePresence initial={false}>
              {open && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <p className={`mt-1.5 max-h-[300px] overflow-y-auto whitespace-pre-wrap border-t pt-1.5 text-[12.5px] ${tone === "mine" ? "border-white/20 text-white/80" : "border-black/10 text-muted-foreground"}`}>
                    {talk.full}
                  </p>
                </motion.div>
              )}
            </AnimatePresence>
          </>
        )}
      </div>
      {children}
      </div>
    </div>
  );
}

/** One step the browser took ("Opened https://…", "Clicked Search"), and a picture after it. */
export type TrailStep = { at?: string; text: string };
export type TrailFrame = { n: number; step: string; url: string; title: string };

/** A step in a line of narration: addresses shortened to their site ("Opened pickle.com"). */
function plain(text: string): string {
  return text.replace(/https?:\/\/(?:www\.)?([^/\s]+)\S*/g, "$1").trim();
}

/**
 * What the computer did, in one line, as an agent app narrates it: the step going on now while it works,
 * or its first steps joined ("Opened pickle.com, read the page and took a screenshot") once it's done.
 */
function narrate(steps: TrailStep[], live: boolean, tx: (text: string, vars?: Record<string, string | number>) => string): string {
  if (live) return steps.length ? plain(steps[steps.length - 1].text) : "";
  const said = steps.map((s) => plain(s.text)).filter((t, i, all) => t && all.indexOf(t) === i);
  if (!said.length) return "";
  const lower = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
  const head = said.slice(0, 3).map((t, i) => (i ? lower(t) : t));
  const rest = said.length - head.length;
  const joined = head.length === 1 ? head[0] : `${head.slice(0, -1).join(", ")} ${tx("and")} ${head[head.length - 1]}`;
  return rest > 0
    ? rest === 1
      ? tx("{steps}, then 1 more step.", { steps: joined })
      : tx("{steps}, then {n} more steps.", { steps: joined, n: rest })
    : `${joined}.`;
}

type ComputerState = "working" | "needs" | "done";
const COMPUTER_STATE: Record<ComputerState, { label: string; tone: string }> = {
  working: { label: "Working", tone: "bg-blue-50 text-blue-700" },
  needs: { label: "Needs you", tone: "bg-amber-50 text-amber-800" },
  done: { label: "Done", tone: "bg-emerald-50 text-emerald-700" },
};

/**
 * The bot's own computer, as an agent app shows it: who and what it's doing in one line, then its browser
 * as a window on a soft desktop. Under it, whatever the view adds (its steps, the pictures, the buttons).
 */
function ComputerFrame({
  name,
  state,
  headline,
  site,
  screen,
  aside,
  children,
}: {
  name: string;
  state?: ComputerState;
  headline: string;
  site: string;
  screen: React.ReactNode;
  aside?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const t = useT();
  const pill = state && state !== "done" ? COMPUTER_STATE[state] : null;
  return (
    <div className="w-full max-w-[460px] overflow-hidden rounded-[18px] border border-line bg-surface text-left">
      <div className="flex items-start gap-3 px-3.5 pt-3">
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-semibold text-ink">{t("{name}'s computer", { name: t(name) })}</p>
          {headline && <p className="mt-0.5 line-clamp-2 break-words text-[12.5px] leading-snug text-muted-foreground">{headline}</p>}
        </div>
        {pill ? (
          <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${pill.tone}`}>
            {state === "working" && <CircleNotch size={10} className="animate-spin" />}
            {state === "needs" && <HandPointing size={10} weight="fill" />}
            {t(pill.label)}
          </span>
        ) : (
          aside
        )}
      </div>
      {/* The desktop, and its browser window */}
      <div className="mx-3 mt-2.5 rounded-[14px] bg-[linear-gradient(135deg,#dbe4ff_0%,#efe3ff_48%,#ffe4d1_100%)] p-2.5 sm:p-3">
        <div className="overflow-hidden rounded-[10px] bg-surface shadow-[0_14px_30px_-14px_rgba(15,23,42,0.5)] ring-1 ring-black/5">
          <div className="flex items-center gap-2 border-b border-line bg-surface-2 px-2.5 py-1.5">
            <span className="flex shrink-0 gap-1" aria-hidden>
              <span className="size-2 rounded-full bg-[#ff5f57]" />
              <span className="size-2 rounded-full bg-[#febc2e]" />
              <span className="size-2 rounded-full bg-[#28c840]" />
            </span>
            <span className="mx-auto flex min-w-0 max-w-[75%] items-center gap-1 rounded-md bg-surface px-2 py-0.5 text-[10.5px] text-muted-foreground">
              <Globe size={10} className="shrink-0" />
              <span className="truncate">{site}</span>
            </span>
            <span className="w-[32px] shrink-0" aria-hidden />
          </div>
          {screen}
        </div>
      </div>
      {children ?? <div className="h-3" />}
    </div>
  );
}

/**
 * What a bot's (or the Chief's) computer did, kept in the chat like an agent's replay: one line on what it
 * did, the page it ended on, the pictures it took after its steps (pick one, or step through them full size)
 * and its steps in words. Sign-in, account and payment pages stay blurred. Older answers kept only the last
 * page: that one picture shows.
 */
export function PageShot({
  src,
  url,
  title,
  name,
  steps = [],
  frames = [],
  frameSrc,
}: {
  src: string;
  url: string;
  title: string;
  name: string;
  steps?: TrailStep[];
  frames?: TrailFrame[];
  frameSrc?: (n: number) => string;
}) {
  const t = useT();
  const shots = frameSrc && frames.length ? frames.map((f) => ({ ...f, src: frameSrc(f.n) })) : [{ n: 0, step: "", url, title, src }];
  const [at, setAt] = useState(shots.length - 1);
  const [full, setFull] = useState(false);
  const [gone, setGone] = useState(false);
  const [list, setList] = useState(false);
  const [open, setOpen] = useState(false);
  const pick = shots[Math.min(at, shots.length - 1)];
  useEffect(() => {
    if (!full) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFull(false);
      if (e.key === "ArrowLeft") setAt((v) => Math.max(0, v - 1));
      if (e.key === "ArrowRight") setAt((v) => Math.min(shots.length - 1, v + 1));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [full, shots.length]);
  if (gone) return null;
  const hidden = PRIVATE.test(pick.url);
  const site = domain(pick.url) ?? (pick.title || t("a page"));
  const headline = narrate(steps, false, t) || t("Looked at {site}.", { site: domain(url) ?? (title || t("a page")) });
  const count = steps.length || shots.length;
  const unit = steps.length ? (count === 1 ? t("1 step") : t("{n} steps", { n: count })) : count === 1 ? t("1 picture") : t("{n} pictures", { n: count });
  if (!open) {
    const last = shots[shots.length - 1];
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-expanded={false}
        className="group flex w-full max-w-[460px] items-center gap-3 rounded-[14px] border border-line bg-surface p-1.5 pr-3 text-left transition hover:border-line-strong hover:bg-surface-2"
      >
        <span className="relative h-10 w-16 shrink-0 overflow-hidden rounded-[9px] bg-surface-2 ring-1 ring-black/5">
          {/* eslint-disable-next-line @next/next/no-img-element -- a picture the backend kept */}
          <img
            src={last.src}
            alt=""
            draggable={false}
            onError={() => shots.length === 1 && setGone(true)}
            className={`size-full object-cover object-top ${PRIVATE.test(last.url) ? "blur-sm" : ""}`}
          />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[12.5px] font-semibold leading-tight text-ink">{t("{name}'s computer", { name: t(name) })}</span>
          <span className="mt-0.5 block truncate text-[12px] leading-tight text-muted-foreground">{headline}</span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 text-[11.5px] font-medium text-muted-foreground transition group-hover:text-ink">
          {unit}
          <CaretDown size={10} weight="bold" />
        </span>
      </button>
    );
  }
  return (
    <ComputerFrame
      name={name}
      headline={headline}
      site={site}
      aside={
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-expanded
          aria-label={t("Hide the computer")}
          title={t("Hide")}
          className="-mr-1 shrink-0 rounded-md p-1 text-muted-foreground transition hover:bg-surface-2 hover:text-ink"
        >
          <CaretUp size={12} weight="bold" />
        </button>
      }
      screen={
        <button
          type="button"
          disabled={hidden}
          onClick={() => setFull(true)}
          title={hidden ? t("Hidden here: a sign-in or account page") : pick.step ? t("{step}: see it full size", { step: pick.step }) : t("See it full size")}
          className="group relative block w-full overflow-hidden bg-surface-2"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- a picture the backend kept */}
          <img
            key={pick.src}
            src={pick.src}
            alt={t("{name}'s computer: {page}", { name: t(name), page: pick.title || site })}
            onError={() => shots.length === 1 && setGone(true)}
            draggable={false}
            className={`block aspect-[16/10] w-full select-none object-cover object-top transition duration-500 group-enabled:group-hover:scale-[1.02] ${hidden ? "scale-105 blur-md" : ""}`}
          />
          {hidden && (
            <span className="absolute inset-0 grid place-items-center">
              <span className="inline-flex items-center gap-1 rounded-full bg-surface px-2.5 py-1 text-[10.5px] font-medium text-ink shadow-xs">
                <LockSimple size={11} weight="bold" /> {t("Sign-in page, hidden")}
              </span>
            </span>
          )}
        </button>
      }
    >
      <div className="px-3.5 pb-3 pt-2.5">
        {/* The pictures in order: one after each step (or burst of steps). */}
        {shots.length > 1 && (
          <div className="mb-2 flex gap-1.5 overflow-x-auto" role="tablist" aria-label={t("Pictures, in order")}>
            {shots.map((s, i) => (
              <button
                key={s.src}
                type="button"
                role="tab"
                aria-selected={i === at}
                title={s.step || s.title}
                onClick={() => setAt(i)}
                className={`relative h-10 w-16 shrink-0 overflow-hidden rounded-md border transition ${
                  i === at ? "border-ink ring-1 ring-ink" : "border-line opacity-70 hover:opacity-100"
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- a picture the backend kept */}
                <img src={s.src} alt="" draggable={false} className={`size-full object-cover object-top ${PRIVATE.test(s.url) ? "blur-sm" : ""}`} />
                <span className="absolute bottom-0.5 left-0.5 rounded bg-black/60 px-1 text-[9px] font-semibold text-white">{i + 1}</span>
              </button>
            ))}
          </div>
        )}
        {steps.length > 0 ? (
          <>
            <button
              type="button"
              onClick={() => setList(!list)}
              aria-expanded={list}
              className="inline-flex items-center gap-1 text-[11.5px] font-medium text-muted-foreground transition hover:text-ink"
            >
              <CaretRight size={10} weight="bold" className={`transition ${list ? "rotate-90" : ""}`} />
              {list ? t("Hide the steps") : steps.length === 1 ? t("1 step") : t("{n} steps", { n: steps.length })}
            </button>
            {list && (
              <ol className="mt-1.5 space-y-1">
                {steps.map((s, i) => {
                  const shown = shots.findIndex((f) => f.step && f.step === s.text);
                  return (
                    <li key={i} className="flex min-w-0 items-start gap-2 text-[11.5px] leading-snug">
                      <span className="mt-[5px] size-1.5 shrink-0 rounded-full bg-line-strong" aria-hidden />
                      {shown >= 0 ? (
                        <button
                          type="button"
                          onClick={() => setAt(shown)}
                          className={`min-w-0 break-words text-left transition hover:text-ink ${shown === at ? "font-medium text-ink" : "text-muted-foreground"}`}
                        >
                          {plain(s.text)}
                        </button>
                      ) : (
                        <span className="min-w-0 break-words text-muted-foreground">{plain(s.text)}</span>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </>
        ) : null}
      </div>
      {full &&
        createPortal(
          <div
            className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-3 sm:p-8"
            onClick={(e) => {
              // A click stops here: it would otherwise reach the card under the page and open the bot's chat.
              e.stopPropagation();
              setFull(false);
            }}
          >
            <div role="dialog" aria-label={t("{name}'s computer", { name: t(name) })} className="w-full max-w-5xl overflow-hidden rounded-2xl bg-surface shadow-xl" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
                <Globe size={15} className="shrink-0 text-muted-foreground" />
                <p className="min-w-0 flex-1 truncate text-[12.5px]">
                  <span className="font-semibold text-ink">{site}</span>
                  {(pick.step || pick.title) && <span className="text-muted-foreground"> · {plain(pick.step) || pick.title}</span>}
                </p>
                {shots.length > 1 && (
                  <span className="flex shrink-0 items-center gap-1 text-[11.5px] text-muted-foreground">
                    <button type="button" aria-label={t("Previous picture")} disabled={at === 0} onClick={() => setAt(at - 1)} className="rounded-md p-1 hover:bg-surface-2 hover:text-ink disabled:opacity-40">
                      <CaretLeft size={14} weight="bold" />
                    </button>
                    {t("{n} of {total}", { n: at + 1, total: shots.length })}
                    <button type="button" aria-label={t("Next picture")} disabled={at === shots.length - 1} onClick={() => setAt(at + 1)} className="rounded-md p-1 hover:bg-surface-2 hover:text-ink disabled:opacity-40">
                      <CaretRight size={14} weight="bold" />
                    </button>
                  </span>
                )}
                <button type="button" aria-label={t("Close")} onClick={() => setFull(false)} className="rounded-md p-1 text-muted-foreground hover:bg-surface-2 hover:text-ink">
                  <X size={16} />
                </button>
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element -- a picture the backend kept */}
              <img src={pick.src} alt={t("{name}'s computer: {page}", { name: t(name), page: pick.title || site })} className="block max-h-[80dvh] w-full object-contain object-top" />
            </div>
          </div>,
          document.body,
        )}
    </ComputerFrame>
  );
}

/** What the bot looked up: its searches in words, then the sites it read. */
function WebRow({ searches, sites, live }: { searches: string[]; sites: string[]; live: boolean }) {
  const t = useT();
  const [all, setAll] = useState(false);
  const shownSites = all ? sites : sites.slice(0, 4);
  return (
    <div className="mt-2.5 space-y-1.5 px-0.5">
      {searches.length > 0 && (
        <p className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
          <MagnifyingGlass size={12} className="shrink-0" />
          <span className="shrink-0">{live ? t("Searching") : searches.length === 1 ? t("Searched 1 time") : t("Searched {n} times", { n: searches.length })}</span>
          <span className="min-w-0 truncate text-ink" title={searches.join("\n")}>
            &ldquo;{searches[searches.length - 1]}&rdquo;
          </span>
        </p>
      )}
      {sites.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
          <Globe size={12} className="shrink-0" />
          <span className="mr-0.5">{live ? t("Reading") : sites.length === 1 ? t("Read 1 site") : t("Read {n} sites", { n: sites.length })}</span>
          {shownSites.map((s) => (
            <span key={s} className="inline-flex max-w-[220px] items-center rounded-full border border-line bg-surface-2 px-2 py-px text-[10.5px] text-muted-foreground">
              <span className="truncate">{s}</span>
            </span>
          ))}
          {sites.length > shownSites.length && (
            <button type="button" onClick={() => setAll(true)} className="rounded-full px-1.5 text-[10.5px] font-medium text-faint hover:text-primary">
              {t("+{n} more", { n: sites.length - shownSites.length })}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The bot's computer, live, while it works: what it's doing now in one line, its browser playing smoothly
 * (Chrome's own screencast; pictures every few seconds if the stream can't start), and its latest steps.
 * Sign-in, account and payment pages stay blurred here: the full view, where the owner takes over, opens
 * over the chat.
 */
export function BrowserPeek({
  projectId,
  botKey,
  name,
  fresh = false,
  compact = false,
}: {
  projectId: string;
  botKey: string;
  name: string;
  /** Only once it takes a step in this piece of work (its browser may still be open on an older page). */
  fresh?: boolean;
  /** One quiet line (where it is) with the live picture a tap away, as an assistant app shows background
   *  work; the whole window still opens when the browser needs the owner. */
  compact?: boolean;
}) {
  const t = useT();
  const { status, reload } = useBotBrowser(projectId, botKey, true);
  // Its steps from this piece of work on (the browser's log keeps earlier ones too).
  const [since] = useState(() => Date.now() - 10_000);
  const did = (status?.steps ?? []).filter((s) => Date.parse(s.at) >= since);
  const [n, setN] = useState(0);
  const [poll, setPoll] = useState(false); // the stream didn't start: a picture every few seconds instead
  const [full, setFull] = useState(false);
  const timer = useRef<number | null>(null);
  const open = Boolean(status?.open);
  useEffect(() => () => {
    if (timer.current) window.clearTimeout(timer.current);
  }, []);
  useEffect(() => {
    if (!full) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && setFull(false);
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [full]);
  if (!open || !status || (fresh && did.length === 0 && !status.ask)) return null;
  const ask = status.ask;
  const hidden = ask?.kind === "take_over" || PRIVATE.test(status.url ?? "");
  const site = domain(status.url ?? "") ?? status.title ?? t("a page");
  const headline = ask
    ? ask.kind === "approve"
      ? t("Waiting for your OK: {message}", { message: ask.message })
      : t("Your turn: {message}", { message: ask.message })
    : narrate(did, true, t) || t("Opening its browser");
  const watch = full
    ? createPortal(
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-3 sm:p-6"
          onClick={(e) => {
            e.stopPropagation();
            if (e.target === e.currentTarget) setFull(false);
          }}
        >
          <div role="dialog" aria-label={t("{name}'s computer", { name: t(name) })} className="max-h-[92dvh] w-full max-w-4xl overflow-y-auto rounded-2xl bg-surface p-4 shadow-xl">
            <div className="flex items-center gap-2">
              <Browser size={16} className="text-muted-foreground" />
              <p className="flex-1 text-[13px] font-semibold">{t("{name}'s computer", { name: t(name) })}</p>
              <button type="button" aria-label={t("Close")} onClick={() => setFull(false)} className="rounded-md p-1 text-muted-foreground hover:bg-surface-2 hover:text-ink">
                <X size={16} />
              </button>
            </div>
            <LiveBrowser projectId={projectId} botKey={botKey} name={name} status={status} reload={reload} />
          </div>
        </div>,
        document.body,
      )
    : null;
  if (compact && !ask)
    return (
      <div className="mt-1.5 flex max-w-full items-center gap-2 rounded-full bg-surface-2 py-1 pl-3 pr-1 text-[12px] text-muted-foreground">
        <Globe size={13} className="shrink-0" />
        <span className="min-w-0 flex-1 truncate">{t("Looking at {site}", { site })}</span>
        <button
          type="button"
          onClick={() => setFull(true)}
          className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-surface px-2.5 text-[11.5px] font-medium text-ink shadow-xs transition hover:bg-surface-2"
        >
          <Browser size={12} />
          {t("Watch")}
        </button>
        {watch}
      </div>
    );
  return (
    <div className="mt-2.5">
      <ComputerFrame
        name={name}
        state={ask ? "needs" : "working"}
        headline={headline}
        site={site}
        screen={
          // The picture opens the live view too (when the bot hands over, that's where the owner acts).
          <button
            type="button"
            onClick={() => setFull(true)}
            title={ask?.kind === "take_over" ? t("Take over") : t("Watch full size")}
            className="relative block w-full cursor-pointer bg-surface-2 text-left"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- a live picture from the backend */}
            <img
              key={poll ? `p${n}` : `s${n}`}
              src={poll ? api.botBrowserFrameUrl(projectId, botKey, n) : api.botBrowserStreamUrl(projectId, botKey, n)}
              alt={t("{name}'s computer: {page}", { name: t(name), page: status.title ?? site })}
              draggable={false}
              onLoad={() => {
                if (poll) timer.current = window.setTimeout(() => setN((v) => v + 1), 2500);
              }}
              onError={() => {
                if (!poll) setPoll(true);
                else timer.current = window.setTimeout(() => setN((v) => v + 1), 4000);
              }}
              className={`block aspect-[16/10] w-full select-none object-cover object-top ${hidden ? "scale-105 blur-md" : ""}`}
            />
            {hidden && (
              <span className="absolute inset-0 grid place-items-center bg-surface/40 px-4 text-center text-[11px] font-medium text-ink">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-surface px-3 py-1 shadow-xs">
                  <LockSimple size={12} weight="bold" />
                  {ask?.kind === "take_over"
                    ? t("{name} handed you the browser. Click to take over", { name: t(name) })
                    : t("Hidden here: a sign-in or account page")}
                </span>
              </span>
            )}
          </button>
        }
      >
        <div className="px-3.5 pb-3 pt-2.5">
          {/* What it's doing, step by step, as it happens */}
          {did.length > 0 && (
            <ol className="mb-2.5 space-y-1" aria-live="polite">
              {did.slice(-4).map((s, i, shown) => {
                const now = i === shown.length - 1 && !ask;
                return (
                  <li key={`${s.at}-${i}`} className={`flex min-w-0 items-start gap-2 text-[11.5px] leading-snug ${now ? "text-ink" : "text-muted-foreground"}`}>
                    {now ? (
                      <CircleNotch size={11} className="mt-[3px] shrink-0 animate-spin" />
                    ) : (
                      <span className="mt-[5px] size-1.5 shrink-0 rounded-full bg-line-strong" aria-hidden />
                    )}
                    <span className="min-w-0 break-words">{plain(s.text)}</span>
                  </li>
                );
              })}
            </ol>
          )}
          <button
            type="button"
            onClick={() => setFull(true)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[12px] font-semibold transition active:scale-[0.98] ${
              ask ? "bg-ink text-white hover:bg-ink/85" : "border border-line bg-surface text-ink hover:bg-surface-2"
            }`}
          >
            <Browser size={13} weight="bold" />
            {ask ? (ask.kind === "approve" ? t("Review the step") : t("Take over")) : t("Watch full size")}
          </button>
        </div>
      </ComputerFrame>
      {/* Over the whole page (the card's own animation would otherwise hold a fixed panel inside it); a click
          stops there, as it would otherwise reach the card under the page and open the bot's chat. */}
      {watch}
    </div>
  );
}
