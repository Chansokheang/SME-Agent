"use client";

import {
  ArrowUp,
  CaretDown,
  CaretRight,
  CheckCircle,
  CircleNotch,
  Crown,
  HandPointing,
  Handshake,
  Microphone,
  PaperPlaneTilt,
  Warning,
  WarningCircle,
} from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import {
  api,
  type AskBotCard as AskBot,
  type ChiefCard,
  type ChiefChat as Chat,
  type ChiefMessage,
  type HandoverCard as Handover,
} from "@/lib/api";
import { AGENT_COLORS } from "@/components/team/agents";
import { CHATS_EVENT } from "@/components/shell/ChatList";
import { OrbFace } from "@/components/team/Orb";
import { BrowserPeek, Bubble, PageShot, useRunSteps } from "@/components/team/WorkCard";
import { chatTime, clock, GROUP_GAP, MINE, sentAt, THEIRS } from "@/components/chat/messaging";
import { popClass, TypingBubble, useBeat, useReveal } from "@/components/chat/reveal";
import { useDictation } from "@/components/team/useDictation";
import { loadLibrary } from "@/components/team/library";
import { openSolo } from "@/components/v2/bots";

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

/** The Chief's chat, kept fresh: every 2 seconds while it answers, every 4 while a bot it asked works, else every 20. */
export function useChief() {
  const [chat, setChat] = useState<Chat | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setChat(await api.getChief());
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
    const timer = window.setInterval(load, busy ? 2000 : asking ? 4000 : 20000);
    return () => window.clearInterval(timer);
  }, [load, busy, asking]);
  return { chat, setChat, problem, reload: load };
}

