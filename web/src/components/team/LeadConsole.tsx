"use client";

import {
  ArrowCounterClockwise,
  ArrowDown,
  ArrowsOut,
  CaretDown,
  CaretRight,
  ArrowUp,
  At,
  ChatCircleDots,
  Check,
  CheckCircle,
  CircleNotch,
  Clock,
  Eye,
  FileText,
  Microphone,
  Paperclip,
  Phone,
  Plus,
  RocketLaunch,
  SealCheck,
  UsersThree,
  X,
} from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { createContext, Fragment, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { QUICK } from "@/components/ui/motion";
import { ReplyImages } from "@/components/stage/ReplySteps";
import ScaledFrame from "@/components/design/ScaledFrame";
import StageLayout from "@/components/stage/StageLayout";
import {
  api,
  isReference,
  messageFiles,
  messageSteps,
  type ChatFile,
  type DeployQuick,
  type DesignArtifact,
  type DiffFile,
  type LeadInfo,
  type Message,
  type ProjectDetail,
  type PullRequestView,
} from "@/lib/api";
import { translate, translateText, useT, useTText } from "@/lib/i18n";
import { composerMax } from "@/lib/utils";
import BranchChip from "./BranchChip";
import RepoChip from "./RepoChip";
import { AGENTS, type AgentView, joinNames, localNames, STATE_LABEL } from "./agents";
import { leadColor, LeadOrb, OrbFace } from "./Orb";
import { DrawerShell } from "./StageDrawer";
import ChatCards, { ACCOUNTS_CHANGED, AccountsCard, type CardContext, type ChatCard, PullRequestCard, readCards, WorkCard as BotWork } from "./ChatCards";
import { DiffView, Part } from "./DiffView";
import { hasPreview } from "./WorkPreview";
import WorkCard, { type Talk, type WorkContext, type WorkPiece } from "./WorkCard";
import { useDictation } from "./useDictation";
import { chatTime, GROUP_GAP, MINE, THEIRS } from "@/components/chat/messaging";
import { popClass, TypingBubble, useBeat, useReveal } from "@/components/chat/reveal";
import { CallBar, useCall } from "@/components/chat/call";

/** Something the lead said in this browser: where it passed a message, or why it couldn't. */
export interface LeadNote {
  id: string;
  at: number;
  text: string;
  tone?: "error";
}

const notesKey = (id: string) => `gagesite:lead-log:${id}`;

export function loadNotes(projectId: string): LeadNote[] {
  try {
    const raw = window.localStorage.getItem(notesKey(projectId));
    return raw ? (JSON.parse(raw) as LeadNote[]) : [];
  } catch {
    return [];
  }
}

export function saveNotes(projectId: string, notes: LeadNote[]) {
  try {
    window.localStorage.setItem(
      notesKey(projectId),
      JSON.stringify(notes.slice(-60)),
    );
  } catch {
    /* storage full or blocked: the notes just won't last */
  }
}

type Who = "lead" | "you" | "approved" | AgentView;

interface Item {
  id: string;
  at: number;
  who: Who;
  /** For your messages: the agent it went to. */
  to?: AgentView;
  text: string;
  tone?: "error";
  /** The lead's lines: a handoff to a bot, or a question for the owner. */
  kind?: "to_bot" | "from_bot" | "ask" | "approve" | "permit" | "done" | "offer";
  bot?: AgentView;
  /** The bot's name when it isn't on the canvas any more. */
  botName?: string;
  /** For a task or a report shown in brief: the whole text, opened on request. */
  full?: string;
  /** A task to a bot: the bot's answer, shown with it in one card. */
  reply?: Talk;
  /** The talk after the bot's first answer, in the same card: the lead's answers to its questions (or the
      owner's, passed on), each with the bot's reply to it. */
  more?: { task: Talk; reply?: Talk }[];
  /** When the lead gave the task (`at` moves to the answer once there is one). */
  taskAt?: number;
  /** A task's reference documents: the earlier bots' finished work the lead attached. */
  refs?: ChatFile[];
  /** Replies the owner can tap (a question's quick answers; a request for OK: yes first, then no). */
  options?: string[];
  /** What the lead put under its words to act on right here: a plan, a form to connect, the website... */
  cards?: ChatCard[];
  /** Your message waits for the lead to finish what it's doing: it reads it next. */
  queued?: boolean;
}

const time =(iso: string) =>
  new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`).getTime();
/**
 * A long message in brief: its first whole sentences, never a cut-off word (the server stores
 * the same for new lines; this covers older ones). Stops at a list's lead-in ("Here's what's in it:").
 */
/** A task still waiting on the bot's answer (to its last message, when the talk went on). */
function awaiting(i: Item): boolean {
  return i.more?.length ? !i.more[i.more.length - 1].reply : !i.reply;
}

function gist(text: string, limit = 220): string {
  const sentences: string[] = [];
  for (const raw of text.replace(/[#>*_`|]/g, "").split(/\r?\n/)) {
    const line = raw.replace(/^\s*(?:[-•]|\d+[.)])\s+/, "").trim();
    sentences.push(...line.split(/(?<=[.!?])\s+|(?<=:)\s+(?=-\s)/).filter((x) => x.trim()));
  }
  let out = "";
  for (const raw of sentences) {
    const sentence = raw.replace(/\s+/g, " ").replace(/^[\s-]+|[\s-]+$/g, "");
    if (out && (sentence.endsWith(":") || out.endsWith(":") || out.length + 2 + sentence.length > limit)) break;
    if (out && !/[.!?]$/.test(out)) out += ".";
    out = `${out} ${sentence}`.trim();
  }
  if (out.length > limit) {
    const cut = out.slice(0, limit);
    const stop = Math.max(cut.lastIndexOf(","), cut.lastIndexOf(";"), cut.lastIndexOf(":"));
    out = `${(stop > limit / 2 ? cut.slice(0, stop) : cut.slice(0, cut.lastIndexOf(" "))).replace(/[\s,;:-]+$/, "")}.`;
  }
  return out;
}

const stamp = (at: number) =>
  new Date(at).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

/** What can be attached: images and screenshots, PDFs, text, Word and PowerPoint (as in a bot's chat). */
const ATTACH_ACCEPT =
  "image/png,image/jpeg,image/webp,image/gif,.pdf,.txt,.md,.csv,.json,.log,.docx,.pptx";
const MAX_FILES = 10;

type Pending = {
  key: string;
  name: string;
  preview: string | null;
  state: "uploading" | "ready" | "failed";
  file?: ChatFile;
  error?: string;
};

interface LeadProps {
  projectId: string;
  detail: ProjectDetail;
  /** Every bot with a chat or a place on the team. */
  agents: AgentView[];
  /** The bots on the team (the ones the lead watches). */
  onTeam: Set<string>;
  messages: Record<string, Message[]>;
  notes: LeadNote[];
  /** The lead on the server: its chat and what it's doing. */
  lead: LeadInfo | null;
  /** Bots whose work is ready for approval. */
  ready: Record<string, boolean>;
  /** Ship Bot has the website ready to go online and it isn't online yet: the owner presses the button. */
  shipping?: DeployQuick | null;
  approval: Record<string, "ask" | "auto">;
  /** Resolves true once it's delivered. */
  onSend: (text: string, files: ChatFile[]) => Promise<boolean>;
  /** "Let the lead decide" under a bot's questions: the lead answers what it can. */
  onDecide?: () => Promise<void>;
  onApprove: (key: string) => Promise<void>;
  onOpenChat: (key: string) => void;
  onAddToTeam: (key: string) => void;
  /** Adds a bot the lead suggested (an "add_bot" card's id); false when it can't be found. */
  onAddBot?: (id: string) => boolean;
  /** The services switched on for each bot (its Connectors), and switching one on from a chat card. */
  attached?: Record<string, string[]>;
  onAttachService?: (bot: string, id: string) => void;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  onClose: () => void;
  /** On its own page (the Chats view): the page's header names the chat, so no title here. */
  bare?: boolean;
  /** Opens a bot somewhere else (the /v2 screen's middle column) instead of sliding it in over the chat. */
  onOpenBot?: (key: string) => void;
  /** Opens a bot's work (its output, a checklist to finish) beside the chat, so the owner stays here (/v2). */
  onOpenWork?: (key: string) => void;
  /** The /v2 message box: one rounded line (+, text, microphone, send) that grows as you write. */
  pill?: boolean;
}

/**
 * The Stackee lead, opened like any bot: its chat on the left (you, the lead, and every bot's
 * reports), the team on the right (who's working, who waits for you, what's ready to approve).
 */
/** The ready-made PR reviewer (backend main._PR_REVIEWER): its work shows in the pull request's card. */
const PR_REVIEWER = "agent-pr-reviewer";

// A time from the server ("...+00:00Z" from older rows too).
const when = (iso: string) => Date.parse(iso.replace(/\+00:00Z$/, "Z"));

export default function LeadConsole(props: LeadProps) {
  const t = useT();
  const { agents, onTeam, onClose, lead } = props;
  const team = agents.filter((a) => onTeam.has(a.stage.key));
  const working = agents.filter((a) => a.state === "working");
  const needsYou = lead?.state.status === "waiting_owner" ? [lead] : agents.filter((a) => a.state === "your_turn" && props.ready[a.stage.key]);
  const done = team.filter(
    (a) => a.state === "done" || a.state === "skipped",
  ).length;

  return (
    <DrawerShell
      label={t("Stackee lead")}
      color={leadColor(props.projectId)}
      avatar={<LeadOrb projectId={props.projectId} state={needsYou.length ? "your_turn" : working.length || lead?.busy ? "working" : "idle"} size={40} />}
      title={t("Stackee lead")}
      chip={
        needsYou.length ? (
          <span className="inline-flex h-5 shrink-0 items-center gap-1.5 rounded-full bg-amber-50 px-2 text-[10px] font-semibold text-amber-700">
            <span className="size-1.5 animate-pulse rounded-full bg-amber-500" />{" "}
            {needsYou.length === 1 ? t("1 needs you") : t("{n} need you", { n: needsYou.length })}
          </span>
        ) : working.length ? (
          <span className="inline-flex h-5 shrink-0 items-center gap-1.5 rounded-full bg-accent px-2 text-[10px] font-semibold text-accent-foreground">
            <span className="size-1.5 animate-pulse rounded-full bg-primary" />{" "}
            {t("Working")}
          </span>
        ) : null
      }
      subtitle={`${team.length === 1 ? t("Watching 1 bot") : t("Watching {n} bots", { n: team.length })} · ${t("{n} done", { n: done })}${working.length ? ` · ${t("{n} working", { n: working.length })}` : ""}`}
      onClose={onClose}
    >
      <StageLayout
        chat={<LeadChat {...props} />}
        panel={<TeamPanel {...props} />}
        panelLabel={t("Team")}
        panelIcon={UsersThree}
        chatBusy={working.length > 0 || Boolean(lead?.busy)}
        startPanelClosed
      />
    </DrawerShell>
  );
}

/* ---------- the conversation ---------- */

