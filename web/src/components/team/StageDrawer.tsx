"use client";

import { ChatCircleDots, GearSix, X } from "@phosphor-icons/react";
import { useEffect } from "react";
import { OrbFace, StateChip } from "./Orb";
import type { AgentView } from "./agents";

export type DrawerTab = "chat" | "settings";

/**
 * The side panel every chat opens in (a bot's, and the Gagesite lead's): the same width, the
 * same header, so moving between them feels like one place.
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
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={label}>
      <button type="button" className="absolute inset-0 bg-ink/25 backdrop-blur-[2px]" style={{ animation: "overlay-in 160ms ease-out" }} onClick={onClose} aria-label="Close" />
      <aside
        className="relative flex h-full w-full max-w-[min(1180px,94vw)] flex-col overflow-hidden bg-canvas shadow-[-30px_0_60px_-30px_rgba(14,27,44,0.45)] max-sm:max-w-full"
        style={{ animation: "drawer-in 240ms cubic-bezier(.2,.8,.2,1)" }}
      >
        <header className="shrink-0 border-b border-line bg-surface" style={{ boxShadow: `inset 0 3px 0 ${color}` }}>
          <div className="flex h-16 items-center gap-3 px-5">
            <span className="grid size-10 shrink-0 place-items-center">{avatar}</span>
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-2">
                <p className="truncate text-[15px] font-semibold leading-tight">{title}</p>
                {chip}
              </div>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">{subtitle}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {actions}
              <button type="button" onClick={onClose} className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-surface-2 hover:text-ink" aria-label="Close">
                <X size={16} weight="bold" />
              </button>
            </div>
          </div>
          {tabs && (
            <div className="flex h-10 items-end gap-5 px-5" role="tablist">
              {tabs}
            </div>
          )}
        </header>
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      </aside>
    </div>
  );
}

export function DrawerTabButton({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`inline-flex h-10 items-center gap-1.5 border-b-2 text-[13px] font-medium transition ${
        active ? "border-ink text-ink" : "border-transparent text-muted-foreground hover:text-ink"
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

/**
 * A bot's side panel: its own chat (the stage's page) and its settings in tabs, opened over the
 * team without leaving it. Approval isn't here: the Gagesite lead asks for it.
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
  const { look, stage } = agent;
  // A bot you made has its chat once the team with it is saved on the server.
  const hasChat = !agent.custom || stage.implemented;
  const shown: DrawerTab = hasChat ? tab : "settings";

  return (
    <DrawerShell
      label={look.name}
      color={look.color}
      avatar={<OrbFace color={look.color} icon={look.icon} state={agent.state} size={38} />}
      title={look.name}
      chip={<StateChip state={agent.state} color={look.color} />}
      subtitle={`${agent.custom ? look.does : stage.title} · reports to the Gagesite lead`}
      actions={actions}
      tabs={
        <>
          {hasChat && <DrawerTabButton active={shown === "chat"} onClick={() => onTab("chat")} icon={<ChatCircleDots size={15} />} label="Chat" />}
          <DrawerTabButton active={shown === "settings"} onClick={() => onTab("settings")} icon={<GearSix size={15} />} label="Settings" />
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
          <div className="mx-auto max-w-[1000px] px-6 pb-10 md:px-10">
            {agent.custom && !hasChat && (
              <p className="mt-6 rounded-lg border border-dashed border-line-strong bg-surface-2/60 px-4 py-3 text-[13px] text-muted-foreground">
                {look.name} is your own bot. Its chat opens in a moment, once the team with it is saved.
              </p>
            )}
            {settings}
          </div>
        </div>
      )}
    </DrawerShell>
  );
}