/** The Chief's last words, for its row in the chat list. */
export function chiefPreview(chat: Chat | null): string {
  if (!chat) return "Looks after all your teams";
  if (chat.busy) return "Thinking…";
  const last = [...chat.messages].reverse().find((m) => m.role === "chief");
  return last ? last.content.replace(/[*_#`>]/g, "").replace(/\s+/g, " ").trim() : "Looks after all your teams";
}

/** The Chief at the top of the chat list, above the search: its face in a tile, centred. */
export function ChiefTile({ selected, onOpen }: { selected: boolean; onOpen: () => void }) {
  const { chat } = useChief();
  return (
    <div className="flex shrink-0 justify-center px-3 pb-3 pt-1">
      <button
        type="button"
        onClick={onOpen}
        aria-current={selected || undefined}
        aria-label={`${chat?.name || "Chief"}: ${chiefPreview(chat)}`}
        title={chiefPreview(chat)}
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
        <span className="max-w-[120px] truncate text-[13px] font-semibold text-ink">{chat?.name || "Chief"}</span>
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
  const { chat, setChat, problem, reload } = useChief();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
    el.style.height = `${Math.min(el.scrollHeight, 260)}px`;
    setTall(text.includes("\n") || el.scrollHeight > 46);
  }, [text]);
  const dictation = useDictation((spoken) => setText((t) => (t.trim() ? `${t.replace(/\s+$/, "")} ${spoken}` : spoken)));

  const send = async (words: string) => {
    const body = words.trim();
    if (!body || sending) return;
    setSending(true);
    setError(null);
    try {
      setChat(await api.tellChief(body));
      setText("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't send it");
    } finally {
      setSending(false);
    }
  };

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
    <section className="flex min-h-0 flex-1 flex-col" aria-label="Chat with the Chief">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-4">
        {onBack && (
          <button type="button" onClick={onBack} className="text-[12.5px] text-muted-foreground hover:text-ink md:hidden">
            Back
          </button>
        )}
        <button
          type="button"
          onClick={onDetails}
          disabled={!onDetails}
          aria-expanded={onDetails ? detailsOpen : undefined}
          title={onDetails ? (detailsOpen ? "Hide details" : "Show details") : undefined}
          className="-mx-2 flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-1 text-left transition-colors enabled:hover:bg-surface-2"
        >
          <ChiefAvatar size={34} busy={chat?.busy} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14.5px] font-semibold text-ink">{chat?.name || "Chief"}</span>
            <span className="block truncate text-[11.5px] text-muted-foreground">Looks after all your teams</span>
          </span>
        </button>
      </header>

      <div ref={feed} className="min-h-0 flex-1 overflow-y-auto px-4 py-5" aria-live="polite">
        <div className="mx-auto max-w-[820px] space-y-1">
          {!chat && !problem && (
            <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
              <CircleNotch size={14} className="animate-spin" /> Opening the Chief…
            </p>
          )}
          {problem && !chat && <p className="text-[12.5px] text-danger">{problem}</p>}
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
              <div className={`flex justify-end ${popClass(fresh(m), true)}`}>
                <p
                  title={time}
                  className={`${MINE} ${first ? "" : "rounded-tr-[6px]"}`}
                >
                  {m.content}
                </p>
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
                      <ReactMarkdown>{m.content}</ReactMarkdown>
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
                                  {o}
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
                            name={chat.name || "Chief"}
                          />
                        ) : card.type === "handover" ? (
                          <HandoverCard key={i} card={card} onPress={(go, choice) => press(m, i, go, choice)} />
                        ) : card.type === "ask_bot" ? (
                          <AskBotCard key={i} card={card} chiefName={chat.name || "Chief"} onPress={(go) => press(m, i, go)} />
                        ) : card.type === "bot_reply" ? null : (
                          <ActionCard key={i} card={card} onPress={(go) => press(m, i, go)} />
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
              <TypingBubble avatar={<ChiefAvatar size={28} busy />} label={chat.busy ? "The Chief is thinking" : "The Chief is typing"} />
              {/* Its own browser, live, while it uses it (shows only once it's open). */}
              {chat.busy && (
                <div className="max-w-[560px] pl-9">
                  <BrowserPeek projectId="chief" botKey="chief" name={chat.name || "Chief"} fresh />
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
          {error && <p className="mb-1.5 px-4 text-[12px] text-danger">{error}</p>}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send(text);
            }}
            className={`relative border border-line bg-surface p-1.5 shadow-[0_10px_30px_-14px_rgba(15,23,42,0.28)] transition-[border-radius,border-color] duration-200 focus-within:border-line-strong ${
              tall ? "rounded-[24px]" : "rounded-[28px]"
            }`}
          >
            <div
              className={`grid items-end gap-x-1 ${
                tall ? "grid-cols-[1fr_auto_auto] [grid-template-areas:'text_text_text'_'gap_mic_send']" : "grid-cols-[1fr_auto_auto] [grid-template-areas:'text_mic_send']"
              }`}
            >
              <textarea
                ref={input}
                value={text}
                rows={1}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    send(text);
                  }
                }}
                placeholder="Ask the Chief, or tell it what to set up"
                aria-label="Your message to the Chief"
                className={`block min-h-10 w-full resize-none overflow-y-auto bg-transparent py-2 text-[13px] leading-6 text-ink outline-none [grid-area:text] placeholder:text-faint ${
                  tall ? "px-2.5 pb-1" : "pl-3.5 pr-2"
                }`}
              />
              {dictation.supported && (
                <button
                  type="button"
                  onClick={dictation.toggle}
                  aria-pressed={dictation.listening}
                  aria-label={dictation.listening ? "Stop dictating" : "Dictate a message"}
                  title={dictation.listening ? "Stop dictating" : "Speak your message"}
                  className={`relative grid size-10 place-items-center rounded-full transition [grid-area:mic] ${
                    dictation.listening ? "bg-danger-soft text-danger" : "text-muted-foreground hover:bg-surface-2 hover:text-ink"
                  }`}
                >
                  {dictation.listening && <span className="absolute inset-0 animate-ping rounded-full bg-danger/20" aria-hidden />}
                  <Microphone size={19} weight={dictation.listening ? "fill" : "regular"} className="relative" />
                </button>
              )}
              <button
                disabled={!text.trim() || sending}
                aria-label="Send message"
                className="grid size-10 place-items-center rounded-full bg-ink text-white transition [grid-area:send] hover:bg-ink/85 active:scale-95 disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-faint"
              >
                {sending ? <CircleNotch size={16} className="animate-spin" /> : <ArrowUp size={17} weight="bold" />}
              </button>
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
    options.push({ key: "designed", title: "The team I designed", sub: `${card.bots.length} bot${card.bots.length === 1 ? "" : "s"} picked for this team` });
  if (card.team && card.team_name)
    options.push({ key: "ready", title: card.team_name, sub: "A ready-made Stackee team" });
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
          <p className="text-[11.5px] font-medium text-muted-foreground">{waiting ? "Ready to hand over" : "Handed over"}</p>
          <p className="truncate text-[14px] font-semibold leading-tight text-ink">{card.project_name || card.name}</p>
        </div>
      </div>

      <div className="border-t border-line px-4 py-3">
        <p className="text-[11.5px] font-medium text-muted-foreground">What the team will make</p>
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
            {whole ? "Show less" : "Show all"}
            <CaretDown size={11} weight="bold" className={`transition-transform ${whole ? "rotate-180" : ""}`} />
          </button>
        )}
      </div>

      <div className="border-t border-line px-4 py-3">
        <p className="text-[11.5px] font-medium text-muted-foreground">{waiting ? "Who takes it" : "Taken by"}</p>
        <div role={waiting ? "radiogroup" : undefined} aria-label="Who takes it" className="mt-2 flex flex-col gap-2">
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
                              new
                            </span>
                          )}
                          <span className="block truncate text-muted-foreground" title={b.job}>
                            {b.job}
                          </span>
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
              Hand over to {choice === "ready" && card.team_name ? card.team_name : "this team"}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => press(false)}
              className="inline-flex h-9 items-center rounded-lg border border-line bg-surface px-3 text-[12.5px] font-medium text-ink transition hover:bg-surface-2 disabled:opacity-60"
            >
              Not now
            </button>
            <span className="text-[11.5px] text-muted-foreground">Makes the team and gives its lead this brief.</span>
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
              {card.result ?? "Handed over."}
            </span>
            {card.project && (
              <Link
                href={`/${card.project}`}
                className="font-medium underline underline-offset-2 hover:no-underline"
              >
                Open it
              </Link>
            )}
          </p>
        )}
        {card.status === "failed" && (
          <p className="flex items-start gap-1.5 text-[12px] text-danger">
            <WarningCircle size={15} weight="fill" className="mt-px shrink-0" /> {card.result ?? "That didn't work."}
          </p>
        )}
        {card.status === "dismissed" && <p className="text-[11.5px] text-faint">Set aside.</p>}
      </div>
    </div>
  );
}

