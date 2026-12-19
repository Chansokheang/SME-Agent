"use client";

import { keep } from "@/lib/keep";
import {
  ArrowSquareOut,
  ArrowUp,
  ArrowsLeftRight,
  CaretDown,
  CaretRight,
  CheckCircle,
  CircleNotch,
  Clock,
  Crown,
  FileText,
  FolderPlus,
  HandPointing,
  Handshake,
  Microphone,
  PaperPlaneTilt,
  Paperclip,
  PencilSimple,
  Phone,
  Stop,
  Trash,
  UsersThree,
  Warning,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  api,
  type AskBotCard as AskBot,
  type ChatFile,
  type ChiefCard,
  type ChiefChat as Chat,
  type ChiefMessage,
  type EmailEdits,
  type HandoverCard as Handover,
} from "@/lib/api";
import { AGENT_COLORS } from "@/components/team/agents";
import { CHATS_EVENT, WORKING_RING } from "@/components/shell/ChatList";
import { MessageFiles } from "@/components/stage/ChatColumn";
import AutomationCard from "@/components/v2/AutomationCard";
import EmailCard from "@/components/v2/EmailCard";
import BriefCard, { briefShows } from "@/components/v2/BriefCard";
import ChiefModelPicker from "@/components/v2/ChiefModelPicker";
import LeadWorkCard, { ATTACH_EVENT, NEEDS_SLOT } from "@/components/v2/LeadWorkCard";
import TeamUpdateCard from "@/components/v2/TeamUpdateCard";
import ResultCard, { ConnectChromeCard } from "@/components/v2/ResultCard";
import { LeadOrb, OrbFace, leadColor } from "@/components/team/Orb";
import { BrowserPeek, Bubble, PageShot, useRunSteps } from "@/components/team/WorkCard";
import { chatTime, clock, GROUP_GAP, MINE, sentAt, THEIRS } from "@/components/chat/messaging";
import { popClass, TypingBubble, useBeat, useReveal } from "@/components/chat/reveal";
import { useDictation } from "@/components/team/useDictation";
import { CallBar, useCall } from "@/components/chat/call";
import { loadLibrary } from "@/components/team/library";
import { openSolo } from "@/components/v2/bots";
import ServerAsks from "@/components/server/ServerAsks";
import SendAsks from "./SendAsks";
import MenuButton from "@/components/v2/MenuButton";
import { useT, useTText } from "@/lib/i18n";
import { composerMax } from "@/lib/utils";

const CHIEF_COLOR = "#ff6a3d";

/** The Chief's words: its links (a hotel, a source) open in a new tab and look like links. */
const CHIEF_MARKDOWN = {
  a: ({ href, children }: { href?: string; children?: React.ReactNode }) => (
    <a href={href} target="_blank" rel="noreferrer" className="font-medium text-[#1d4ed8] underline decoration-[#1d4ed8]/30 underline-offset-2 hover:decoration-[#1d4ed8]">
      {children}
    </a>
  ),
};
/** A bot's key in its own workspace (main.SOLO_KEY): its browser is keyed by it. */
const SOLO_KEY = "agent-solo";

/** The Chief's look: a glossy pearl with orange eyes, one face over every project, with a crown. Its face
 *  follows what it does (on a web page, thinking, waiting for you, a bot it asked at work) and, big enough,
 *  the working ring turns around it, as around a team's lead. */
export function ChiefAvatar({
  size = 40,
  busy = false,
  doing,
  crown = true,
}: {
  size?: number;
  busy?: boolean;
  doing?: Chat["doing"];
  /** false: the character alone (the chat's header). */
  crown?: boolean;
}) {
  const now = doing ?? (busy ? "thinking" : "");
  const state = now === "needs_you" ? "your_turn" : now ? "working" : "idle";
  const mood = now === "browsing" ? "searching" : now === "thinking" ? "thinking" : undefined;
  const ring = !!now && now !== "needs_you" && size >= 30;
  const face = (
    <OrbFace
      color={CHIEF_COLOR}
      character="pearl"
      state={state}
      mood={mood}
      size={ring ? Math.round(size * 0.84) : size}
      badge={
        // Too small for a crown (a card's faces): its face alone.
        crown && size >= 26 && <span className="grid size-[18px] place-items-center rounded-full bg-amber-400 text-white ring-2 ring-white">
          <Crown size={10} weight="fill" />
        </span>
      }
    />
  );
  if (!ring) return face;
  return (
    <span className="relative grid shrink-0 place-items-center rounded-full" style={{ width: size, height: size }}>
      <span className="absolute inset-0 animate-[orbit_2.4s_linear_infinite] rounded-full motion-reduce:animate-none" style={{ background: WORKING_RING }} aria-hidden />
      <span className="absolute inset-[2px] rounded-full bg-surface" aria-hidden />
      <span className="relative grid place-items-center">{face}</span>
    </span>
  );
}

/** What the owner wants to make first, kept by setup (app/setup) for the Chief's message box: read once, then
 *  forgotten, so it's waiting there (not sent) when the chat first opens. */
export const CHIEF_DRAFT = "stackee.chief.draft";

/** Sent when the Chief's settings or history change elsewhere (its details panel): its chat reloads. */
export const CHIEF_EVENT = "stackee:chief";

/** The Chief's chat, kept fresh: every 2 seconds while it answers, every 4 while a bot it asked works, else every 20,
 *  and at once (within 2 seconds) when anything new lands in it, such as a message from the owner's phone. */
export function useChief() {
  const [chat, setChat] = useState<Chat | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const fresh = await api.getChief();
      setChat(keep(fresh));
      setProblem(null);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "Couldn't reach the Chief");
    }
  }, []);
  useEffect(() => {
    load();
    window.addEventListener(CHIEF_EVENT, load);
    return () => window.removeEventListener(CHIEF_EVENT, load);
  }, [load]);
  const busy = chat?.busy ?? false;
  const asking = chat?.asking ?? false;
  useEffect(() => {
    // Not while the page is out of sight (another tab): it reads again when it's back.
    const timer = window.setInterval(() => document.visibilityState === "visible" && load(), busy ? 2000 : asking ? 4000 : 20000);
    return () => window.clearInterval(timer);
  }, [load, busy, asking]);
  // A small "anything new?" every 2 seconds: the whole chat is read only when it changed.
  const seen = useRef("");
  useEffect(() => {
    const timer = window.setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const { stamp } = await api.chiefStamp();
        if (seen.current && stamp !== seen.current) load();
        seen.current = stamp;
      } catch {
        // the next look tries again
      }
    }, 2000);
    return () => window.clearInterval(timer);
  }, [load]);
  return { chat, setChat, problem, reload: load };
}

/** The Chief's last words, for its row in the chat list. */
export function chiefPreview(chat: Chat | null, tx: (text: string) => string = (text) => text): string {
  if (!chat) return tx("Looks after all your teams");
  if (chat.busy) return tx("Thinking…");
  const last = [...chat.messages].reverse().find((m) => m.role === "chief");
  return last ? tx(last.content).replace(/[*_#`>]/g, "").replace(/\s+/g, " ").trim() : tx("Looks after all your teams");
}

/** The Chief at the top of the chat list, above the search: its face in a tile, centred. */
/** The text cut at a word, with an ellipsis, when it's longer than `max`. */
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max).replace(/\s+\S*$/, "")}…` : text);

export function ChiefTile({ selected, onOpen }: { selected: boolean; onOpen: () => void }) {
  const { chat } = useChief();
  const t = useT();
  const tText = useTText();
  const name = tText(chat?.name || "Chief");
  const now = chat?.doing ?? (chat?.busy ? "thinking" : "");
  // One line: what it's doing right now, else that it's the one conversation that's always there.
  const line =
    now === "needs_you"
      ? t("Waiting for your OK")
      : now === "browsing"
        ? t("Looking it up on the web")
        : now
          ? t("Working on it")
          : t("Your ongoing conversation");
  return (
    <div className="shrink-0 px-2 pb-2">
      <button
        type="button"
        onClick={onOpen}
        aria-current={selected || undefined}
        // Its name and the start of its last message: a screen reader reads a line, not the whole reply.
        aria-label={`${name}: ${clip(chiefPreview(chat, tText), 90)}`}
        title={clip(chiefPreview(chat, tText), 200)}
        className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left outline-none transition focus-visible:ring-2 focus-visible:ring-primary ${
          selected ? "border-line bg-surface shadow-[0_1px_3px_rgba(14,27,44,0.08)]" : "border-transparent hover:border-line hover:bg-surface"
        }`}
      >
        <ChiefAvatar size={38} busy={chat?.busy} doing={chat?.doing} crown={false} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-semibold text-ink">{name}</span>
          <span className={`block truncate text-[12px] ${now === "needs_you" ? "text-amber-700" : "text-muted-foreground"}`}>{line}</span>
        </span>
      </button>
    </div>
  );
}

