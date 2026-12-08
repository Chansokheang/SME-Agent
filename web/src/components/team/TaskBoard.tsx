"use client";

import { ChatCircleDots, CircleNotch, Clock, SealCheck, Warning, X } from "@phosphor-icons/react";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { useState } from "react";
import { SPRING } from "@/components/ui/motion";
import { btn } from "@/components/ui/kit";
import type { LeadTask } from "@/lib/api";
import { useT, useTText } from "@/lib/i18n";
import { localNames } from "./agents";

type Who = (key: string) => { name: string; color: string };

/** A bot on the team that has no task yet: shown in To do as what comes next. */
export interface UpNext {
  key: string;
  /** The bots it starts after (names), from the wiring. */
  after: string[];
}

const COLUMNS: { id: string; title: string; dot: string; has: LeadTask["status"][]; empty: string }[] = [
  { id: "todo", title: "To do", dot: "#94a3b8", has: ["todo"], empty: "Nothing waiting." },
  { id: "doing", title: "In progress", dot: "#2266d4", has: ["doing"], empty: "No bot is working right now." },
  { id: "you", title: "Needs you", dot: "#d97706", has: ["waiting", "failed"], empty: "Nothing for you to check." },
  { id: "done", title: "Done", dot: "#1c9b62", has: ["done"], empty: "Finished tasks land here." },
];
const DONE_SHOWN = 12;

function ago(iso: string | null, t: (text: string, vars?: Record<string, number>) => string): string {
  if (!iso) return "";
  const at = new Date(iso.endsWith("Z") || iso.includes("+") ? iso : `${iso}Z`).getTime();
  const min = Math.round((Date.now() - at) / 60000);
  if (min < 1) return t("just now");
  if (min < 60) return t("{n}m ago", { n: min });
  const h = Math.round(min / 60);
  return h < 24 ? t("{n}h ago", { n: h }) : t("{n}d ago", { n: Math.round(h / 24) });
}

/**
 * The lead's tasks for the bots, as a board: To do (with the bots still to come), In progress,
 * Needs you (a review or an answer) and Done.
 */
export default function TaskBoard({
  tasks,
  upNext = [],
  who,
  onOpenBot,
  onLead,
  onCancel,
  compact = false,
}: {
  tasks: LeadTask[];
  /** In a side panel: one column, and only the lists that have something. */
  compact?: boolean;
  upNext?: UpNext[];
  who: Who;
  onOpenBot: (key: string) => void;
  onLead: () => void;
  onCancel: (id: number) => Promise<void>;
}) {
  const t = useT();
  const [allDone, setAllDone] = useState(false);

  if (!tasks.length && !upNext.length)
    return (
      <div className="mx-auto mt-16 max-w-md text-center">
        <h2 className="text-base font-semibold">{t("No tasks yet")}</h2>
        <p className="mt-1.5 text-sm text-muted-foreground">
          {t("Tell the lead what you want. It splits the work into small tasks, gives each to the right bot, and you follow them here.")}
        </p>
        <button type="button" onClick={onLead} className={`${btn.primary} mt-4`}>
          <ChatCircleDots size={14} weight="fill" /> {t("Message the lead")}
        </button>
      </div>
    );

  const done = tasks.filter((task) => task.status === "done").length;
  const total = tasks.filter((task) => task.status !== "failed").length + upNext.length;

  return (
    <div className="mx-auto max-w-[1400px]">
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="text-sm text-muted-foreground">
          {t("{done} of {total} done", { done, total })}
        </p>
        <div className="h-1.5 min-w-[160px] max-w-[320px] flex-1 overflow-hidden rounded-full bg-surface-2" aria-hidden>
          <motion.div
            className="h-full rounded-full bg-[#1c9b62]"
            initial={false}
            animate={{ width: `${total ? (done / total) * 100 : 0}%` }}
            transition={SPRING}
          />
        </div>
      </div>

      <LayoutGroup>
        <div className={`grid items-start gap-3 ${compact ? "" : "md:grid-cols-2 xl:grid-cols-4"}`}>
          {COLUMNS.map((col) => {
            let list = tasks.filter((task) => col.has.includes(task.status));
            // Newest finished first; the others in the order the lead works through them.
            if (col.id === "done") list = [...list].sort((a, b) => (b.finished_at ?? "").localeCompare(a.finished_at ?? ""));
            else list = [...list].sort((a, b) => a.position - b.position);
            const count = list.length + (col.id === "todo" ? upNext.length : 0);
            const hidden = col.id === "done" && !allDone ? Math.max(0, list.length - DONE_SHOWN) : 0;
            if (hidden) list = list.slice(0, DONE_SHOWN);
            if (compact && count === 0) return null;
            return (
              <section key={col.id} className={`flex flex-col rounded-xl border border-line bg-surface-2/40 ${compact ? "" : "min-h-[180px]"}`} aria-label={t(col.title)}>
                <header className="flex h-11 items-center gap-2 border-b border-line/70 px-3.5">
                  <span className="size-2 rounded-full" style={{ background: col.dot }} aria-hidden />
                  <h2 className="text-[11.5px] font-semibold">{t(col.title)}</h2>
                  <span className="ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-surface px-1.5 text-[10px] font-medium tabular-nums text-muted-foreground">
                    {count}
                  </span>
                </header>
                <ol className="flex-1 space-y-2 p-2.5">
                  <AnimatePresence initial={false}>
                    {list.map((task) => (
                      <Card key={task.id} task={task} who={who} onOpenBot={onOpenBot} onCancel={onCancel} />
                    ))}
                    {col.id === "todo" &&
                      upNext.map((u) => <Upcoming key={`next-${u.key}`} item={u} who={who} onOpenBot={onOpenBot} />)}
                  </AnimatePresence>
                  {count === 0 && <li className="px-1 py-6 text-center text-xs text-faint">{t(col.empty)}</li>}
                  {hidden > 0 && (
                    <li>
                      <button
                        type="button"
                        onClick={() => setAllDone(true)}
                        className="w-full rounded-md py-1.5 text-xs font-medium text-muted-foreground hover:bg-surface hover:text-ink"
                      >
                        {t("Show {n} more", { n: hidden })}
                      </button>
                    </li>
                  )}
                </ol>
              </section>
            );
          })}
        </div>
      </LayoutGroup>
    </div>
  );
}

