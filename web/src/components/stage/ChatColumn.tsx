"use client";

import {
  ArrowUp,
  CaretDown,
  CircleNotch,
  File as FileIcon,
  FilePdf,
  FileText,
  Microphone,
  Paperclip,
  Sparkle,
  Square,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { useParams, useSearchParams } from "next/navigation";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Icon } from "@phosphor-icons/react";
import { LeadOrb, OrbFace, leadColor } from "@/components/team/Orb";
import { useDictation } from "@/components/team/useDictation";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { api, isReference, messageFiles, messageSteps, type ChatFile, type Message, type ReplyStep } from "@/lib/api";
import { describeTool, ReplyImages, splitReply, StepsFold } from "@/components/stage/ReplySteps";
import { mergeTasks, TaskList, threadItems } from "@/components/stage/TaskThread";
import type { TeamTask } from "@/lib/api";
import { useT, useTText } from "@/lib/i18n";
import { CHAT_ZOOM, composerMax } from "@/lib/utils";
import { StoredModelPicker } from "@/components/v2/ModelPill";

/** What can be attached to a message: images and screenshots, PDFs, text, Word and PowerPoint. */
const ATTACH_ACCEPT = "image/png,image/jpeg,image/webp,image/gif,.pdf,.txt,.md,.csv,.json,.log,.docx,.pptx";
const MAX_FILES = 10;

type Pending = {
  key: string;
  name: string;
  /** A local preview of an image, while it uploads and after. */
  preview: string | null;
  state: "uploading" | "ready" | "failed";
  file?: ChatFile;
  error?: string;
};
import type { LiveTurn } from "@/lib/useStageRun";
import type { LiveGroup } from "@/lib/useTeamLive";
import { MINE, sentAt, THEIRS } from "@/components/chat/messaging";
import { popClass, TypingBubble, useBeat, useReveal } from "@/components/chat/reveal";

