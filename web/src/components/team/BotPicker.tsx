"use client";

import { Check, DotsSixVertical, MagnifyingGlass, Plus, Trash, X } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AGENT_ICONS, type AgentView } from "./agents";
import type { SavedAgent } from "./library";
import { OrbFace } from "./Orb";
import { DRAG_TYPE, type DropItem } from "./TeamCanvas";

/**
 * Every bot you can put on this project's team, in a panel on the right: drag one onto the
 * canvas (or press +), then connect it. The canvas stays usable while it's open.
 */
export default function BotPicker({
  bots,
  onTeam,
  saved,
  onAdd,
  onCreate,
  onDelete,
  onClose,
}: {
  /** This project's bots: Gagesite's five and the ones you added. */
  bots: AgentView[];
  onTeam: Set<string>;
  saved: SavedAgent[];
  onAdd: (item: DropItem) => void;
  onCreate: () => void;
  /** Deletes a bot you added to this project (not one of Gagesite's). */
  onDelete: (key: string) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const match = (text: string) => text.toLowerCase().includes(q.trim().toLowerCase());
  const builtIn = bots.filter((b) => !b.custom && match(`${b.look.name} ${b.look.does}`));
  const own = bots.filter((b) => b.custom && match(`${b.look.name} ${b.look.does}`));
  const library = saved.filter((s) => match(`${s.name} ${s.does}`));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <aside
      className="absolute inset-y-0 right-0 z-30 flex w-[340px] max-w-full flex-col border-l border-line bg-surface shadow-[-24px_0_48px_-30px_rgba(14,27,44,0.45)]"
      style={{ animation: "panel-in 220ms cubic-bezier(.2,.8,.2,1)" }}
      aria-label="Add bots"
    >
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-line pl-4 pr-2">
        <p className="text-sm font-semibold">Add bots</p>
        <button type="button" onClick={onClose} className="grid size-8 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-ink" aria-label="Close">
          <X size={14} />
        </button>
      </header>
      <div className="space-y-2 border-b border-line p-3">
        <label className="flex h-8 items-center gap-2 rounded-md border border-line px-2.5 focus-within:border-accent">
          <MagnifyingGlass size={14} className="text-faint" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search bots" className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-faint" />
        </label>
        <button
          type="button"
          onClick={onCreate}
          className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-line-strong text-[13px] font-medium text-muted transition hover:border-accent hover:text-accent-ink"
        >
          <Plus size={13} weight="bold" /> Create a new bot
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-3">
        <Group title="Gagesite bots" count={builtIn.length}>
          {builtIn.map((b) => (
            <Row
              key={b.stage.key}
              item={{ kind: "bot", key: b.stage.key }}
              name={b.look.name}
              does={b.look.does}
              face={<OrbFace color={b.look.color} icon={b.look.icon} state="idle" size={34} />}
              added={onTeam.has(b.stage.key)}
              onAdd={onAdd}
            />
          ))}
        </Group>
        {own.length > 0 && (
          <Group title="Made for this project" count={own.length}>
            {own.map((b) => (
              <Row
                key={b.stage.key}
                item={{ kind: "bot", key: b.stage.key }}
                name={b.look.name}
                does={b.look.does}
                face={<OrbFace color={b.look.color} icon={b.look.icon} state="idle" size={34} />}
                added={onTeam.has(b.stage.key)}
                onAdd={onAdd}
                onDelete={onTeam.has(b.stage.key) ? undefined : () => onDelete(b.stage.key)}
              />
            ))}
          </Group>
        )}
        <Group
          title="Your saved bots"
          count={library.length}
          action={
            <Link href="/bots" className="text-xs font-medium text-accent hover:underline">
              Manage
            </Link>
          }
        >
          {library.length ? (
            library.map((s) => (
              <Row
                key={s.id}
                item={{ kind: "saved", id: s.id }}
                name={s.name}
                does={s.does}
                face={<OrbFace color={s.color} icon={AGENT_ICONS[s.icon] ?? AGENT_ICONS.sparkle} state="idle" size={34} />}
                onAdd={onAdd}
              />
            ))
          ) : (
            <p className="rounded-md bg-surface-2/70 px-3 py-2.5 text-xs text-muted">
              None yet. Open a bot&apos;s settings and press Save to Bots to reuse it in any project.
            </p>
          )}
        </Group>
      </div>
      <p className="border-t border-line px-4 py-2.5 text-[11px] leading-snug text-faint">
        Drag a bot onto the canvas, then drag from the lead&apos;s dot (or another bot&apos;s) to it to hand it work.
      </p>
    </aside>
  );
}

function Group({ title, count, action, children }: { title: string; count: number; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-1.5 flex items-center justify-between px-1">
        <p className="text-xs font-medium text-muted">
          {title} <span className="font-mono text-faint">{count}</span>
        </p>
        {action}
      </div>
      <ul className="space-y-1">{children}</ul>
    </section>
  );
}

function Row({
  item,
  name,
  does,
  face,
  added,
  onAdd,
  onDelete,
}: {
  item: DropItem;
  name: string;
  does: string;
  face: React.ReactNode;
  added?: boolean;
  onAdd: (item: DropItem) => void;
  onDelete?: () => void;
}) {
  return (
    <li
      draggable={!added}
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(item));
        e.dataTransfer.setData("text/plain", name);
        e.dataTransfer.effectAllowed = "copy";
      }}
      className={`group flex items-center gap-2.5 rounded-lg border px-2 py-2 transition ${
        added ? "border-transparent bg-surface-2/50" : "cursor-grab border-line bg-surface hover:border-line-strong hover:shadow-sm active:cursor-grabbing"
      }`}
    >
      <DotsSixVertical size={14} className={added ? "text-transparent" : "text-faint"} />
      {face}
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-[13px] font-medium ${added ? "text-muted" : ""}`}>{name}</span>
        <span className="block truncate text-xs text-muted">{does}</span>
      </span>
      {added ? (
        <span className="inline-flex items-center gap-1 pr-1 text-[11px] text-faint">
          <Check size={11} weight="bold" /> On the team
        </span>
      ) : (
        <span className="flex items-center gap-0.5">
          {onDelete && (
            <button type="button" onClick={onDelete} aria-label={`Delete ${name}`} className="grid size-7 place-items-center rounded-md text-faint opacity-0 hover:bg-danger-soft hover:text-danger group-hover:opacity-100">
              <Trash size={13} />
            </button>
          )}
          <button type="button" onClick={() => onAdd(item)} aria-label={`Add ${name} to the team`} className="grid size-7 place-items-center rounded-md text-muted hover:bg-accent-soft hover:text-accent-ink">
            <Plus size={14} weight="bold" />
          </button>
        </span>
      )}
    </li>
  );
}