function BotTag({ name, color, onClick }: { name: string; color: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground transition hover:text-ink">
      <span className="size-2 shrink-0 rounded-full" style={{ background: color }} />
      <span className="truncate">{name}</span>
    </button>
  );
}

function Card({ task, who, onOpenBot, onCancel }: { task: LeadTask; who: Who; onOpenBot: (key: string) => void; onCancel: (id: number) => Promise<void> }) {
  const t = useT();
  const tText = useTText();
  const bot = who(task.bot);
  const [busy, setBusy] = useState(false);
  const badge =
    task.status === "doing"
      ? { text: t("Working"), cls: "bg-accent text-accent-foreground", icon: <CircleNotch size={10} className="animate-spin" /> }
      : task.status === "waiting"
        ? task.note === "Ready for your review"
          ? { text: t("Review"), cls: "bg-[#fdf3e4] text-[#94570f]", icon: <SealCheck size={10} weight="bold" /> }
          : { text: t("Needs you"), cls: "bg-[#fdf3e4] text-[#94570f]", icon: <Warning size={10} weight="bold" /> }
        : task.status === "failed"
          ? { text: t("Stopped"), cls: "bg-danger-soft text-danger", icon: <Warning size={10} weight="bold" /> }
          : null;
  const when = task.status === "done" ? ago(task.finished_at, t) : task.status === "todo" ? ago(task.created_at, t) : ago(task.started_at, t);
  // A note that only repeats the badge isn't worth a line.
  const note = task.note && task.status !== "done" && task.note !== "Ready for your review" ? task.note : null;

  return (
    <motion.li
      layout
      layoutId={`task-${task.id}`}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.97 }}
      transition={SPRING}
      className="group relative overflow-hidden rounded-lg border border-line bg-surface px-3.5 py-3 shadow-[0_1px_2px_rgba(14,27,44,0.04)] transition-shadow hover:shadow-[0_8px_22px_-14px_rgba(14,27,44,0.35)]"
    >
      <span className="absolute inset-y-0 left-0 w-[3px]" style={{ background: bot.color }} aria-hidden />
      <div className="flex items-start gap-2">
        <p
          className={`min-w-0 flex-1 break-words text-[11.5px] font-medium leading-snug ${task.status === "done" ? "text-muted-foreground" : "text-ink"}`}
          title={task.detail}
        >
          {localNames(tText(task.title), t)}
        </p>
        {task.status === "todo" && (
          <button
            type="button"
            aria-label={t("Remove \"{title}\"", { title: task.title })}
            title={t("Remove")}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onCancel(task.id);
              } finally {
                setBusy(false);
              }
            }}
            className="grid size-5 shrink-0 place-items-center rounded text-faint opacity-0 transition hover:bg-surface-2 hover:text-ink focus:opacity-100 group-hover:opacity-100"
          >
            <X size={11} />
          </button>
        )}
      </div>
      {note && <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{localNames(tText(note), t)}</p>}
      <div className="mt-2.5 flex items-center gap-2">
        <BotTag name={t(bot.name)} color={bot.color} onClick={() => onOpenBot(task.bot)} />
        {badge && (
          <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${badge.cls}`}>
            {badge.icon}
            {badge.text}
          </span>
        )}
        <span className="ml-auto shrink-0 text-[10px] tabular-nums text-faint">{when}</span>
      </div>
    </motion.li>
  );
}

/** A bot still to come: the lead gives it its task when the bots it starts after are approved. */
function Upcoming({ item, who, onOpenBot }: { item: UpNext; who: Who; onOpenBot: (key: string) => void }) {
  const t = useT();
  const bot = who(item.key);
  return (
    <motion.li
      layout
      layoutId={`next-${item.key}`}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.97 }}
      transition={SPRING}
      className="rounded-lg border border-dashed border-line-strong/80 bg-surface/50 px-3.5 py-3"
    >
      <p className="text-[11.5px] font-medium leading-snug text-muted-foreground">{t("{name}'s turn", { name: t(bot.name) })}</p>
      <p className="mt-1 flex items-center gap-1.5 text-xs text-faint">
        <Clock size={12} />
        {item.after.length
          ? t("Starts after {names}", { names: item.after.map((n) => t(n)).join(` ${t("and")} `) })
          : t("Starts when the lead hands it work")}
      </p>
      <div className="mt-2.5">
        <BotTag name={t(bot.name)} color={bot.color} onClick={() => onOpenBot(item.key)} />
      </div>
    </motion.li>
  );
}