const GO: Record<string, string> = {
  create_project: "Make it",
  rename_project: "Rename",
  remove_project: "Remove",
  add_team: "Open and add",
  tell_lead: "Send",
  switch_account: "Move",
};

/**
 * The owner's chat with the Chief: questions about Stackee, what's waiting across projects, and the
 * projects themselves. Its actions come as cards that do nothing until the owner presses them.
 */
const PHONE = "(max-width: 639px)";

/** Files on the Chief's box: the kinds its Read tool opens (as in the team chat). */
const ATTACH_ACCEPT = "image/png,image/jpeg,image/webp,image/gif,.pdf,.txt,.md,.csv,.xlsx,.xls,.json,.log,.docx,.pptx";
const MAX_FILES = 10;
/** What a message with files and no words says (the files show instead). */
const FILES_ONLY = "Please look at the attached files.";
type PendingFile = {
  key: string;
  name: string;
  preview: string | null;
  state: "uploading" | "ready" | "failed";
  file?: ChatFile;
  error?: string;
};
const onPhone = (change: () => void) => {
  const query = window.matchMedia(PHONE);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
};

export default function ChiefChat({
  onBack,
  onDetails,
  detailsOpen = false,
}: {
  onBack?: () => void;
  /** Shows or hides the Chief's details (its name, instructions, skills, memory, history). */
  onDetails?: () => void;
  detailsOpen?: boolean;
}) {
  const phone = useSyncExternalStore(onPhone, () => window.matchMedia(PHONE).matches, () => false);
  const { chat, setChat, problem, reload } = useChief();
  const t = useT();
  const tText = useTText();
  const chiefName = tText(chat?.name || "Chief");
  const [text, setText] = useState("");
  useEffect(() => {
    const draft = sessionStorage.getItem(CHIEF_DRAFT);
    if (!draft) return;
    sessionStorage.removeItem(CHIEF_DRAFT);
    setText(draft);
  }, []);
  const [sending, setSending] = useState(false);
  const [stopping, setStopping] = useState(false);
  // Right after sending, Send turns into Stop under the same finger: a second click then would end the
  // answer it just started, so Stop waits 2 seconds before it takes a click.
  const [justSent, setJustSent] = useState(false);
  useEffect(() => {
    if (!justSent) return;
    const timer = window.setTimeout(() => setJustSent(false), 2000);
    return () => window.clearTimeout(timer);
  }, [justSent]);
  const [error, setError] = useState<string | null>(null);
  // Files for the next message: uploaded as soon as they're picked, pasted or dropped, sent with it.
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const ready = pending.filter((p) => p.state === "ready" && p.file).map((p) => p.file as ChatFile);
  const uploading = pending.some((p) => p.state === "uploading");
  useEffect(() => {
    const open = () => fileInput.current?.click();
    window.addEventListener(ATTACH_EVENT, open);
    return () => window.removeEventListener(ATTACH_EVENT, open);
  }, []);
  function attach(list: File[]) {
    for (const file of list.slice(0, Math.max(0, MAX_FILES - pending.length))) {
      const key = `${Date.now()}-${Math.random()}`;
      const preview = file.type.startsWith("image/") ? URL.createObjectURL(file) : null;
      setPending((p) => [...p, { key, name: file.name || "screenshot.png", preview, state: "uploading" }]);
      api
        .uploadChiefFile(file)
        .then((saved) => setPending((p) => p.map((x) => (x.key === key ? { ...x, state: "ready", file: saved } : x))))
        .catch((e: Error) => setPending((p) => p.map((x) => (x.key === key ? { ...x, state: "failed", error: e.message } : x))));
    }
  }
  function unattach(key: string) {
    setPending((p) => {
      const gone = p.find((x) => x.key === key);
      if (gone?.preview) URL.revokeObjectURL(gone.preview);
      return p.filter((x) => x.key !== key);
    });
  }
  const feed = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const router = useRouter();
  // Its replies come in one at a time: typing dots first, then each pops up (components/chat/reveal).
  const { visible, typing, fresh } = useReveal(
    (chat?.messages ?? []).filter((m) => m.role !== "bot"),
    (m) => ({ id: String(m.id), at: sentAt(m.created_at), mine: m.role === "user", length: m.content.length, parts: m.cards.length > 0 }),
  );
  const count = visible.length;

  useLayoutEffect(() => {
    feed.current?.scrollTo({ top: feed.current.scrollHeight });
  }, [count, chat?.busy, typing]);

  // Cards that load after the messages (the website under a lead's answer, pictures) grow the chat: while the
  // owner is at the bottom, it stays at the bottom. Once they scroll up to read, it leaves them there.
  useEffect(() => {
    const box = feed.current;
    const body = box?.firstElementChild;
    if (!box || !body) return;
    // Only the owner scrolling up lets go: growth itself never moves scrollTop up.
    let pinned = true;
    let top = box.scrollTop;
    const onScroll = () => {
      if (box.scrollHeight - box.scrollTop - box.clientHeight < 80) pinned = true;
      else if (box.scrollTop < top - 2) pinned = false;
      top = box.scrollTop;
    };
    let last = body.getBoundingClientRect().height;
    const grew = new ResizeObserver(() => {
      const height = body.getBoundingClientRect().height;
      if (pinned && height > last) box.scrollTo({ top: box.scrollHeight });
      last = height;
    });
    box.addEventListener("scroll", onScroll, { passive: true });
    grew.observe(body);
    return () => {
      box.removeEventListener("scroll", onScroll);
      grew.disconnect();
    };
  }, []);

  // Like the team chat's box: one line in a pill, taller (the buttons drop below) once the words wrap.
  const [tall, setTall] = useState(false);
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, composerMax())}px`;
    // Once it's tall it stays tall until the box is cleared: the buttons dropping below makes the words fit
    // on one line again, which would flip it back (and forth), leaving the words squeezed beside the buttons.
    setTall((was) => (was ? text.length > 0 : text.includes("\n") || el.scrollHeight > 46));
  }, [text]);
  const dictation = useDictation((spoken) => setText((t) => (t.trim() ? `${t.replace(/\s+$/, "")} ${spoken}` : spoken)));

  const send = async (words: string) => {
    const body = words.trim() || (ready.length ? FILES_ONLY : "");
    if (!body || sending || uploading) return;
    setSending(true);
    setError(null);
    try {
      setChat(await api.tellChief(body, ready.map((f) => f.file)));
      setJustSent(true);
      setText("");
      pending.forEach((p) => p.preview && URL.revokeObjectURL(p.preview));
      setPending([]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't send it");
    } finally {
      setSending(false);
    }
  };

  // A hands-free call: what the owner says goes to the Chief, and its new replies are read out.
  const call = useCall({
    who: "the Chief",
    send: async (words) => {
      try {
        setChat(await api.tellChief(words));
        return true;
      } catch {
        return false;
      }
    },
  });
  const spoken = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!call.active) {
      spoken.current = null;
      return;
    }
    // What was in the chat when the call began isn't read out; each reply shown after it is, once.
    if (!spoken.current) {
      spoken.current = new Set(visible.map((m) => String(m.id)));
      return;
    }
    for (const m of visible) {
      if (spoken.current.has(String(m.id))) continue;
      spoken.current.add(String(m.id));
      if (m.role === "chief" && m.content.trim()) call.reply(tText(m.content));
    }
  }, [call, visible, tText]);

  const press = async (m: ChiefMessage, index: number, go: boolean, choice?: "designed" | "ready" | "now" | "send", edits?: EmailEdits) => {
    setError(null);
    try {
      // A bot that hasn't run on its own yet gets its workspace first (its settings live in this browser).
      const asked = m.cards[index];
      const opens = go && (asked?.type === "ask_bot" || (asked?.type === "automation" && asked.bot !== "new" && !asked.project));
      const home = opens && asked && "bot" in asked ? (await openSolo(asked.bot, loadLibrary())).project_id : undefined;
      const next = await api.chiefCard(m.id, index, go, choice, home, edits);
      setChat((c) => (c ? { ...c, messages: c.messages.map((x) => (x.id === next.id ? next : x)) } : c));
      const card = next.cards[index];
      // A handover goes on in the new project: its screen puts the designed team together and gives the
      // lead the brief (pending), or the lead already has it (sent) and the owner follows it there.
      if (go && card?.type === "handover" && card.status === "done" && card.project) {
        window.dispatchEvent(new Event(CHATS_EVENT));
        router.push(card.handover === "pending" ? `/${card.project}?handover=${m.id}.${index}` : `/${card.project}`);
        return;
      }
      // Adding a team happens on the project's own screen, where its team map is.
      if (go && card?.type === "add_team" && card.status === "done" && card.project && card.team)
        router.push(`/${card.project}?addTeam=${encodeURIComponent(card.team)}`);
      window.dispatchEvent(new Event(CHATS_EVENT)); // the chat list shows a new, renamed or removed project
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work");
      reload();
    }
  };

  // What waits on the owner right now (null until known): the cards fold what doesn't any more.
  const [stillWaiting, setStillWaiting] = useState<Set<string> | null>(null);
  const hasBrief = Boolean(chat?.messages.some((m) => m.cards.some((c) => c.type === "brief")));
  useEffect(() => {
    if (!hasBrief) return;
    let stop = false;
    const load = () =>
      api
        .stillWaiting()
        .then((r) => !stop && setStillWaiting(new Set(r.ids)))
        .catch(() => undefined);
    load();
    const timer = window.setInterval(() => document.visibilityState === "visible" && load(), 5000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [hasBrief]);
  // Projects whose team card shows their questions and reviews to answer: "Needs you now" leaves those out.
  const [covering, setCovering] = useState<Record<string, string>>({});
  const onAsks = useRef(new Map<string, (shows: boolean) => void>());
  const asksFor = (key: string, project: string) => {
    let f = onAsks.current.get(key);
    if (!f) {
      f = (shows: boolean) =>
        setCovering((prev) => ((prev[key] ?? "") === (shows ? project : "") ? prev : { ...prev, [key]: shows ? project : "" }));
      onAsks.current.set(key, f);
    }
    return f;
  };
  const covered = new Set(Object.values(covering).filter(Boolean));
  // Each thing waiting shows once: in the newest card that has it.
  const newestWith = new Map<string, number>();
  for (const m of chat?.messages ?? [])
    for (const c of m.cards) if (c.type === "brief" && c.mode !== "checkin") for (const x of c.items) newestWith.set(x.id, m.id);

  // The newest card following each team: only it shows what that team needs from the owner (over the box).
  const needsAt = new Map<string, string>();
  for (const m of chat?.messages ?? [])
    m.cards.forEach((c, i) => {
      if ((c.type === "tell_lead" || c.type === "handover") && c.status === "done" && c.thread && c.project)
        needsAt.set(c.project, `${m.id}:${i}`);
    });
  const latest = chat?.messages[chat.messages.length - 1];
  // An update whose cards have nothing left to show (everything in it is answered or shown elsewhere) is left
  // out, so no empty turn with only the Chief's face stays in the chat.
  const shown = foldWork(visible.filter((m) => m.content.trim() || !m.cards.length || m.cards.some((c) =>
    c.type !== "brief" || briefShows(c, { waiting: stillWaiting, covered, mine: (id) => newestWith.get(id) === m.id }))));
  // The newest lead answer of each project shows the website itself under it; older answers would only repeat it.
  const siteAt = new Map<string, number>();
  for (const m of chat?.messages ?? [])
    for (const c of m.cards) if (c.type === "team_update" && c.items.some((x) => x.kind === "answer")) siteAt.set(c.project, m.id);
  return (
    <section className="relative flex min-h-0 flex-1 flex-col" aria-label={t("Chat with the Chief")}>
      {/* No bar: the Chief alone, floating in the middle over the messages (they fade out under it). Its face
          shows what it's doing (searching, thinking, waiting for you); a tap opens its details. */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex h-16 items-center justify-center px-3">
        {onBack && (
          <span className="pointer-events-auto absolute left-3">
            <MenuButton onClick={onBack} />
          </span>
        )}
        <button
          type="button"
          onClick={onDetails}
          disabled={!onDetails}
          aria-expanded={onDetails ? detailsOpen : undefined}
          aria-label={chiefName}
          title={onDetails ? `${chiefName} · ${detailsOpen ? t("Hide details") : t("Show details")}` : chiefName}
          className="pointer-events-auto grid size-12 place-items-center rounded-full bg-surface shadow-[0_2px_10px_rgba(14,27,44,0.10),0_0_0_1px_rgba(14,27,44,0.05)] transition enabled:hover:scale-105 enabled:active:scale-95"
        >
          <ChiefAvatar size={40} busy={chat?.busy} doing={chat?.doing} crown={false} />
        </button>
      </header>

      <div
        ref={feed}
        className="min-h-0 flex-1 overflow-y-auto px-4 pb-5 pt-[72px] [mask-image:linear-gradient(to_bottom,transparent_0,transparent_28px,#000_84px)]"
        aria-live="polite"
      >
        <div className="mx-auto max-w-[820px] space-y-1">
          {!chat && !problem && (
            <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
              <CircleNotch size={14} className="animate-spin" /> {t("Opening the Chief…")}
            </p>
          )}
          {problem && !chat && <p className="text-[12.5px] text-danger">{tText(problem)}</p>}
          {/* As in a messaging app: messages in a row from one side group together (one avatar, at the
              group's foot), and a time sits between messages far apart. */}
          {chat &&
            shown.map((m, n, list) => {
              const at = sentAt(m.created_at);
              const prev = list[n - 1];
              const next = list[n + 1];
              const gap = !prev || at - sentAt(prev.created_at) > GROUP_GAP;
              const first = gap || prev.role !== m.role;
              const last = !next || next.role !== m.role || sentAt(next.created_at) - at > GROUP_GAP;
              const time = clock(at);
              return (
                <div key={m.id} className={first ? "pt-3" : ""}>
                  {gap && <p className="pb-3 pt-1 text-center text-[11px] font-medium text-faint">{chatTime(at)}</p>}
                  {m.role === "user" ? (
              <div className={`flex flex-col items-end gap-1.5 ${popClass(fresh(m), true)}`}>
                <MessageFiles files={m.files ?? []} urlOf={api.chiefFileUrl} />
                {!(m.files?.length && m.content === FILES_ONLY) && (
                  <p
                    title={time}
                    className={`${MINE} ${first ? "" : "rounded-tr-[6px]"} ${chat.queued?.includes(m.id) ? "opacity-60" : ""}`}
                  >
                    {tText(m.content)}
                  </p>
                )}
                {chat.queued?.includes(m.id) && (
                  <span className="inline-flex items-center gap-1 text-[10.5px] text-faint">
                    <Clock size={11} />
                    {t("Queued: answered after the current reply")}
                  </span>
                )}
                {m.via === "telegram" && <span className="text-[10.5px] text-faint">{t("From Telegram")}</span>}
              </div>
            ) : (
              <ChiefReply fresh={fresh(m)}>
                <span className="w-7 shrink-0">{last && <ChiefAvatar size={28} />}</span>
                <div className="min-w-0 max-w-[min(680px,calc(100%-2.25rem))] flex-1">
                  {m.content.trim() && (
                    <div
                      title={time}
                      className={`chief-words chat-words ${THEIRS} bg-surface-2 text-ink ${
                        first ? "" : "rounded-tl-[6px]"
                      }`}
                    >
                      <ReactMarkdown remarkPlugins={[remarkGfm]} components={CHIEF_MARKDOWN}>{tText(m.content)}</ReactMarkdown>
                    </div>
                  )}
                  {m.cards.length > 0 && (
                    <ChiefParts fresh={fresh(m)} beat={m.content.trim() ? 1 : 0}>
                      {m.cards.map((card, i) =>
                        card.type === "options" ? (
                          m.id === latest?.id && !chat.busy ? (
                            <div key={i} className="flex flex-wrap gap-1.5">
                              {card.items.map((o) => (
                                <button
                                  key={o}
                                  type="button"
                                  disabled={sending}
                                  onClick={() => send(o)}
                                  className="h-8 rounded-full border border-line bg-surface px-3 text-[12px] font-medium text-ink transition hover:bg-surface-2 disabled:opacity-60"
                                >
                                  {tText(o)}
                                </button>
                              ))}
                            </div>
                          ) : null
                        ) : card.type === "page" ? (
                          <PageShot
                            key={i}
                            src={api.botBrowserShotUrl("chief", "chief", card.shot)}
                            frameSrc={(n) => api.botBrowserShotUrl("chief", "chief", `${card.shot}-${n}`)}
                            url={card.url}
                            title={card.title}
                            steps={card.steps}
                            frames={card.frames}
                            name={chiefName}
                          />
                        ) : card.type === "handover" ? (
                          <Fragment key={i}>
                            <HandoverCard card={card} onPress={(go, choice) => press(m, i, go, choice)} />
                            {card.status === "done" && card.thread && card.project && (
                              <LeadWorkCard
                                messageId={m.id}
                                index={i}
                                project={card.project}
                                projectName={card.project_name ?? card.name}
                                message={card.brief}
                                chiefName={chiefName}
                                chiefFace={(size) => <ChiefAvatar size={size} />}
                                onAsks={asksFor(`${m.id}:${i}`, card.project)}
                                showsNeeds={needsAt.get(card.project) === `${m.id}:${i}`}
                              />
                            )}
                          </Fragment>
                        ) : isTalk(card) ? (
                          <AskBotCard key={i} card={card} chiefName={chiefName} onPress={(go) => press(m, i, go)} />
                        ) : card.type === "automation" ? (
                          <AutomationCard key={i} card={card} onPress={(go, now) => press(m, i, go, now ? "now" : undefined)} />
                        ) : card.type === "email" ? (
                          <EmailCard
                            key={i}
                            card={card}
                            onPress={(go, edits, send) => press(m, i, go, send ? "send" : undefined, edits)}
                            onEdit={(edits) => api.keepEmailEdits(m.id, i, edits).catch(() => undefined)}
                          />
                        ) : card.type === "brief" ? (
                          <BriefCard
                            key={i}
                            card={card}
                            view={{ waiting: stillWaiting, covered, mine: (id) => newestWith.get(id) === m.id }}
                          />
                        ) : card.type === "team_update" ? (
                          <TeamUpdateCard key={i} card={card} site={siteAt.get(card.project) === m.id} />
                        ) : card.type === "result" ? (
                          <ResultCard key={i} card={card} />
                        ) : card.type === "connect_chrome" ? (
                          <ConnectChromeCard key={i} card={card} onRetry={() => send(card.ask)}
                            retried={list.slice(n + 1).some((x) => x.role === "user" && x.content.trim() === card.ask.trim())}
                            stale={list.slice(n + 1).some((x) => x.role === "user")}
                          />
                        ) : card.type === "tell_lead" && card.status === "done" && card.thread && card.project ? (
                          <LeadWorkCard
                            key={i}
                            messageId={m.id}
                            index={i}
                            project={card.project}
                            projectName={card.project_name ?? ""}
                            message={card.message ?? ""}
                            chiefName={chiefName}
                            chiefFace={(size) => <ChiefAvatar size={size} />}
                            onAsks={asksFor(`${m.id}:${i}`, card.project)}
                            showsNeeds={needsAt.get(card.project) === `${m.id}:${i}`}
                          />
                        ) : card.type === "bot_reply" ? null : (
                          <ActionCard key={i} card={card} passed={list.slice(n + 1).some((x) => x.role === "user")} onPress={(go) => press(m, i, go)} />
                        ),
                      )}
                    </ChiefParts>
                  )}
                </div>
              </ChiefReply>
            )}
                </div>
              );
            })}
          {chat && (chat.busy || typing) && (
            <div className="pt-3">
              {/* Typing, as in a messaging app: while it thinks, and before each reply still in line. */}
              <TypingBubble avatar={<ChiefAvatar size={28} busy />} label={
                  chat.busy
                    ? chat.queued?.length
                      ? t("The Chief is thinking · {n} more queued", { n: chat.queued.length })
                      : t("The Chief is thinking")
                    : t("The Chief is typing")
                } />
              {/* Its own browser, live, while it uses it (shows only once it's open). */}
              {chat.busy && (
                <div className="max-w-[560px] pl-9">
                  <BrowserPeek projectId="chief" botKey="chief" name={chiefName} fresh compact />
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* The composer, as in the team chat and every bot's chat. */}
      <div className="relative shrink-0 bg-canvas px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-1 lg:px-6 lg:pb-4">
        <div aria-hidden className="pointer-events-none absolute inset-x-0 -top-8 h-8 bg-gradient-to-t from-canvas to-transparent" />
        <div className="mx-auto max-w-[820px]">
          {error && <p className="mb-1.5 px-4 text-[12px] text-danger">{tText(error)}</p>}
          <CallBar call={call} who="The Chief" />
          {/* What each team needs from the owner now (LeadWorkCard puts it here): always in sight, answered in
              the box below. */}
          <div id={NEEDS_SLOT} className="mb-2 max-h-[40vh] space-y-2 overflow-y-auto overscroll-contain empty:hidden" />
          {/* A Server bot waiting to run a command on the owner's server: answered right here. */}
          <div className="mb-2 empty:hidden">
            <ServerAsks />
          </div>
          {/* Messages a bot wants to send: nothing goes out before the owner's OK. */}
          <div className="mb-2 empty:hidden">
            <SendAsks />
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send(text);
            }}
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes("Files")) return;
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              if (!e.dataTransfer.files.length) return;
              e.preventDefault();
              setDragging(false);
              attach(Array.from(e.dataTransfer.files));
            }}
            className={`relative border border-line bg-surface p-1.5 shadow-[0_10px_30px_-14px_rgba(15,23,42,0.28)] transition-[border-radius,border-color] duration-200 focus-within:border-line-strong ${
              tall || pending.length ? "rounded-[24px]" : "rounded-[28px]"
            }`}
          >
            {dragging && (
              <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center rounded-[inherit] bg-accent/80 text-sm font-medium text-accent-foreground">
                {t("Drop files to attach them")}
              </div>
            )}
            {pending.length > 0 && (
              <ul className="flex flex-wrap gap-2 px-1.5 pb-1 pt-1" aria-label={t("Attached files")}>
                {pending.map((p) => (
                  <li
                    key={p.key}
                    title={p.error ?? p.name}
                    className={`relative flex h-14 max-w-[220px] items-center gap-2 overflow-hidden rounded-xl border pr-7 text-xs ${
                      p.state === "failed" ? "border-danger/40 bg-danger-soft text-danger" : "border-line bg-surface-2"
                    }`}
                  >
                    {p.preview ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.preview} alt="" className="h-full w-14 shrink-0 object-cover" />
                    ) : (
                      <span className="grid h-full w-11 shrink-0 place-items-center bg-surface text-muted-foreground">
                        <FileText size={20} />
                      </span>
                    )}
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-ink">{p.name}</span>
                      <span className="block truncate text-faint">
                        {p.state === "uploading" ? t("Adding...") : p.state === "failed" ? tText(p.error ?? "") : t("Ready")}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => unattach(p.key)}
                      aria-label={t("Remove {name}", { name: p.name })}
                      className="absolute right-1 top-1 grid size-5 place-items-center rounded-full text-muted-foreground transition hover:bg-surface hover:text-ink"
                    >
                      <X size={11} weight="bold" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div
              className={`grid items-end gap-x-1 ${
                tall
                  ? "grid-cols-[auto_1fr_auto_auto_auto] [grid-template-areas:'text_text_text_text_text'_'attach_gap_model_mic_send']"
                  : "grid-cols-[auto_1fr_auto_auto_auto] [grid-template-areas:'attach_text_model_mic_send']"
              }`}
            >
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                disabled={pending.length >= MAX_FILES}
                aria-label={t("Attach files")}
                title={t("Attach a photo, screenshot, PDF, spreadsheet, Word, PowerPoint or text file (you can also paste or drop them here)")}
                className="grid size-10 place-items-center rounded-full text-muted-foreground transition [grid-area:attach] hover:bg-surface-2 hover:text-ink disabled:opacity-40"
              >
                <Paperclip size={19} />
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
              <textarea
                ref={input}
                value={text}
                rows={1}
                onChange={(e) => setText(e.target.value)}
                onPaste={(e) => {
                  const pasted = Array.from(e.clipboardData.files);
                  if (!pasted.length) return;
                  e.preventDefault();
                  attach(pasted);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    send(text);
                  }
                }}
                // A phone gets the short hint: the long one wraps and is cut in a one-line box.
                placeholder={phone ? t("Ask the Chief") : t("Ask the Chief, or tell it what to set up")}
                aria-label={t("Your message to the Chief")}
                className={`block min-h-10 w-full resize-none overflow-y-auto bg-transparent py-2 text-[13px] leading-6 text-ink outline-none [grid-area:text] placeholder:text-faint ${
                  tall ? "px-2.5 pb-1" : "pl-1 pr-2"
                }`}
              />
              <ChiefModelPicker compact={phone} />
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
              {chat?.busy && !text.trim() && !pending.length && !sending ? (
                // While it answers: Stop ends that answer (and its browser steps). Typing turns it back to Send,
                // for a message it answers right after.
                <button
                  type="button"
                  disabled={stopping}
                  onClick={async () => {
                    if (justSent) return;
                    setStopping(true);
                    try {
                      await api.stopChief();
                      await reload();
                    } finally {
                      setStopping(false);
                    }
                  }}
                  aria-label={t("Stop the Chief")}
                  title={t("Stop this answer")}
                  className="grid size-10 place-items-center rounded-full bg-ink text-white transition [grid-area:send] hover:bg-ink/85 active:scale-95 disabled:opacity-60"
                >
                  {stopping ? <CircleNotch size={16} className="animate-spin" /> : <Stop size={15} weight="fill" />}
                </button>
              ) : call.supported && !call.active && !text.trim() && !pending.length && !sending ? (
                <button
                  type="button"
                  onClick={call.start}
                  aria-label={t("Start a call with the Chief")}
                  title={t("Talk with the Chief hands-free")}
                  className="grid size-10 place-items-center rounded-full bg-ink text-white transition [grid-area:send] hover:bg-ink/85 active:scale-95"
                >
                  <Phone size={18} weight="fill" />
                </button>
              ) : (
                <button
                  disabled={(!text.trim() && !ready.length) || sending || uploading}
                  aria-label={t("Send message")}
                  className="grid size-10 place-items-center rounded-full bg-ink text-white transition [grid-area:send] hover:bg-ink/85 active:scale-95 disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-faint"
                >
                  {sending ? <CircleNotch size={16} className="animate-spin" /> : <ArrowUp size={17} weight="bold" />}
                </button>
              )}
            </div>
          </form>
        </div>
      </div>
    </section>
  );
}

/** One of the Chief's replies: pops up when it just came in. */
/** Only bots' finished tasks: no words, nothing for the owner to answer or open. */
function workOnly(m: ChiefMessage): boolean {
  return (
    m.role !== "user" &&
    !m.content.trim() &&
    m.cards.length > 0 &&
    m.cards.every((c) => c.type === "team_update" && c.items.every((x) => x.kind === "done"))
  );
}

/**
 * Updates that only say a bot finished a task, one after another, fold into one message (one small line per
 * project, as an app's background tasks do) instead of a card each down the chat. It sits where the newest
 * one came in; anything the owner says, or an update that needs them, ends the run.
 */
function foldWork(messages: ChiefMessage[]): ChiefMessage[] {
  const out: ChiefMessage[] = [];
  for (const m of messages) {
    const prev = out[out.length - 1];
    if (!prev || !workOnly(prev) || !workOnly(m)) {
      out.push(m);
      continue;
    }
    const cards = prev.cards.map((c) => ({ ...c })) as Extract<ChiefCard, { type: "team_update" }>[];
    for (const c of m.cards as Extract<ChiefCard, { type: "team_update" }>[]) {
      const same = cards.find((x) => x.project === c.project);
      if (same) same.items = [...same.items, ...c.items];
      else cards.push(c);
    }
    out[out.length - 1] = { ...m, cards };
  }
  return out;
}

function ChiefReply({ fresh, children }: { fresh: boolean; children: React.ReactNode }) {
  return <div className={`flex items-end gap-2 ${popClass(fresh)}`}>{children}</div>;
}

/** The cards sent with a reply: a beat after its words. */
function ChiefParts({ fresh, beat, children }: { fresh: boolean; beat: number; children: React.ReactNode }) {
  const style = useBeat(fresh)(beat);
  return (
    <div className="mt-1.5 flex flex-col gap-2" style={style}>
      {children}
    </div>
  );
}

/**
 * The Chief's handover: the brief it gathered, and the two teams that could take it (the one it designed,
 * and the ready-made one that fits best). The owner picks one; the button makes the project and gives its
 * lead the brief.
 */
function HandoverCard({
  card,
  onPress,
}: {
  card: Handover;
  onPress: (go: boolean, choice: "designed" | "ready") => Promise<void>;
}) {
  const t = useT();
  const tText = useTText();
  const [choice, setChoice] = useState<"designed" | "ready">(card.choice);
  const [busy, setBusy] = useState<"go" | "no" | null>(null);
  const [whole, setWhole] = useState(false);
  const waiting = card.status === "waiting";
  const press = async (go: boolean) => {
    setBusy(go ? "go" : "no");
    await onPress(go, choice);
    setBusy(null);
  };
  const options: { key: "designed" | "ready"; title: string; sub: string }[] = [];
  if (card.bots.length)
    options.push({
      key: "designed",
      title: t("The team I designed"),
      sub: card.bots.length === 1 ? t("1 bot picked for this team") : t("{n} bots picked for this team", { n: card.bots.length }),
    });
  if (card.team && card.team_name)
    options.push({ key: "ready", title: card.team_name, sub: t("A ready-made Stackee team") });
  // Once pressed, only the team that took it.
  const shown = waiting ? options : options.filter((o) => o.key === (card.choice ?? choice));
  const long = card.brief.split("\n").length > 6 || card.brief.length > 420;

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_14px_34px_-26px_rgba(14,27,44,0.55)]">
      <div className="flex items-center gap-3 px-4 pb-3 pt-3.5">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#fff1eb] text-[#e4572e]">
          <Handshake size={19} weight="duotone" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[11.5px] font-medium text-muted-foreground">{waiting ? t("Ready to hand over") : t("Handed over")}</p>
          <p className="truncate text-[14px] font-semibold leading-tight text-ink">{card.project_name || card.name}</p>
        </div>
      </div>

      <div className="border-t border-line px-4 py-3">
        <p className="text-[11.5px] font-medium text-muted-foreground">{t("What the team will make")}</p>
        <div
          className={`chief-words relative mt-1 text-[12.5px] leading-relaxed text-ink [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p+p]:mt-1.5 [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:pl-5 ${
            long && !whole ? "max-h-[132px] overflow-hidden" : ""
          }`}
        >
          <ReactMarkdown>{card.brief}</ReactMarkdown>
          {long && !whole && <div aria-hidden className="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-surface to-transparent" />}
        </div>
        {long && (
          <button
            type="button"
            onClick={() => setWhole((v) => !v)}
            aria-expanded={whole}
            className="mt-1 inline-flex items-center gap-1 text-[12px] font-medium text-muted-foreground hover:text-ink"
          >
            {whole ? t("Show less") : t("Show all")}
            <CaretDown size={11} weight="bold" className={`transition-transform ${whole ? "rotate-180" : ""}`} />
          </button>
        )}
      </div>

      <div className="border-t border-line px-4 py-3">
        <p className="text-[11.5px] font-medium text-muted-foreground">{waiting ? t("Who takes it") : t("Taken by")}</p>
        <div role={waiting ? "radiogroup" : undefined} aria-label={t("Who takes it")} className="mt-2 flex flex-col gap-2">
          {shown.map((o) => {
            const on = waiting ? choice === o.key : true;
            return (
              <div
                key={o.key}
                role={waiting ? "radio" : undefined}
                aria-checked={waiting ? on : undefined}
                tabIndex={waiting ? 0 : undefined}
                onClick={() => waiting && setChoice(o.key)}
                onKeyDown={(e) => {
                  if (waiting && (e.key === " " || e.key === "Enter")) {
                    e.preventDefault();
                    setChoice(o.key);
                  }
                }}
                className={`rounded-xl border px-3 py-2.5 outline-none transition ${
                  !waiting
                    ? "border-line"
                    : `cursor-pointer focus-visible:ring-2 focus-visible:ring-primary ${
                        on ? "border-ink/70 shadow-[0_0_0_1px_rgba(15,23,42,0.7)]" : "border-line hover:border-line-strong hover:bg-surface-2/60"
                      }`
                }`}
              >
                <div className="flex items-center gap-2.5">
                  {waiting && (
                    <span
                      aria-hidden
                      className={`grid size-4 shrink-0 place-items-center rounded-full border transition ${on ? "border-ink bg-ink" : "border-line-strong bg-surface"}`}
                    >
                      {on && <span className="size-1.5 rounded-full bg-white" />}
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-semibold leading-tight text-ink">{o.title}</span>
                    <span className="block text-[11.5px] text-muted-foreground">{o.sub}</span>
                  </span>
                </div>
                {o.key === "designed" ? (
                  <ul className={`mt-2.5 flex flex-col gap-2 ${waiting ? "pl-[26px]" : ""}`}>
                    {card.bots.map((b, n) => (
                      <li key={`${b.id}-${b.name}`} className="flex items-center gap-2.5">
                        <span className="shrink-0">
                          <OrbFace color={b.color || AGENT_COLORS[n % AGENT_COLORS.length]} character={b.character || undefined} state="idle" size={28} />
                        </span>
                        <span className="min-w-0 flex-1 text-[12.5px] leading-snug">
                          <span className="font-semibold text-ink">{b.name}</span>
                          {b.new && (
                            <span className="ml-1.5 rounded-full bg-surface-2 px-1.5 py-px align-[1px] text-[10.5px] font-medium text-muted-foreground">
                              {t("new")}
                            </span>
                          )}
                          <span className="block truncate text-muted-foreground" title={b.job}>
                            {b.job}
                          </span>
                          {b.after && b.after.length > 0 && (
                            <span className="block truncate text-[11px] text-faint">{t("After {names}", { names: b.after.join(", ") })}</span>
                          )}
                          {/* Skills it found on the web: the owner reads each before saying yes. */}
                          <FoundSkills skills={b.skills} problems={b.skill_problems} />
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  card.team_bots?.length ? (
                    <p className={`mt-2 text-[12px] leading-relaxed text-muted-foreground ${waiting ? "pl-[26px]" : ""}`}>
                      {card.team_bots.join(" · ")}
                    </p>
                  ) : null
                )}
              </div>
            );
          })}
        </div>
        {card.auto && (
          <p className="mt-2.5 text-[12px] leading-relaxed text-muted-foreground">
            {t("You left the decisions to the lead: it approves each step itself, and still asks you before installs, deleting, database changes, new services or keys.")}
          </p>
        )}
      </div>

      <div className="border-t border-line bg-surface-2/40 px-4 py-3">
        {waiting && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => press(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-ink px-3.5 text-[12.5px] font-semibold text-white transition hover:bg-ink/85 active:scale-[0.97] disabled:opacity-60"
            >
              {busy === "go" ? <CircleNotch size={14} className="animate-spin" /> : <Handshake size={15} weight="bold" />}
              {choice === "ready" && card.team_name ? t("Hand over to {team}", { team: card.team_name }) : t("Hand over to this team")}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => press(false)}
              className="inline-flex h-9 items-center rounded-lg border border-line bg-surface px-3 text-[12.5px] font-medium text-ink transition hover:bg-surface-2 disabled:opacity-60"
            >
              {t("Not now")}
            </button>
            <span className="text-[11.5px] text-muted-foreground">{t("Makes the team and gives its lead this brief.")}</span>
          </div>
        )}
        {card.status === "done" && (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink">
            <span className="inline-flex items-center gap-1.5">
              {card.handover === "stuck" ? (
                <WarningCircle size={15} weight="fill" className="shrink-0 text-[#b45309]" />
              ) : (
                <CheckCircle size={15} weight="fill" className="shrink-0 text-[#16714a]" />
              )}
              {tText(card.result ?? "Handed over.")}
            </span>
            {card.project && (
              <Link
                href={`/${card.project}`}
                className="font-medium underline underline-offset-2 hover:no-underline"
              >
                {t("Open it")}
              </Link>
            )}
          </p>
        )}
        {card.status === "failed" && (
          <p className="flex items-start gap-1.5 text-[12px] text-danger">
            <WarningCircle size={15} weight="fill" className="mt-px shrink-0" /> {tText(card.result ?? "That didn't work.")}
          </p>
        )}
        {card.status === "dismissed" && <p className="text-[11.5px] text-faint">{t("Set aside.")}</p>}
      </div>
    </div>
  );
}

type ActionKind = Exclude<ChiefCard, { type: "options" } | { type: "page" } | Handover | AskBot | { type: "automation" } | { type: "email" } | { type: "bot_reply" } | { type: "brief" } | { type: "team_update" } | { type: "result" } | { type: "connect_chrome" }>;

/** Each action's icon and short title, for the card's header (older cards without their facts keep the long label). */
const ACTION_HEAD: Record<ActionKind["type"], { icon: typeof Trash; title: string }> = {
  create_project: { icon: FolderPlus, title: "Make a team" },
  rename_project: { icon: PencilSimple, title: "Rename a team" },
  remove_project: { icon: Trash, title: "Remove a team" },
  add_team: { icon: UsersThree, title: "Add a ready-made team" },
  tell_lead: { icon: PaperPlaneTilt, title: "Send to the lead" },
  switch_account: { icon: ArrowsLeftRight, title: "Move to another account" },
  open_project: { icon: ArrowSquareOut, title: "Open a team" },
};

/** What the action is about, as labelled rows: the facts the owner checks before pressing. */
function actionRows(card: ActionKind): [string, string][] {
  const rows: [string, string | null | undefined][] = (() => {
    switch (card.type) {
      case "create_project":
        return [["Name", card.name], ["Starts with", card.team_name]];
      case "rename_project":
        return [["Team", card.project_name], ["New name", card.name]];
      case "remove_project":
        return [["Team", card.project_name]];
      case "add_team":
        return [["Team", card.project_name], ["Adds", card.team_name]];
      case "switch_account":
        return [["Team", card.project === "all" ? "Every team" : card.project_name], ["Moves to", card.to_name]];
      case "tell_lead":
        return [["Team", card.project_name]];
      default:
        return [];
    }
  })();
  return rows.filter((r): r is [string, string] => Boolean(r[1]));
}

/** One action: what it does and the facts behind it, with its two buttons; afterwards, how it went. */
function ActionCard({
  card,
  passed = false,
  onPress,
}: {
  card: ActionKind;
  /** The owner wrote again after it without pressing it: it waits quietly, not as the thing to do now. */
  passed?: boolean;
  onPress: (go: boolean) => Promise<void>;
}) {
  const t = useT();
  const tText = useTText();
  const [busy, setBusy] = useState<"go" | "no" | null>(null);
  const [reopened, setReopened] = useState(false);
  const onHold = passed && card.status === "waiting" && !reopened && !card.auto;
  const press = async (go: boolean) => {
    setBusy(go ? "go" : "no");
    await onPress(go);
    setBusy(null);
  };
  const danger = card.type === "remove_project";
  const openable = card.project && card.project !== "all" && card.status !== "failed" && card.type !== "remove_project";
  const head = ACTION_HEAD[card.type] ?? { icon: CheckCircle, title: card.label };
  const Icon = head.icon;
  const rows = actionRows(card);
  const asking = card.status === "waiting" && !card.auto;
  const status =
    card.status === "waiting"
      ? card.auto
        ? { text: t("Sending to the lead"), dot: "bg-blue-500" }
        : onHold
          ? { text: t("On hold"), dot: "bg-line-strong" }
          : { text: t("Waiting for your OK"), dot: "bg-amber-500" }
      : card.status === "done"
        ? { text: t("Done"), dot: "bg-[#16a06a]" }
        : card.status === "failed"
          ? { text: t("Didn't work"), dot: "bg-danger" }
          : card.status === "dismissed"
            ? { text: t("Set aside"), dot: "bg-line-strong" }
            : null;
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_12px_32px_-26px_rgba(14,27,44,0.55)]">
      {/* what it is and where it stands */}
      <div className="flex items-center gap-3 px-3.5 pb-2.5 pt-3">
        <span
          className={`grid size-9 shrink-0 place-items-center rounded-xl border ${danger ? "border-danger/20 bg-danger-soft text-danger" : "border-line bg-surface-2 text-ink"}`}
        >
          <Icon size={18} weight="duotone" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold leading-tight text-ink" title={tText(card.label)}>
            {rows.length ? t(head.title) : tText(card.label)}
          </p>
          {status && (
            <p className="mt-1 inline-flex items-center gap-1.5 text-[11.5px] leading-tight text-muted-foreground">
              {card.status === "waiting" && card.auto ? (
                <CircleNotch size={10} className="animate-spin" />
              ) : (
                <span className={`size-1.5 rounded-full ${status.dot}`} />
              )}
              {status.text}
            </p>
          )}
        </div>
      </div>

      {/* the facts, one per row */}
      {(rows.length > 0 || (card.type === "tell_lead" && card.message)) && (
        <dl className="mx-3.5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 border-t border-line py-2.5 text-[12px] leading-snug">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{t(label)}</dt>
              <dd className="min-w-0 truncate font-medium text-ink" title={tText(value)}>
                {tText(value)}
              </dd>
            </div>
          ))}
          {card.type === "tell_lead" && card.message && (
            <div className="contents">
              <dt className="text-muted-foreground">{t("Message")}</dt>
              <dd className={`min-w-0 whitespace-pre-wrap text-ink ${onHold ? "line-clamp-2" : "line-clamp-4"}`}>{card.message}</dd>
            </div>
          )}
        </dl>
      )}
      {card.note && card.status === "waiting" && !onHold && (
        <p className="mx-3.5 mb-2.5 rounded-lg bg-surface-2 px-2.5 py-2 text-[11.5px] leading-relaxed text-muted-foreground">{tText(card.note)}</p>
      )}

      <div className="px-3.5 pb-3 empty:hidden">
        {onHold && (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted-foreground">
            <span>{t("On hold: you wrote again after this.")}</span>
            <button type="button" onClick={() => setReopened(true)} className="font-medium text-ink underline underline-offset-2 hover:no-underline">
              {t("Show the buttons")}
            </button>
          </p>
        )}
        {asking && !onHold && (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => press(false)}
              className="inline-flex h-10 items-center justify-center rounded-xl bg-surface-2 text-[13px] font-semibold text-ink transition hover:bg-line active:scale-[0.98] disabled:opacity-60"
            >
              {busy === "no" ? <CircleNotch size={14} className="animate-spin" /> : t("Not now")}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => press(true)}
              className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-xl text-[13px] font-semibold text-white transition active:scale-[0.98] disabled:opacity-60 ${danger ? "bg-danger hover:bg-danger/85" : "bg-ink hover:bg-ink/85"}`}
            >
              {busy === "go" && <CircleNotch size={14} className="animate-spin" />}
              {t(GO[card.type] ?? "Do it")}
            </button>
          </div>
        )}
        {card.status === "done" && (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle size={15} weight="fill" className="text-[#16714a]" /> {tText(card.result ?? "Done.")}
            </span>
            {openable && (
              <Link href={`/${card.project}`} className="font-medium underline underline-offset-2 hover:no-underline">
                {t("Open it")}
              </Link>
            )}
          </p>
        )}
        {card.status === "failed" && (
          <p className="flex items-start gap-1.5 text-[12px] text-danger">
            <WarningCircle size={15} weight="fill" className="mt-px shrink-0" /> {tText(card.result ?? "That didn't work.")}
          </p>
        )}
        {card.status === "link" && card.project && (
          <Link
            href={`/${card.project}`}
            className="inline-flex h-10 w-full items-center justify-center rounded-xl bg-ink text-[13px] font-semibold text-white transition hover:bg-ink/85"
          >
            {t("Open")}
          </Link>
        )}
      </div>
    </div>
  );
}

