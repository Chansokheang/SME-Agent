"use client";

import {
  ArrowUp,
  At,
  ChatCircleDots,
  Check,
  CircleNotch,
  Eye,
  FileText,
  Paperclip,
  Plus,
  SealCheck,
  UsersThree,
  X,
} from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { QUICK } from "@/components/ui/motion";
import Logo from "@/components/Logo";
import StageLayout from "@/components/stage/StageLayout";
import {
  api,
  type ChatFile,
  type LeadInfo,
  type LeadMode,
  type Message,
  type ProjectDetail,
} from "@/lib/api";
import { AGENTS, type AgentView, joinNames, STATE_LABEL } from "./agents";
import { BotAccount } from "./BotSettings";
import { OrbFace } from "./Orb";
import { DrawerShell } from "./StageDrawer";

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
  kind?: "to_bot" | "from_bot" | "ask" | "approve" | "permit";
  bot?: AgentView;
  /** The bot's name when it isn't on the canvas any more. */
  botName?: string;
  /** For a task or a report shown in brief: the whole text, opened on request. */
  full?: string;
}

const MODES: { id: LeadMode; label: string; note: string }[] = [
  { id: "sequence", label: "Follow the wiring", note: "The lead breaks your message into tasks for the bots. Finished work moves along the lines you drew." },
  { id: "lead", label: "Lead decides", note: "The lead breaks your message into tasks, answers what it can itself, and decides when finished work moves on." },
  { id: "both", label: "Both", note: "The lead breaks your message into tasks and answers what it can itself. Finished work moves along the lines you drew." },
];

