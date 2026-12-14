"use client";

import { keep } from "@/lib/keep";
import {
  ArrowUp,
  CaretDown,
  CaretRight,
  CheckCircle,
  CircleNotch,
  Clock,
  Crown,
  FileText,
  HandPointing,
  Handshake,
  Microphone,
  PaperPlaneTilt,
  Paperclip,
  Phone,
  Warning,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import ReactMarkdown from "react-markdown";
import {
  api,
  type AskBotCard as AskBot,
  type ChatFile,
  type ChiefCard,
  type ChiefChat as Chat,
  type ChiefMessage,
  type HandoverCard as Handover,
} from "@/lib/api";
import { AGENT_COLORS } from "@/components/team/agents";
import { CHATS_EVENT } from "@/components/shell/ChatList";
import { MessageFiles } from "@/components/stage/ChatColumn";
import BriefCard from "@/components/v2/BriefCard";
import LeadWorkCard from "@/components/v2/LeadWorkCard";
import TeamUpdateCard from "@/components/v2/TeamUpdateCard";
import { LeadOrb, OrbFace, leadColor } from "@/components/team/Orb";
import { BrowserPeek, Bubble, PageShot, useRunSteps } from "@/components/team/WorkCard";
import { chatTime, clock, GROUP_GAP, MINE, sentAt, THEIRS } from "@/components/chat/messaging";
import { popClass, TypingBubble, useBeat, useReveal } from "@/components/chat/reveal";
import { useDictation } from "@/components/team/useDictation";
import { CallBar, useCall } from "@/components/chat/call";
import { loadLibrary } from "@/components/team/library";
import { openSolo } from "@/components/v2/bots";
import ServerAsks from "@/components/server/ServerAsks";
import MenuButton from "@/components/v2/MenuButton";
import { useT, useTText } from "@/lib/i18n";
import { composerMax } from "@/lib/utils";

const CHIEF_COLOR = "#ff6a3d";
/** A bot's key in its own workspace (main.SOLO_KEY): its browser is keyed by it. */
const SOLO_KEY = "agent-solo";

/** The Chief's look: one face over every project, with a crown. */
export function ChiefAvatar({ size = 40, busy = false }: { size?: number; busy?: boolean }) {
  return (
    <OrbFace
      color={CHIEF_COLOR}
      character="pebble"
      state={busy ? "working" : "idle"}
      size={size}
      badge={
        // Too small for a crown (a card's faces): its face alone.
        size >= 26 && <span className="grid size-[18px] place-items-center rounded-full bg-amber-400 text-white ring-2 ring-white">
          <Crown size={10} weight="fill" />
        </span>
      }
    />
  );
}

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
  const tText = useTText();
  const name = tText(chat?.name || "Chief");
  return (
    <div className="flex shrink-0 justify-center px-3 pb-3 pt-1">
      <button
        type="button"
        onClick={onOpen}
        aria-current={selected || undefined}
        // Its name and the start of its last message: a screen reader reads a line, not the whole reply.
        aria-label={`${name}: ${clip(chiefPreview(chat, tText), 90)}`}
        title={clip(chiefPreview(chat, tText), 200)}
        className="group flex flex-col items-center gap-1.5 rounded-2xl px-3 pb-1 pt-2 outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        {/* No box around it: open, a ring around the face says so. */}
        <span
          className={`relative grid size-[64px] shrink-0 place-items-center rounded-full transition ${
            selected ? "bg-[#e9e9e9] ring-[1.5px] ring-[#cfcfcf]" : "group-hover:bg-[#efefef]"
          }`}
        >
          <ChiefAvatar size={52} busy={chat?.busy} />
        </span>
        <span className="max-w-[120px] truncate text-[13px] font-semibold text-ink">{name}</span>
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
const ATTACH_ACCEPT = "image/png,image/jpeg,image/webp,image/gif,.pdf,.txt,.md,.csv,.json,.log,.docx,.pptx";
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
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Files for the next message: uploaded as soon as they're picked, pasted or dropped, sent with it.
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const ready = pending.filter((p) => p.state === "ready" && p.file).map((p) => p.file as ChatFile);
  const uploading = pending.some((p) => p.state === "uploading");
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

  // Like the team chat's box: one line in a pill, taller (the buttons drop below) once the words wrap.
  const [tall, setTall] = useState(false);
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, composerMax())}px`;
    setTall(text.includes("\n") || el.scrollHeight > 46);
  }, [text]);
  const dictation = useDictation((spoken) => setText((t) => (t.trim() ? `${t.replace(/\s+$/, "")} ${spoken}` : spoken)));

  const send = async (words: string) => {
    const body = words.trim() || (ready.length ? FILES_ONLY : "");
    if (!body || sending || uploading) return;
    setSending(true);
    setError(null);
    try {
      setChat(await api.tellChief(body, ready.map((f) => f.file)));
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

  const press = async (m: ChiefMessage, index: number, go: boolean, choice?: "designed" | "ready") => {
    setError(null);
    try {
      // A bot that hasn't run on its own yet gets its workspace first (its settings live in this browser).
      const asked = m.cards[index];
      const home = go && asked?.type === "ask_bot" ? (await openSolo(asked.bot, loadLibrary())).project_id : undefined;
      const next = await api.chiefCard(m.id, index, go, choice, home);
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

  const latest = chat?.messages[chat.messages.length - 1];
  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-label={t("Chat with the Chief")}>
      {/* On a phone: no bar, a round menu button at the left and the Chief in the middle. */}
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-4 max-md:h-[76px] max-md:border-0 max-md:px-3">
        {onBack && <MenuButton onClick={onBack} />}
        <button
          type="button"
          onClick={onDetails}
          disabled={!onDetails}
          aria-expanded={onDetails ? detailsOpen : undefined}
          title={onDetails ? (detailsOpen ? t("Hide details") : t("Show details")) : undefined}
          className="-mx-2 flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-1 text-left transition-colors enabled:hover:bg-surface-2 max-md:mx-0 max-md:flex-col max-md:gap-0.5 max-md:py-0 max-md:text-center max-md:enabled:hover:bg-transparent"
        >
          <ChiefAvatar size={34} busy={chat?.busy} />
          <span className="min-w-0 flex-1 max-md:flex-none">
            <span className="block truncate text-[14.5px] font-semibold text-ink max-md:text-[13px]">{chiefName}</span>
            <span className="block truncate text-[11.5px] text-muted-foreground max-md:hidden">{t("Looks after all your teams")}</span>
          </span>
        </button>
        {/* Balances the menu button, so the Chief sits in the middle. */}
        {onBack && <span aria-hidden className="size-10 shrink-0 md:hidden" />}
      </header>

      <div ref={feed} className="min-h-0 flex-1 overflow-y-auto px-4 py-5" aria-live="polite">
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
            visible.map((m, n, list) => {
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
                      className={`chief-words ${THEIRS} bg-surface-2 text-ink [&_li]:my-0.5 [&_ol]:my-1.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p+p]:mt-2 [&_strong]:font-semibold [&_ul]:my-1.5 [&_ul]:list-disc [&_ul]:pl-5 ${
                        first ? "" : "rounded-tl-[6px]"
                      }`}
                    >
                      <ReactMarkdown>{tText(m.content)}</ReactMarkdown>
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
                          <HandoverCard key={i} card={card} onPress={(go, choice) => press(m, i, go, choice)} />
                        ) : isTalk(card) ? (
                          <AskBotCard key={i} card={card} chiefName={chiefName} onPress={(go) => press(m, i, go)} />
                        ) : card.type === "brief" ? (
                          <BriefCard key={i} card={card} />
                        ) : card.type === "team_update" ? (
                          <TeamUpdateCard key={i} card={card} />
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
                  <BrowserPeek projectId="chief" botKey="chief" name={chiefName} fresh />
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
          {/* A Server bot waiting to run a command on the owner's server: answered right here. */}
          <div className="mb-2 empty:hidden">
            <ServerAsks />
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
                  ? "grid-cols-[auto_1fr_auto_auto] [grid-template-areas:'text_text_text_text'_'attach_gap_mic_send']"
                  : "grid-cols-[auto_1fr_auto_auto] [grid-template-areas:'attach_text_mic_send']"
              }`}
            >
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                disabled={pending.length >= MAX_FILES}
                aria-label={t("Attach files")}
                title={t("Attach a photo, screenshot, PDF, Word, PowerPoint or text file (you can also paste or drop them here)")}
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
              {call.supported && !call.active && !text.trim() && !pending.length && !sending ? (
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
                          {b.skills?.map((s) => (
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
                          {b.skill_problems?.map((p) => (
                            <span key={p} className="mt-0.5 block truncate text-[11px] text-faint" title={p}>
                              {t("Skill not used: {why}", { why: p })}
                            </span>
                          ))}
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

/** One action: what it does, and its button; afterwards, how it went. */
function ActionCard({
  card,
  passed = false,
  onPress,
}: {
  card: Exclude<ChiefCard, { type: "options" } | { type: "page" } | Handover | AskBot | { type: "bot_reply" } | { type: "brief" } | { type: "team_update" }>;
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
  const openable = card.project && card.status !== "failed" && card.type !== "remove_project";
  return (
    <div className="rounded-xl border border-line bg-surface px-3.5 py-3 shadow-[0_10px_28px_-24px_rgba(14,27,44,0.5)]">
      <p className="text-[12.5px] font-semibold text-ink">{tText(card.label)}</p>
      {card.type === "tell_lead" && card.message && (
        <p className={`mt-1 ${onHold ? "line-clamp-2" : "line-clamp-4"} whitespace-pre-wrap border-l-2 border-line pl-2.5 text-[12px] leading-relaxed text-muted-foreground`}>
          {card.message}
        </p>
      )}
      {card.note && card.status === "waiting" && !onHold && <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">{tText(card.note)}</p>}

      {onHold && (
        <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted-foreground">
          <span>{t("On hold: you wrote again after this.")}</span>
          <button type="button" onClick={() => setReopened(true)} className="font-medium text-ink underline underline-offset-2 hover:no-underline">
            {t("Show the buttons")}
          </button>
        </p>
      )}
      {card.status === "waiting" && card.auto && (
        <p className="mt-2 inline-flex items-center gap-1.5 text-[12px] text-muted-foreground">
          <CircleNotch size={13} className="animate-spin" /> {t("Sending to the lead")}
        </p>
      )}
      {card.status === "waiting" && !onHold && !card.auto && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => press(true)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] font-semibold text-white transition active:scale-[0.97] disabled:opacity-60 ${danger ? "bg-danger hover:bg-danger/85" : "bg-ink hover:bg-ink/85"}`}
          >
            {busy === "go" && <CircleNotch size={13} className="animate-spin" />}
            {t(GO[card.type] ?? "Do it")}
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
      {card.status === "done" && (
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink">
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
        <p className="mt-2 flex items-start gap-1.5 text-[12px] text-danger">
          <WarningCircle size={15} weight="fill" className="mt-px shrink-0" /> {tText(card.result ?? "That didn't work.")}
        </p>
      )}
      {card.status === "dismissed" && <p className="mt-1.5 text-[11.5px] text-faint">{t("Set aside.")}</p>}
      {card.status === "link" && card.project && (
        <Link
          href={`/${card.project}`}
          className="mt-2.5 inline-flex h-8 items-center rounded-lg bg-ink px-3 text-[12px] font-semibold text-white transition hover:bg-ink/85"
        >
          {t("Open")}
        </Link>
      )}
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
