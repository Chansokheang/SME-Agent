"use client";

import { ArrowSquareOut, X } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect } from "react";
import { StateChip } from "./AgentCard";
import type { AgentView } from "./agents";

/** A stage's own page (chat, documents, approve) opened beside the team, without leaving it. */
export default function StageDrawer({ projectId, agent, onClose }: { projectId: string; agent: AgentView; onClose: () => void }) {
  const { look, stage } = agent;
  const IconMark = look.icon;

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
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={stage.title}>
      <button type="button" className="absolute inset-0 bg-ink/25 backdrop-blur-[2px]" style={{ animation: "overlay-in 160ms ease-out" }} onClick={onClose} aria-label="Close" />
      <aside
        className="relative flex h-full w-full max-w-[min(1180px,94vw)] flex-col overflow-hidden bg-canvas shadow-[-30px_0_60px_-30px_rgba(14,27,44,0.45)] max-sm:max-w-full"
        style={{ animation: "drawer-in 240ms cubic-bezier(.2,.8,.2,1)" }}
      >
        <header className="flex shrink-0 items-center gap-3 border-b border-line bg-surface px-4 py-2.5" style={{ boxShadow: `inset 0 3px 0 ${look.color}` }}>
          <span className="grid size-8 shrink-0 place-items-center rounded-lg text-white" style={{ background: look.color }}>
            <IconMark size={16} weight="fill" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{stage.title}</p>
            <p className="truncate text-xs" style={{ color: look.color }}>
              {look.name}
            </p>
          </div>
          <StateChip state={agent.state} color={look.color} />
          <Link
            href={`/projects/${projectId}/${stage.key}`}
            className="ml-auto hidden items-center gap-1 rounded-lg px-2 py-1 text-xs text-muted hover:bg-surface-2 hover:text-ink sm:inline-flex"
          >
            <ArrowSquareOut size={13} /> Full page
          </Link>
          <button type="button" onClick={onClose} className="grid size-8 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink max-sm:ml-auto" aria-label="Close">
            <X size={16} weight="bold" />
          </button>
        </header>
        <iframe key={stage.key} src={`/projects/${projectId}/${stage.key}?embed=1`} title={stage.title} className="min-h-0 w-full flex-1 border-0 bg-canvas" />
      </aside>
    </div>
  );
}
