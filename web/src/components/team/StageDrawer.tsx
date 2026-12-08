"use client";

import { ChatCircleDots, GearSix, X } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { OrbFace, StateChip } from "./Orb";
import type { AgentView } from "./agents";
import { useT, useTText } from "@/lib/i18n";

export type DrawerTab = "chat" | "settings";

const WIDTH_KEY = "gagesite:panel-width";
const MIN_WIDTH = 380;

/**
 * The right column every chat opens in (a bot's, and the Stackee lead's): docked beside the page,
 * which narrows to make room, instead of sliding over it. The same header for both, and the owner
 * can drag its left edge to make it wider or narrower (remembered on this computer). On a phone it
 * takes the whole screen.
 */
export function DrawerShell({
  label,
  color,
  avatar,
  title,
  chip,
  subtitle,
  actions,
  tabs,
  onClose,
  children,
}: {
  label: string;
  color: string;
  avatar: React.ReactNode;
  title: string;
  chip?: React.ReactNode;
  subtitle: string;
  actions?: React.ReactNode;
  tabs?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const t = useT();
  const [width, setWidth] = useState<number | null>(null);
  const drag = useRef<{ x: number; w: number } | null>(null);
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    const saved = Number(window.localStorage.getItem(WIDTH_KEY));
    if (saved >= MIN_WIDTH) setWidth(saved);
  }, []);

  // Dragging the left edge: wider to the left, never past most of the screen.
  const startDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    drag.current = { x: e.clientX, w: panel.current?.offsetWidth ?? MIN_WIDTH };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onDrag = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const max = Math.max(MIN_WIDTH, window.innerWidth * 0.7);
    setWidth(Math.round(Math.min(max, Math.max(MIN_WIDTH, drag.current.w + drag.current.x - e.clientX))));
  };
  const endDrag = () => {
    if (!drag.current) return;
    drag.current = null;
    if (width) window.localStorage.setItem(WIDTH_KEY, String(width));
  };

  return (
    <aside
      ref={panel}
      aria-label={label}
      // Escape closes the panel when you're in it, not while you type somewhere else on the page.
      onKeyDown={(e) => e.key === "Escape" && !e.defaultPrevented && onClose()}
      className="relative flex min-h-0 shrink-0 flex-col overflow-hidden border-l border-line bg-canvas max-md:fixed max-md:inset-0 max-md:z-50 max-md:!w-full max-md:border-l-0 md:w-[clamp(400px,40vw,680px)]"
      style={{ width: width ?? undefined, animation: "drawer-in 200ms cubic-bezier(.2,.8,.2,1)" }}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t("Drag to resize the panel")}
        onPointerDown={startDrag}
        onPointerMove={onDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={() => {
          setWidth(null);
          window.localStorage.removeItem(WIDTH_KEY);
        }}
        title={t("Drag to resize. Double-click to reset.")}
        className="absolute inset-y-0 -left-1 z-20 w-2 cursor-col-resize transition-colors hover:bg-primary/10 active:bg-primary/20 max-md:hidden"
      />
        <header className="shrink-0 border-b border-line bg-surface" style={{ boxShadow: `inset 0 3px 0 ${color}` }}>
          <div className="flex h-14 items-center gap-3 px-4">
            <span className="grid size-9 shrink-0 place-items-center">{avatar}</span>
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-2">
                <p className="truncate text-[13px] font-semibold leading-tight">{title}</p>
                {chip}
              </div>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">{subtitle}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {actions}
              <button type="button" onClick={onClose} className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-surface-2 hover:text-ink" aria-label={t("Close")}>
                <X size={16} weight="bold" />
              </button>
            </div>
          </div>
          {tabs && (
            <div className="flex h-10 items-end gap-5 px-4" role="tablist">
              {tabs}
            </div>
          )}
        </header>
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </aside>
  );
}

export function DrawerTabButton({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`inline-flex h-10 items-center gap-1.5 border-b-2 text-[11.5px] font-medium transition ${
        active ? "border-ink text-ink" : "border-transparent text-muted-foreground hover:text-ink"
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

/**
 * A bot's right column: its own chat (the stage's page) and its settings in tabs, beside the team
 * without leaving it. Approval isn't here: the Stackee lead asks for it.
 */
export default function StageDrawer({
  projectId,
  agent,
  tab,
  onTab,
  settings,
  actions,
  onClose,
}: {
  projectId: string;
  agent: AgentView;
  tab: DrawerTab;
  onTab: (tab: DrawerTab) => void;
  settings: React.ReactNode;
  /** The bot's actions (save to Bots, reset, take off the team), in the header. */
  actions?: React.ReactNode;
  onClose: () => void;
}) {
  const t = useT();
  const tText = useTText();
  const { look, stage } = agent;
  // A bot you made has its chat once the team with it is saved on the server.
  const hasChat = !agent.custom || stage.implemented;
  const shown: DrawerTab = hasChat ? tab : "settings";

  return (
    <DrawerShell
      label={t(look.name)}
      color={look.color}
      avatar={<OrbFace color={look.color} character={look.character} icon={look.icon} state={agent.state} size={34} />}
      title={t(look.name)}
      chip={<StateChip state={agent.state} color={look.color} />}
      subtitle={t("{what} · reports to the Stackee lead", { what: agent.custom ? look.does : tText(stage.title) })}
      actions={actions}
      tabs={
        <>
          {hasChat && <DrawerTabButton active={shown === "chat"} onClick={() => onTab("chat")} icon={<ChatCircleDots size={15} />} label={t("Chat")} />}
          <DrawerTabButton active={shown === "settings"} onClick={() => onTab("settings")} icon={<GearSix size={15} />} label={t("Settings")} />
        </>
      }
      onClose={onClose}
    >
      {/* The chat stays loaded while you look at the settings. */}
      {hasChat && (
        <iframe
          key={stage.key}
          src={`/projects/${projectId}/${stage.key}?embed=1`}
          title={stage.title}
          className={`min-h-0 w-full flex-1 border-0 bg-canvas ${shown === "chat" ? "" : "hidden"}`}
        />
      )}
      {shown === "settings" && (
        <div className="min-h-0 flex-1 overflow-y-auto bg-surface">
          <div className="px-5 pb-10">
            {agent.custom && !hasChat && (
              <p className="mt-6 rounded-lg border border-dashed border-line-strong bg-surface-2/60 px-4 py-3 text-[11.5px] text-muted-foreground">
                {t("{name} is your own bot. Its chat opens in a moment, once the team with it is saved.", { name: look.name })}
              </p>
            )}
            {settings}
          </div>
        </div>
      )}
    </DrawerShell>
  );
}