const time =(iso: string) =>
  new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`).getTime();
/**
 * A long message in brief: its first whole sentences, never a cut-off word (the server stores
 * the same for new lines; this covers older ones). Stops at a list's lead-in ("Here's what's in it:").
 */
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
  mode: LeadMode;
  onMode: (mode: LeadMode) => void;
  /** Bots whose work is ready for approval. */
  ready: Record<string, boolean>;
  approval: Record<string, "ask" | "auto">;
  /** Resolves true once it's delivered. */
  onSend: (text: string, files: ChatFile[]) => Promise<boolean>;
  onApprove: (key: string) => Promise<void>;
  onOpenChat: (key: string) => void;
  onAddToTeam: (key: string) => void;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  onClose: () => void;
  /** On its own page (the Chats view): the page's header names the chat, so no title here. */
  bare?: boolean;
}

/**
 * The Gagesite lead, opened like any bot: its chat on the left (you, the lead, and every bot's
 * reports), the team on the right (who's working, who waits for you, what's ready to approve).
 */
export default function LeadConsole(props: LeadProps) {
  const { agents, onTeam, onClose, lead } = props;
  const team = agents.filter((a) => onTeam.has(a.stage.key));
  const working = agents.filter((a) => a.state === "working");
  const needsYou = lead?.state.status === "waiting_owner" ? [lead] : agents.filter((a) => a.state === "your_turn" && !a.custom && props.ready[a.stage.key]);
  const done = team.filter(
    (a) => a.state === "done" || a.state === "skipped",
  ).length;
  const colors = [...team.map((a) => a.look.color), "#2266d4", "#7c5cf0"];

  return (
    <DrawerShell
      label="Gagesite lead"
      color="#2266d4"
      avatar={
        <span className="relative grid size-10 place-items-center rounded-full">
          <span
            className="absolute inset-0 rounded-full"
            style={{
              background: `conic-gradient(${[...colors, colors[0]].join(", ")})`,
              animation: "orbit 18s linear infinite",
            }}
            aria-hidden
          />
          <span
            className="absolute inset-[3px] rounded-full bg-surface"
            aria-hidden
          />
          <span className="relative">
            <Logo size={20} />
          </span>
        </span>
      }
      title="Gagesite lead"
      chip={
        needsYou.length ? (
          <span className="inline-flex h-5 shrink-0 items-center gap-1.5 rounded-full bg-amber-50 px-2 text-[11px] font-semibold text-amber-700">
            <span className="size-1.5 animate-pulse rounded-full bg-amber-500" />{" "}
            {needsYou.length} need{needsYou.length === 1 ? "s" : ""} you
          </span>
        ) : working.length ? (
          <span className="inline-flex h-5 shrink-0 items-center gap-1.5 rounded-full bg-accent-soft px-2 text-[11px] font-semibold text-accent-ink">
            <span className="size-1.5 animate-pulse rounded-full bg-accent" />{" "}
            Working
          </span>
        ) : null
      }
      subtitle={`Watching ${team.length} bot${team.length === 1 ? "" : "s"} · ${done} done${working.length ? ` · ${working.length} working` : ""}`}
      onClose={onClose}
    >
      <StageLayout
        chat={<LeadChat {...props} />}
        panel={<TeamPanel {...props} />}
        panelLabel="Team"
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
  mode,
  onMode,
  ready,
  approval,
  onSend,
  onApprove,
  onAddToTeam,
  inputRef,
  bare = false,
}: LeadProps) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [approving, setApproving] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [pending, setPending] = useState<Pending[]>([]);
  const [dragging, setDragging] = useState(false);
  const feed = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // "@" being typed: where it starts and what follows it, for the list of bots.
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  const [pick, setPick] = useState(0);
  // The bot whose work slides in over the chat for review (its output only, not its chat).
  const [review, setReview] = useState<string | null>(null);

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
        text: `Hi, I'm the Gagesite lead for ${detail.project.name}. Tell me about your business. I hand each part to the bots you connected, keep an eye on all of them, and bring you what needs you.`,
      },
    ];
    // The lead's own chat (server): the owner, the lead, and what passed between it and the bots.
    const leadMessages = lead?.messages ?? [];
    const since = leadMessages.length ? time(leadMessages[0].created_at) : Infinity;
    for (const m of leadMessages) {
      let kind = "note";
      let botKey: string | null = null;
      let brief: string | null = null;
      try {
        const step = JSON.parse(m.steps ?? "[]")[0] ?? {};
        kind = step.kind ?? "note";
        botKey = step.bot ?? null;
        brief = step.brief ?? null;
      } catch {
        /* an older line: shown as the lead's */
      }
      const bot = botKey ? byKey[botKey] : undefined;
      const botName = botKey ? (bot?.look.name ?? AGENTS[botKey]?.name ?? "a bot") : undefined;
      const at = time(m.created_at);
      if (m.role === "user") list.push({ id: `l${m.id}`, at, who: "you", text: m.content });
      else if (kind === "to_bot" || kind === "from_bot") {
        // The whole task or report went through; the chat shows it in brief, the rest on request.
        // An older task, stored without its brief: its title line, without the "from the lead" preamble.
        const short = brief || gist(m.content.replace(/^Your task from the Gagesite lead:\s*/, ""));
        const full = short.length < m.content.trim().length - 2 ? m.content : undefined;
        if (kind === "from_bot" && bot) list.push({ id: `l${m.id}`, at, who: bot, kind, text: short, full });
        else list.push({ id: `l${m.id}`, at, who: "lead", kind, bot, botName, text: short, full });
      }
      else list.push({ id: `l${m.id}`, at, who: "lead", kind: kind === "ask" || kind === "approve" || kind === "permit" ? kind : undefined, bot, botName, text: m.content });
    }
    for (const agent of agents) {
      const key = agent.stage.key;
      if (agent.custom) continue;
      // A bot's own chat before the lead ran the team (after that, the lead's chat has it).
      const thread = (messages[key] ?? []).filter((m) => time(m.created_at) < since);
      if (thread.length) {
        const waited = agent.needs.map(name);
        list.push({
          id: `assign-${key}`,
          at: time(thread[0].created_at) - 1,
          who: "lead",
          text: `${agent.look.name}, you're up: ${agent.look.does}.${waited.length ? ` ${joinNames(waited)} ${waited.length > 1 ? "are" : "is"} done.` : ""}`,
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
          .map((a) => a.look.name);
        list.push({
          id: `ok-${key}`,
          at: time(agent.stage.approved_at),
          who: "approved",
          text: `${agent.look.name}'s work is approved.${next.length ? ` Handing over to ${joinNames(next)}.` : ""}`,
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
    return list.sort((a, b) => a.at - b.at);
  }, [agents, messages, notes, detail, byKey, lead]);

  const shown = all ? items : items.slice(-30);
  const reviewing = review ? byKey[review] : undefined;
  const team = agents.filter((a) => onTeam.has(a.stage.key));
  const people = team.filter((a) => !a.custom && a.connected);
  const working = agents.filter((a) => a.state === "working");
  // The lead asks for replies itself; what's left for these cards is work ready to approve.
  const needsYou = agents.filter((a) => a.state === "your_turn" && !a.custom && (ready[a.stage.key] || !onTeam.has(a.stage.key)));
  const thinking = lead?.busy && lead.state.status === "thinking";
  // The lead's latest request for the owner's OK, while it still waits for it: Allow / Don't allow.
  const permitId =
    lead?.state.status === "waiting_owner"
      ? [...items].reverse().find((i) => i.kind === "permit" && (i.bot?.stage.key ?? null) === (lead.state.bot ?? null))?.id
      : undefined;
  async function answer(yes: boolean) {
    setSending(true);
    await onSend(yes ? "Allowed: go ahead." : "Not allowed: don't do it.", []);
    setSending(false);
  }
  const modeNote = MODES.find((m) => m.id === mode)?.note;
  const uploading = pending.some((p) => p.state === "uploading");
  const files = pending
    .filter((p) => p.state === "ready" && p.file)
    .map((p) => p.file!);

  useEffect(() => {
    const el = feed.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [items.length, needsYou.length]);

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

  async function approve(key: string) {
    setApproving(key);
    await onApprove(key);
    setApproving(null);
  }

  return (
    <section
      className="relative flex h-full min-h-0 flex-col bg-canvas"
      aria-label="Conversation with the Gagesite lead"
    >
      <header className="mx-auto w-full max-w-[728px] px-6 pb-2 pt-5">
        <div className={`flex flex-wrap items-end gap-3 ${bare ? "justify-end" : "justify-between"}`}>
          <div className={bare ? "hidden" : "min-w-0"}>
            <h1 className="font-display text-xl font-bold tracking-tight">Team chat</h1>
            <p className="text-[13px] text-muted">
              You, the lead and your bots. The lead decides the small things and asks you before anything that matters. Type @ to give a bot work directly.
            </p>
          </div>
          <div className="flex h-8 items-center gap-0.5 rounded-md border border-line bg-surface p-0.5" role="radiogroup" aria-label="How the lead works">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={mode === m.id}
                title={m.note}
                onClick={() => onMode(m.id)}
                className={`h-full rounded px-2.5 text-xs transition ${mode === m.id ? "bg-surface-2 font-medium text-ink" : "text-muted hover:text-ink"}`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
        {modeNote && <p className="mt-1.5 text-[11px] text-faint">{modeNote}</p>}
        <details className="group mt-1.5">
          <summary className="w-fit cursor-pointer list-none text-[11px] text-faint hover:text-ink">
            The account the lead thinks on <span className="inline-block transition group-open:rotate-90">›</span>
          </summary>
          <div className="mt-2 max-w-[380px]">
            <BotAccount projectId={detail.project.id} bot="lead" />
          </div>
        </details>
      </header>

      <div
        ref={feed}
        className="relative min-h-0 flex-1 overflow-y-auto px-6 pb-8"
        aria-live="polite"
      >
        <div className="mx-auto max-w-[680px] space-y-5 pt-3">
          {items.length > shown.length && (
            <button
              type="button"
              onClick={() => setAll(true)}
              className="mx-auto block rounded-full bg-surface-2 px-3 py-1 text-xs text-muted hover:text-ink"
            >
              Show {items.length - shown.length} earlier
            </button>
          )}
          {shown.map((item) => (
            <FeedItem
              key={item.id}
              item={item}
              people={people}
              onReview={setReview}
              onAnswer={item.id === permitId && !sending ? answer : undefined}
            />
          ))}

          {thinking && (
            <div className="flex items-center gap-3 text-sm text-muted" style={{ animation: "rise-in 260ms ease-out" }}>
              <LeadAvatar working />
              <span className="flex items-center gap-2">
                {lead?.state.detail === "Planning the tasks"
                  ? "The lead is reading your message and breaking it into tasks"
                  : lead?.state.detail?.startsWith("Reviewing ")
                    ? `The lead is ${lead.state.detail.charAt(0).toLowerCase()}${lead.state.detail.slice(1)}`
                    : "The lead is deciding what to do next"}
                <CircleNotch size={13} className="animate-spin" />
              </span>
            </div>
          )}
          {working.map((a) => (
            <div
              key={`w-${a.stage.key}`}
              className="flex items-center gap-3"
              style={{ animation: "rise-in 260ms ease-out" }}
            >
              <OrbFace
                color={a.look.color}
                icon={a.look.icon}
                state="working"
                size={28}
              />
              <p className="flex items-center gap-2 text-sm">
                <span className="font-semibold">{a.look.name}</span>
                <span className="text-muted">is working</span>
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
              </p>
            </div>
          ))}
          {needsYou.map((a) => {
            const key = a.stage.key;
            const off = !onTeam.has(key);
            const isReady = ready[key] && !off;
            return (
              <div
                key={`y-${key}`}
                className="flex gap-3"
                style={{ animation: "rise-in 260ms ease-out" }}
              >
                <LeadAvatar />
                <div className="min-w-0 flex-1 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3">
                  <p className="text-sm leading-relaxed">
                    <span className="font-semibold">{a.look.name}</span>{" "}
                    {off
                      ? "has work waiting, but it isn't on your team. Add it and connect it so I can hand it work."
                      : isReady
                        ? approval[key] === "auto"
                          ? "finished. I'm approving it automatically, as you set."
                          : "finished and reported. Its work is ready for your approval."
                        : "is waiting for your reply. Answer here and I'll pass it on."}
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {off ? (
                      <button
                        type="button"
                        onClick={() => onAddToTeam(key)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-ink px-3 text-xs font-semibold text-white hover:bg-ink/85"
                      >
                        <Plus size={12} weight="bold" /> Add to the team
                      </button>
                    ) : isReady ? (
                      <button
                        type="button"
                        onClick={() => approve(key)}
                        disabled={approving === key}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-60"
                      >
                        {approving === key ? (
                          <CircleNotch size={13} className="animate-spin" />
                        ) : (
                          <SealCheck size={14} weight="bold" />
                        )}{" "}
                        Approve
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => inputRef.current?.focus()}
                        className="inline-flex h-8 items-center rounded-lg bg-ink px-3 text-xs font-semibold text-white hover:bg-ink/85"
                      >
                        Reply here
                      </button>
                    )}
                    {!off && (
                      <button
                        type="button"
                        onClick={() => setReview(key)}
                        aria-expanded={review === key}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 text-xs font-semibold text-ink shadow-sm transition hover:border-accent/40 hover:text-accent-ink active:scale-[0.97]"
                      >
                        <Eye size={14} weight="bold" /> {isReady ? "Review its work" : "See its work"}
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
      <div className="relative shrink-0 bg-canvas px-6 pb-4 pt-1">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 -top-8 h-8 bg-gradient-to-t from-canvas to-transparent"
        />
        <div className="mx-auto max-w-[680px]">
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
            className={`relative rounded-2xl border bg-surface p-2 shadow-[0_12px_40px_-16px_rgba(34,102,212,0.35)] transition focus-within:border-accent focus-within:ring-4 focus-within:ring-accent-soft ${
              dragging
                ? "border-accent ring-4 ring-accent-soft"
                : "border-line-strong"
            }`}
          >
            {dragging && (
              <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center rounded-2xl bg-accent-soft/80 text-sm font-medium text-accent-ink">
                Drop files to attach them
              </div>
            )}
            {pending.length > 0 && (
              <ul
                className="flex flex-wrap gap-2 px-1.5 pb-1 pt-1"
                aria-label="Attached files"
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
                      <span className="grid h-full w-11 shrink-0 place-items-center bg-surface text-muted">
                        <FileText size={20} />
                      </span>
                    )}
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-ink">
                        {p.name}
                      </span>
                      <span className="block truncate text-faint">
                        {p.state === "uploading"
                          ? "Adding..."
                          : p.state === "failed"
                            ? p.error
                            : "Ready"}
                      </span>
                    </span>
                    {p.state === "uploading" ? (
                      <CircleNotch
                        size={14}
                        className="absolute right-2 top-2 animate-spin text-muted"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => drop(p.key)}
                        aria-label={`Remove ${p.name}`}
                        className="absolute right-1.5 top-1.5 grid size-5 place-items-center rounded-full bg-surface text-muted shadow-sm transition hover:text-danger"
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
            <textarea
              ref={inputRef}
              value={text}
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
              rows={2}
              aria-label="Your message to the team"
              aria-autocomplete="list"
              placeholder={
                team.length
                  ? "Tell the lead what you need, or @ a bot..."
                  : "Add bots to the team first, then tell the lead what you need..."
              }
              className="block max-h-[min(40vh,320px)] min-h-[3.5rem] w-full resize-none overflow-y-auto bg-transparent px-3 pb-1 pt-2 text-[15px] leading-[1.6] text-ink outline-none placeholder:text-faint"
            />
            <div className="mt-1 flex items-center justify-between gap-2 border-t border-line/70 px-1.5 pt-2">
              <div className="flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  disabled={pending.length >= MAX_FILES}
                  aria-label="Attach files"
                  title="Attach a screenshot, image, PDF, Word, PowerPoint or text file (you can also paste or drop them here)"
                  className="grid size-8 place-items-center rounded-lg text-muted transition hover:bg-accent-soft hover:text-accent disabled:opacity-40"
                >
                  <Paperclip size={18} />
                </button>
                <button
                  type="button"
                  onClick={startMention}
                  disabled={!people.length}
                  aria-label="Mention a bot"
                  title="Give a bot work directly: @ and its name"
                  className="grid size-8 place-items-center rounded-lg text-muted transition hover:bg-accent-soft hover:text-accent disabled:opacity-40"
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
                    ? `Your answer goes to @${byKey[lead.state.bot].look.name}`
                    : lead?.busy
                      ? "Bots are working. You can still write: the lead takes it next"
                      : "Enter to send, Shift + Enter for a new line, @ for a bot"}
                </span>
              </div>
              <button
                disabled={
                  (!text.trim() && !files.length) || sending || uploading
                }
                aria-label="Send message"
                className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent text-white transition hover:bg-accent-hover active:scale-95 disabled:cursor-not-allowed disabled:bg-line-strong"
              >
                {sending ? (
                  <CircleNotch size={16} className="animate-spin" />
                ) : (
                  <ArrowUp size={16} weight="bold" />
                )}
              </button>
            </div>
          </form>
        </div>
      </div>

      <AnimatePresence>
        {reviewing && (
          <ReviewPanel
            key={reviewing.stage.key}
            projectId={projectId}
            agent={reviewing}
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
  );
}

/** The lead's face in the chat: the Gagesite mark, with the turning ring while it thinks. */
function LeadAvatar({ working = false }: { working?: boolean }) {
  return (
    <span className="relative grid size-7 shrink-0 place-items-center rounded-full">
      <span
        className={`absolute inset-0 rounded-full ${working ? "animate-[orbit_2.4s_linear_infinite] motion-reduce:animate-none" : "bg-line"}`}
        style={working ? { background: LEAD_RING } : undefined}
        aria-hidden
      />
      <span className="absolute inset-[1.5px] rounded-full bg-surface" aria-hidden />
      <span className="relative">
        <Logo size={17} />
      </span>
    </span>
  );
}

const LEAD_RING =
  "conic-gradient(#ef4444, #f59e0b, #eab308, #22c55e, #06b6d4, #2266d4, #7c5cf0, #ec4899, #ef4444)";

/**
 * A bot's work, slid in over the lead chat: only its output (plan, data model, design...), so
 * the owner reviews and approves it without leaving the chat.
 */
function ReviewPanel({
  projectId,
  agent,
  canApprove,
  approving,
  onApprove,
  onClose,
}: {
  projectId: string;
  agent: AgentView;
  canApprove: boolean;
  approving: boolean;
  onApprove: () => void;
  onClose: () => void;
}) {
  const [loaded, setLoaded] = useState(false);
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
        aria-label="Close the review"
        onClick={onClose}
        className="absolute inset-0 z-30 cursor-default bg-ink/15"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
      />
      <motion.aside
        role="dialog"
        aria-label={`${agent.look.name}'s work`}
        className="absolute inset-y-0 right-0 z-40 flex w-[min(880px,94%)] flex-col border-l border-line bg-surface shadow-[-24px_0_48px_-24px_rgba(14,27,44,0.35)]"
        initial={{ x: "100%" }}
        animate={{ x: 0 }}
        exit={{ x: "100%" }}
        transition={{ type: "spring", stiffness: 360, damping: 38 }}
      >
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-4">
          <OrbFace color={agent.look.color} icon={agent.look.icon} state={agent.state} size={30} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{agent.look.name}&apos;s work</p>
            <p className="truncate text-xs text-muted">
              {canApprove ? "Ready for your review" : STATE_LABEL[agent.state] ?? agent.stage.title}
            </p>
          </div>
          {canApprove && (
            <button
              type="button"
              onClick={onApprove}
              disabled={approving}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-semibold text-white transition hover:bg-accent-hover active:scale-[0.97] disabled:opacity-60"
            >
              {approving ? <CircleNotch size={13} className="animate-spin" /> : <SealCheck size={14} weight="bold" />} Approve
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid size-8 place-items-center rounded-md text-muted transition hover:bg-surface-2 hover:text-ink"
          >
            <X size={16} />
          </button>
        </header>
        <div className="relative min-h-0 flex-1 bg-canvas">
          {!loaded && (
            <div className="absolute inset-0 grid place-items-center text-muted">
              <CircleNotch size={22} className="animate-spin" />
            </div>
          )}
          <iframe
            src={`/projects/${projectId}/${agent.stage.key}?embed=1&view=output`}
            title={`${agent.look.name}'s work`}
            onLoad={() => setLoaded(true)}
            className={`h-full w-full border-0 transition-opacity duration-300 ${loaded ? "opacity-100" : "opacity-0"}`}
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
          icon={a.look.icon}
          state={a.state}
          size={36}
        />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2">
            <span className="truncate text-sm font-semibold">
              {a.look.name}
            </span>
            {!outside && a.connected && (
              <span className="shrink-0 rounded border border-line px-1 font-mono text-[10px] text-muted">
                step {a.wave}
              </span>
            )}
            {!outside && approval[key] === "auto" && (
              <span className="shrink-0 rounded bg-surface-2 px-1 text-[10px] font-medium text-muted">
                auto-approve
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
            {s.label}
          </p>
        </div>
        {outside ? (
          <button
            type="button"
            onClick={() => onAddToTeam(key)}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-line px-2.5 text-xs font-medium hover:bg-surface-2"
          >
            <Plus size={12} weight="bold" /> Add
          </button>
        ) : a.state === "your_turn" && ready[key] ? (
          <button
            type="button"
            onClick={() => approve(key)}
            disabled={approving === key}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-60"
          >
            {approving === key ? (
              <CircleNotch size={13} className="animate-spin" />
            ) : (
              <SealCheck size={14} weight="bold" />
            )}{" "}
            Approve
          </button>
        ) : !a.custom ? (
          <button
            type="button"
            onClick={() => onOpenChat(key)}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-muted hover:bg-surface-2 hover:text-ink"
          >
            <ChatCircleDots size={14} /> Chat
          </button>
        ) : null}
      </li>
    );
  };

  return (
    <section
      className="flex h-full min-h-0 flex-col border-l border-line bg-surface"
      aria-label="The team"
    >
      <header className="flex items-end justify-between gap-3 px-6 pb-3 pt-5">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight">
            Team
          </h2>
          <p className="text-[13px] text-muted">
            Every bot reports to the lead. Bots set to approve automatically
            don&apos;t wait for you.
          </p>
        </div>
      </header>
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-6 pb-6">
        {team.length ? (
          <ul className="space-y-2">{team.map((a) => row(a))}</ul>
        ) : (
          <p className="rounded-xl border border-dashed border-line-strong px-4 py-6 text-center text-sm text-muted">
            No bots on the team yet. Add them on the canvas and connect them to
            the lead.
          </p>
        )}
        {off.length > 0 && (
          <div>
            <p className="mb-2 text-xs font-medium text-muted">
              Not on the team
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
  return { label: STATE_LABEL[a.state], color: "var(--color-muted)" };
}

/* ---------- @mentions ---------- */

const HUMAN = "#b45309";
const LEAD_BLUE = "#2266d4";

/** The bots whose name starts with (or has a word starting with) what's typed after "@". */
function matches(people: AgentView[], query: string): AgentView[] {
  const q = query.toLowerCase().replace(/[_-]/g, " ");
  return people.filter((a) => {
    const name = a.look.name.toLowerCase();
    return !q || name.startsWith(q) || name.split(" ").some((w) => w.startsWith(q)) || name.replace(/\s/g, "").startsWith(q.replace(/\s/g, ""));
  });
}

function Mention({ name, color }: { name: string; color: string }) {
  return (
    <span
      className="mr-0.5 inline-flex items-center rounded px-1 font-medium"
      style={{ color, background: `color-mix(in srgb, ${color} 11%, transparent)` }}
    >
      @{name}
    </span>
  );
}

/** Text with the @mentions in it shown as chips (bots, @Human, @Lead). */
function WithMentions({ text, people }: { text: string; people: AgentView[] }) {
  const tags = [
    ...people.map((a) => ({ name: a.look.name, color: a.look.color })),
    { name: "Human", color: HUMAN },
    { name: "Gagesite lead", color: LEAD_BLUE },
    { name: "Lead", color: LEAD_BLUE },
  ].sort((a, b) => b.name.length - a.name.length);
  const escape = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`@(${tags.map((t) => t.name.split(" ").map(escape).join("[\\s_-]*")).join("|")})(?![\\w])`, "gi");
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(pattern)) {
    const tag = tags.find((t) => t.name.replace(/\s/g, "").toLowerCase() === m[1].replace(/[\s_-]/g, "").toLowerCase());
    if (!tag) continue;
    parts.push(<Fragment key={`t${last}`}>{text.slice(last, m.index)}</Fragment>);
    parts.push(<Mention key={`m${m.index}`} name={tag.name} color={tag.color} />);
    last = (m.index ?? 0) + m[0].length;
  }
  parts.push(<Fragment key="end">{text.slice(last)}</Fragment>);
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
  const options = query === null ? [] : matches(people, query);
  return (
    <AnimatePresence>
      {options.length > 0 && (
        <motion.ul
          role="listbox"
          aria-label="Bots you can mention"
          initial={{ opacity: 0, y: 6, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 4, scale: 0.98 }}
          transition={QUICK}
          className="absolute bottom-full left-2 z-20 mb-2 w-72 origin-bottom-left overflow-hidden rounded-lg border border-line bg-surface p-1 shadow-[0_16px_40px_-18px_rgba(14,27,44,0.45)]"
        >
          <li className="px-2 pb-1 pt-1.5 text-[11px] font-medium text-faint">Give work to</li>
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
                <OrbFace color={a.look.color} icon={a.look.icon} state="idle" size={24} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium">{a.look.name}</span>
                  <span className="block truncate text-[11px] text-muted">{a.look.does}</span>
                </span>
                {a.state === "working" && <span className="text-[10px] font-medium text-accent-ink">Working</span>}
              </button>
            </li>
          ))}
        </motion.ul>
      )}
    </AnimatePresence>
  );
}

function FeedItem({
  item,
  people,
  onReview,
  onAnswer,
}: {
  item: Item;
  people: AgentView[];
  /** Slides the bot's work in over the chat. */
  onReview: (key: string) => void;
  /** For the lead's open request for your OK. */
  onAnswer?: (yes: boolean) => void;
}) {
  const { who } = item;
  const [open, setOpen] = useState(false);
  // A task or a report shown in brief: the whole text opens under it.
  const full = item.full ? (
    <>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="ml-1.5 whitespace-nowrap text-xs font-medium text-faint transition hover:text-accent"
      >
        {open ? "Hide" : item.kind === "to_bot" ? "Full task" : "Full report"}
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
            <span className="mt-2 block max-h-[320px] overflow-y-auto whitespace-pre-wrap rounded-lg border border-line bg-surface px-3 py-2 text-[13px] leading-relaxed text-muted">
              {item.full}
            </span>
          </motion.span>
        )}
      </AnimatePresence>
    </>
  ) : null;
  if (who === "approved") {
    return (
      <div
        className="flex items-center gap-3 text-xs text-muted"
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
      <div className="flex flex-col items-end gap-1" style={{ animation: "rise-in 260ms ease-out" }}>
        <p className="text-[11px] text-faint">
          You · {stamp(item.at)}
        </p>
        <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-accent-soft px-4 py-2.5 text-sm leading-relaxed text-ink">
          {item.to && <Mention name={item.to.look.name} color={item.to.look.color} />}
          <WithMentions text={item.text} people={people} />
        </p>
      </div>
    );
  }
  if (who === "lead") {
    const botTag = item.bot ? (
      <Mention name={item.bot.look.name} color={item.bot.look.color} />
    ) : item.botName ? (
      <Mention name={item.botName} color="#64748b" />
    ) : null;
    const forOwner = item.kind === "ask" || item.kind === "approve" || item.kind === "permit";
    return (
      <div className="flex gap-3" style={{ animation: "rise-in 260ms ease-out" }}>
        <LeadAvatar />
        <div className="min-w-0 flex-1 pt-0.5">
          <p className="mb-0.5 text-[11px] text-faint">
            <span className="font-semibold text-ink">Gagesite lead</span> · {stamp(item.at)}
          </p>
          <div
            className={`text-sm leading-relaxed ${
              item.tone === "error"
                ? "rounded-xl bg-danger-soft px-3 py-2 text-danger"
                : forOwner
                  ? "rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-ink"
                  : "text-ink"
            }`}
          >
            {forOwner && <Mention name="Human" color={HUMAN} />}
            {item.kind === "to_bot" && botTag}
            <span className={`whitespace-pre-wrap ${item.kind === "to_bot" ? "text-muted" : ""}`}>
              <WithMentions text={item.text} people={people} />
            </span>
            {full}
            {forOwner && item.bot && (
              <span className="mt-1 block text-[11px] text-amber-700">
                {item.kind === "permit" ? "Needs your OK" : "For"} · {item.bot.look.name}
              </span>
            )}
            {onAnswer && (
              <span className="anim-in mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => onAnswer(true)}
                  className="inline-flex h-7 items-center gap-1.5 rounded-md bg-ink px-3 text-xs font-medium text-white transition hover:bg-ink/85 active:scale-[0.97]"
                >
                  <Check size={12} weight="bold" /> Allow
                </button>
                <button
                  type="button"
                  onClick={() => onAnswer(false)}
                  className="inline-flex h-7 items-center rounded-md border border-line bg-surface px-3 text-xs font-medium text-muted transition hover:text-ink active:scale-[0.97]"
                >
                  Don&apos;t allow
                </button>
              </span>
            )}
          </div>
        </div>
      </div>
    );
  }
  // A bot in the chat: its answer to the lead.
  return (
    <div className="flex gap-3" style={{ animation: "rise-in 260ms ease-out" }}>
      <button
        type="button"
        onClick={() => onReview(who.stage.key)}
        aria-label={`See ${who.look.name}'s work`}
        className="h-fit shrink-0 rounded-full"
      >
        <OrbFace color={who.look.color} icon={who.look.icon} state="idle" size={28} />
      </button>
      <div className="min-w-0 flex-1 pt-0.5">
        <p className="mb-0.5 flex items-center gap-1 text-[11px] text-faint">
          <span className="font-semibold" style={{ color: who.look.color }}>
            {who.look.name}
          </span>
          · {stamp(item.at)}
          <button
            type="button"
            onClick={() => onReview(who.stage.key)}
            className="ml-1 font-medium text-faint hover:text-accent"
          >
            See its work
          </button>
        </p>
        <p className={`text-sm leading-relaxed ${item.tone === "error" ? "rounded-xl bg-danger-soft px-3 py-2 text-danger" : "text-ink"}`}>
          {item.kind === "from_bot" && <Mention name="Lead" color={LEAD_BLUE} />}
          <WithMentions text={item.text} people={people} />
          {full}
        </p>
      </div>
    </div>
  );
}
