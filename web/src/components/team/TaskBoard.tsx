"use client";

import { ChatCircleDots, CircleNotch, Warning, X } from "@phosphor-icons/react";
import { LayoutGroup, motion } from "motion/react";
import { useState } from "react";
import { SPRING } from "@/components/ui/motion";
import { btn } from "@/components/ui/table";
import type { LeadTask } from "@/lib/api";

type Who = (key: string) => { name: string; color: string };

const COLUMNS: { id: string; title: string; has: LeadTask["status"][]; empty: string }[] = [
  { id: "todo", title: "To do", has: ["todo"], empty: "Nothing waiting." },
  { id: "doing", title: "In progress", has: ["doing", "waiting", "failed"], empty: "No bot is working on a task." },
  { id: "done", title: "Done", has: ["done"], empty: "Finished tasks show here." },
];
const DONE_SHOWN = 12;

function ago(iso: string | null): string {
  if (!iso) return "";
  const at = new Date(iso.endsWith("Z") || iso.includes("+") ? iso : `${iso}Z`).getTime();
  const min = Math.round((Date.now() - at) / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min}m ago`;
  const h = Math.round(min / 60);
  return h < 24 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
}

/** The lead's tasks for the bots, as a board: To do, In progress, Done. */
export default function TaskBoard({
  tasks,
  who,
  onOpenBot,
  onLead,
  onCancel,
}: {
  tasks: LeadTask[];
  who: Who;
  onOpenBot: (key: string) => void;
  onLead: () => void;
  onCancel: (id: number) => Promise<void>;
}) {
  const [allDone, setAllDone] = useState(false);

  if (!tasks.length)
    return (
      <div className="mx-auto mt-16 max-w-md text-center">
        <h2 className="text-base font-semibold">No tasks yet</h2>
        <p className="mt-1.5 text-sm text-muted">
          Tell the lead what you want. It splits the work into small tasks, gives each to the right bot, and you follow them here.
        </p>
        <button type="button" onClick={onLead} className={`${btn.primary} mt-4`}>
          <ChatCircleDots size={14} weight="fill" /> Message the lead
        </button>
      </div>
    );

  return (
    <LayoutGroup>
    <div className="grid min-h-0 gap-3 md:grid-cols-3">
      {COLUMNS.map((col) => {
        let list = tasks.filter((t) => col.has.includes(t.status));
        // Newest finished first; the others in the order the lead works through them.
        if (col.id === "done") list = [...list].sort((a, b) => (b.finished_at ?? "").localeCompare(a.finished_at ?? ""));
        else list = [...list].sort((a, b) => a.position - b.position);
        const hidden = col.id === "done" && !allDone ? Math.max(0, list.length - DONE_SHOWN) : 0;
        if (hidden) list = list.slice(0, DONE_SHOWN);
        const count = tasks.filter((t) => col.has.includes(t.status)).length;
        return (
          <section key={col.id} className="flex min-h-0 flex-col rounded-lg border border-line bg-surface-2/50" aria-label={col.title}>
            <header className="flex items-center gap-2 px-3 py-2.5">
              <h2 className="text-[13px] font-semibold">{col.title}</h2>
              <span className="rounded bg-surface px-1.5 font-mono text-[11px] tabular-nums text-muted">{count}</span>
            </header>
            <ol className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-2 pb-2">
              {list.length === 0 && <li className="px-1.5 py-3 text-xs text-faint">{col.empty}</li>}
              {list.map((t) => (
                <Card key={t.id} task={t} who={who} onOpenBot={onOpenBot} onCancel={onCancel} />
              ))}
              {hidden > 0 && (
                <li>
                  <button type="button" onClick={() => setAllDone(true)} className="w-full rounded-md py-1.5 text-xs font-medium text-muted hover:bg-surface hover:text-ink">
                    Show {hidden} more
                  </button>
                </li>
              )}
            </ol>
          </section>
        );
      })}
    </div>
    </LayoutGroup>
  );
}

function Card({ task, who, onOpenBot, onCancel }: { task: LeadTask; who: Who; onOpenBot: (key: string) => void; onCancel: (id: number) => Promise<void> }) {
  const bot = who(task.bot);
  const [busy, setBusy] = useState(false);
  const badge =
    task.status === "doing"
      ? { text: "Working", cls: "bg-accent-soft text-accent-ink", icon: <CircleNotch size={10} className="animate-spin" /> }
      : task.status === "waiting"
        ? { text: task.note === "Ready for your review" ? "Review" : "Needs you", cls: "bg-[#fdf3e4] text-[#94570f]", icon: <Warning size={10} weight="bold" /> }
        : task.status === "failed"
          ? { text: "Stopped", cls: "bg-danger-soft text-danger", icon: <Warning size={10} weight="bold" /> }
          : null;
  const when = task.status === "done" ? ago(task.finished_at) : task.status === "todo" ? ago(task.created_at) : ago(task.started_at);

  return (
    <motion.li
      layout
      layoutId={`task-${task.id}`}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={SPRING}
      className="lift group rounded-md border border-line bg-surface px-3 py-2.5"
    >
      <div className="flex items-start gap-2">
        <p className={`min-w-0 flex-1 text-[13px] font-medium leading-snug ${task.status === "done" ? "text-muted" : "text-ink"}`} title={task.detail}>
          {task.title}
        </p>
        {task.status === "todo" && (
          <button
            type="button"
            aria-label={`Remove "${task.title}"`}
            title="Remove"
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
      {task.note && task.status !== "done" && <p className="mt-1 text-xs text-muted">{task.note}</p>}
      <div className="mt-2 flex items-center gap-2">
        <button type="button" onClick={() => onOpenBot(task.bot)} className="inline-flex min-w-0 items-center gap-1.5 text-xs text-muted hover:text-ink">
          <span className="size-2 shrink-0 rounded-full" style={{ background: bot.color }} />
          <span className="truncate">{bot.name}</span>
        </button>
        {badge && (
          <span className={`inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-px text-[10px] font-medium ${badge.cls}`}>
            {badge.icon}
            {badge.text}
          </span>
        )}
        <span className="ml-auto shrink-0 font-mono text-[10px] tabular-nums text-faint">{when}</span>
      </div>
    </motion.li>
  );
}