export default function ChatColumn({
  title,
  subtitle,
  messages,
  live,
  error,
  approved,
  placeholder,
  emptyState,
  composerAccessory,
  notice,
  headerAction,
  onSend,
  onStop,
  stopping = false,
  projectId,
  liveGroups,
  tasks,
  queued,
  onUnqueue,
}: {
  /** The owner's messages waiting for the bot to finish. Given: the owner can write while it works. */
  queued?: Message[];
  /** Takes back a waiting message. */
  onUnqueue?: (id: number) => void;
  /** Team builds: the task board, so each task's replies gather in one card. */
  tasks?: TeamTask[];
  title: string;
  subtitle: string;
  messages: Message[];
  live: LiveTurn | null;
  /** Team builds: every agent at work right now, shown one per task instead of `live`. */
  liveGroups?: LiveGroup[];
  error: string | null;
  approved: boolean;
  placeholder: string;
  /** Shown instead of the conversation before the first message. */
  emptyState: React.ReactNode;
  /** Extra control next to the send button (e.g. attach a file). */
  composerAccessory?: React.ReactNode;
  /** A short prompt shown just above the composer (e.g. "file uploaded, tell Claude"). */
  notice?: React.ReactNode;
  /** A small control at the top right while Stackee is idle (e.g. "Start over"). */
  headerAction?: React.ReactNode;
  onSend: (text: string, files?: ChatFile[]) => Promise<boolean>;
  /** Lets the owner attach files to a message (button, paste a screenshot, or drop files). */
  projectId?: string;
  /** Ends the run Stackee is working on (the send button becomes Stop while it works). */
  onStop?: () => void;
  stopping?: boolean;
}) {
  const t = useT();
  const tText = useTText();
  // The bot this chat belongs to (its page: /projects/<id>/<bot>), for its model button.
  const stageKey = (useParams() as { stage?: string }).stage;
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<Pending[]>([]);
  const [dragging, setDragging] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const running = live !== null;
  // While the bot works, a message waits for it (shown under its reply in progress) instead of being refused.
  const canQueue = queued !== undefined;
  const canAttach = !!projectId && !approved;
  const uploading = pending.some((p) => p.state === "uploading");
  const ready = pending.filter((p) => p.state === "ready" && p.file).map((p) => p.file!);
  const hasText = !!input.trim() || ready.length > 0;
  // The /v2 screen's message box (box=pill): one rounded line that grows as you write. `tallAt` is
  // the length the text outgrew one line at, so it doesn't flip back while the wider box fits it.
  const pill = useSearchParams().get("box") === "pill";
  const [tallAt, setTallAt] = useState<number | null>(null);
  const tall = tallAt !== null;
  const dictation = useDictation((spoken) => setInput((had) => (had.trim() ? `${had.replace(/\s+$/, "")} ${spoken}` : spoken)));

  function attach(files: File[]) {
    if (!projectId || !files.length) return;
    const room = MAX_FILES - pending.length;
    for (const file of files.slice(0, Math.max(0, room))) {
      const key = `${Date.now()}-${Math.random()}`;
      const name = file.name || "screenshot.png";
      const preview = file.type.startsWith("image/") ? URL.createObjectURL(file) : null;
      setPending((p) => [...p, { key, name, preview, state: "uploading" }]);
      api
        .uploadChatFile(projectId, file)
        .then((saved) => setPending((p) => p.map((x) => (x.key === key ? { ...x, state: "ready", file: saved } : x))))
        .catch((e: Error) =>
          setPending((p) => p.map((x) => (x.key === key ? { ...x, state: "failed", error: e.message } : x))),
        );
    }
  }

  function removePending(key: string) {
    setPending((p) => {
      const gone = p.find((x) => x.key === key);
      if (gone?.preview) URL.revokeObjectURL(gone.preview);
      return p.filter((x) => x.key !== key);
    });
  }

  // Grow with the text (up to the max height in its class), so a long message stays readable.
  useEffect(() => {
    const box = textarea.current;
    if (!box) return;
    box.style.height = "auto";
    // Empty, one line (its placeholder is cut with an ellipsis); else as tall as the text.
    if (!pill || input) box.style.height = `${pill ? Math.min(box.scrollHeight, composerMax()) : box.scrollHeight}px`;
    if (!pill) return;
    // Only what's written counts: an empty box measures its placeholder, which wraps when it's long.
    if (!input) {
      if (tall) setTallAt(null);
    } else if (!tall && (input.includes("\n") || box.scrollHeight > 46)) setTallAt(input.length);
    else if (tall && !input.includes("\n") && input.length < (tallAt ?? 0)) setTallAt(null);
  }, [input, pill, tall, tallAt]);

  // Its replies come in one at a time: typing dots first, then each pops up (components/chat/reveal).
  // A reply whose words were on screen already, as it was written, comes without the dots.
  const streamedAt = useRef(0);
  useEffect(() => {
    if (live?.text.trim()) streamedAt.current = Date.now();
  }, [live?.text]);
  const { visible: shownMessages, typing, fresh } = useReveal(
    messages,
    (m) => ({
      id: String(m.id),
      at: sentAt(m.created_at),
      mine: m.role !== "assistant",
      length: m.content.length,
      parts: !!m.steps,
    }),
    Date.now() - streamedAt.current < 4000,
  );

  // Opening the chat lands on its newest message before anything is drawn (never its top for a moment,
  // then a glide down), and stays there while the cards under the messages fill in, unless the owner
  // scrolls first. After that, new words follow only while the owner is at the bottom (or just sent one):
  // scrolled up to read, the chat stays put.
  const landed = useRef(false);
  useLayoutEffect(() => {
    const end = bottomRef.current;
    if (!end || !shownMessages.length) return;
    let box: HTMLElement | null = end.parentElement;
    while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
    if (!landed.current) {
      landed.current = true;
      if (!box) return end.scrollIntoView();
      const pane = box;
      pane.scrollTop = pane.scrollHeight;
      let touched = false;
      const stop = () => (touched = true);
      pane.addEventListener("wheel", stop, { passive: true });
      pane.addEventListener("touchstart", stop, { passive: true });
      pane.addEventListener("keydown", stop);
      const until = Date.now() + 2500;
      const hold = () => {
        if (touched || Date.now() > until) {
          pane.removeEventListener("wheel", stop);
          pane.removeEventListener("touchstart", stop);
          pane.removeEventListener("keydown", stop);
          return;
        }
        pane.scrollTop = pane.scrollHeight;
        requestAnimationFrame(hold);
      };
      requestAnimationFrame(hold);
      return;
    }
    const mine = shownMessages[shownMessages.length - 1]?.role !== "assistant";
    if (box && !mine && box.scrollHeight - box.scrollTop - box.clientHeight > 160) return;
    end.scrollIntoView({ behavior: "smooth", block: "end" });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on a new message or new words, not on every change
  }, [shownMessages.length, typing, live?.text, live?.steps.length, liveGroups?.length]);

  async function submit() {
    const text = input;
    if ((!text.trim() && !ready.length) || (running && !canQueue) || uploading) return;
    const sent = pending;
    setInput("");
    setPending([]);
    if (!(await onSend(text, ready))) {
      setInput(text);
      setPending(sent);
    } else {
      sent.forEach((p) => p.preview && URL.revokeObjectURL(p.preview));
    }
  }

  return (
    <section className="relative flex h-full min-h-0 flex-col">
      {/* On /v2 the bot's name, state and menu are in the screen's own header. */}
      {!pill && (
      <header className="mx-auto flex w-full max-w-[728px] items-center justify-between gap-4 px-6 pb-2 pt-5">
        <div className="min-w-0">
          <h1 className="font-display text-xl font-bold tracking-tight">{title}</h1>
          <p className="truncate text-[11.5px] text-muted-foreground">{subtitle}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {running && (
            <span className="hidden items-center gap-2 rounded-full bg-accent px-3 py-1.5 text-xs font-medium text-accent-foreground sm:flex">
              <LiveDot />
              {t("Stackee is working")}
            </span>
          )}
          {!running && headerAction}
        </div>
      </header>
      )}

      <div className="relative min-h-0 flex-1 overflow-y-auto px-6 pb-8">
        <div className="mx-auto max-w-[680px] space-y-5 pt-3">
          {messages.length === 0 && !running && emptyState}

          {tasks?.length ? (
            // A team build: each task's runs gathered in one card, in the order the tasks started.
            <>
              {mergeTasks(threadItems(shownMessages, tasks, liveGroups ?? [])).map((item) =>
                item.kind === "tasks" ? (
                  <div key={`tasks-${item.items[0].id}`} className="flex gap-3">
                    <Avatar />
                    <div className="min-w-0 flex-1 pt-1">
                      <TaskList items={item.items} tasks={tasks} />
                    </div>
                  </div>
                ) : item.kind === "live" ? (
                  <LiveReply key={item.group.runId} label={`**${item.group.label}**`} steps={item.group.steps} status={item.group.status} />
                ) : (
                  <ChatMessage
                    key={item.message.id}
                    role={item.message.role}
                    text={item.message.content}
                    files={messageFiles(item.message)}
                    steps={messageSteps(item.message)}
                    projectId={projectId}
                    author={item.message.author}
                    fresh={fresh(item.message)}
                  />
                ),
              )}
              {!liveGroups?.length && live && <LiveReply steps={live.steps} status={live.status} />}
            </>
          ) : (
            <>
              {shownMessages.map((message) => (
                <ChatMessage
                  key={message.id}
                  role={message.role}
                  text={message.content}
                  files={messageFiles(message)}
                  steps={messageSteps(message)}
                  projectId={projectId}
                  author={message.author}
                  fresh={fresh(message)}
                />
              ))}
              {/* One folded line per agent at work, headed by its task. */}
              {liveGroups?.length
                ? liveGroups.map((g) => <LiveReply key={g.runId} label={`**${g.label}**`} steps={g.steps} status={g.status} />)
                : live && <LiveReply steps={live.steps} status={live.status} />}
            </>
          )}
          {typing && !running && <TypingBubble avatar={<Avatar />} label={t("Typing")} />}
          {queued?.map((m) => (
            <QueuedMessage key={m.id} message={m} projectId={projectId} onRemove={onUnqueue} />
          ))}
          <div ref={bottomRef} />
        </div>
      </div>

      {/* The composer sits below the conversation (never over it), so notices and errors above it
          push the conversation up instead of covering it. The fade softens the edge. */}
      {/* On /v2 (box=pill) the chat is drawn larger: the box keeps the Chief's size and width. */}
      <div
        className={pill ? "relative shrink-0 bg-canvas px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-1 lg:px-6 lg:pb-4" : "relative shrink-0 bg-canvas px-6 pb-4 pt-1"}
        style={pill ? { zoom: 1 / CHAT_ZOOM } : undefined}
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 -top-8 h-8 bg-gradient-to-t from-canvas to-transparent"
        />
        <div className={`mx-auto ${pill ? "max-w-[820px]" : "max-w-[680px]"}`}>
          {error && <p className="mb-2 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{tText(error)}</p>}
          {notice}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
            onDragOver={(e) => {
              if (!canAttach || !e.dataTransfer.types.includes("Files")) return;
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
            }}
            onDrop={(e) => {
              if (!canAttach) return;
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
                    dragging ? "border-primary ring-4 ring-accent" : "border-line-strong"
                  }`
            }
          >
            {dragging && (
              <div className={`pointer-events-none absolute inset-0 z-10 grid place-items-center bg-accent/80 text-sm font-medium text-accent-foreground ${pill ? "rounded-[inherit]" : "rounded-2xl"}`}>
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
                        <KindIcon name={p.name} />
                      </span>
                    )}
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-ink">{p.name}</span>
                      <span className="block truncate text-faint">
                        {p.state === "uploading" ? t("Adding...") : p.state === "failed" ? p.error : t("Ready")}
                      </span>
                    </span>
                    {p.state === "uploading" ? (
                      <CircleNotch size={14} className="absolute right-2 top-2 animate-spin text-muted-foreground" />
                    ) : (
                      <button
                        type="button"
                        onClick={() => removePending(p.key)}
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
            <div
              className={
                pill
                  ? `grid grid-cols-[auto_1fr_auto_auto_auto] items-end gap-x-1 ${
                      tall
                        ? "[grid-template-areas:'text_text_text_text_text'_'plus_gap_model_mic_send']"
                        : "[grid-template-areas:'plus_text_model_mic_send']"
                    }`
                  : undefined
              }
            >
            {pill && (
              <div className="flex items-center gap-1 [grid-area:plus]">
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  disabled={!canAttach || pending.length >= MAX_FILES}
                  aria-label={t("Attach files")}
                  title={t("Attach a screenshot, image, PDF or text file (you can also paste or drop them here)")}
                  className="grid size-10 place-items-center rounded-full text-muted-foreground transition hover:bg-surface-2 hover:text-ink disabled:opacity-40"
                >
                  <Paperclip size={19} />
                </button>
                {canAttach && (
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
                )}
                {composerAccessory}
              </div>
            )}
            <label htmlFor="chat-input" className="sr-only">
              {t("Your message")}
            </label>
            <textarea
              id="chat-input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onPaste={(e) => {
                // A screenshot copied to the clipboard (or files copied in a folder) becomes an attachment.
                const files = Array.from(e.clipboardData.files);
                if (canAttach && files.length) {
                  e.preventDefault();
                  attach(files);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  submit();
                }
              }}
              ref={textarea}
              disabled={approved}
              rows={pill ? 1 : 2}
              placeholder={approved ? t("This step is approved. Reopen it to make changes.") : placeholder}
              className={
                pill
                  ? `block min-h-10 w-full resize-none overflow-y-auto bg-transparent py-2 text-[13px] leading-6 text-ink outline-none [grid-area:text] [scrollbar-color:var(--color-line-strong)_transparent] [scrollbar-width:thin] placeholder:truncate placeholder:text-faint disabled:cursor-not-allowed ${
                      tall ? "px-2.5 pb-1" : "px-2"
                    }`
                  : "block max-h-[min(40vh,320px)] min-h-[3.5rem] w-full resize-none overflow-y-auto bg-transparent px-3 pb-1 pt-2 text-[13px] leading-[1.6] text-ink outline-none transition-[height] duration-150 [scrollbar-color:var(--color-line-strong)_transparent] [scrollbar-width:thin] placeholder:text-faint disabled:cursor-not-allowed"
              }
            />
            {pill ? (
              <>
                {projectId && stageKey && <StoredModelPicker projectId={projectId} bot={stageKey} name={title} />}
                {dictation.supported && !approved && (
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
                {running && onStop && !(canQueue && hasText) ? (
                  <button
                    type="button"
                    onClick={onStop}
                    disabled={stopping}
                    aria-label={t("Stop Stackee")}
                    title={t("Stop. What Stackee already wrote is kept.")}
                    className="grid size-10 place-items-center rounded-full bg-ink text-white transition [grid-area:send] hover:bg-ink/85 active:scale-95 disabled:cursor-wait disabled:opacity-60"
                  >
                    {stopping ? (
                      <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />
                    ) : (
                      <Square size={13} weight="fill" />
                    )}
                  </button>
                ) : (
                  <button
                    disabled={(running && !canQueue) || approved || uploading || !hasText}
                    aria-label={running ? t("Send when it finishes") : t("Send message")}
                    title={running ? t("It waits, and goes to the bot when it finishes") : undefined}
                    className="grid size-10 place-items-center rounded-full bg-ink text-white transition [grid-area:send] hover:bg-ink/85 active:scale-95 disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-faint"
                  >
                    <ArrowUp size={17} weight="bold" />
                  </button>
                )}
              </>
            ) : (
            <div className="mt-1 flex items-center justify-between gap-2 border-t border-line/70 px-1.5 pt-2">
              <div className="flex min-w-0 items-center gap-2">
                {canAttach && (
                  <>
                    <button
                      type="button"
                      onClick={() => fileInput.current?.click()}
                      disabled={pending.length >= MAX_FILES}
                      aria-label={t("Attach files")}
                      title={t("Attach a screenshot, image, PDF or text file (you can also paste or drop them here)")}
                      className="grid size-8 place-items-center rounded-lg text-muted-foreground transition hover:bg-accent hover:text-primary disabled:opacity-40"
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
                  </>
                )}
                {composerAccessory}
                <span className="hidden truncate text-xs text-faint sm:inline">{t("Enter to send, Shift + Enter for a new line")}</span>
              </div>
              {running && onStop && !(canQueue && hasText) ? (
                <button
                  type="button"
                  onClick={onStop}
                  disabled={stopping}
                  aria-label={t("Stop Stackee")}
                  title={t("Stop. What Stackee already wrote is kept.")}
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-line-strong bg-surface px-3 text-xs font-semibold text-ink transition duration-200 hover:border-danger/40 hover:bg-danger-soft hover:text-danger active:scale-95 disabled:cursor-wait disabled:opacity-60 [animation:rise-in_160ms_ease-out]"
                >
                  {stopping ? (
                    <span className="size-3 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />
                  ) : (
                    <Square size={12} weight="fill" />
                  )}
                  {stopping ? t("Stopping...") : t("Stop")}
                </button>
              ) : (
                <button
                  disabled={(running && !canQueue) || approved || uploading || !hasText}
                  aria-label={running ? t("Send when it finishes") : t("Send message")}
                  title={running ? t("It waits, and goes to the bot when it finishes") : undefined}
                  className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary text-white transition hover:bg-primary/90 active:scale-95 disabled:cursor-not-allowed disabled:bg-line-strong"
                >
                  <ArrowUp size={16} weight="bold" />
                </button>
              )}
            </div>
            )}
            </div>
          </form>
        </div>
      </div>
    </section>
  );
}

/** The owner's message waiting for the bot to finish: faded, on the right, and can be taken back. */
function QueuedMessage({
  message,
  projectId,
  onRemove,
}: {
  message: Message;
  projectId?: string;
  onRemove?: (id: number) => void;
}) {
  const t = useT();
  return (
    <div className="flex flex-col items-end gap-1.5 [animation:rise-in_160ms_ease-out]">
      <div className="flex flex-col items-end gap-1.5 opacity-60">
        <MessageFiles files={messageFiles(message)} projectId={projectId} />
        {message.content.trim() && (
          <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md border border-dashed border-line-strong px-4 py-2.5 text-sm leading-relaxed text-ink">
            {message.content}
          </div>
        )}
      </div>
      <p className="flex items-center gap-2 text-[11px] text-muted-foreground">
        <span>{t("Queued: sent when it finishes")}</span>
        {onRemove && (
          <button
            type="button"
            onClick={() => onRemove(message.id)}
            className="font-medium text-muted-foreground underline-offset-2 transition hover:text-danger hover:underline"
          >
            {t("Remove")}
          </button>
        )}
      </p>
    </div>
  );
}

/** On /v2 (box=pill), the bot the chat belongs to: its face replaces Stackee's sparkle, and the chat
 * names who is talking (the lead, the bot, you). */
export const ChatFace = createContext<{ color: string; icon?: Icon; character?: string; name?: string } | null>(null);

export function Avatar() {
  const face = useContext(ChatFace);
  if (face) return <OrbFace color={face.color} character={face.character} state="idle" size={28} />;
  return (
    <span className="grid size-7 shrink-0 place-items-center rounded-full bg-gradient-to-br from-primary to-sky-400 text-white shadow-[0_4px_12px_-4px_rgba(34,102,212,0.6)]">
      <Sparkle size={13} weight="fill" />
    </span>
  );
}

export function LiveDot() {
  return (
    <span className="relative flex size-2">
      <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary opacity-60" />
      <span className="relative inline-flex size-2 rounded-full bg-primary" />
    </span>
  );
}

function KindIcon({ name }: { name: string }) {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "pdf") return <FilePdf size={20} />;
  if (["txt", "md", "csv", "json", "log", "docx", "pptx"].includes(ext)) return <FileText size={20} />;
  return <FileIcon size={20} />;
}

/** A team's bots by key and name, read once per team and shared by every message that needs it. */
const botNames = new Map<string, Promise<Record<string, string>>>();
function useBotNames(projectId?: string): Record<string, string> {
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!projectId) return;
    if (!botNames.has(projectId))
      botNames.set(
        projectId,
        api
          .getProject(projectId)
          .then((d) => Object.fromEntries((d.bots ?? []).map((b) => [b.key, b.name])))
          .catch(() => ({})),
      );
    let live = true;
    botNames.get(projectId)!.then((found) => live && setNames(found));
    return () => {
      live = false;
    };
  }, [projectId]);
  return names;
}

/** The files sent with a message: images as thumbnails (open full size), other files as chips.
 *  Reference documents (an earlier bot's finished work the lead attached) open that bot's output. */
export function MessageFiles({
  files,
  projectId,
  urlOf,
}: {
  files: ChatFile[];
  projectId?: string;
  /** Where a file is shown from, when it isn't a project's chat file (the Chief's). */
  urlOf?: (file: string) => string;
}) {
  const t = useT();
  // Who made a document, by the bot's name: older messages kept a bot's internal key ("agent-...").
  const names = useBotNames(files.some((f) => isReference(f) && f.from?.startsWith("agent-")) ? projectId : undefined);
  if (!files.length || (!projectId && !urlOf)) return null;
  // The lead can attach the same document twice to one message (two tasks citing one report): show it once.
  const shown = files
    .filter((f, i) => files.findIndex((g) => g.file === f.file) === i)
    .map((f) => (isReference(f) && f.from && names[f.from] ? { ...f, from: names[f.from] } : f));
  return (
    <div className="flex max-w-[85%] flex-wrap justify-end gap-2">
      {shown.map((f) => {
        if (isReference(f))
          return (
            <a
              key={f.file}
              href={`/projects/${projectId}/${f.stage}?embed=1&view=output`}
              target="_blank"
              rel="noreferrer"
              title={t("{name}, from {from} ({file})", { name: f.name, from: f.from ?? "", file: f.file })}
              className="flex max-w-[260px] items-center gap-2 rounded-lg border bg-card px-3 py-2 text-xs shadow-xs transition hover:bg-accent"
            >
              <FileText size={18} className="shrink-0 text-muted-foreground" />
              <span className="min-w-0">
                <span className="block truncate font-medium">{f.name}</span>
                <span className="block truncate text-[10px] text-muted-foreground">{t("Reference · from {from}", { from: f.from ?? "" })}</span>
              </span>
            </a>
          );
        const url = urlOf ? urlOf(f.file) : api.chatFileUrl(projectId ?? "", f.file);
        return f.kind === "image" ? (
          <a key={f.file} href={url} target="_blank" rel="noreferrer" title={f.name} className="block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={url}
              alt={f.name}
              className="h-24 max-w-[200px] rounded-xl border border-line object-cover transition hover:opacity-90"
            />
          </a>
        ) : (
          <a
            key={f.file}
            href={url}
            target="_blank"
            rel="noreferrer"
            className="flex max-w-[220px] items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-xs text-ink transition hover:border-primary"
          >
            <span className="shrink-0 text-muted-foreground">
              <KindIcon name={f.name} />
            </span>
            <span className="truncate font-medium">{f.name}</span>
          </a>
        );
      })}
    </div>
  );
}

/** A bot's words on /v2: a grey bubble on the left (prose's own outer margins dropped). */
// The bot's answers are washed with its own colour (--bot-tint, set where the bot's messages are drawn),
// as in the team chat, so they never look like the lead's task above them.
const BOT_BUBBLE = `${THEIRS} bg-[color-mix(in_srgb,var(--bot-tint,#64748b)_11%,transparent)] text-ink [&>*:first-child]:mt-0 [&>*:last-child]:mb-0`;
/** Sets the bot's colour for the bubbles inside. */
const botTint = (color?: string) => (color ? ({ "--bot-tint": color } as React.CSSProperties) : undefined);

/** The reply being written: its work so far folded into one line, the answer streaming under it. */
function LiveReply({ steps, status, label: heading }: { steps: ReplyStep[]; status: string; label?: string }) {
  const t = useT();
  const split = splitReply(steps, true);
  const { work, answer } = split;
  const label = heading ?? split.label;
  const face = useContext(ChatFace);
  const bubble = face ? BOT_BUBBLE : "";
  if (face) {
    // As the team chat shows a bot at work: its name, then a bubble with what it's doing right now
    // (its latest note or tool), the answer as it's written, and the steps so far folded under it.
    const tools = work.filter((s): s is Extract<ReplyStep, { t: "tool" }> => s.t === "tool");
    const notes = work.filter((s): s is Extract<ReplyStep, { t: "text" }> => s.t === "text" && !!s.text.trim());
    const last = work[work.length - 1];
    const now =
      last?.t === "tool"
        ? describeTool(last.name, last.summary, t).text
        : notes.length
          ? notes[notes.length - 1].text.replace(/[*_`#>]/g, "").replace(/\s+/g, " ").trim()
          : tools.length
            ? describeTool(tools[tools.length - 1].name, tools[tools.length - 1].summary, t).text
            : t("Getting started");
    return (
      <div className="flex items-end gap-2" aria-live="polite" style={botTint(face.color)}>
        <span className="shrink-0">
          <Avatar />
        </span>
        <div className="min-w-0 flex-1 space-y-1.5">
          {face.name && (
            <p className="pl-3 text-[11px] font-semibold" style={{ color: face.color }}>
              {face.name}
            </p>
          )}
          {label && (
            <div className={`prose-doc text-sm ${bubble}`}>
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{label}</ReactMarkdown>
            </div>
          )}
          {answer ? (
            <div className={`prose-doc text-sm ${bubble}`}>
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{answer}</ReactMarkdown>
            </div>
          ) : (
            <p className={`${THEIRS} flex items-center gap-2 bg-[color-mix(in_srgb,var(--bot-tint,#64748b)_11%,transparent)] text-muted-foreground`}>
              <CircleNotch size={13} className="shrink-0 animate-spin" />
              <span className="line-clamp-2 min-w-0 break-words">{now}</span>
            </p>
          )}
          {work.length > 0 && (
            <div className="pl-3">
              <StepsFold steps={work} live status={answer ? t("Writing the answer...") : status} />
            </div>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="flex gap-3">
      <span className="shrink-0">
        <Avatar />
      </span>
      <div className="min-w-0 flex-1 space-y-2 pt-1" aria-live="polite">
        {label && (
          <div className={`prose-doc text-sm ${bubble}`}>
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{label}</ReactMarkdown>
          </div>
        )}
        <StepsFold steps={work} live status={answer ? t("Writing the answer...") : status} />
        {answer && (
          <div className={`prose-doc text-sm ${bubble}`}>
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{answer}</ReactMarkdown>
          </div>
        )}
      </div>
    </div>
  );
}

function ChatMessage({
  role,
  text,
  files = [],
  steps = [],
  projectId,
  author,
  fresh = false,
}: {
  role: Message["role"];
  text: string;
  files?: ChatFile[];
  steps?: ReplyStep[];
  projectId?: string;
  author?: Message["author"];
  /** Just came in: it pops up (what was there on opening stays still). */
  fresh?: boolean;
}) {
  const t = useT();
  const tText = useTText();
  const face = useContext(ChatFace);
  const pop = popClass(fresh, role === "user" && author !== "lead");
  const beat = useBeat(fresh);

  if (role === "user" && face && author === "lead" && projectId) {
    // The lead handing the bot a task: on the left, named, in the lead's own colour (the bot answers in its own).
    const { brief, request, instructions } = leadBrief(text);
    // "to {name}": the bot's name keeps its colour wherever the language puts it.
    const [toBefore, toAfter = ""] = t("to {name}").split("{name}");
    return (
      <div className={`flex items-end gap-2 ${pop}`}>
        <span className="shrink-0">
          <LeadOrb projectId={projectId} size={28} />
        </span>
        <div className="min-w-0 max-w-[calc(100%-2.25rem)] flex-1 space-y-1">
          <p className="pl-3 text-[11px] text-muted-foreground">
            <span className="font-medium">{t("Stackee lead")}</span>
            {face.name ? <> {toBefore}<span className="font-medium" style={{ color: face.color }}>{face.name}</span>{toAfter}</> : null}
          </p>
          <LeadTask brief={brief} request={request} instructions={instructions} color={leadColor(projectId)} />
          <MessageFiles files={files} projectId={projectId} />
        </div>
      </div>
    );
  }
  if (role === "user" && face) {
    // On /v2, as in a messaging app: your message on the right, in a dark bubble.
    return (
      <div className={`flex flex-col items-end gap-1.5 ${pop}`}>
        <MessageFiles files={files} projectId={projectId} />
        {text.trim() && <div className={MINE}>{text}</div>}
      </div>
    );
  }
  if (role === "user") {
    return (
      <div className={`flex flex-col items-end gap-1.5 ${pop}`}>
        {face && <p className="text-[11px] font-semibold text-ink">{t("You")}</p>}
        <MessageFiles files={files} projectId={projectId} />
        <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-accent px-4 py-2.5 text-sm leading-relaxed text-ink">
          {text}
        </div>
      </div>
    );
  }
  if (role === "error" && text.startsWith("Stopped.")) {
    // The owner pressed Stop: a calm note, not an error.
    return (
      <div className={`flex items-center gap-2.5 rounded-2xl bg-surface-2 px-4 py-2.5 text-sm text-muted-foreground ${pop}`}>
        <Square size={12} weight="fill" className="shrink-0 text-faint" />
        <span className="break-words leading-relaxed">{tText(text)}</span>
      </div>
    );
  }
  if (role === "error") {
    return (
      <div className={`flex gap-2.5 rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger ${pop}`}>
        <WarningCircle size={18} className="mt-0.5 shrink-0" />
        <span className="break-words leading-relaxed">{tText(text)}</span>
      </div>
    );
  }
  // Replies saved with their steps: the work folds away under "Took N steps", the answer stays open.
  // Older replies (saved before steps were kept) show as they were.
  const reply = steps.length ? splitReply(steps) : null;
  // On /v2 the answer sits in a bubble, as in a messaging app, with the bot's face at its foot.
  const bubble = face ? BOT_BUBBLE : "";
  return (
    <div className={`${face ? "flex items-end gap-2" : "flex gap-3"} ${pop}`} style={botTint(face?.color)}>
      <span className="shrink-0">
        <Avatar />
      </span>
      {reply ? (
        <div className={`min-w-0 flex-1 space-y-2 ${face ? "" : "pt-0.5"}`}>
          {face?.name && (
            <p className="pl-3 text-[11px] font-semibold" style={{ color: face.color }}>
              {face.name}
            </p>
          )}
          {reply.label && (
            <div className={`prose-doc text-sm ${bubble}`}>
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{reply.label}</ReactMarkdown>
            </div>
          )}
          <StepsFold steps={reply.work} />
          {reply.answer && (
            <div className={`prose-doc text-sm ${bubble}`} style={reply.label ? beat(1) : undefined}>
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{reply.answer}</ReactMarkdown>
            </div>
          )}
          <ReplyImages steps={steps} projectId={projectId} style={beat(reply.label && reply.answer ? 2 : 1)} />
        </div>
      ) : (
        <div className={`min-w-0 flex-1 ${face ? "" : "prose-doc pt-0.5 text-sm"}`}>
          {face?.name && (
            <p className="not-prose mb-1 pl-3 text-[11px] font-semibold" style={{ color: face.color }}>
              {face.name}
            </p>
          )}
          {face ? (
            <div className={`prose-doc text-sm ${bubble}`}>
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown>
            </div>
          ) : (
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown>
          )}
        </div>
      )}
    </div>
  );
}

/** The lead's task in the bot's chat: its title, a few lines, then the rest (and your request) under Full task. */
function LeadTask({
  brief,
  request,
  instructions,
  color,
}: {
  brief: string;
  request: string | null;
  instructions: boolean;
  /** The lead's colour: its task is washed with it, apart from the bot's answers. */
  color: string;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const head = brief.match(/^Your task from the Stackee lead:\s*(.+)\n?/);
  const title = head ? head[1].trim() : null;
  const body = (head ? brief.slice(head[0].length) : brief).trim();
  const more = body.length > 200 || !!request;
  return (
    <div className={`${THEIRS} text-ink`} style={{ background: `color-mix(in srgb, ${color} 11%, transparent)` }}>
      {title && <p className="font-semibold">{title}</p>}
      {body && <p className={`whitespace-pre-wrap break-words ${title ? "mt-1" : ""} ${more && !open ? "line-clamp-3 text-muted-foreground" : ""}`}>{body}</p>}
      {open && request && (
        <div className="mt-3 border-l-2 border-line-strong pl-3 text-muted-foreground">
          <p className="mb-0.5 text-[11px] font-medium text-ink">{t("Your request")}</p>
          <p className="whitespace-pre-wrap break-words">{request}</p>
        </div>
      )}
      {instructions && <p className="mt-2 border-t border-line pt-2 text-[11px] text-muted-foreground">{t("With your instructions for this bot")}</p>}
      {more && (
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className="mt-1.5 inline-flex items-center gap-1 text-[12px] font-medium text-muted-foreground transition hover:text-ink"
        >
          {open ? t("Show less") : t("Full task")}
          <CaretDown size={10} weight="bold" className={`transition ${open ? "rotate-180" : ""}`} />
        </button>
      )}
    </div>
  );
}

/**
 * The lead's message to a bot, in parts: the task itself, the owner's own words it was planned from
 * (<owner-request>, lead.py REQUEST_TAG), and whether it carries the owner's instructions for the bot
 * (<owner-instructions-for-you>, added once by _run_bot). The tags are for the bot, not the chat.
 */
function leadBrief(text: string): { brief: string; request: string | null; instructions: boolean } {
  let rest = text;
  const at = rest.indexOf("<owner-instructions-for-you>");
  const instructions = at >= 0;
  if (instructions) rest = rest.slice(0, at);
  let request: string | null = null;
  const found = rest.match(/<owner-request>([\s\S]*?)(?:<\/owner-request>|$)/);
  if (found && found.index !== undefined) {
    // Its first line tells the bot what the quote is; the chat says "Your request" instead.
    request = found[1].replace(/^\s*The owner's message[^\n]*\n/, "").trim() || null;
    rest = rest.slice(0, found.index);
  }
  return { brief: rest.trimEnd(), request, instructions };
}
