"use client";

import {
  ArrowUp,
  ChatCircleDots,
  Check,
  CircleNotch,
  FileText,
  Paperclip,
  Plus,
  SealCheck,
  UsersThree,
  X,
} from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState } from "react";
import Logo from "@/components/Logo";
import { Avatar } from "@/components/stage/ChatColumn";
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
  kind?: "to_bot" | "from_bot" | "ask";
  bot?: AgentView;
  /** The bot's name when it isn't on the canvas any more. */
  botName?: string;
}

const MODES: { id: LeadMode; label: string; note: string }[] = [
  { id: "sequence", label: "Follow the wiring", note: "Your messages go to the bot whose turn it is. Finished work moves along the lines you drew." },
  { id: "lead", label: "Lead decides", note: "The lead answers you itself or briefs the bot that should do it, and decides when to move on." },
  { id: "both", label: "Both", note: "The lead routes your messages to the right bot, and finished work moves along the wiring." },
];

const time =(iso: string) =>
  new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`).getTime();
const clip = (text: string, max = 240) => {
  const flat = text
    .replace(/[#>*_`|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
};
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

function LeadChat({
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
  onOpenChat,
  onAddToTeam,
  inputRef,
}: LeadProps) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [approving, setApproving] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [pending, setPending] = useState<Pending[]>([]);
  const [dragging, setDragging] = useState(false);
  const feed = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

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
      try {
        const step = JSON.parse(m.steps ?? "[]")[0] ?? {};
        kind = step.kind ?? "note";
        botKey = step.bot ?? null;
      } catch {
        /* an older line: shown as the lead's */
      }
      const bot = botKey ? byKey[botKey] : undefined;
      const botName = botKey ? (bot?.look.name ?? AGENTS[botKey]?.name ?? "a bot") : undefined;
      const at = time(m.created_at);
      if (m.role === "user") list.push({ id: `l${m.id}`, at, who: "you", text: m.content });
      else if (kind === "from_bot" && bot) list.push({ id: `l${m.id}`, at, who: bot, text: clip(m.content, 420) });
      else if (kind === "to_bot" || kind === "from_bot")
        list.push({ id: `l${m.id}`, at, who: "lead", kind, bot, botName, text: clip(m.content, 360) });
      else list.push({ id: `l${m.id}`, at, who: "lead", kind: kind === "ask" ? "ask" : undefined, bot, botName, text: m.content });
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
            text: clip(m.content, 600),
          });
        else
          list.push({
            id: `m${m.id}`,
            at: time(m.created_at),
            who: agent,
            text: clip(m.content, 420),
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
  const team = agents.filter((a) => onTeam.has(a.stage.key));
  const working = agents.filter((a) => a.state === "working");
  // The lead asks for replies itself; what's left for these cards is work ready to approve.
  const needsYou = agents.filter((a) => a.state === "your_turn" && !a.custom && (ready[a.stage.key] || !onTeam.has(a.stage.key)));
  const thinking = lead?.busy && lead.state.status === "thinking";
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
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-xl font-bold tracking-tight">Talk to the lead</h1>
            <p className="text-[13px] text-muted">
              Tell it what you need. It runs the bots and comes to you only when it must.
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
            <FeedItem key={item.id} item={item} onOpenChat={onOpenChat} />
          ))}

          {thinking && (
            <div className="flex items-center gap-3 text-sm text-muted" style={{ animation: "rise-in 260ms ease-out" }}>
              <Avatar />
              <span className="flex items-center gap-2">
                The lead is deciding what to do next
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
                <Avatar />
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
                    <button
                      type="button"
                      onClick={() => onOpenChat(key)}
                      className="inline-flex h-8 items-center rounded-lg px-3 text-xs font-medium text-muted hover:bg-surface hover:text-ink"
                    >
                      {isReady ? "Review in its chat" : "Open its chat"}
                    </button>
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
            <textarea
              ref={inputRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onPaste={(e) => {
                const pasted = Array.from(e.clipboardData.files);
                if (pasted.length) {
                  e.preventDefault();
                  attach(pasted);
                }
              }}
              onKeyDown={(e) => {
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
              aria-label="Your message to the lead"
              placeholder={
                team.length
                  ? "Tell the lead what you need..."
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
                  {lead?.busy
                    ? "The lead is working on your last message"
                    : lead?.state.status === "waiting_owner" && lead.state.bot && byKey[lead.state.bot]
                      ? `Your answer goes to ${byKey[lead.state.bot].look.name}, through the lead`
                      : "Enter to send, Shift + Enter for a new line"}
                </span>
              </div>
              <button
                disabled={
                  (!text.trim() && !files.length) || sending || uploading || Boolean(lead?.busy)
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
    </section>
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

function FeedItem({
  item,
  onOpenChat,
}: {
  item: Item;
  onOpenChat: (key: string) => void;
}) {
  const { who } = item;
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
      <div
        className="flex flex-col items-end gap-1"
        style={{ animation: "rise-in 260ms ease-out" }}
      >
        <p className="text-[11px] text-faint">
          To {item.to ? item.to.look.name : "the lead"} · {stamp(item.at)}
        </p>
        <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-accent-soft px-4 py-2.5 text-sm leading-relaxed text-ink">
          {item.text}
        </p>
      </div>
    );
  }
  if (who === "lead" && (item.kind === "to_bot" || item.kind === "from_bot")) {
    // The lead handing work to a bot (or a bot off the canvas answering): a quiet line, so the owner sees who's doing what.
    const name = (
      <span className="font-semibold" style={{ color: item.bot?.look.color }}>
        {item.botName ?? "a bot"}
      </span>
    );
    return (
      <div className="flex gap-3 pl-11" style={{ animation: "rise-in 260ms ease-out" }}>
        <div className="min-w-0 flex-1 border-l-2 pl-3" style={{ borderColor: item.bot?.look.color ?? "var(--color-line)" }}>
          <p className="mb-0.5 text-[11px] text-faint">
            {item.kind === "to_bot" ? <>Lead to {name}</> : <>{name} to the lead</>} · {stamp(item.at)}
          </p>
          <p className="text-[13px] leading-relaxed text-muted">{item.text}</p>
        </div>
      </div>
    );
  }
  if (who === "lead") {
    if (item.kind === "ask")
      return (
        <div className="flex gap-3" style={{ animation: "rise-in 260ms ease-out" }}>
          <Avatar />
          <div className="min-w-0 flex-1 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3">
            <p className="mb-0.5 text-[11px] font-medium text-amber-700">
              The lead needs you{item.bot ? ` · for ${item.bot.look.name}` : ""} · {stamp(item.at)}
            </p>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">{item.text}</p>
          </div>
        </div>
      );
    return (
      <div
        className="flex gap-3"
        style={{ animation: "rise-in 260ms ease-out" }}
      >
        <Avatar />
        <div className="min-w-0 flex-1 pt-0.5">
          <p className="mb-0.5 text-[11px] text-faint">
            Gagesite lead · {stamp(item.at)}
          </p>
          <p
            className={`text-sm leading-relaxed ${item.tone === "error" ? "rounded-xl bg-danger-soft px-3 py-2 text-danger" : "text-ink"}`}
          >
            {item.text}
          </p>
        </div>
      </div>
    );
  }
  // A bot's report to the lead.
  return (
    <div className="flex gap-3" style={{ animation: "rise-in 260ms ease-out" }}>
      <button
        type="button"
        onClick={() => onOpenChat(who.stage.key)}
        aria-label={`Open ${who.look.name}'s chat`}
        className="h-fit shrink-0 rounded-full"
      >
        <OrbFace
          color={who.look.color}
          icon={who.look.icon}
          state="idle"
          size={28}
        />
      </button>
      <div className="min-w-0 flex-1 pt-0.5">
        <p className="mb-0.5 flex items-center gap-1 text-[11px] text-faint">
          <span className="font-semibold" style={{ color: who.look.color }}>
            {who.look.name}
          </span>
          reported to the lead · {stamp(item.at)}
        </p>
        <p
          className={`text-sm leading-relaxed ${item.tone === "error" ? "rounded-xl bg-danger-soft px-3 py-2 text-danger" : "text-ink"}`}
        >
          {item.text}
        </p>
        <button
          type="button"
          onClick={() => onOpenChat(who.stage.key)}
          className="mt-1 text-xs font-medium text-accent hover:underline"
        >
          Open its chat
        </button>
      </div>
    </div>
  );
}