/** One action: what it does, and its button; afterwards, how it went. */
function ActionCard({ card, onPress }: { card: Exclude<ChiefCard, { type: "options" } | { type: "page" } | Handover | AskBot | { type: "bot_reply" }>; onPress: (go: boolean) => Promise<void> }) {
  const [busy, setBusy] = useState<"go" | "no" | null>(null);
  const press = async (go: boolean) => {
    setBusy(go ? "go" : "no");
    await onPress(go);
    setBusy(null);
  };
  const danger = card.type === "remove_project";
  const openable = card.project && card.status !== "failed" && card.type !== "remove_project";
  return (
    <div className="rounded-xl border border-line bg-surface px-3.5 py-3 shadow-[0_10px_28px_-24px_rgba(14,27,44,0.5)]">
      <p className="text-[12.5px] font-semibold text-ink">{card.label}</p>
      {card.type === "tell_lead" && card.message && (
        <p className="mt-1 line-clamp-4 whitespace-pre-wrap border-l-2 border-line pl-2.5 text-[12px] leading-relaxed text-muted-foreground">
          {card.message}
        </p>
      )}
      {card.note && card.status === "waiting" && <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">{card.note}</p>}

      {card.status === "waiting" && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => press(true)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] font-semibold text-white transition active:scale-[0.97] disabled:opacity-60 ${danger ? "bg-danger hover:bg-danger/85" : "bg-ink hover:bg-ink/85"}`}
          >
            {busy === "go" && <CircleNotch size={13} className="animate-spin" />}
            {GO[card.type] ?? "Do it"}
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => press(false)}
            className="inline-flex h-8 items-center rounded-lg border border-line px-3 text-[12px] font-medium text-ink transition hover:bg-surface-2 disabled:opacity-60"
          >
            Not now
          </button>
        </div>
      )}
      {card.status === "done" && (
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle size={15} weight="fill" className="text-[#16714a]" /> {card.result ?? "Done."}
          </span>
          {openable && (
            <Link href={`/${card.project}`} className="font-medium underline underline-offset-2 hover:no-underline">
              Open it
            </Link>
          )}
        </p>
      )}
      {card.status === "failed" && (
        <p className="mt-2 flex items-start gap-1.5 text-[12px] text-danger">
          <WarningCircle size={15} weight="fill" className="mt-px shrink-0" /> {card.result ?? "That didn't work."}
        </p>
      )}
      {card.status === "dismissed" && <p className="mt-1.5 text-[11.5px] text-faint">Set aside.</p>}
      {card.status === "link" && card.project && (
        <Link
          href={`/${card.project}`}
          className="mt-2.5 inline-flex h-8 items-center rounded-lg bg-ink px-3 text-[12px] font-semibold text-white transition hover:bg-ink/85"
        >
          Open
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
  const [busy, setBusy] = useState<"go" | "no" | null>(null);
  const press = async (go: boolean) => {
    setBusy(go ? "go" : "no");
    await onPress(go);
    setBusy(null);
  };
  const sent = card.status === "done";
  const working = sent && card.asked === "working";
  const run = useRunSteps(working ? (card.run ?? null) : null);
  const state: AskState =
    card.status === "waiting"
      ? "ask"
      : card.status === "dismissed"
        ? "aside"
        : card.status === "failed" || card.failed
          ? "stopped"
          : working
            ? "working"
            : "done";
  const heading = {
    ask: `Pass this to ${card.bot_name}?`,
    working: `Working with ${card.bot_name}`,
    done: card.waiting ? `${card.bot_name} needs you` : `${card.bot_name} reported back`,
    stopped: card.status === "failed" ? `Not sent to ${card.bot_name}` : `${card.bot_name} stopped`,
    aside: `Not passed to ${card.bot_name}`,
  }[state];
  const color = botColor(card.color);
  const face = (size: number, live = false) => (
    <OrbFace color={color} character={card.character || undefined} state={live ? "working" : "idle"} size={size} />
  );
  const task = gist(card.task, 160);
  // The conversation so far (older cards kept only the task and the answer).
  const turns =
    card.turns ?? [{ who: "chief" as const, text: card.task }, ...(card.answer ? [{ who: "bot" as const, text: card.answer, failed: card.failed }] : [])];
  // Two rounds fit; a longer conversation scrolls, starting at its newest message.
  const thread = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    thread.current?.scrollTo({ top: thread.current.scrollHeight });
  }, [turns.length, working]);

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
                title={ASK_STATUS[state].label}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium max-sm:py-1 ${
                  card.waiting && state === "done" ? ASK_STATUS.ask.tone : ASK_STATUS[state].tone
                }`}
              >
                {state === "working" && <CircleNotch size={10} className="animate-spin" />}
                {(state === "ask" || (state === "done" && card.waiting)) && <HandPointing size={10} weight="fill" />}
                {state === "stopped" && <Warning size={10} weight="fill" />}
                <span className="max-sm:sr-only">{card.waiting && state === "done" ? "Needs you" : ASK_STATUS[state].label}</span>
              </span>
            )}
            {sent && <CaretRight size={12} weight="bold" className="shrink-0 text-faint transition group-hover:translate-x-0.5 group-hover:text-ink" />}
          </>
        );
        return sent ? (
          <Link
            href={botHref(card.bot)}
            title={`Open ${card.bot_name}'s chat`}
            className="group -m-1.5 flex items-center gap-2.5 rounded-xl p-1.5 transition hover:bg-surface-2/70"
          >
            {inner}
          </Link>
        ) : (
          <div className="flex items-center gap-2.5">{inner}</div>
        );
      })()}

      {/* The exchange: the Chief and the bot, until the task is done */}
      <div ref={thread} className="mt-2.5 max-h-[400px] space-y-2.5 overflow-y-auto overscroll-contain rounded-xl border border-line bg-white p-3">
        {turns.map((t, n) => {
          const chief = t.who === "chief";
          const text = gist(t.text, chief && n === 0 ? 160 : 220);
          return (
            <Bubble
              key={n}
              side={chief ? "right" : "left"}
              tint={chief ? CHIEF_COLOR : color}
              avatar={chief ? <ChiefAvatar size={18} /> : face(18)}
              label={chief ? `${chiefName} to ${card.bot_name}` : `${card.bot_name} to ${chiefName}`}
              talk={{ at: 0, text: t.failed ? `Stopped: ${text}` : text, full: text !== t.text.trim() ? t.text : undefined }}
              more={chief ? (n === 0 ? "Full task" : "Full message") : "Full report"}
            >
              {t.shot && card.project && (
                <PageShot
                  src={api.botBrowserShotUrl(card.project, SOLO_KEY, t.shot.run)}
                  frameSrc={(f) => api.botBrowserShotUrl(card.project!, SOLO_KEY, `${t.shot!.run}-${f}`)}
                  url={t.shot.url}
                  title={t.shot.title}
                  steps={t.shot.steps}
                  frames={t.shot.frames}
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
              <span className="min-w-0 truncate">{run.now ?? "Getting started"}</span>
            </p>
          </div>
        )}
      </div>

      {/* Its browser, live, while it works (shows once it opens one), as in a project's team chat. */}
      {working && card.project && <BrowserPeek projectId={card.project} botKey={SOLO_KEY} name={card.bot_name} fresh />}

      {card.status === "waiting" && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => press(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-ink px-3 text-[12px] font-semibold text-white transition hover:bg-ink/85 active:scale-[0.97] disabled:opacity-60"
          >
            {busy === "go" ? <CircleNotch size={13} className="animate-spin" /> : <PaperPlaneTilt size={14} weight="bold" />}
            Ask {card.bot_name}
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => press(false)}
            className="inline-flex h-8 items-center rounded-lg border border-line px-3 text-[12px] font-medium text-ink transition hover:bg-surface-2 disabled:opacity-60"
          >
            Not now
          </button>
        </div>
      )}
      {card.status === "failed" && (
        <p className="mt-2 flex items-start gap-1.5 text-[12px] text-danger">
          <WarningCircle size={15} weight="fill" className="mt-px shrink-0" /> {card.result ?? "That didn't work."}
        </p>
      )}
    </div>
  );
}