const botColor = (color?: string) => color || AGENT_COLORS[0];

/** A bot's own workspace, where its whole work shows (its files, its browser, what waits for an OK). */
const botHref = (bot: string) => `/v2/bot/${encodeURIComponent(bot)}`;

/** The first sentence or two of a message, plain, for its bubble ("Full task" / "Full report" has the rest). */
function gist(text: string, limit = 220): string {
  const plain = text
    .replace(/```[\s\S]*?```/g, " ")
    .split(/\n+/)
    // Headings ("## Plan", a line in bold alone) aren't sentences: leave them out.
    .filter((l) => !/^\s*#+\s/.test(l) && !/^\s*\*\*[^*]+\*\*:?\s*$/.test(l))
    .map((l) => l.replace(/^\s*(#+|[-*]|\d+\.)\s*/, "").replace(/[*_`>]/g, "").trim())
    .filter(Boolean)
    .join(" ");
  if (plain.length <= limit) return plain;
  const cut = plain.slice(0, limit);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
  return end > 60 ? cut.slice(0, end + 1) : `${cut.replace(/\s+\S*$/, "")}…`;
}

/** A card where the Chief talks with one of the owner's bots, or with a team's lead. */
function isTalk(card: ChiefCard): card is AskBot {
  return card.type === "ask_bot" || card.type === "ask_lead";
}

type AskState = "ask" | "working" | "done" | "stopped" | "aside";

const ASK_STATUS: Record<AskState, { label: string; tone: string }> = {
  ask: { label: "Waits for you", tone: "bg-amber-50 text-amber-800" },
  working: { label: "Working", tone: "bg-blue-50 text-blue-700" },
  done: { label: "Done", tone: "bg-emerald-50 text-emerald-700" },
  stopped: { label: "Stopped", tone: "bg-danger-soft text-danger" },
  aside: { label: "Set aside", tone: "bg-surface-2 text-muted-foreground" },
};

/**
 * The Chief and one of the owner's bots, talking, like the lead and a bot in a project's team chat: the
 * task the Chief passes it and the bot's answer, in a card that updates in place. The chat itself is only
 * the owner and the Chief: the Chief tells the owner what the bot said, in its own words, below.
 */
/** Skills the Chief found on GitHub, each opening to its full text, and links it couldn't use. */
function FoundSkills({ skills, problems }: { skills?: AskBot["skills"]; problems?: string[] }) {
  const t = useT();
  return (
    <>
      {skills?.map((s) => (
        <details key={s.source} className="mt-1 rounded-lg bg-surface-2 px-2 py-1 text-[11.5px]">
          <summary className="cursor-pointer select-none font-medium text-ink">
            {t("Skill: {name}", { name: s.name })}
            <span className="font-normal text-muted-foreground"> · {s.description}</span>
          </summary>
          {/^https?:\/\//.test(s.source) ? (
            <a href={s.source} target="_blank" rel="noreferrer" className="mt-1 block truncate text-[11px] text-muted-foreground underline">
              {s.source}
            </a>
          ) : (
            <span className="mt-1 block text-[11px] text-muted-foreground">{t("From {source}", { source: s.source })}</span>
          )}
          <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words font-sans text-[11px] text-muted-foreground">{s.body}</pre>
        </details>
      ))}
      {problems?.map((p) => (
        <span key={p} className="mt-0.5 block truncate text-[11px] text-faint" title={p}>
          {t("Skill not used: {why}", { why: p })}
        </span>
      ))}
    </>
  );
}

function AskBotCard({ card, chiefName, onPress }: { card: AskBot; chiefName: string; onPress: (go: boolean) => Promise<void> }) {
  const t = useT();
  const tText = useTText();
  const [busy, setBusy] = useState<"go" | "no" | null>(null);
  const press = async (go: boolean) => {
    setBusy(go ? "go" : "no");
    await onPress(go);
    setBusy(null);
  };
  // A question for a team's lead: asked at once, no buttons; its header opens the team.
  const lead = card.type === "ask_lead";
  const sent = card.status === "done";
  const working = sent && card.asked === "working";
  const run = useRunSteps(working && !lead ? (card.run ?? null) : null);
  const state: AskState =
    card.status === "waiting" && !card.auto
      ? "ask"
      : card.status === "dismissed"
        ? "aside"
        : card.status === "failed" || card.failed
          ? "stopped"
          : working
            ? "working"
            : "done";
  const who = { name: card.bot_name };
  const heading = {
    ask: t("Pass this to {name}?", who),
    working: t("Working with {name}", who),
    done: card.waiting ? t("{name} needs you", who) : t("{name} reported back", who),
    stopped: card.status === "failed" ? t("Not sent to {name}", who) : t("{name} stopped", who),
    aside: t("Not passed to {name}", who),
  }[state];
  const color = lead && card.project ? leadColor(card.project) : botColor(card.color);
  const face = (size: number, live = false) =>
    lead && card.project ? (
      <LeadOrb projectId={card.project} state={live ? "working" : "idle"} size={size} />
    ) : (
      <OrbFace color={color} character={card.character || undefined} state={live ? "working" : "idle"} size={size} />
    );
  const task = gist(card.task, 160);
  // The conversation so far (older cards kept only the task and the answer).
  const turns =
    card.turns ?? [{ who: "chief" as const, text: card.task }, ...(card.answer ? [{ who: "bot" as const, text: card.answer, failed: card.failed }] : [])];
  // Two rounds fit; a longer conversation scrolls, starting at its newest message.
  const thread = useRef<HTMLDivElement>(null);
  const [showThread, setShowThread] = useState(false);
  useLayoutEffect(() => {
    thread.current?.scrollTo({ top: thread.current.scrollHeight });
  }, [turns.length, working, showThread]);

  return (
    <div className="rounded-2xl border border-line bg-surface p-3 shadow-xs" style={{ animation: "rise-in 260ms ease-out" }}>
      {/* Who's talking, about what, and where it stands. Once sent, the header opens the bot's chat. */}
      {(() => {
        const quiet = state === "done" && !card.waiting; // finished: nothing to flag
        const inner = (
          <>
            <span className="flex shrink-0 items-center">
              <ChiefAvatar size={24} />
              <span className="-ml-2 rounded-full ring-2 ring-surface">{face(24, working)}</span>
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12.5px] font-semibold leading-tight text-ink">{heading}</p>
              <p className="truncate text-[11px] leading-tight text-muted-foreground">{task}</p>
            </div>
            {!quiet && (
              <span
                title={t(ASK_STATUS[state].label)}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium max-sm:py-1 ${
                  card.waiting && state === "done" ? ASK_STATUS.ask.tone : ASK_STATUS[state].tone
                }`}
              >
                {state === "working" && <CircleNotch size={10} className="animate-spin" />}
                {(state === "ask" || (state === "done" && card.waiting)) && <HandPointing size={10} weight="fill" />}
                {state === "stopped" && <Warning size={10} weight="fill" />}
                <span className="max-sm:sr-only">{card.waiting && state === "done" ? t("Needs you") : t(ASK_STATUS[state].label)}</span>
              </span>
            )}
            {sent && <CaretRight size={12} weight="bold" className="shrink-0 text-faint transition group-hover:translate-x-0.5 group-hover:text-ink" />}
          </>
        );
        return sent ? (
          <Link
            href={lead ? `/${card.project}` : botHref(card.bot)}
            title={lead ? t("Open {name}'s team", { name: card.project_name ?? card.bot_name }) : t("Open {name}'s chat", who)}
            className="group -m-1.5 flex items-center gap-2.5 rounded-xl p-1.5 transition hover:bg-surface-2/70"
          >
            {inner}
          </Link>
        ) : (
          <div className="flex items-center gap-2.5">{inner}</div>
        );
      })()}

      {/* Finished, the exchange folds away: the Chief's own reply under the card already says what came
          back, so the same words don't show twice. It opens again on demand. */}
      {state === "done" && !card.waiting && !showThread && (
        <button
          type="button"
          onClick={() => setShowThread(true)}
          className="mt-2 inline-flex items-center gap-1 text-[11.5px] font-medium text-muted-foreground transition hover:text-ink"
        >
          <CaretRight size={11} weight="bold" />
          {turns.length === 1 ? t("Show the conversation") : t("Show the conversation ({n} messages)", { n: turns.length })}
        </button>
      )}
      {/* The exchange: the Chief and the bot, until the task is done */}
      {!(state === "done" && !card.waiting && !showThread) && (
      <div ref={thread} className="mt-2.5 max-h-[400px] space-y-2.5 overflow-y-auto overscroll-contain rounded-xl border border-line bg-white p-3">
        {turns.map((turn, n) => {
          const chief = turn.who === "chief";
          // A bot's fixed lines ("It stopped without an answer.") in the owner's language; the rest is its own words.
          const said = chief ? turn.text : tText(turn.text);
          const text = gist(said, chief && n === 0 ? 160 : 220);
          return (
            <Bubble
              key={n}
              side={chief ? "right" : "left"}
              tint={chief ? CHIEF_COLOR : color}
              avatar={chief ? <ChiefAvatar size={18} /> : face(18)}
              label={chief ? t("{from} to {to}", { from: chiefName, to: card.bot_name }) : t("{from} to {to}", { from: card.bot_name, to: chiefName })}
              talk={{ at: 0, text: turn.failed ? t("Stopped: {text}", { text }) : text, full: text !== said.trim() ? said : undefined }}
              more={chief ? (n === 0 ? t("Full task") : t("Full message")) : t("Full report")}
            >
              {turn.shot && card.project && (
                <PageShot
                  src={api.botBrowserShotUrl(card.project, SOLO_KEY, turn.shot.run)}
                  frameSrc={(f) => api.botBrowserShotUrl(card.project!, SOLO_KEY, `${turn.shot!.run}-${f}`)}
                  url={turn.shot.url}
                  title={turn.shot.title}
                  steps={turn.shot.steps}
                  frames={turn.shot.frames}
                  name={card.bot_name}
                />
              )}
            </Bubble>
          );
        })}
        {working && (
          <div className="flex items-end gap-2">
            {face(18, true)}
            <p
              className="flex min-w-0 items-center gap-1.5 rounded-[18px] rounded-bl-[6px] px-3.5 py-2 text-[12px] text-muted-foreground"
              style={{ background: `${color}1c` }}
            >
              <CircleNotch size={11} className="shrink-0 animate-spin" />
              <span className="min-w-0 truncate">
                {lead ? t("Reading the team's board and reports") : run.now ? tText(run.now) : t("Getting started")}
              </span>
            </p>
          </div>
        )}
      </div>
      )}

      {/* Its browser, live, while it works (shows once it opens one), as in a project's team chat. */}
      {working && card.project && !lead && <BrowserPeek projectId={card.project} botKey={SOLO_KEY} name={card.bot_name} fresh />}

      {/* Skills the Chief found for this job: read before saying yes, the bot keeps them after. */}
      {card.status === "waiting" && !card.auto && (card.skills?.length || card.skill_problems?.length) ? (
        <div className="mt-2.5">
          {card.skills?.length ? (
            <p className="text-[11.5px] text-muted-foreground">
              {t("{name} gets this skill for the job, and keeps it:", { name: card.bot_name })}
            </p>
          ) : null}
          <FoundSkills skills={card.skills} problems={card.skill_problems} />
        </div>
      ) : null}

      {card.status === "waiting" && !card.auto && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => press(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-ink px-3 text-[12px] font-semibold text-white transition hover:bg-ink/85 active:scale-[0.97] disabled:opacity-60"
          >
            {busy === "go" ? <CircleNotch size={13} className="animate-spin" /> : <PaperPlaneTilt size={14} weight="bold" />}
            {t("Ask {name}", who)}
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => press(false)}
            className="inline-flex h-8 items-center rounded-lg border border-line px-3 text-[12px] font-medium text-ink transition hover:bg-surface-2 disabled:opacity-60"
          >
            {t("Not now")}
          </button>
        </div>
      )}
      {card.status === "failed" && (
        <p className="mt-2 flex items-start gap-1.5 text-[12px] text-danger">
          <WarningCircle size={15} weight="fill" className="mt-px shrink-0" /> {tText(card.result ?? "That didn't work.")}
        </p>
      )}
    </div>
  );
}
