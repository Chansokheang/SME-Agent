"use client";

import { Check, DotsSixVertical, MagnifyingGlass, Plus, Trash, X } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { AGENT_ICONS, type AgentView, customLook } from "./agents";
import type { SavedAgent } from "./library";
import { OrbFace } from "./Orb";
import { DRAG_TYPE, type DropItem } from "./TeamCanvas";

/**
 * Every bot you can put on this project's team, in a panel on the right: drag one onto the
 * canvas (or press +), then connect it. The canvas stays usable while it's open, so this is a side
 * panel made of shadcn parts rather than a modal Sheet (whose overlay would block the drag).
 */
export default function BotPicker({
  bots,
  onTeam,
  saved,
  onAdd,
  onCreate,
  onDelete,
  onClose,
  hint,
}: {
  /** The line at the bottom (default: how to place and wire a bot on the canvas). */
  hint?: string;
  /** This project's bots: the five website bots and the ones you added. */
  bots: AgentView[];
  onTeam: Set<string>;
  saved: SavedAgent[];
  onAdd: (item: DropItem) => void;
  onCreate: () => void;
  /** Deletes a bot you added to this project (not one of Stackee's). */
  onDelete: (key: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [q, setQ] = useState("");
  // The words as shown (in either language) are searched too.
  const match = (text: string) => `${text} ${text.split("\n").map((w) => t(w)).join(" ")}`.toLowerCase().includes(q.trim().toLowerCase());
  const builtIn = bots.filter((b) => !b.custom && match(`${b.look.name}\n${b.look.does}`));
  const own = bots.filter((b) => b.custom && match(`${b.look.name}\n${b.look.does}`));
  const library = saved.filter((s) => match(`${s.name}\n${s.does}`));
  const ready = useReadyBots().filter((r) => !bots.some((b) => b.stage.key === r.id) && match(`${r.name}\n${r.does}`));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <aside
      className="absolute inset-y-0 right-0 z-30 flex w-[340px] max-w-full flex-col border-l bg-background shadow-lg"
      style={{ animation: "panel-in 220ms cubic-bezier(.2,.8,.2,1)" }}
      aria-label={t("Add bots")}
    >
      <header className="flex h-12 shrink-0 items-center justify-between border-b pl-4 pr-2">
        <p className="text-sm font-medium">{t("Add bots")}</p>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label={t("Close")}>
          <X size={14} />
        </Button>
      </header>
      <div className="space-y-2 border-b p-3">
        <label className="relative flex items-center">
          <MagnifyingGlass size={14} className="pointer-events-none absolute left-2.5 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search bots")} aria-label={t("Search bots")} className="pl-8" />
        </label>
        <Button variant="outline" onClick={onCreate} className="w-full border-dashed text-muted-foreground">
          <Plus size={13} weight="bold" /> {t("Create a new bot")}
        </Button>
      </div>

      <ScrollArea className="min-h-0 flex-1">
      <div className="space-y-5 p-3">
        {/* The website bots and the developer teams' bots, together: every bot that comes ready to use. */}
        <Group title={t("Ready-made bots")} count={builtIn.length + ready.length}>
          {builtIn.map((b) => (
            <Row
              key={b.stage.key}
              item={{ kind: "bot", key: b.stage.key }}
              name={t(b.look.name)}
              does={t(b.look.does)}
              face={<OrbFace color={b.look.color} character={b.look.character} icon={b.look.icon} state="idle" size={34} />}
              added={onTeam.has(b.stage.key)}
              onAdd={onAdd}
            />
          ))}
          {ready.map((r) => {
            const look = customLook(r);
            return (
              <Row
                key={r.id}
                item={{ kind: "template", template: r.template, id: r.id }}
                name={t(r.name)}
                does={t(r.does)}
                face={<OrbFace color={look.color} character={look.character} icon={look.icon} state="idle" size={34} />}
                onAdd={onAdd}
              />
            );
          })}
        </Group>
        {own.length > 0 && (
          <Group title={t("Made for this team")} count={own.length}>
            {own.map((b) => (
              <Row
                key={b.stage.key}
                item={{ kind: "bot", key: b.stage.key }}
                name={t(b.look.name)}
                does={t(b.look.does)}
                face={<OrbFace color={b.look.color} character={b.look.character} icon={b.look.icon} state="idle" size={34} />}
                added={onTeam.has(b.stage.key)}
                onAdd={onAdd}
                onDelete={onTeam.has(b.stage.key) ? undefined : () => onDelete(b.stage.key)}
              />
            ))}
          </Group>
        )}
        <Group
          title={t("Your saved bots")}
          count={library.length}
          action={
            <Link href="/?view=bots" className="text-xs font-medium text-primary hover:underline">
              {t("Manage")}
            </Link>
          }
        >
          {library.length ? (
            library.map((s) => (
              <Row
                key={s.id}
                item={{ kind: "saved", id: s.id }}
                name={t(s.name)}
                does={t(s.does)}
                face={<OrbFace color={s.color} character={s.character} icon={AGENT_ICONS[s.icon] ?? AGENT_ICONS.sparkle} state="idle" size={34} />}
                onAdd={onAdd}
              />
            ))
          ) : (
            <p className="rounded-lg bg-muted px-3 py-2.5 text-xs text-muted-foreground">
              {t("None yet. Open a bot's settings and press Save to Bots to reuse it in any team.")}
            </p>
          )}
        </Group>
      </div>
      </ScrollArea>
      <p className="border-t px-4 py-2.5 text-[10px] leading-snug text-muted-foreground">
        {hint ?? t("Drag a bot onto the canvas, then drag from the lead's dot (or another bot's) to it to hand it work.")}
      </p>
    </aside>
  );
}