export function LeadChat({
  projectId,
  detail,
  agents,
  onTeam,
  messages,
  notes,
  lead,
  ready,
  shipping = null,
  approval,
  onSend,
  onDecide,
  onApprove,
  onAddToTeam,
  onAddBot,
  attached,
  onAttachService,
  inputRef,
  bare = false,
  onOpenBot,
  onOpenWork,
  pill = false,
}: LeadProps) {
  const t = useT();
  const tText = useTText();
  const [text, setText] = useState("");
  const [deciding, setDeciding] = useState(false);
  const [sending, setSending] = useState(false);
  const [approving, setApproving] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [pending, setPending] = useState<Pending[]>([]);
  const [dragging, setDragging] = useState(false);
  const feed = useRef<HTMLDivElement>(null);
  // Scrolled well up the chat: a round arrow floats above the composer to jump back to the latest.
  const [away, setAway] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  // "@" being typed: where it starts and what follows it, for the list of bots.
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  const [pick, setPick] = useState(0);
  // The box's hint whole, never cut: the long one where it fits on its line, else the short one. Measured
  // in the box's own font, so it holds in either language and at any width (a phone, a side panel open).
  const longHint = t("Message the team, or @ a bot");
  const [roomy, setRoomy] = useState(true);
  useEffect(() => {
    const el = inputRef.current;
    if (!el || !pill) return;
    const canvas = document.createElement("canvas").getContext("2d");
    const check = () => {
      if (!canvas) return;
      const cs = getComputedStyle(el);
      canvas.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const room = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      setRoomy(canvas.measureText(longHint).width <= room - 4);
    };
    check();
    const watch = new ResizeObserver(check);
    watch.observe(el);
    return () => watch.disconnect();
  }, [inputRef, pill, longHint]);
  // The pill box: the + menu, and whether the text outgrew one line (it then takes the full width,
  // with the buttons on a row under it). `tallAt` is the length it outgrew at, so it doesn't flip
  // back and forth while the wider box fits the same text again.
  const [plusOpen, setPlusOpen] = useState(false);
  const [tallAt, setTallAt] = useState<number | null>(null);
  const tall = tallAt !== null;
  const dictation = useDictation((spoken) => setText((t) => (t.trim() ? `${t.replace(/\s+$/, "")} ${spoken}` : spoken)));
  // The bot whose work slides in over the chat for review (its output only, not its chat).
  const [review, setReview] = useState<string | null>(null);
  // The panel over the chat shows a bot's own chat (what it's doing now) or its work (the output).
  const [reviewView, setReviewView] = useState<PanelView>("output");
  const openWork = (key: string) => {
    if (onOpenWork) return onOpenWork(key);
    if (onOpenBot) return onOpenBot(key);
    setReviewView("output");
    setReview(key);
  };
  const openBot = (key: string) => {
    if (onOpenBot) return onOpenBot(key);
    setReviewView("chat");
    setReview(key);
  };

  function findMention(el: HTMLTextAreaElement) {
    const before = el.value.slice(0, el.selectionStart ?? el.value.length);
    const found = /(^|\s)@([^\s@]{0,24})$/.exec(before);
    setMention(found ? { start: before.length - found[2].length - 1, query: found[2] } : null);
    if (!found || found[2] !== mention?.query) setPick(0);
  }
  function insertMention(bot: AgentView) {
    const el = inputRef.current;
    if (!mention || !el) return;
    const end = mention.start + 1 + mention.query.length;
    const tag = `@${bot.look.name} `;
    const next = text.slice(0, mention.start) + tag + text.slice(end);
    setText(next);
    setMention(null);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(mention.start + tag.length, mention.start + tag.length);
    });
  }
  function startMention() {
    const el = inputRef.current;
    if (!el) return;
    const at = el.selectionStart ?? text.length;
    const tag = at > 0 && !/\s/.test(text[at - 1]) ? " @" : "@";
    setText(text.slice(0, at) + tag + text.slice(at));
    setMention({ start: at + tag.length - 1, query: "" });
    setPick(0);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(at + tag.length, at + tag.length);
    });
  }

  const byKey = useMemo(
    () => Object.fromEntries(agents.map((a) => [a.stage.key, a])),
    [agents],
  );
  const items = useMemo(() => {
    const name = (key: string) => byKey[key]?.look.name ?? key;
    const list: Item[] = [
      {
        id: "hello",
        at: time(detail.project.created_at),
        who: "lead",
        text: t("Hi, I'm the Stackee lead for {project}. Tell me about your business. I hand each part to the bots you connected, keep an eye on all of them, and bring you what needs you.", { project: detail.project.name }),
      },
    ];
    // The lead's own chat (server): the owner, the lead, and what passed between it and the bots.
    const leadMessages = lead?.messages ?? [];
    const since = leadMessages.length ? time(leadMessages[0].created_at) : Infinity;
    for (const m of leadMessages) {
      let kind = "note";
      let botKey: string | null = null;
      let brief: string | null = null;
      let options: string[] | undefined;
      let cards: ChatCard[] | undefined;
      let queued = false;
      try {
        const step = JSON.parse(m.steps ?? "[]")[0] ?? {};
        queued = step.queued === true;
        kind = step.kind ?? "note";
        botKey = step.bot ?? null;
        brief = step.brief ?? null;
        options = Array.isArray(step.options) ? step.options.map(String).slice(0, 3) : undefined;
        cards = readCards(step.cards);
      } catch {
        /* an older line: shown as the lead's */
      }
      const bot = botKey ? byKey[botKey] : undefined;
      const botName = botKey ? (bot?.look.name ?? AGENTS[botKey]?.name ?? "a bot") : undefined;
      const at = time(m.created_at);
      if (m.role === "user") list.push({ id: `l${m.id}`, at, who: "you", text: m.content, queued: queued && !!lead?.busy });
      else if (kind === "to_bot" || kind === "from_bot") {
        // The whole task or report went through; the chat shows it in brief, the rest on request.
        // An older task, stored without its brief: its title line, without the "from the lead" preamble.
        const short = brief || gist(m.content.replace(/^Your task from the Stackee lead:\s*/, ""));
        const full = short.length < m.content.trim().length - 2 ? m.content : undefined;
        // A bot's answer joins the lead's task to it (the newest one it hasn't answered): one card for both,
        // placed at the answer, the latest news.
        const task = kind === "from_bot" && bot ? [...list].reverse().find((i) => i.kind === "to_bot" && i.bot === bot && awaiting(i)) : undefined;
        // A message that isn't a new task ("Your task from the Stackee lead: ...") follows up the bot's
        // last one, answered: the answers to its questions. It joins that card, so the talk reads in order.
        // The owner's own message to the bot, or anything after that work went to the owner for approval,
        // is new work: a card of its own.
        const follows = (i: Item) => !list.some((j) => j.kind === "approve" && j.bot === bot && j.at >= (i.taskAt ?? i.at));
        const earlier =
          kind === "to_bot" && bot && !/^(Your task from the Stackee lead|The owner wrote to you directly):/.test(m.content)
            ? [...list].reverse().find((i) => i.kind === "to_bot" && i.bot === bot && follows(i))
            : undefined;
        if (task) {
          const turn = task.more?.[task.more.length - 1];
          if (turn) turn.reply = { at, text: short, full };
          else {
            task.reply = { at, text: short, full };
            task.taskAt = task.at;
          }
          task.at = at;
        } else if (earlier && !awaiting(earlier)) {
          const body = m.content
            .replace(/^Your questions, answered by the Stackee lead[^\n]*\n+/, "")
            .replace(/\n+Finish the work with these answers[\s\S]*$/, "")
            .trim();
          const said = gist(body);
          earlier.more = [...(earlier.more ?? []), { task: { at, text: said, full: said.length < body.length - 2 ? m.content : undefined } }];
          earlier.at = at;
        } else if (kind === "from_bot" && bot) list.push({ id: `l${m.id}`, at, who: bot, kind, text: short, full });
        else list.push({ id: `l${m.id}`, at, who: "lead", kind, bot, botName, text: short, full, refs: messageFiles(m).filter(isReference) });
      }
      // The lead's line that it answered a bot's questions itself: the answers show in that bot's card.
      else if (kind === "note" && bot && /asked a few things I could settle myself/.test(m.content)) continue;
      else {
        // A plan shown as its card: the words keep only the lead's note before the numbered list.
        const text = cards?.some((c) => c.type === "plan") ? m.content.split(/\n*Here's the plan, \d+ tasks?:/)[0].trim() : m.content;
        list.push({ id: `l${m.id}`, at, who: "lead", kind: kind === "ask" || kind === "approve" || kind === "permit" || kind === "done" || kind === "offer" ? kind : undefined, bot, botName, text, options, cards });
      }
    }
    for (const agent of agents) {
      const key = agent.stage.key;
      if (agent.custom) continue;
      // A bot's own chat before the lead ran the team (after that, the lead's chat has it).
      const thread = (messages[key] ?? []).filter((m) => time(m.created_at) < since);
      if (thread.length) {
        const waited = agent.needs.map((k) => t(name(k)));
        list.push({
          id: `assign-${key}`,
          at: time(thread[0].created_at) - 1,
          who: "lead",
          text: `${t("{name}, you're up: {does}.", { name: t(agent.look.name), does: t(agent.look.does) })}${
            waited.length
              ? ` ${waited.length > 1 ? t("{names} are done.", { names: joinNames(waited, t("and")) }) : t("{names} is done.", { names: waited[0] })}`
              : ""
          }`,
        });
      }
      for (const m of thread) {
        if (m.role === "user")
          list.push({
            id: `m${m.id}`,
            at: time(m.created_at),
            who: "you",
            to: agent,
            text: gist(m.content, 400),
            full: gist(m.content, 400).length < m.content.trim().length - 2 ? m.content : undefined,
          });
        else
          list.push({
            id: `m${m.id}`,
            at: time(m.created_at),
            who: agent,
            text: gist(m.content),
            full: gist(m.content).length < m.content.trim().length - 2 ? m.content : undefined,
            tone: m.role === "error" ? "error" : undefined,
          });
      }
      if (agent.stage.approved_at && agent.state === "done") {
        const next = agents
          .filter((a) => a.needs.includes(key))
          .map((a) => t(a.look.name));
        list.push({
          id: `ok-${key}`,
          at: time(agent.stage.approved_at),
          who: "approved",
          text: `${t("{name}'s work is approved.", { name: t(agent.look.name) })}${next.length ? ` ${t("Handing over to {names}.", { names: joinNames(next, t("and")) })}` : ""}`,
        });
      }
    }
    for (const n of notes)
      list.push({
        id: n.id,
        at: n.at,
        who: "lead",
        text: n.text,
        tone: n.tone,
      });
    list.sort((a, b) => a.at - b.at);
    // The lead reading your oldest waiting message right now: that one isn't waiting any more.
    const reading = lead?.busy && lead.state.detail === "Planning the tasks" ? list.find((i) => i.queued) : undefined;
    if (reading) reading.queued = false;
    return list;
  }, [agents, messages, notes, detail, byKey, lead, t]);
  const queuedCount = items.filter((i) => i.queued).length;

  // Pull requests opened from a bot's approved work: they show in that work's card, in place.
  const [prs, setPrs] = useState<PullRequestView[]>([]);
  useEffect(() => {
    let live = true;
    api
      .pullRequests(projectId)
      .then((r) => live && setPrs(r.pull_requests))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [projectId, items.length]);
  // Each finished piece of work from a bot made in Stackee (the lead's "finished" message) is one card,
  // and the pull request its approval opened (the first one after it, by that bot) is that card's next state.
  const units = useMemo(() => {
    const out = new Map<string, PullRequestView | null>();
    const asks = items.filter((i) => i.who === "lead" && i.kind === "approve" && i.bot?.custom);
    for (const i of asks) out.set(i.id, null);
    for (const pr of [...prs].sort((a, b) => when(a.created_at) - when(b.created_at))) {
      const at = when(pr.created_at);
      const owner = [...asks].reverse().find((i) => i.bot?.stage.key === pr.bot && i.at <= at + 60_000 && out.get(i.id) === null);
      if (owner) out.set(owner.id, pr);
    }
    return out;
  }, [items, prs]);
  const newestUnit = useMemo(() => [...items].reverse().find((i) => units.has(i.id))?.id, [items, units]);
  const kept = useMemo(() => {
    const approvedLines = new Set(
      agents.filter((a) => a.custom).flatMap((a) => [`Approved ${a.look.name}'s work.`, t("Approved {name}'s work.", { name: t(a.look.name) })]),
    );
    const opened = [...units.values()].filter((pr): pr is PullRequestView => !!pr);
    const claimed = new Set(opened.map((pr) => String(pr.id)));
    const numbers = new Set(opened.map((pr) => pr.number));
    // The bot's own task card for that work: the work card holds its summary, preview and decision.
    const folded = new Set<string>();
    for (const u of items) {
      if (!units.has(u.id) || !u.bot) continue;
      const task = items.filter((i) => i.kind === "to_bot" && i.bot?.stage.key === u.bot!.stage.key && i.at <= u.at).pop();
      if (task) folded.add(task.id);
    }
    // The lead's plain notes right after a work card, before the owner says anything: older replies that
    // retold the card ("added the About section... approve it", "pull request #1 is open"). The card has it.
    const retold = new Set<string>();
    let after: Item | null = null;
    for (const i of items) {
      if (units.has(i.id)) after = i;
      else if (i.who === "you") after = null;
      else if (
        after?.bot &&
        i.who === "lead" &&
        !i.kind &&
        !i.cards?.length &&
        !i.options?.length &&
        (i.text.includes(after.bot.look.name) || /pull request/i.test(i.text))
      )
        retold.add(i.id);
    }
    // A question the owner has answered since (a message of theirs came after): a plain message, without
    // its @Human, its choices or its GitHub panel; it's settled.
    const lastOwner = Math.max(-Infinity, ...items.filter((i) => i.who === "you").map((i) => i.at));
    const settle = (i: Item): Item =>
      i.who === "lead" && (i.kind === "ask" || i.kind === "permit") && i.at < lastOwner
        ? { ...i, kind: undefined, options: undefined, cards: i.cards?.filter((c) => !(c.type === "connect" && c.what === "repo")) }
        : i.who === "lead" && (i.kind === "done" || i.kind === "offer") && i.at < lastOwner
          ? { ...i, options: undefined } // the owner wrote since: its next steps are settled
          : i;
    return items.filter((i) => {
      if (folded.has(i.id) || retold.has(i.id)) return false;
      // The bare "Approved X's work." after the owner approved in a work card: the card shows it.
      if (i.who === "lead" && i.kind !== "approve" && approvedLines.has(i.text.trim())) return false;
      // "Opened / Updated / reviewed pull request #N" with its card: the work card already shows it.
      if (
        i.who === "lead" &&
        i.cards?.length &&
        i.cards.every((c) => c.type === "pull_request" && claimed.has(c.id)) &&
        /pull request #\d+/i.test(i.text)
      )
        return false;
      // The PR reviewer's task on a pull request shown there: its verdict is in that card.
      if (i.bot?.stage.key === PR_REVIEWER) {
        const n = /pull request #(\d+)/i.exec(i.text);
        if (n && numbers.has(Number(n[1]))) return false;
        if (i.kind !== "to_bot" && /^Approved /.test(i.text)) return false;
      }
      return true;
    }).map(settle);
  }, [items, units, agents, t]);

  // New messages that arrive together (a reply with its cards, the bots' news) come in one at a time,
  // as in a messaging app, with a typing pause between them. What was there on opening shows at once,
  // and so does everything waiting once the owner sends a message of their own.
  const { visible, waiting, flush, fresh } = useReveal(kept, (i) => ({
    id: i.id,
    at: i.at,
    mine: i.who === "you",
    length: i.text.length,
    // A message with cards or the bot's work under it gets a longer look before the next one.
    parts: !!(i.cards?.length || i.refs?.length || i.options?.length || i.bot),
  }));

  const shown = all ? visible : visible.slice(-30);

  // A hands-free call: what the owner says goes out as a message, and the lead's new replies are read out.
  const call = useCall({ send: (words) => onSend(words, []), who: "the lead" });
  const spoken = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!call.active) {
      spoken.current = null;
      return;
    }
    // What was in the chat when the call began isn't read out; each lead message shown after it is, once.
    if (!spoken.current) {
      spoken.current = new Set(visible.map((i) => i.id));
      return;
    }
    for (const i of visible) {
      if (spoken.current.has(i.id)) continue;
      spoken.current.add(i.id);
      if (i.who === "lead" && i.text.trim()) call.reply(localNames(tText(i.text), t));
    }
  }, [call, visible, tText, t]);
  // Each bot's newest task in the chat: the one its run going on now belongs to.
  const latestTask = useMemo(() => {
    const ids = new Set<string>();
    const seen = new Set<string>();
    for (const i of [...items].reverse())
      if (i.kind === "to_bot" && i.bot && !seen.has(i.bot.stage.key)) {
        seen.add(i.bot.stage.key);
        ids.add(i.id);
      }
    return ids;
  }, [items]);
  const work: WorkContext = {
    projectId,
    tasks: lead?.tasks ?? [],
    messages,
    activeRuns: detail.active_runs ?? (detail.active_run ? [detail.active_run] : []),
    openBot,
  };
  // The lead's latest question or request to the owner about each bot: it gets a button to the bot's work.
  const latestAsk = useMemo(() => {
    const seen = new Set<string>();
    const ids = new Set<string>();
    for (const i of [...items].reverse()) {
      if ((i.kind === "ask" || i.kind === "approve") && i.bot && !seen.has(i.bot.stage.key)) {
        seen.add(i.bot.stage.key);
        ids.add(i.id);
      }
    }
    return ids;
  }, [items]);
  const reviewing = review ? byKey[review] : undefined;
  // Bots whose latest finished work shows as its card in the chat (with its own Approve).
  const unitBots = useMemo(
    () => new Set(items.filter((i) => units.has(i.id) && latestAsk.has(i.id) && i.bot).map((i) => i.bot!.stage.key)),
    [items, units, latestAsk],
  );
  const cardCtx: CardContext = {
    projectId,
    projectName: detail.project.name,
    agents,
    tasks: lead?.tasks ?? [],
    openWork,
    openBot,
    send: (words: string) => onSend(words, []),
    addBot: onAddBot,
    attached,
    attachService: onAttachService,
    messages,
  };
  const team = agents.filter((a) => onTeam.has(a.stage.key));
  const people = team.filter((a) => a.connected);
  const working = agents.filter((a) => a.state === "working");
  // The lead asks for replies itself; what's left for these cards is work ready to approve.
  const needsYou = agents.filter((a) => a.state === "your_turn" && (ready[a.stage.key] || !onTeam.has(a.stage.key)));
  const thinking = lead?.busy && lead.state.status === "thinking";
  // The lead's latest request for the owner's OK (Allow / Don't allow, or its own choices), or its
  // question with quick replies, while it still waits for the answer.
  const permitId =
    lead?.state.status === "waiting_owner"
      ? [...items]
          .reverse()
          .find(
            (i) =>
              (i.kind === "permit" || (i.kind === "ask" && i.options?.length)) &&
              (i.bot?.stage.key ?? null) === (lead.state.bot ?? null),
          )?.id
      : undefined;
  // The lead's final answer to the owner's request, or its answer that offers more work, while it's the
  // newest word: its next steps are buttons.
  const doneId = (() => {
    const newest = [...items].reverse().find((i) => i.who === "you" || i.kind === "done" || i.kind === "offer");
    return (newest?.kind === "done" || newest?.kind === "offer") && !lead?.busy ? newest.id : undefined;
  })();
  // The language the owner writes in here: the lead's fixed lines follow it (as the AI's own words do),
  // so a Korean chat isn't half English when the app's switch is on English, and the other way round.
  const talk = (() => {
    const mine = [...items].reverse().find((i) => i.who === "you");
    return mine ? (/[가-힣]/.test(mine.text) ? "ko" : "en") : undefined;
  })();
  // The lead's open questions to the owner about the bot it waits on: the lead can answer them itself.
  const decideItem =
    lead?.state.status === "waiting_owner" && !["approve", "permit"].includes(lead.state.question ?? "")
      ? [...items].reverse().find((i) => i.kind === "ask" && i.bot?.stage.key === lead.state.bot)
      : undefined;
  // Only on questions the lead hasn't gone through yet: once it decided, what's left is the owner's own facts.
  const decideId = decideItem && /^\d+[.)]\s/m.test(decideItem.text) && !decideItem.text.startsWith("I decided these for you") ? decideItem.id : undefined;
  async function decide() {
    if (!onDecide) return;
    setDeciding(true);
    try {
      await onDecide();
    } finally {
      setDeciding(false);
    }
  }
  async function answer(text: string) {
    setSending(true);
    await onSend(text, []);
    setSending(false);
  }
  const uploading = pending.some((p) => p.state === "uploading");
  const files = pending
    .filter((p) => p.state === "ready" && p.file)
    .map((p) => p.file!);

  // Whether the owner is reading at the bottom. New messages keep the chat there; scrolled up to read
  // something older, the chat stays put (the arrow button brings them down) unless they send one.
  const atBottom = useRef(true);
  const userScroll = useRef(0);
  // Before the chat is drawn: opened, it shows its newest message at once, never its top for a moment.
  useLayoutEffect(() => {
    const el = feed.current;
    if (!el) return;
    if (atBottom.current || items[items.length - 1]?.who === "you") el.scrollTop = el.scrollHeight;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on a new message, not on every change
  }, [visible.length, needsYou.length, waiting.length > 0]);
  // A card under the newest message fills in after it shows (the board, the accounts): while the owner
  // is at the bottom, the chat stays at the bottom as it grows.
  useEffect(() => {
    const el = feed.current;
    const inner = el?.firstElementChild;
    if (!el || !inner) return;
    let height = el.scrollHeight;
    const watch = new ResizeObserver(() => {
      const grew = el.scrollHeight - height;
      height = el.scrollHeight;
      if (grew > 0 && atBottom.current) el.scrollTop = el.scrollHeight;
    });
    watch.observe(inner);
    return () => watch.disconnect();
    // Again once the messages are in: the feed's content may not be there on the first render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible.length > 0]);
  // Opening the chat (or refreshing the page) lands on the newest message: for its first seconds, while
  // the cards and previews under the messages load and grow, it stays at the bottom, unless the owner
  // scrolls first.
  useEffect(() => {
    const el = feed.current;
    if (!el) return;
    const opened = Date.now();
    const timer = window.setInterval(() => {
      if (userScroll.current > opened || Date.now() - opened > 6000) return window.clearInterval(timer);
      if (el.scrollHeight - el.scrollTop - el.clientHeight > 2) el.scrollTop = el.scrollHeight;
    }, 120);
    return () => window.clearInterval(timer);
  }, []);

  function attach(list: File[]) {
    const room = MAX_FILES - pending.length;
    for (const file of list.slice(0, Math.max(0, room))) {
      const key = `${Date.now()}-${Math.random()}`;
      const preview = file.type.startsWith("image/")
        ? URL.createObjectURL(file)
        : null;
      setPending((p) => [
        ...p,
        {
          key,
          name: file.name || "screenshot.png",
          preview,
          state: "uploading",
        },
      ]);
      api
        .uploadChatFile(projectId, file)
        .then((saved) =>
          setPending((p) =>
            p.map((x) =>
              x.key === key ? { ...x, state: "ready", file: saved } : x,
            ),
          ),
        )
        .catch((e: Error) =>
          setPending((p) =>
            p.map((x) =>
              x.key === key ? { ...x, state: "failed", error: e.message } : x,
            ),
          ),
        );
    }
  }
  function drop(key: string) {
    setPending((p) => {
      const gone = p.find((x) => x.key === key);
      if (gone?.preview) URL.revokeObjectURL(gone.preview);
      return p.filter((x) => x.key !== key);
    });
  }

  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!pill || !el) return;
    el.style.height = "auto";
    if (text) el.style.height = `${Math.min(el.scrollHeight, composerMax())}px`; // empty: one line, its placeholder cut short
    // Only what's written counts: an empty box measures its placeholder, which wraps on a narrow screen.
    if (!text) {
      if (tall) setTallAt(null);
    } else if (!tall && (text.includes("\n") || el.scrollHeight > 46)) setTallAt(text.length);
    else if (tall && !text.includes("\n") && text.length < (tallAt ?? 0)) setTallAt(null);
  }, [text, pill, tall, tallAt, inputRef]);

  async function send() {
    const body = text.trim();
    if ((!body && !files.length) || sending || uploading) return;
    setSending(true);
    const ok = await onSend(body, files);
    setSending(false);
    if (ok) {
      setText("");
      pending.forEach((p) => p.preview && URL.revokeObjectURL(p.preview));
      setPending([]);
    }
  }

  const mirrorRef = useRef<HTMLDivElement>(null);

  async function approve(key: string) {
    setApproving(key);
    await onApprove(key);
    setApproving(null);
  }

  return (
    <LeadProject.Provider value={projectId}>
    <section
      className="relative flex h-full min-h-0 flex-col bg-canvas"
      aria-label={t("Conversation with the Stackee lead")}
    >
      <header className={`mx-auto w-full max-w-[868px] px-6 pb-2 pt-5 ${bare ? "max-lg:hidden" : ""}`}>
        <div className={`flex flex-wrap items-end gap-3 ${bare ? "justify-end" : "justify-between"}`}>
          <div className={bare ? "hidden" : "min-w-0"}>
            <h1 className="font-display text-xl font-bold tracking-tight">{t("Team chat")}</h1>
            <p className="text-[11.5px] text-muted-foreground">
              {t("You, the lead and your bots. The lead decides the small things and asks you before anything that matters. Type @ to give a bot work directly.")}
            </p>
          </div>
        </div>
      </header>

      <div
        ref={feed}
        // Only the owner's own scrolling (wheel, touch, keys, the scrollbar) stops the chat following
        // the newest message: a jump the page makes while messages come in doesn't.
        onWheel={() => (userScroll.current = Date.now())}
        onTouchMove={() => (userScroll.current = Date.now())}
        onKeyDown={() => (userScroll.current = Date.now())}
        onPointerDown={() => (userScroll.current = Date.now())}
        onScroll={(e) => {
          const el = e.currentTarget;
          const below = el.scrollHeight - el.scrollTop - el.clientHeight;
          if (below < 140) atBottom.current = true;
          else if (Date.now() - userScroll.current < 1500) atBottom.current = false;
          setAway(below > 320);
        }}
        className="relative min-h-0 flex-1 overflow-y-auto px-4 pb-8 lg:px-6"
        aria-live="polite"
      >
        <div className="mx-auto max-w-[820px] space-y-1 pt-3 [&>*+*:not(.feed-item)]:!mt-5">
          {visible.length > shown.length && (
            <button
              type="button"
              onClick={() => setAll(true)}
              className="mx-auto block rounded-full bg-surface-2 px-3 py-1 text-xs text-muted-foreground hover:text-ink"
            >
              {t("Show {n} earlier", { n: visible.length - shown.length })}
            </button>
          )}
          {/* As in a messaging app: messages in a row from one sender group together (one avatar, at the
              group's foot; the name over its first), and a time sits between messages far apart. */}
          {/* The lead's tasks to bots in a row (one bot or several at once) share one panel. */}
          {workRows(shown, work).map(({ item, n, group }) => {
            const prev = shown[n - 1];
            const next = shown[n + 1];
            const gap = !prev || item.at - prev.at > GROUP_GAP;
            const first = gap || sender(prev, work) !== sender(item, work);
            const last = !next || sender(next, work) !== sender(item, work) || next.at - item.at > GROUP_GAP;
            return (
            <div key={item.id} data-item={item.id} className={`feed-item ${first && n > 0 ? "pt-3" : ""} ${group && fresh(item) ? "bubble-in" : ""}`}>
            {gap && item.who !== "approved" && <p className="pb-3 pt-1 text-center text-[11px] font-medium text-faint">{chatTime(item.at)}</p>}
            {group && work ? (
              <WorkCard pieces={group.map((g) => workPiece(g, latestTask.has(g.id)))} ctx={work} />
            ) : units.has(item.id) && item.bot ? (
              <WorkUnit
                older={item.id !== newestUnit}
                agent={item.bot}
                summary={item.text}
                people={people}
                title={[...(lead?.tasks ?? [])].reverse().find((tk) => tk.bot === item.bot!.stage.key && tk.status !== "todo")?.title}
                pr={units.get(item.id) ?? null}
                waiting={latestAsk.has(item.id) && needsYou.some((a) => a.stage.key === item.bot!.stage.key) && !!ready[item.bot.stage.key]}
                saving={lead?.state.status === "waiting_owner" && lead.state.bot === item.bot.stage.key && !!lead.state.push}
                approving={approving === item.bot.stage.key}
                onApprove={() => approve(item.bot!.stage.key)}
                onAsk={() => {
                  setText(`@${item.bot!.look.name} `);
                  window.setTimeout(() => inputRef.current?.focus(), 0);
                }}
                cardCtx={cardCtx}
                refresh={items.length}
              />
            ) : (
            <FeedItem
              talk={talk}
              first={first}
              last={last}
              item={item}
              people={people}
              onReview={openWork}
              onOpenBot={openBot}
              onAnswer={(item.id === permitId || item.id === doneId) && !sending ? answer : undefined}
              onDecide={item.id === decideId && onDecide && !sending ? decide : undefined}
              deciding={deciding}
              showWork={latestAsk.has(item.id) && !(pill && item.bot && hasPreview(item.bot.stage.key))}
              cardCtx={cardCtx}
              work={work}
              latestTask={latestTask.has(item.id)}
              fresh={fresh(item)}
              extra={
                // On /v2, the bot's work itself, right under the lead's message about it (unless its card below
                // or a work card in the message shows it): the same card, with Hide it / Its chat, as everywhere.
                pill &&
                latestAsk.has(item.id) &&
                item.bot &&
                !needsYou.some((a) => a.stage.key === item.bot?.stage.key) &&
                !item.cards?.some((c) => c.type === "work" && c.bot === item.bot?.stage.key) ? (
                  <span className="mt-3 block max-w-[560px]">
                    <BotWork bot={item.bot.stage.key} ctx={cardCtx} startOpen refresh={items.length} noStyles />
                  </span>
                ) : undefined
              }
            />
            )}
            </div>
            );
          })}

          {waiting.length > 0 && !thinking && !flush && (
            // More is on its way (the next message in line): its sender typing.
            <TypingBubble
              className="pt-2"
              label={t("Typing")}
              avatar={
                waiting[0].who === "lead" || typeof waiting[0].who === "string" ? (
                  <LeadAvatar working />
                ) : (
                  <OrbFace color={waiting[0].who.look.color} character={waiting[0].who.look.character} icon={waiting[0].who.look.icon} state="working" size={28} />
                )
              }
            />
          )}
          {thinking && (
            // Typing, as in a messaging app, with what the lead is doing.
            <div className="flex items-end gap-2 pt-3" style={{ animation: "rise-in 260ms ease-out" }}>
              <LeadAvatar working />
              <p role="status" className="flex min-h-9 items-center gap-2.5 rounded-[20px] rounded-bl-[6px] bg-surface-2 px-4 py-2 text-[12.5px] text-muted-foreground">
                <span className="flex shrink-0 gap-1" aria-hidden>
                  {[0, 1, 2].map((d) => (
                    <span
                      key={d}
                      className="size-1.5 rounded-full bg-muted-foreground/70"
                      style={{ animation: "typing-dot 1.2s ease-in-out infinite", animationDelay: `${d * 0.16}s` }}
                    />
                  ))}
                </span>
                {lead?.state.detail === "Planning the tasks"
                  ? t("The lead is reading your message and breaking it into tasks")
                  : lead?.state.detail === "Taking before pictures of your website"
                    ? t("Taking pictures of your website before the change")
                    : lead?.state.detail === "Taking after pictures of your website"
                      ? t("Taking pictures of your website after the change")
                  : lead?.state.detail?.startsWith("Reviewing ")
                    ? /^Reviewing (.+)'s work$/.test(lead.state.detail)
                      ? t("The lead is reviewing {name}'s work", { name: t(lead.state.detail.slice(10, -7)) })
                      : t(`The lead is ${lead.state.detail.charAt(0).toLowerCase()}${lead.state.detail.slice(1)}`)
                    : t("The lead is deciding what to do next")}
                {queuedCount > 0 && <span className="text-faint">· {t("{n} more queued", { n: queuedCount })}</span>}
              </p>
            </div>
          )}
          {/* Every bot still working says so at the bottom, so the chat never looks finished while one runs.
              Its task card, when it's the last thing in the chat, says it already; when messages came after it,
              this line stays and a tap scrolls up to the card. */}
          {/* The cards below come after the messages still on their way. */}
          {!waiting.length && working.flatMap((a) => {
            const card = shown.find((i) => i.kind === "to_bot" && i.bot === a && awaiting(i) && latestTask.has(i.id));
            if (card && shown[shown.length - 1] === card) return [];
            return [{ a, card }];
          }).map(({ a, card }) => (
            <button
              type="button"
              key={`w-${a.stage.key}`}
              onClick={() =>
                card
                  ? document.querySelector(`[data-item="${CSS.escape(card.id)}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" })
                  : openBot(a.stage.key)
              }
              title={card ? t("See {name}'s work", { name: t(a.look.name) }) : t("Open {name}'s chat", { name: t(a.look.name) })}
              className="group -mx-1.5 flex w-fit items-center gap-3 rounded-xl px-1.5 py-1 text-left transition hover:bg-surface-2"
              style={{ animation: "rise-in 260ms ease-out" }}
            >
              <OrbFace
                color={a.look.color}
                character={a.look.character}
                icon={a.look.icon}
                state="working"
                size={28}
              />
              <span className="flex items-center gap-2 text-[13px]">
                <span className="font-semibold group-hover:underline group-hover:underline-offset-2">{t(a.look.name)}</span>
                <span className="text-muted-foreground">{t("is working")}</span>
                <span className="flex gap-0.5" aria-hidden>
                  {[0, 1, 2].map((i) => (
                    <span
                      key={i}
                      className="size-1.5 animate-bounce rounded-full"
                      style={{
                        background: a.look.color,
                        animationDelay: `${i * 140}ms`,
                      }}
                    />
                  ))}
                </span>
                <span className="text-xs font-medium text-faint opacity-0 transition group-hover:opacity-100">{card ? t("See its work") : t("See its chat")}</span>
              </span>
            </button>
          ))}
          {!waiting.length && byKey["03-design"] && onTeam.has("03-design") && byKey["03-design"].state !== "working" && (
            <StylePickCard
              projectId={projectId}
              name={byKey["03-design"].look.name}
              refresh={items.length}
              busy={sending}
              onPick={(text) => answer(text)}
              onOpen={() => openWork("03-design")}
            />
          )}
          {!waiting.length && shipping && byKey["05-deploy"] && !needsYou.some((a) => a.stage.key === "05-deploy") && (
            <GoOnlineCard
              projectId={projectId}
              name={byKey["05-deploy"].look.name}
              quick={shipping}
              cardCtx={cardCtx}
              onOpen={() => openWork("05-deploy")}
            />
          )}
          {!waiting.length && needsYou.filter((a) => !unitBots.has(a.stage.key)).map((a) => {
            const key = a.stage.key;
            const off = !onTeam.has(key);
            const isReady = ready[key] && !off;
            // The lead holds this bot's work for the owner (saving to GitHub always asks), even on auto.
            const heldForYou = lead?.state.status === "waiting_owner" && lead.state.bot === key;
            const saving = heldForYou && lead?.state.question === "approve" && !!lead.state.push;
            return (
              <div
                key={`y-${key}`}
                className="flex gap-3"
                style={{ animation: "rise-in 260ms ease-out" }}
              >
                <LeadAvatar />
                <div className="min-w-0 flex-1 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3">
                  <p className="text-[13.5px] leading-relaxed">
                    <Named
                      name={t(a.look.name)}
                      text={
                        off
                          ? t("{name} has work waiting, but it isn't on your team. Add it and connect it so I can hand it work.")
                          : isReady
                            ? saving
                              ? approval[key] === "auto"
                                ? t("{name} finished, but I couldn't save its changes to GitHub (the reason is above). Approve to try again.")
                                : t("{name} finished, and its changes are ready to save to GitHub. Approve to save them.")
                              : heldForYou
                                ? t("{name} finished. This step needs your OK.")
                                : approval[key] === "auto"
                                  ? t("{name} finished. I'm approving it automatically, as you set.")
                                  : t("{name} finished and reported. Its work is ready for your approval.")
                            : t("{name} is waiting for your reply. Answer here and I'll pass it on.")
                      }
                    />
                  </p>
                  {/* Its work, right here: checked before approving or answering ("Full size" opens it beside the chat). */}
                  {!off && hasPreview(key) && (
                    <span className="mt-2.5 block">
                      <BotWork bot={key} ctx={cardCtx} startOpen refresh={items.length} noStyles />
                    </span>
                  )}
                  {isReady &&
                    !hasPreview(key) &&
                    (() => {
                      // The pictures its last reply made, so they're seen before approving.
                      const last = [...(messages[key] ?? [])].reverse().find((m) => m.role === "assistant");
                      return last ? (
                        <div className="mt-2.5">
                          <ReplyImages steps={messageSteps(last)} projectId={projectId} small />
                        </div>
                      ) : null;
                    })()}
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {off ? (
                      <button
                        type="button"
                        onClick={() => onAddToTeam(key)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-ink px-3 text-xs font-semibold text-white hover:bg-ink/85"
                      >
                        <Plus size={12} weight="bold" /> {t("Add to the team")}
                      </button>
                    ) : isReady ? (
                      <button
                        type="button"
                        onClick={() => approve(key)}
                        disabled={approving === key}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-white hover:bg-primary/90 disabled:opacity-60"
                      >
                        {approving === key ? (
                          <CircleNotch size={13} className="animate-spin" />
                        ) : (
                          <SealCheck size={14} weight="bold" />
                        )}{" "}
                        {saving ? t("Approve and save") : t("Approve")}
                      </button>
                    ) : null}
                    {isReady ? (
                      // Not right yet: write to the bot itself, here, what to change.
                      <button
                        type="button"
                        onClick={() => {
                          setText(`@${a.look.name} `);
                          window.setTimeout(() => inputRef.current?.focus(), 0);
                        }}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 text-xs font-semibold text-ink shadow-sm transition hover:border-primary/40 active:scale-[0.97]"
                      >
                        <ChatCircleDots size={14} weight="bold" /> {t("Ask for changes")}
                      </button>
                    ) : off ? null : (
                      <button
                        type="button"
                        onClick={() => inputRef.current?.focus()}
                        className="inline-flex h-8 items-center rounded-lg bg-ink px-3 text-xs font-semibold text-white hover:bg-ink/85"
                      >
                        {t("Reply here")}
                      </button>
                    )}
                    {!off && !hasPreview(key) && (
                      <button
                        type="button"
                        onClick={() => openWork(key)}
                        aria-expanded={review === key}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 text-xs font-semibold text-ink shadow-sm transition hover:border-primary/40 hover:text-accent-foreground active:scale-[0.97]"
                      >
                        <Eye size={14} weight="bold" /> {isReady ? t("Review its work") : t("See its work")}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* The composer, as in every bot's chat. */}
      <div className="relative shrink-0 bg-canvas px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-1 lg:px-6 lg:pb-4">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 -top-8 h-8 bg-gradient-to-t from-canvas to-transparent"
        />
        <AnimatePresence>
          {away && (
            <motion.button
              type="button"
              initial={{ opacity: 0, y: 6, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.9 }}
              transition={{ duration: 0.16 }}
              onClick={() => feed.current?.scrollTo({ top: feed.current.scrollHeight, behavior: "smooth" })}
              aria-label={t("Go to the latest message")}
              title={t("Go to the latest message")}
              className="absolute -top-12 left-1/2 z-10 -ml-[18px] grid size-9 place-items-center rounded-full border border-line bg-surface text-ink shadow-[0_8px_22px_-10px_rgba(14,27,44,0.45)] transition-colors hover:bg-surface-2"
            >
              <ArrowDown size={16} weight="bold" />
            </motion.button>
          )}
        </AnimatePresence>
        <div className="mx-auto max-w-[820px]">
          {pill && <CallBar call={call} who="The lead" />}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes("Files")) return;
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={(e) =>
              !e.currentTarget.contains(e.relatedTarget as Node) &&
              setDragging(false)
            }
            onDrop={(e) => {
              if (!e.dataTransfer.files.length) return;
              e.preventDefault();
              setDragging(false);
              attach(Array.from(e.dataTransfer.files));
            }}
            className={
              pill
                ? `relative border bg-surface p-1.5 shadow-[0_10px_30px_-14px_rgba(15,23,42,0.28)] transition-[border-radius,border-color] duration-200 focus-within:border-line-strong ${
                    tall || pending.length ? "rounded-[24px]" : "rounded-[28px]"
                  } ${dragging ? "border-primary ring-4 ring-accent" : "border-line"}`
                : `relative rounded-2xl border bg-surface p-2 shadow-[0_12px_40px_-16px_rgba(34,102,212,0.35)] transition focus-within:border-primary focus-within:ring-4 focus-within:ring-accent ${
                    dragging
                      ? "border-primary ring-4 ring-accent"
                      : "border-line-strong"
                  }`
            }
          >
            {dragging && (
              <div className={`pointer-events-none absolute inset-0 z-10 grid place-items-center bg-accent/80 text-sm font-medium text-accent-foreground ${pill ? "rounded-[inherit]" : "rounded-2xl"}`}>
                {t("Drop files to attach them")}
              </div>
            )}
            {pending.length > 0 && (
              <ul
                className="flex flex-wrap gap-2 px-1.5 pb-1 pt-1"
                aria-label={t("Attached files")}
              >
                {pending.map((p) => (
                  <li
                    key={p.key}
                    title={p.error ?? p.name}
                    className={`relative flex h-14 max-w-[220px] items-center gap-2 overflow-hidden rounded-xl border pr-7 text-xs ${
                      p.state === "failed"
                        ? "border-danger/40 bg-danger-soft text-danger"
                        : "border-line bg-surface-2"
                    }`}
                  >
                    {p.preview ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={p.preview}
                        alt=""
                        className="h-full w-14 shrink-0 object-cover"
                      />
                    ) : (
                      <span className="grid h-full w-11 shrink-0 place-items-center bg-surface text-muted-foreground">
                        <FileText size={20} />
                      </span>
                    )}
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-ink">
                        {p.name}
                      </span>
                      <span className="block truncate text-faint">
                        {p.state === "uploading"
                          ? t("Adding...")
                          : p.state === "failed"
                            ? p.error
                            : t("Ready")}
                      </span>
                    </span>
                    {p.state === "uploading" ? (
                      <CircleNotch
                        size={14}
                        className="absolute right-2 top-2 animate-spin text-muted-foreground"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => drop(p.key)}
                        aria-label={t("Remove {name}", { name: p.name })}
                        className="absolute right-1.5 top-1.5 grid size-5 place-items-center rounded-full bg-surface text-muted-foreground shadow-sm transition hover:text-danger"
                      >
                        <X size={11} weight="bold" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <MentionMenu
              query={mention?.query ?? null}
              people={people}
              active={pick}
              onHover={setPick}
              onPick={insertMention}
            />
            <div
              className={
                pill
                  ? `grid items-end gap-x-1 ${
                      tall
                        ? "grid-cols-[auto_1fr_auto_auto] [grid-template-areas:'text_text_text_text'_'plus_gap_mic_send']"
                        : "grid-cols-[auto_1fr_auto_auto] [grid-template-areas:'plus_text_mic_send']"
                    }`
                  : undefined
              }
            >
            {pill && (
              <div
                className="relative [grid-area:plus]"
                onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setPlusOpen(false)}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && plusOpen) {
                    e.stopPropagation();
                    setPlusOpen(false);
                  }
                }}
              >
                <button
                  type="button"
                  onClick={() => setPlusOpen((v) => !v)}
                  aria-label={t("Add files or mention a bot")}
                  aria-expanded={plusOpen}
                  className="grid size-10 place-items-center rounded-full bg-surface-2 text-ink transition hover:bg-line active:scale-95"
                >
                  <Plus size={18} weight="bold" className={`transition-transform duration-200 ${plusOpen ? "rotate-45" : ""}`} />
                </button>
                {plusOpen && (
                  <div
                    role="menu"
                    className="absolute bottom-full left-0 z-30 mb-2 w-56 rounded-xl border border-line bg-surface p-1 shadow-[0_16px_40px_-18px_rgba(14,27,44,0.45)]"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      disabled={pending.length >= MAX_FILES}
                      onClick={() => {
                        setPlusOpen(false);
                        fileInput.current?.click();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12px] transition hover:bg-surface-2 disabled:opacity-40"
                    >
                      <Paperclip size={17} className="text-muted-foreground" /> {t("Attach files")}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={!people.length}
                      onClick={() => {
                        setPlusOpen(false);
                        startMention();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12px] transition hover:bg-surface-2 disabled:opacity-40"
                    >
                      <At size={17} className="text-muted-foreground" /> {t("Mention a bot")}
                    </button>
                  </div>
                )}
                <input
                  ref={fileInput}
                  type="file"
                  multiple
                  accept={ATTACH_ACCEPT}
                  className="hidden"
                  onChange={(e) => {
                    attach(Array.from(e.target.files ?? []));
                    e.target.value = "";
                  }}
                />
              </div>
            )}
            {pill && hasMention(text, people) && (
              <ComposerMirror
                text={text}
                people={people}
                mirrorRef={mirrorRef}
                className={`pointer-events-none block max-h-[260px] min-h-10 w-full self-stretch overflow-hidden whitespace-pre-wrap break-words py-2 text-[13px] leading-6 text-ink [grid-area:text] ${
                  tall ? "px-2.5 pb-1" : "px-2"
                }`}
              />
            )}
            <textarea
              ref={inputRef}
              value={text}
              onScroll={(e) => {
                if (mirrorRef.current) mirrorRef.current.scrollTop = e.currentTarget.scrollTop;
              }}
              style={pill && hasMention(text, people) ? { color: "transparent", caretColor: "#171717" } : undefined}
              onChange={(e) => {
                setText(e.target.value);
                findMention(e.target);
              }}
              onSelect={(e) => findMention(e.currentTarget)}
              onBlur={() => window.setTimeout(() => setMention(null), 120)}
              onPaste={(e) => {
                const pasted = Array.from(e.clipboardData.files);
                if (pasted.length) {
                  e.preventDefault();
                  attach(pasted);
                }
              }}
              onKeyDown={(e) => {
                const options = mention ? matches(people, mention.query) : [];
                if (options.length) {
                  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                    e.preventDefault();
                    setPick((i) => (i + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length);
                    return;
                  }
                  if (e.key === "Enter" || e.key === "Tab") {
                    e.preventDefault();
                    insertMention(options[Math.min(pick, options.length - 1)]);
                    return;
                  }
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setMention(null);
                    return;
                  }
                }
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  send();
                }
              }}
              rows={pill ? 1 : 2}
              aria-label={t("Your message to the team")}
              aria-autocomplete="list"
              placeholder={
                pill && team.length
                  ? roomy
                    ? longHint
                    : t("Message the team")
                  : team.length
                  ? t("Tell the lead what you need, or @ a bot...")
                  : t("Add bots to the team first, then tell the lead what you need...")
              }
              className={
                pill
                  ? `block min-h-10 w-full resize-none overflow-y-auto bg-transparent py-2 text-[13px] leading-6 text-ink outline-none [grid-area:text] placeholder:truncate placeholder:text-faint ${
                      tall ? "px-2.5 pb-1" : "px-2"
                    }`
                  : "block max-h-[min(40vh,320px)] min-h-[3.5rem] w-full resize-none overflow-y-auto bg-transparent px-3 pb-1 pt-2 text-[13px] leading-[1.6] text-ink outline-none placeholder:text-faint"
              }
            />
            {pill ? (
              <>
                {dictation.supported && (
                  <button
                    type="button"
                    onClick={dictation.toggle}
                    aria-pressed={dictation.listening}
                    aria-label={dictation.listening ? t("Stop dictating") : t("Dictate a message")}
                    title={dictation.listening ? t("Stop dictating") : t("Speak your message")}
                    className={`relative grid size-10 place-items-center rounded-full transition [grid-area:mic] ${
                      dictation.listening ? "bg-danger-soft text-danger" : "text-muted-foreground hover:bg-surface-2 hover:text-ink"
                    }`}
                  >
                    {dictation.listening && <span className="absolute inset-0 animate-ping rounded-full bg-danger/20" aria-hidden />}
                    <Microphone size={19} weight={dictation.listening ? "fill" : "regular"} className="relative" />
                  </button>
                )}
                {call.supported && !call.active && !text.trim() && !files.length && !sending ? (
                  <button
                    type="button"
                    onClick={call.start}
                    aria-label={t("Start a call with the lead")}
                    title={t("Talk with the lead hands-free")}
                    className="grid size-10 place-items-center rounded-full bg-ink text-white transition [grid-area:send] hover:bg-ink/85 active:scale-95"
                  >
                    <Phone size={18} weight="fill" />
                  </button>
                ) : (
                <button
                  disabled={(!text.trim() && !files.length) || sending || uploading}
                  aria-label={t("Send message")}
                  className="grid size-10 place-items-center rounded-full bg-ink text-white transition [grid-area:send] hover:bg-ink/85 active:scale-95 disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-faint"
                >
                  {sending ? <CircleNotch size={16} className="animate-spin" /> : <ArrowUp size={17} weight="bold" />}
                </button>
                )}
              </>
            ) : (
            <div className="mt-1 flex items-center justify-between gap-2 border-t border-line/70 px-1.5 pt-2">
              <div className="flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  disabled={pending.length >= MAX_FILES}
                  aria-label={t("Attach files")}
                  title={t("Attach a screenshot, image, PDF, Word, PowerPoint or text file (you can also paste or drop them here)")}
                  className="grid size-8 place-items-center rounded-lg text-muted-foreground transition hover:bg-accent hover:text-primary disabled:opacity-40"
                >
                  <Paperclip size={18} />
                </button>
                <button
                  type="button"
                  onClick={startMention}
                  disabled={!people.length}
                  aria-label={t("Mention a bot")}
                  title={t("Give a bot work directly: @ and its name")}
                  className="grid size-8 place-items-center rounded-lg text-muted-foreground transition hover:bg-accent hover:text-primary disabled:opacity-40"
                >
                  <At size={18} />
                </button>
                <input
                  ref={fileInput}
                  type="file"
                  multiple
                  accept={ATTACH_ACCEPT}
                  className="hidden"
                  onChange={(e) => {
                    attach(Array.from(e.target.files ?? []));
                    e.target.value = "";
                  }}
                />
                <span className="hidden truncate text-xs text-faint sm:inline">
                  {lead?.state.status === "waiting_owner" && lead.state.question !== "approve" && lead.state.bot && byKey[lead.state.bot]
                    ? t("Your answer goes to @{name}", { name: t(byKey[lead.state.bot].look.name) })
                    : lead?.busy
                      ? t("Bots are working. You can still write: the lead takes it next")
                      : t("Enter to send, Shift + Enter for a new line, @ for a bot")}
                </span>
              </div>
              <button
                disabled={
                  (!text.trim() && !files.length) || sending || uploading
                }
                aria-label={t("Send message")}
                className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary text-white transition hover:bg-primary/90 active:scale-95 disabled:cursor-not-allowed disabled:bg-line-strong"
              >
                {sending ? (
                  <CircleNotch size={16} className="animate-spin" />
                ) : (
                  <ArrowUp size={16} weight="bold" />
                )}
              </button>
            </div>
            )}
            </div>
          </form>
          <div className={`flex items-center gap-0.5 empty:hidden ${pill ? "mt-1.5 px-2" : "mt-1.5"}`}>
            <RepoChip projectId={projectId} />
            <BranchChip projectId={projectId} nameOf={(bot) => (byKey[bot] ? t(byKey[bot].look.name) : bot)} />
          </div>
          {pill && (lead?.busy || (lead?.state.status === "waiting_owner" && lead.state.question !== "approve" && lead.state.bot && byKey[lead.state.bot])) && (
            <p className="mt-1.5 truncate px-4 text-xs text-faint">
              {lead?.state.status === "waiting_owner" && lead.state.question !== "approve" && lead.state.bot && byKey[lead.state.bot]
                ? t("Your answer goes to @{name}", { name: t(byKey[lead.state.bot].look.name) })
                : t("Bots are working. You can still write: the lead takes it next")}
            </p>
          )}
        </div>
      </div>

      <AnimatePresence>
        {reviewing && (
          <ReviewPanel
            key={reviewing.stage.key}
            projectId={projectId}
            agent={reviewing}
            view={reviewView}
            onView={setReviewView}
            canApprove={Boolean(ready[reviewing.stage.key]) && onTeam.has(reviewing.stage.key) && reviewing.state === "your_turn"}
            approving={approving === reviewing.stage.key}
            onApprove={async () => {
              await approve(reviewing.stage.key);
              setReview(null);
            }}
            onClose={() => setReview(null)}
          />
        )}
      </AnimatePresence>
    </section>
    </LeadProject.Provider>
  );
}

/** The project whose lead is talking: its orb has the project's own colour. */
const LeadProject = createContext("");

/** A translated sentence with a bot's name in it ("{name}"), the name in bold wherever the language puts it. */
function Named({ text, name }: { text: string; name: string }) {
  const at = text.indexOf("{name}");
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <span className="font-semibold">{name}</span>
      {text.slice(at + 6)}
    </>
  );
}

/** The lead's face in the chat: the project's lead orb, its eyes busy while it thinks. */
/**
 * Ship Bot has the website ready and it isn't online yet. With everything connected, "Go online" starts
 * it right here (the address comes into this chat once it's live); the panel opens only when something
 * still needs the owner, or to watch the steps.
 */
/**
 * The UI designer drew several styles and waits for the owner's pick: the styles right in the chat,
 * each with its colours and a button that picks it (sent through the lead, as if typed). The owner can
 * see them side by side beside the chat, or let the lead pick.
 */
function StylePickCard({
  projectId,
  name,
  refresh,
  busy,
  onPick,
  onOpen,
}: {
  projectId: string;
  name: string;
  /** Changes when the chat does: the styles are read again. */
  refresh: number;
  busy: boolean;
  onPick: (text: string) => void;
  onOpen: () => void;
}) {
  const t = useT();
  const [design, setDesign] = useState<DesignArtifact | null>(null);
  const [look, setLook] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    api
      .getDesign(projectId)
      .then((d) => live && setDesign(d))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [projectId, refresh]);
  const styles = design?.directions.filter((d) => d.exists) ?? [];
  if (!design || design.status !== "choosing" || design.chosen_direction != null || design.ready || styles.length < 2) return null;
  const big = styles.find((s) => s.id === look);
  return (
    <div className="flex gap-3" style={{ animation: "rise-in 260ms ease-out" }}>
      <LeadAvatar />
      <div className="min-w-0 flex-1 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3">
        <p className="text-[13.5px] leading-relaxed">
          <Named name={t(name)} text={t("{name} drew {n} style samples. Pick one and it designs your pages in it.", { n: styles.length })} />
        </p>
        <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">
          {t("These show the look of the parts (buttons, forms, cards) on a sample of one page. They are not your finished page designs.")}
        </p>
        {/* Each style as it looks: tap one to see it bigger here (it scrolls), then use it. */}
        <ul className="mt-2.5 grid gap-2 sm:grid-cols-3">
          {styles.map((s) => (
            <li
              key={s.id}
              className={`flex min-w-0 flex-col overflow-hidden rounded-xl border bg-surface transition ${
                look === s.id ? "border-ink shadow-[0_0_0_1px_var(--color-ink)]" : "border-line"
              }`}
            >
              <button
                type="button"
                onClick={() => setLook(look === s.id ? null : s.id)}
                aria-pressed={look === s.id}
                title={look === s.id ? t("Hide the big view") : t("See it bigger")}
                className="relative block h-[132px] w-full overflow-hidden border-b border-line bg-surface-2"
              >
                <ScaledFrame
                  src={api.previewUrl(projectId, `docs/03-design/${s.file}`)}
                  title={s.name}
                  interactive={false}
                  version={design.version}
                />
              </button>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5 px-2.5 pb-2.5 pt-2">
                <span className="flex items-center gap-1.5">
                  <span className="truncate text-[12.5px] font-semibold text-ink" title={s.name}>
                    {s.id}. {s.name}
                  </span>
                  {s.recommended && (
                    <span className="shrink-0 rounded-full bg-ink/5 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">{t("Its pick")}</span>
                  )}
                </span>
                <span className="line-clamp-2 min-h-[2.75em] text-[11.5px] leading-snug text-muted-foreground" title={s.summary || undefined}>
                  {s.summary}
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onPick(`Use style ${s.id}, "${s.name}".`)}
                  className="mt-1.5 inline-flex h-8 w-full items-center justify-center rounded-lg bg-ink px-3 text-xs font-semibold text-white transition hover:bg-ink/85 active:scale-[0.97] disabled:opacity-60"
                >
                  {t("Use this")}
                </button>
              </span>
            </li>
          ))}
        </ul>
        {big && (
          <div className="mt-2 overflow-hidden rounded-xl border border-line bg-surface">
            <p className="flex items-center gap-2 border-b border-line px-3 py-2 text-[12px] font-semibold text-ink">
              <span className="min-w-0 flex-1 truncate">
                {big.id}. {big.name}
              </span>
              <button
                type="button"
                onClick={() => setLook(null)}
                className="inline-flex h-7 shrink-0 items-center rounded-md px-2 text-[11.5px] font-medium text-muted-foreground transition hover:bg-surface-2 hover:text-ink"
              >
                {t("Hide")}
              </button>
            </p>
            <div className="h-[420px] bg-surface-2">
              <ScaledFrame src={api.previewUrl(projectId, `docs/03-design/${big.file}`)} title={big.name} version={design.version} />
            </div>
          </div>
        )}
        <div className="mt-2.5 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onOpen}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-amber-300 bg-surface px-3 text-xs font-semibold text-ink transition hover:bg-amber-100"
          >
            <ArrowsOut size={13} weight="bold" /> {t("Full size")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onPick("You pick the style that fits best, and carry on.")}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-amber-300 bg-surface px-3 text-xs font-semibold text-ink transition hover:bg-amber-100 disabled:opacity-60"
          >
            <LeadMark /> {t("Let the lead pick")}
          </button>
        </div>
      </div>
    </div>
  );
}

function GoOnlineCard({
  projectId,
  name,
  quick: given,
  cardCtx,
  onOpen,
}: {
  projectId: string;
  name: string;
  quick: DeployQuick;
  cardCtx: CardContext;
  onOpen: () => void;
}) {
  const t = useT();
  const tText = useTText();
  // An account connected right here: read it again at once, not at the board's next refresh.
  const [fresh, setFresh] = useState<DeployQuick | null>(null);
  useEffect(() => setFresh(null), [given]);
  useEffect(() => {
    const load = () =>
      api
        .getDeployQuick(projectId)
        .then(setFresh)
        .catch(() => undefined);
    window.addEventListener(ACCOUNTS_CHANGED, load);
    return () => window.removeEventListener(ACCOUNTS_CHANGED, load);
  }, [projectId]);
  const quick = fresh ?? given;
  const here = quick.blocker && quick.need === "accounts";
  const [starting, setStarting] = useState(false);
  // Started, and the next refresh hasn't shown it running yet.
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!sent) return;
    const timer = window.setTimeout(() => setSent(false), 15000);
    return () => window.clearTimeout(timer);
  }, [sent]);
  useEffect(() => {
    if (quick.status === "running") setSent(false);
  }, [quick.status]);
  const going = quick.status === "running" || sent;
  const failed = !going && quick.status === "failed";

  const start = async () => {
    setStarting(true);
    setError(null);
    try {
      await api.goOnline(projectId, null);
      setSent(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setStarting(false);
    }
  };

  const primary =
    "inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-white transition hover:bg-primary/90 active:scale-[0.97] disabled:opacity-60";
  const secondary =
    "inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink transition hover:bg-surface-2";
  return (
    <div className="flex gap-3" style={{ animation: "rise-in 260ms ease-out" }}>
      <LeadAvatar working={going} />
      <div className={`min-w-0 flex-1 rounded-2xl border px-4 py-3 ${going ? "border-line bg-surface" : "border-amber-200 bg-amber-50/70"}`}>
        <p className="text-[13.5px] leading-relaxed">
          {going ? (
            <Named
              name={t(name)}
              text={t("{name} is putting your website online. It takes a few minutes; I'll post its address here as soon as it's live.")}
            />
          ) : here ? (
            <Named
              name={t(name)}
              text={t("{name} has your website ready to go online. One thing first: {blocker}. You can do it right here.", {
                blocker: tText((quick.blocker ?? "").replace(/ first$/, "")),
              })}
            />
          ) : quick.blocker ? (
            <Named
              name={t(name)}
              text={t("{name} has your website ready to go online, but one thing still needs you in its panel: {blocker}.", {
                blocker: tText(quick.blocker),
              })}
            />
          ) : quick.changes ? (
            <Named
              name={t(name)}
              text={t("{name} has your changes ready to go online. Your website stays at the same address; I'll tell you here as soon as they're live.")}
            />
          ) : (
            <Named
              name={t(name)}
              text={
                failed
                  ? t("{name} has your website ready to go online, but the last try didn't work. You can try again. It goes to a free .vercel.app address, and I'll post it here as soon as it's live.")
                  : t("{name} has your website ready to go online. It goes to a free .vercel.app address, and I'll post it here as soon as it's live.")
              }
            />
          )}
        </p>
        {error && <p role="alert" className="mt-1.5 text-[11.5px] text-danger">{error}</p>}
        {here && !going && (
          <div className="mt-2.5">
            <AccountsCard ctx={cardCtx} bare />
          </div>
        )}
        <div className="mt-2.5 flex flex-wrap gap-2">
          {going ? (
            <button type="button" onClick={onOpen} className={secondary}>
              <CircleNotch size={14} className="animate-spin" /> {t("Watch the steps")}
            </button>
          ) : here ? (
            <button type="button" onClick={onOpen} className={secondary}>
              {t("Details")}
            </button>
          ) : quick.blocker ? (
            <button type="button" onClick={onOpen} className={primary}>
              <RocketLaunch size={14} weight="bold" /> {t("Finish in {name}", { name: t(name) })}
            </button>
          ) : (
            <>
              <button type="button" onClick={start} disabled={starting} className={primary}>
                {starting ? <CircleNotch size={14} className="animate-spin" /> : <RocketLaunch size={14} weight="bold" />}
                {failed ? t("Try again") : quick.changes ? t("Put my changes online") : t("Go online")}
              </button>
              <button type="button" onClick={onOpen} className={secondary}>
                {failed ? t("See what went wrong") : t("Details")}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * One piece of a bot's finished work, in one card that stays where it is: the summary, a preview of the
 * work (a repository's changes as GitHub shows them, the website, the pictures) and the owner's decision.
 * Once approved, the pull request it opened takes the card's place, in the same three parts.
 */
function WorkUnit({
  older,
  agent,
  summary,
  people,
  title,
  pr,
  waiting,
  saving,
  approving,
  onApprove,
  onAsk,
  cardCtx,
  refresh,
}: {
  /** Newer work came after it: folded to one line once it's no longer waiting on the owner. */
  older: boolean;
  agent: AgentView;
  summary: string;
  people: AgentView[];
  title?: string;
  pr: PullRequestView | null;
  waiting: boolean;
  saving: boolean;
  approving: boolean;
  onApprove: () => void;
  onAsk: () => void;
  cardCtx: CardContext;
  refresh: number;
}) {
  const t = useT();
  const tText = useTText();
  const key = agent.stage.key;
  const [changes, setChanges] = useState<DiffFile[] | null>(null);
  // Its changes to the website and the API (backend checkpoints.py): they're already in the folder.
  const [local, setLocal] = useState<DiffFile[]>([]);
  const [undone, setUndone] = useState<number | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [undoError, setUndoError] = useState<string | null>(null);
  const [unfolded, setUnfolded] = useState<boolean | null>(null);
  const open = unfolded ?? !(older && !waiting);
  useEffect(() => {
    if (pr || !waiting) return;
    let live = true;
    api
      .repoChanges(cardCtx.projectId, key)
      .then((r) => live && setChanges(r.files))
      .catch(() => live && setChanges([]));
    api
      .botChanges(cardCtx.projectId, key)
      .then((r) => {
        if (!live) return;
        setLocal(r.files);
        setUndone(r.undone ? r.undone.files : null);
      })
      .catch(() => live && setLocal([]));
    return () => {
      live = false;
    };
  }, [cardCtx.projectId, key, pr, waiting, refresh]);
  const toRepo = changes ?? [];
  // Both kinds in one list: the repository's files get their folder when the website's are there too.
  const allChanges = local.length ? [...local, ...toRepo.map((f) => ({ ...f, name: `repo/${f.name}` }))] : toRepo;
  const undo = async () => {
    setUndoing(true);
    setUndoError(null);
    try {
      const done = await api.undoBotChanges(cardCtx.projectId, key);
      setLocal([]);
      setUndone(done.files);
    } catch (e) {
      setUndoError(e instanceof Error ? e.message : String(e));
    } finally {
      setUndoing(false);
    }
  };
  const pictures = useMemo(() => {
    const last = [...(cardCtx.messages?.[key] ?? [])].reverse().find((m) => m.role === "assistant");
    return last ? messageSteps(last).filter((st) => st.t === "images") : [];
  }, [cardCtx.messages, key]);
  const body = (
    <span className="block pl-9">
      {pr ? (
        <PullRequestCard id={pr.id} ctx={cardCtx} older={older} />
      ) : !open ? (
        <button
          type="button"
          onClick={() => setUnfolded(true)}
          aria-expanded={false}
          className="flex w-full items-center gap-2.5 rounded-xl border border-line bg-surface px-3.5 py-2 text-left text-[12px] transition hover:bg-surface-2/60"
        >
          <OrbFace color={agent.look.color} character={agent.look.character} icon={agent.look.icon} state="idle" size={22} />
          <span className="min-w-0 flex-1 truncate text-[11.5px] font-semibold text-ink">
            {t(agent.look.name)}
            {title && <span className="font-normal text-muted-foreground"> · {tText(title)}</span>}
          </span>
          <span className="shrink-0 rounded-full bg-[#e7f6ee] px-2 py-0.5 text-[10.5px] font-semibold text-[#16714a]">{t("Approved")}</span>
          <CaretRight size={12} weight="bold" className="shrink-0 text-muted-foreground" aria-hidden />
        </button>
      ) : (
        <span className="block overflow-hidden rounded-xl border border-line bg-surface text-[12px] shadow-[0_10px_28px_-24px_rgba(14,27,44,0.5)]">
          <span className="flex items-center gap-2.5 border-b border-line bg-surface-2/50 px-3.5 py-2">
            <OrbFace color={agent.look.color} character={agent.look.character} icon={agent.look.icon} state="idle" size={22} />
            <span className="min-w-0 flex-1 truncate text-[11.5px] font-semibold text-ink">
              {t(agent.look.name)}
              {title && <span className="font-normal text-muted-foreground"> · {tText(title)}</span>}
            </span>
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${waiting ? "bg-amber-100 text-amber-800" : "bg-[#e7f6ee] text-[#16714a]"}`}
            >
              {waiting ? t("Needs your OK") : t("Approved")}
            </span>
            {!waiting && (
              <button
                type="button"
                onClick={() => setUnfolded(false)}
                aria-label={t("Fold")}
                aria-expanded
                className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground transition hover:bg-surface-2 hover:text-ink"
              >
                <CaretDown size={12} weight="bold" aria-hidden />
              </button>
            )}
          </span>
          <Part label={t("Summary")}>
            <span className="block whitespace-pre-wrap text-[12.5px] leading-relaxed text-ink">
              <LeadText text={localNames(tText(summary), t)} people={people} />
            </span>
          </Part>
          {hasPreview(key) && (
            <Part label={t("Preview")}>
              <BotWork bot={key} ctx={cardCtx} startOpen={waiting} refresh={refresh} noStyles />
            </Part>
          )}
          {waiting && allChanges.length > 0 ? (
            <Part label={`${hasPreview(key) ? t("Changes") : t("Preview")} · ${allChanges.length === 1 ? t("1 file changed") : t("{n} files changed", { n: allChanges.length })}`}>
              <DiffView files={allChanges} />
            </Part>
          ) : waiting && undone !== null ? (
            <Part label={t("Preview")}>
              <span className="flex items-start gap-2 text-[12px] leading-relaxed text-muted-foreground">
                <ArrowCounterClockwise size={14} weight="bold" className="mt-0.5 shrink-0" />
                {undone === 1
                  ? t("You undid 1 website change. The website is back as it was before {name} started.", { name: t(agent.look.name) })
                  : t("You undid {n} website changes. The website is back as it was before {name} started.", { n: undone, name: t(agent.look.name) })}
              </span>
            </Part>
          ) : !hasPreview(key) && pictures.length > 0 ? (
            <Part label={t("Preview")}>
              <ReplyImages steps={pictures} projectId={cardCtx.projectId} small />
            </Part>
          ) : null}
          {waiting && (
            <Part label={t("Your decision")}>
              <span className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onApprove}
                  disabled={approving}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-ink px-3 text-xs font-semibold text-white transition hover:bg-ink/85 active:scale-[0.97] disabled:opacity-60"
                >
                  {approving ? <CircleNotch size={13} className="animate-spin" /> : <SealCheck size={14} weight="bold" />}
                  {saving || toRepo.length > 0 ? t("Approve and open a pull request") : t("Approve")}
                </button>
                {local.length > 0 && (
                  <button
                    type="button"
                    onClick={undo}
                    disabled={undoing}
                    title={t("Puts the website back as it was before {name} started.", { name: t(agent.look.name) })}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink transition hover:bg-surface-2 active:scale-[0.97] disabled:opacity-60"
                  >
                    {undoing ? <CircleNotch size={13} className="animate-spin" /> : <ArrowCounterClockwise size={14} weight="bold" />}
                    {t("Undo website changes")}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onAsk}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink transition hover:bg-surface-2 active:scale-[0.97]"
                >
                  <ChatCircleDots size={14} weight="bold" /> {t("Ask for changes")}
                </button>
              </span>
              {undoError && <span className="mt-1.5 block text-[11px] text-danger">{tText(undoError)}</span>}
            </Part>
          )}
        </span>
      )}
    </span>
  );
  return <div style={{ animation: "rise-in 260ms ease-out" }}>{body}</div>;
}

function LeadAvatar({ working = false }: { working?: boolean }) {
  return <LeadOrb projectId={useContext(LeadProject)} state={working ? "working" : "idle"} size={28} />;
}

/** The lead's small face on a button that hands a choice to the lead ("Let the lead decide"). */
function LeadMark() {
  return (
    <span className="-ml-0.5 shrink-0" aria-hidden>
      <LeadOrb projectId={useContext(LeadProject)} state="idle" size={18} />
    </span>
  );
}

type PanelView = "chat" | "output";

/**
 * A bot, slid in over the lead chat: its own chat (what it's doing right now, live) or only its
 * work (plan, data model, design...), so the owner follows, reviews and approves it without
 * leaving the lead's chat.
 */
function ReviewPanel({
  projectId,
  agent,
  view,
  onView,
  canApprove,
  approving,
  onApprove,
  onClose,
}: {
  projectId: string;
  agent: AgentView;
  view: PanelView;
  onView: (view: PanelView) => void;
  canApprove: boolean;
  approving: boolean;
  onApprove: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const tText = useTText();
  const [loaded, setLoaded] = useState<PanelView | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <>
      <motion.button
        type="button"
        aria-label={t("Close the review")}
        onClick={onClose}
        className="absolute inset-0 z-30 cursor-default bg-ink/15"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
      />
      <motion.aside
        role="dialog"
        aria-label={view === "chat" ? t("{name}'s chat", { name: t(agent.look.name) }) : t("{name}'s work", { name: t(agent.look.name) })}
        className="absolute inset-y-0 right-0 z-40 flex w-[min(880px,94%)] flex-col border-l border-line bg-surface shadow-[-24px_0_48px_-24px_rgba(14,27,44,0.35)]"
        initial={{ x: "100%" }}
        animate={{ x: 0 }}
        exit={{ x: "100%" }}
        transition={{ type: "spring", stiffness: 360, damping: 38 }}
      >
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-4">
          <OrbFace color={agent.look.color} character={agent.look.character} icon={agent.look.icon} state={agent.state} size={30} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{t(agent.look.name)}</p>
            <p className="truncate text-xs text-muted-foreground">
              {canApprove ? t("Ready for your review") : STATE_LABEL[agent.state] ? t(STATE_LABEL[agent.state]) : tText(agent.stage.title)}
            </p>
          </div>
          <div role="tablist" aria-label={t("Show")} className="flex rounded-lg bg-muted p-0.5 text-xs font-medium">
            {(["chat", "output"] as const).map((v) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={view === v}
                onClick={() => onView(v)}
                className={`h-7 rounded-md px-3 transition ${
                  view === v ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {v === "chat" ? t("Chat") : t("Work")}
              </button>
            ))}
          </div>
          {canApprove && (
            <button
              type="button"
              onClick={onApprove}
              disabled={approving}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-white transition hover:bg-primary/90 active:scale-[0.97] disabled:opacity-60"
            >
              {approving ? <CircleNotch size={13} className="animate-spin" /> : <SealCheck size={14} weight="bold" />} {t("Approve")}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={t("Close")}
            className="grid size-8 place-items-center rounded-md text-muted-foreground transition hover:bg-surface-2 hover:text-ink"
          >
            <X size={16} />
          </button>
        </header>
        <div className="relative min-h-0 flex-1 bg-canvas">
          {loaded !== view && (
            <div className="absolute inset-0 grid place-items-center text-muted-foreground">
              <CircleNotch size={22} className="animate-spin" />
            </div>
          )}
          <iframe
            key={view}
            src={`/projects/${projectId}/${agent.stage.key}?embed=1&view=${view}`}
            title={view === "chat" ? t("{name}'s chat", { name: t(agent.look.name) }) : t("{name}'s work", { name: t(agent.look.name) })}
            onLoad={() => setLoaded(view)}
            className={`h-full w-full border-0 transition-opacity duration-300 ${loaded === view ? "opacity-100" : "opacity-0"}`}
          />
        </div>
      </motion.aside>
    </>
  );
}

/* ---------- the team, on the right ---------- */

function TeamPanel({
  agents,
  onTeam,
  ready,
  approval,
  onApprove,
  onOpenChat,
  onAddToTeam,
}: LeadProps) {
  const t = useT();
  const [approving, setApproving] = useState<string | null>(null);
  const team = agents
    .filter((a) => onTeam.has(a.stage.key))
    .sort((a, b) => a.stage.order - b.stage.order);
  const off = agents.filter((a) => !onTeam.has(a.stage.key));

  async function approve(key: string) {
    setApproving(key);
    await onApprove(key);
    setApproving(null);
  }

  const row = (a: AgentView, outside = false) => {
    const key = a.stage.key;
    const s = rowStatus(a, Boolean(ready[key]), outside);
    return (
      <li
        key={key}
        className="flex items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2.5"
      >
        <OrbFace
          color={a.look.color}
          character={a.look.character}
          icon={a.look.icon}
          state={a.state}
          size={36}
        />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2">
            <span className="truncate text-sm font-semibold">
              {t(a.look.name)}
            </span>
            {!outside && a.connected && (
              <span className="shrink-0 rounded border border-line px-1 font-mono text-[10px] text-muted-foreground">
                {t("step {n}", { n: a.wave })}
              </span>
            )}
            {!outside && approval[key] === "auto" && (
              <span className="shrink-0 rounded bg-surface-2 px-1 text-[10px] font-medium text-muted-foreground">
                {t("auto-approve")}
              </span>
            )}
          </p>
          <p
            className="mt-0.5 flex items-center gap-1.5 truncate text-xs"
            style={{ color: s.color }}
          >
            <span
              className="size-1.5 shrink-0 rounded-full"
              style={{ background: s.color }}
            />
            {t(s.label)}
          </p>
        </div>
        {outside ? (
          <button
            type="button"
            onClick={() => onAddToTeam(key)}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-line px-2.5 text-xs font-medium hover:bg-surface-2"
          >
            <Plus size={12} weight="bold" /> {t("Add")}
          </button>
        ) : a.state === "your_turn" && ready[key] ? (
          <button
            type="button"
            onClick={() => approve(key)}
            disabled={approving === key}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-white hover:bg-primary/90 disabled:opacity-60"
          >
            {approving === key ? (
              <CircleNotch size={13} className="animate-spin" />
            ) : (
              <SealCheck size={14} weight="bold" />
            )}{" "}
            {t("Approve")}
          </button>
        ) : !a.custom || a.stage.implemented ? (
          <button
            type="button"
            onClick={() => onOpenChat(key)}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-muted-foreground hover:bg-surface-2 hover:text-ink"
          >
            <ChatCircleDots size={14} /> {t("Chat")}
          </button>
        ) : null}
      </li>
    );
  };

  return (
    <section
      className="flex h-full min-h-0 flex-col border-l border-line bg-surface"
      aria-label={t("The team")}
    >
      <header className="flex items-end justify-between gap-3 px-6 pb-3 pt-5">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight">
            {t("Team")}
          </h2>
          <p className="text-[11.5px] text-muted-foreground">
            {t("Every bot reports to the lead. Bots set to approve automatically don't wait for you.")}
          </p>
        </div>
      </header>
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-6 pb-6">
        {team.length ? (
          <ul className="space-y-2">{team.map((a) => row(a))}</ul>
        ) : (
          <p className="rounded-xl border border-dashed border-line-strong px-4 py-6 text-center text-sm text-muted-foreground">
            {t("No bots on the team yet. Add them on the canvas and connect them to the lead.")}
          </p>
        )}
        {off.length > 0 && (
          <div>
            <p className="mb-2 text-xs font-medium text-muted-foreground">
              {t("Not on the team")}
            </p>
            <ul className="space-y-2">{off.map((a) => row(a, true))}</ul>
          </div>
        )}
      </div>
    </section>
  );
}

function rowStatus(
  a: AgentView,
  isReady: boolean,
  outside: boolean,
): { label: string; color: string } {
  if (outside)
    return a.state === "your_turn"
      ? { label: "Has work waiting, not on the team", color: "#b45309" }
      : { label: STATE_LABEL[a.state], color: "var(--color-faint)" };
  if (!a.connected)
    return { label: "Not connected", color: "var(--color-faint)" };
  if (a.state === "working")
    return { label: "Working now", color: a.look.color };
  if (a.state === "your_turn")
    return {
      label: isReady ? "Ready for your approval" : "Waiting for your reply",
      color: "#b45309",
    };
  if (a.state === "done") return { label: "Done", color: "#1c9b62" };
  if (a.state === "new")
    return { label: "Not wired in yet", color: a.look.color };
  return { label: STATE_LABEL[a.state], color: "var(--color-muted-foreground)" };
}

/* ---------- @mentions ---------- */

const HUMAN = "#b45309";
/** The lead's colour in this chat: its orb's. */
const useLeadColor = () => leadColor(useContext(LeadProject));

/** The bots whose name starts with (or has a word starting with) what's typed after "@". */
function matches(people: AgentView[], query: string): AgentView[] {
  const q = query.toLowerCase().replace(/[_-]/g, " ");
  return people.filter((a) => {
    const name = a.look.name.toLowerCase();
    return !q || name.startsWith(q) || name.split(" ").some((w) => w.startsWith(q)) || name.replace(/\s/g, "").startsWith(q.replace(/\s/g, ""));
  });
}

function Mention({ name, color, onClick }: { name: string; color: string; onClick?: () => void }) {
  const t = useT();
  const style = { color, background: `color-mix(in srgb, ${color} 11%, transparent)` };
  // The owner's tag ("@Human" in the team's own words) reads as "@You" to them.
  const shown = name === "Human" ? t("You") : t(name);
  // A bot's tag opens its chat: what it's doing with the task right now.
  if (onClick)
    return (
      <button
        type="button"
        onClick={onClick}
        title={t("Open {name}'s chat", { name: t(name) })}
        className="mention mr-0.5 inline-flex cursor-pointer items-center rounded px-1 font-medium transition hover:brightness-90 hover:underline hover:underline-offset-2"
        style={style}
      >
        @{shown}
      </button>
    );
  return (
    <span className="mention mr-0.5 inline-flex items-center rounded px-1 font-medium" style={style}>
      @{shown}
    </span>
  );
}

/** The names an @ can tag, longest first, and the pattern that finds them in text. */
function mentionTags(people: AgentView[], leadTint: string) {
  const tags = [
    ...people.map((a) => ({ name: a.look.name, color: a.look.color })),
    { name: "Human", color: HUMAN },
    { name: "Stackee lead", color: leadTint },
    { name: "Lead", color: leadTint },
  ].sort((a, b) => b.name.length - a.name.length);
  const escape = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`@(${tags.map((t) => t.name.split(" ").map(escape).join("[\\s_-]*")).join("|")})(?![\\w])`, "gi");
  return { tags, pattern };
}

/** Whether what's being written tags anyone (then the box shows the tags as chips). */
function hasMention(text: string, people: AgentView[]) {
  return text.includes("@") && mentionTags(people, "").pattern.test(text);
}

/**
 * The message box's text drawn again behind it, with each @tag as a coloured chip. Only colour and a
 * background change (no padding or weight), so every letter stays exactly under the box's own.
 */
function ComposerMirror({ text, people, className, mirrorRef }: { text: string; people: AgentView[]; className: string; mirrorRef: React.RefObject<HTMLDivElement | null> }) {
  const leadTint = useLeadColor();
  const { tags, pattern } = mentionTags(people, leadTint);
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(pattern)) {
    const tag = tags.find((t) => t.name.replace(/\s/g, "").toLowerCase() === m[1].replace(/[\s_-]/g, "").toLowerCase());
    if (!tag || m.index === undefined) continue;
    parts.push(text.slice(last, m.index));
    parts.push(
      <span
        key={m.index}
        className="rounded-[4px] font-[inherit]"
        style={{ color: tag.color, background: `color-mix(in srgb, ${tag.color} 13%, transparent)`, boxShadow: `0 0 0 2px color-mix(in srgb, ${tag.color} 13%, transparent)` }}
      >
        {m[0]}
      </span>,
    );
    last = m.index + m[0].length;
  }
  parts.push(text.slice(last));
  return (
    <div ref={mirrorRef} aria-hidden className={className}>
      {parts}
      {/* A last empty line still takes its height, as in the box. */}
      {text.endsWith("\n") ? "\u200b" : null}
    </div>
  );
}

/** Text with the @mentions in it shown as chips (bots, @Human, @Lead). */
function WithMentions({ text, people }: { text: string; people: AgentView[] }) {
  const leadTint = useLeadColor();
  const tags = [
    ...people.map((a) => ({ name: a.look.name, color: a.look.color })),
    { name: "Human", color: HUMAN },
    { name: "Stackee lead", color: leadTint },
    { name: "Lead", color: leadTint },
  ].sort((a, b) => b.name.length - a.name.length);
  const escape = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`@(${tags.map((t) => t.name.split(" ").map(escape).join("[\\s_-]*")).join("|")})(?![\\w])`, "gi");
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(pattern)) {
    const tag = tags.find((t) => t.name.replace(/\s/g, "").toLowerCase() === m[1].replace(/[\s_-]/g, "").toLowerCase());
    if (!tag) continue;
    parts.push(<Linked key={`t${last}`} text={text.slice(last, m.index)} />);
    parts.push(<Mention key={`m${m.index}`} name={tag.name} color={tag.color} />);
    last = (m.index ?? 0) + m[0].length;
  }
  parts.push(<Linked key="end" text={text.slice(last)} />);
  return <>{parts}</>;
}

/** A message laid out with lists, a table or bold labels (Markdown), rather than one block of text. */
const STRUCTURED = /^\s*([-*+]\s|\d+[.)]\s|#{1,4}\s|\|.+\|\s*$)|\*\*[^*\n]+\*\*/m;

/**
 * The lead's words: plain text as before, or, when it wrote a list, a table or bold labels, those laid
 * out (comparisons in a table, features as a list). @mentions and web addresses still show as tags and links.
 */
function LeadText({ text, people }: { text: string; people: AgentView[] }) {
  const leadTint = useLeadColor();
  const components = useMemo<Components>(() => {
    const tags = [
      ...people.map((a) => ({ name: a.look.name, color: a.look.color })),
      { name: "Human", color: HUMAN },
      { name: "Stackee lead", color: leadTint },
      { name: "Lead", color: leadTint },
    ];
    const heading = ({ children }: { children?: React.ReactNode }) => <p className="!mb-1 !mt-3 font-semibold first:!mt-0">{children}</p>;
    return {
      a: ({ href, children }) => {
        const tag = href?.startsWith("#mention:") ? tags.find((t) => t.name === decodeURIComponent(href.slice(9))) : undefined;
        if (tag) return <Mention name={tag.name} color={tag.color} />;
        return (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-[#1d4ed8] [overflow-wrap:anywhere] underline decoration-[#1d4ed8]/35 underline-offset-2 hover:decoration-[#1d4ed8]"
          >
            {children}
          </a>
        );
      },
      h1: heading,
      h2: heading,
      h3: heading,
      h4: heading,
      // Wide tables scroll sideways inside the message instead of stretching the chat (phones).
      table: ({ children }) => (
        <div className="my-2 max-w-full overflow-x-auto">
          <table className="!my-0 min-w-full text-[11.5px]">{children}</table>
        </div>
      ),
    };
  }, [people, leadTint]);
  if (!STRUCTURED.test(text)) return <WithMentions text={text} people={people} />;
  // @Name becomes a link the renderer turns back into the tag.
  const names = [...people.map((a) => a.look.name), "Human", "Stackee lead", "Lead"].sort((a, b) => b.length - a.length);
  const escape = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`@(${names.map(escape).join("|")})(?![\\w])`, "g");
  const marked = text.replace(pattern, (_, name: string) => `[@${name}](#mention:${encodeURIComponent(name)})`);
  return (
    <div className="prose-doc whitespace-normal text-[13.5px] [&_li]:my-0.5 [&_ol]:my-1.5 [&_ul]:my-1.5">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {marked}
      </ReactMarkdown>
    </div>
  );
}

/** Web addresses in a message as links that open in a new tab (a live website's address, say). */
function Linked({ text }: { text: string }) {
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(/https?:\/\/[^\s<>"'`]+/g)) {
    // A sentence's own punctuation after the address isn't part of it.
    const url = m[0].replace(/[.,;:!?)\]]+$/, "");
    const at = m.index ?? 0;
    parts.push(text.slice(last, at));
    parts.push(
      <a
        key={at}
        href={url}
        target="_blank"
        rel="noreferrer"
        className="font-medium text-[#1d4ed8] [overflow-wrap:anywhere] underline decoration-[#1d4ed8]/35 underline-offset-2 hover:decoration-[#1d4ed8]"
      >
        {url}
      </a>,
    );
    last = at + url.length;
  }
  parts.push(text.slice(last));
  return <>{parts}</>;
}

/** The list of bots that opens above the message box when you type "@". */
function MentionMenu({
  query,
  people,
  active,
  onHover,
  onPick,
}: {
  query: string | null;
  people: AgentView[];
  active: number;
  onHover: (i: number) => void;
  onPick: (bot: AgentView) => void;
}) {
  const t = useT();
  const options = query === null ? [] : matches(people, query);
  return (
    <AnimatePresence>
      {options.length > 0 && (
        <motion.ul
          role="listbox"
          aria-label={t("Bots you can mention")}
          initial={{ opacity: 0, y: 6, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 4, scale: 0.98 }}
          transition={QUICK}
          className="absolute bottom-full left-2 z-20 mb-2 w-72 origin-bottom-left overflow-hidden rounded-lg border border-line bg-surface p-1 shadow-[0_16px_40px_-18px_rgba(14,27,44,0.45)]"
        >
          <li className="px-2 pb-1 pt-1.5 text-[10px] font-medium text-faint">{t("Give work to")}</li>
          {options.map((a, i) => (
            <li key={a.stage.key} role="option" aria-selected={i === active}>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  onPick(a);
                }}
                onMouseEnter={() => onHover(i)}
                className={`flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors ${i === active ? "bg-surface-2" : ""}`}
              >
                <OrbFace color={a.look.color} character={a.look.character} icon={a.look.icon} state="idle" size={24} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[11.5px] font-medium">{t(a.look.name)}</span>
                  <span className="block truncate text-[10px] text-muted-foreground">{t(a.look.does)}</span>
                </span>
                {a.state === "working" && <span className="text-[10px] font-medium text-accent-foreground">{t("Working")}</span>}
              </button>
            </li>
          ))}
        </motion.ul>
      )}
    </AnimatePresence>
  );
}

/** A task from the lead to a bot, shown in the team's work panel. */
const isWork = (i: Item, work?: WorkContext) => i.who === "lead" && i.kind === "to_bot" && !!i.bot && !!work;

/** The feed in rows: each message on its own, and the lead's tasks to bots in a row gathered in one panel. */
function workRows(shown: Item[], work?: WorkContext) {
  const rows: { item: Item; n: number; group?: Item[] }[] = [];
  shown.forEach((item, n) => {
    const prev = rows[rows.length - 1];
    if (isWork(item, work) && prev?.group) prev.group.push(item);
    else rows.push({ item, n, group: isWork(item, work) ? [item] : undefined });
  });
  return rows;
}

/** A task item as a piece of the work panel. */
function workPiece(i: Item, latest: boolean): WorkPiece {
  return { id: i.id, bot: i.bot as AgentView, task: { at: i.taskAt ?? i.at, text: i.text, full: i.full }, reply: i.reply, more: i.more, latest };
}

/** Who a feed item is from, for grouping messages: a task card or a divider stands alone. */
function sender(i: Item, work?: WorkContext): string {
  if (i.who === "approved" || (i.who === "lead" && i.kind === "to_bot" && i.bot && work)) return `own-${i.id}`;
  return typeof i.who === "string" ? i.who : i.who.stage.key;
}

function FeedItem({
  talk,
  first = true,
  last = true,
  item,
  people,
  onReview,
  onOpenBot,
  onAnswer,
  onDecide,
  deciding = false,
  showWork = false,
  extra,
  cardCtx,
  work,
  latestTask = false,
  fresh = false,
}: {
  /** Just came in: its words show first, then its cards, the work and the buttons, a beat apart. */
  fresh?: boolean;
  /** The language the owner writes in here, when they've written: the lead's fixed lines follow it. */
  talk?: "en" | "ko";
  /** The first of its sender's messages in a row (its name shows) and the last (its avatar shows). */
  first?: boolean;
  last?: boolean;
  item: Item;
  /** For a task to a bot: the team's work, shown as one card with the bot's answer. */
  work?: WorkContext;
  latestTask?: boolean;
  /** What the lead's cards need: the project, the team, the board, and the panels they open. */
  cardCtx?: CardContext;
  /** "Let the lead decide": on the lead's open questions about the bot it waits on. */
  onDecide?: () => void;
  deciding?: boolean;
  /** Shown under the message's text (the plan in brief, for the Scope analyst). */
  extra?: React.ReactNode;
  people: AgentView[];
  /** The lead's latest word to the owner about this bot: a button opens its work (the website). */
  showWork?: boolean;
  /** Slides the bot's work in over the chat. */
  onReview: (key: string) => void;
  /** Slides the bot's own chat in over the lead's: what it's doing right now. */
  onOpenBot: (key: string) => void;
  /** For the lead's open request for your OK, or its question with quick replies: sends the reply. */
  onAnswer?: (text: string) => void;
}) {
  const tApp = useT();
  const tTextApp = useTText();
  // The lead's fixed lines (lead.py) and the bots' names in them, in the language the owner writes in
  // here (the app's switch when they haven't written yet).
  const t = talk ? (text: string, vars?: Record<string, string | number>) => translate(talk, text, vars) : tApp;
  const tText = talk ? (text: string) => translateText(talk, text) : tTextApp;
  const local = (words: string) => localNames(tText(words), t);
  const { who } = item;
  // Something shown with the message (the plan in brief) goes between the lead's note and its questions.
  const split = extra ? Math.max(0, item.text.indexOf("\n\nOnly you can answer these:")) : 0;
  const [open, setOpen] = useState(false);
  const leadTint = useLeadColor();
  // Just came in: the message pops up (bubble-in), the parts sent with it a beat after each other.
  const pop = popClass(!!fresh, who === "you");
  const beat = useBeat(!!fresh);
  // A task or a report shown in brief: the whole text opens under it.
  const full = item.full ? (
    <>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="ml-1.5 whitespace-nowrap text-xs font-medium text-faint transition hover:text-primary"
      >
        {open ? t("Hide") : item.kind === "to_bot" ? t("Full task") : t("Full report")}
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.span
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="block overflow-hidden"
          >
            <span className="mt-2 block max-h-[320px] overflow-y-auto whitespace-pre-wrap rounded-lg border border-line bg-surface px-3 py-2 text-[11.5px] leading-relaxed text-muted-foreground">
              <Linked text={item.full} />
            </span>
          </motion.span>
        )}
      </AnimatePresence>
    </>
  ) : null;
  if (who === "approved") {
    return (
      <div
        className="flex items-center gap-3 text-xs text-muted-foreground"
        style={{ animation: "rise-in 260ms ease-out" }}
      >
        <span className="h-px flex-1 bg-line" />
        <span className="inline-flex items-center gap-1.5">
          <span className="grid size-4 place-items-center rounded-full bg-[#1c9b62] text-white">
            <Check size={9} weight="bold" />
          </span>
          {item.text}
        </span>
        <span className="h-px flex-1 bg-line" />
      </div>
    );
  }
  if (who === "you") {
    return (
      <div className={`flex flex-col items-end gap-1 ${pop}`}>
        {/* On the dark bubble, @mentions are light chips. */}
        <p
          title={stamp(item.at)}
          className={`${MINE} ${first ? "" : "rounded-tr-[6px]"} ${item.queued ? "opacity-60" : ""} [&_.mention]:!bg-white/15 [&_.mention]:!text-white`}
        >
          {item.to && <Mention name={item.to.look.name} color={item.to.look.color} />}
          <WithMentions text={item.text} people={people} />
        </p>
        {item.queued && (
          <span className="inline-flex items-center gap-1 text-[10.5px] text-faint">
            <Clock size={11} />
            {t("Queued: the lead reads it next")}
          </span>
        )}
      </div>
    );
  }
  if (who === "lead" && item.kind === "to_bot" && item.bot && work) {
    return <WorkCard pieces={[workPiece(item, latestTask)]} ctx={work} />;
  }
  if (who === "lead") {
    const botTag = item.bot ? (
      <Mention name={item.bot.look.name} color={item.bot.look.color} onClick={() => item.bot && onOpenBot(item.bot.stage.key)} />
    ) : item.botName ? (
      <Mention name={item.botName} color="#64748b" />
    ) : null;
    const forOwner = item.kind === "ask" || item.kind === "approve" || item.kind === "permit";
    const done = item.kind === "done";
    // A bubble like a messaging app's: grey, amber when it waits on the owner, green for the final answer
    // to the owner's request, red for a problem.
    const tone =
      item.tone === "error"
        ? "bg-danger-soft text-danger"
        : forOwner
          ? "border border-amber-200 bg-amber-50 text-ink"
          : done
            ? "border border-[#bfe3cf] bg-[#f1faf4] text-ink"
            : "bg-surface-2 text-ink";
    return (
      <div className={`flex items-end gap-2 ${pop}`}>
        <span className="w-7 shrink-0">{last && <LeadAvatar />}</span>
        <div className="min-w-0 max-w-[min(680px,calc(100%-2.25rem))] flex-1">
          {first && <p className="mb-1 pl-3 text-[11px] font-medium text-muted-foreground">{t("Stackee lead")}</p>}
          <div title={stamp(item.at)} className={`${THEIRS} ${tone} ${first ? "" : "rounded-tl-[6px]"}`}>
            {forOwner && <Mention name="Human" color={HUMAN} />}
            {done && (
              <span className="mb-1.5 flex items-center gap-1.5 text-[11.5px] font-semibold text-[#16714a]">
                <CheckCircle size={14} weight="fill" /> {t("Your request is done")}
              </span>
            )}
            {item.kind === "to_bot" && botTag}
            <span className={`whitespace-pre-wrap ${item.kind === "to_bot" ? "text-muted-foreground" : ""}`}>
              <LeadText text={local(split ? item.text.slice(0, split) : item.text)} people={people} />
            </span>
            {!split && full}
          </div>
          {item.cards && cardCtx && (
            <div className="mt-1.5" style={beat(1)}>
              <ChatCards cards={item.cards} ctx={cardCtx} />
            </div>
          )}
          {split > 0 && (
            <>
              <div className="mt-1.5" style={beat(1)}>{extra}</div>
              <div className={`mt-1.5 ${THEIRS} ${tone} rounded-tl-[6px]`} style={beat(2)}>
                <span className="whitespace-pre-wrap">
                  <LeadText text={local(item.text.slice(split).trimStart())} people={people} />
                </span>
                {full}
              </div>
            </>
          )}
          {item.refs && item.refs.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1.5" style={beat(1)}>
              {item.refs.map((r) => {
                // Who made it, by the bot's name (older messages kept a bot's internal key, "agent-...").
                const from = people.find((p) => p.stage.key === r.from || p.stage.key === r.stage)?.look.name ?? r.from ?? "";
                return (
                <button
                  key={r.file}
                  type="button"
                  onClick={() => r.stage && onReview(r.stage)}
                  title={t("{name}, from {from} ({file})", { name: r.name, from: t(from), file: r.file })}
                  className="inline-flex max-w-[260px] items-center gap-2 rounded-[14px] border bg-card px-2.5 py-1.5 text-left text-xs shadow-xs transition hover:bg-accent"
                >
                  <FileText size={15} className="shrink-0 text-muted-foreground" />
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-foreground">{r.name}</span>
                    <span className="block truncate text-[10px] text-muted-foreground">{t("Reference · from {from}", { from: t(from) })}</span>
                  </span>
                </button>
                );
              })}
            </div>
          )}
          {!split && extra && <div className="mt-1.5" style={beat(item.cards ? 2 : 1)}>{extra}</div>}
          {((forOwner && item.bot && showWork && item.kind !== "permit") || onDecide) && (
            <div className="mt-1.5 flex flex-wrap gap-2" style={beat(3)}>
              {onDecide && (
                // The lead answers what it can (choices, defaults); facts only the owner knows stay with them.
                <button
                  type="button"
                  onClick={onDecide}
                  disabled={deciding}
                  title={t("The lead answers what it can for you. Facts only you know, like your business's name, stay with you.")}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-ink px-3 text-xs font-semibold text-white shadow-xs transition hover:bg-ink/85 active:scale-[0.97] disabled:opacity-60"
                >
                  {deciding ? <CircleNotch size={13} className="animate-spin" /> : <LeadMark />}
                  {deciding ? t("The lead is deciding") : t("Let the lead decide")}
                </button>
              )}
              {forOwner && item.bot && showWork && item.kind !== "permit" && (
                // What the lead asks about, one click away: the bot's work (for the builder, the website).
                <button
                  type="button"
                  onClick={() => item.bot && onReview(item.bot.stage.key)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-amber-300 bg-surface px-3 text-xs font-semibold text-ink shadow-xs transition hover:bg-amber-100 active:scale-[0.97]"
                >
                  <Eye size={13} weight="bold" />
                  {item.bot.stage.key === "04-build" ? t("View the website") : t("See {name}'s work", { name: t(item.bot.look.name) })}
                </button>
              )}
            </div>
          )}
          {onAnswer && item.kind === "permit" && (
            <div className="anim-in mt-1.5 flex flex-wrap gap-2" style={beat(2)}>
              <button
                type="button"
                onClick={() => onAnswer(item.options?.[0] ?? "Allowed: go ahead.")}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-ink px-3.5 text-xs font-medium text-white transition hover:bg-ink/85 active:scale-[0.97]"
              >
                <Check size={12} weight="bold" /> {item.options?.[0] ? tText(item.options[0]) : t("Allow")}
              </button>
              <button
                type="button"
                onClick={() => onAnswer(item.options?.[1] ?? "Not allowed: don't do it.")}
                className="inline-flex h-8 items-center rounded-full border border-line bg-surface px-3.5 text-xs font-medium text-muted-foreground transition hover:text-ink active:scale-[0.97]"
              >
                {item.options?.[1] ? tText(item.options[1]) : t("Don't allow")}
              </button>
            </div>
          )}
          {/* The final answer's next steps: tap one to send it, or write your own below. */}
          {onAnswer && (done || item.kind === "offer") && item.options && (
            <div className="anim-in mt-1.5 flex flex-wrap gap-2" style={beat(3)}>
              {item.options.map((o) => (
                <button
                  key={o}
                  type="button"
                  onClick={() => onAnswer(o)}
                  className="inline-flex h-8 items-center rounded-full border border-line bg-surface px-3.5 text-xs font-medium text-ink shadow-xs transition hover:bg-accent active:scale-[0.97]"
                >
                  {tText(o)}
                </button>
              ))}
            </div>
          )}
          {/* The lead's question: tap a reply (like a messaging app's quick replies), or write your own below. */}
          {onAnswer && item.kind === "ask" && item.options && (
            <div className="anim-in mt-1.5 flex flex-wrap gap-2" style={beat(2)}>
              {item.options.map((o) => (
                <button
                  key={o}
                  type="button"
                  onClick={() => onAnswer(o)}
                  className="inline-flex h-8 items-center rounded-full border border-amber-300 bg-surface px-3.5 text-xs font-medium text-ink transition hover:bg-amber-100 active:scale-[0.97]"
                >
                  {tText(o)}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }
  // A bot in the chat: its answer to the lead, in a bubble washed with its colour (a group chat).
  return (
    <div className={`flex items-end gap-2 ${pop}`}>
      <span className="w-7 shrink-0">
        {last && (
          <button
            type="button"
            onClick={() => onOpenBot(who.stage.key)}
            aria-label={t("Open {name}'s chat", { name: t(who.look.name) })}
            title={t("Open {name}'s chat", { name: t(who.look.name) })}
            className="block cursor-pointer rounded-full transition hover:opacity-85"
          >
            <OrbFace color={who.look.color} character={who.look.character} icon={who.look.icon} state="idle" size={28} />
          </button>
        )}
      </span>
      <div className="min-w-0 max-w-[min(680px,calc(100%-2.25rem))] flex-1">
        {first && (
          <p className="mb-1 flex items-center gap-2 pl-3 text-[11px]">
            <button
              type="button"
              onClick={() => onOpenBot(who.stage.key)}
              title={t("Open {name}'s chat", { name: t(who.look.name) })}
              className="cursor-pointer font-semibold hover:underline hover:underline-offset-2"
              style={{ color: who.look.color }}
            >
              {t(who.look.name)}
            </button>
            <button type="button" onClick={() => onReview(who.stage.key)} className="cursor-pointer font-medium text-faint hover:text-ink">
              {t("See its work")}
            </button>
          </p>
        )}
        <div
          title={stamp(item.at)}
          className={`${THEIRS} ${item.tone === "error" ? "bg-danger-soft text-danger" : "text-ink"} ${first ? "" : "rounded-tl-[6px]"}`}
          style={item.tone === "error" ? undefined : { background: `color-mix(in srgb, ${who.look.color} 11%, transparent)` }}
        >
          {item.kind === "from_bot" && <Mention name="Lead" color={leadTint} />}
          <WithMentions text={item.text} people={people} />
          {full}
        </div>
      </div>
    </div>
  );
}