type ReadyBot = { id: string; name: string; does: string; color: string; icon: string; after: string; template: string };

/** The bots of Stackee's developer and GitHub teams, each once, with the template that carries its settings. */
function useReadyBots(): ReadyBot[] {
  const [list, setList] = useState<ReadyBot[]>([]);
  useEffect(() => {
    let live = true;
    api
      .listTemplates()
      .then((all) => {
        const seen = new Map<string, ReadyBot>();
        for (const t of all) if (t.builtin) for (const c of t.custom) if (!seen.has(c.id)) seen.set(c.id, { ...c, template: t.id });
        if (live) setList([...seen.values()]);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return list;
}

function Group({ title, count, action, children }: { title: string; count: number; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-1.5 flex items-center justify-between px-1">
        <p className="text-xs font-medium text-muted-foreground">
          {title}{" "}
          <Badge variant="secondary" className="ml-1 h-4 px-1.5 font-mono text-[10px]">
            {count}
          </Badge>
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
  const t = useT();
  return (
    <li
      draggable={!added}
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(item));
        e.dataTransfer.setData("text/plain", name);
        e.dataTransfer.effectAllowed = "copy";
      }}
      className={`group flex items-center gap-2.5 rounded-lg border px-2 py-2 transition ${
        added ? "border-transparent bg-muted/60" : "cursor-grab bg-card hover:bg-accent/50 hover:shadow-xs active:cursor-grabbing"
      }`}
    >
      <DotsSixVertical size={14} className={added ? "text-transparent" : "text-faint"} />
      {face}
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-[11.5px] font-medium ${added ? "text-muted-foreground" : ""}`}>{name}</span>
        <span className="block truncate text-xs text-muted-foreground">{does}</span>
      </span>
      {added ? (
        <Badge variant="outline" className="gap-1 text-muted-foreground">
          <Check size={11} weight="bold" /> {t("On the team")}
        </Badge>
      ) : (
        <span className="flex items-center gap-0.5">
          {onDelete && (
            <Button variant="ghost" size="icon-sm" onClick={onDelete} aria-label={t("Delete {name}", { name })} className="text-muted-foreground opacity-0 hover:bg-destructive/10 hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100">
              <Trash size={13} />
            </Button>
          )}
          <Button variant="ghost" size="icon-sm" onClick={() => onAdd(item)} aria-label={t("Add {name} to the team", { name })} className="text-muted-foreground">
            <Plus size={14} weight="bold" />
          </Button>
        </span>
      )}
    </li>
  );
}
