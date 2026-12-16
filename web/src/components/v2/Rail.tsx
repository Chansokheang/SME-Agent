"use client";

import { ChatCircleDots, GearSix, Graph } from "@phosphor-icons/react";
import Link from "next/link";
import Logo from "@/components/Logo";
import { LanguageToggle } from "@/components/LanguageSwitch";
import { useT } from "@/lib/i18n";

/** The project screen's sections, one click apart on the rail. */
export type Section = "chat" | "bots" | "workflows" | "waiting" | "routines" | "activity" | "files" | "connections";

type Mark = React.ComponentType<{ size?: number; weight?: "regular" | "fill" }>;

/** Bots: a character's face (a soft blob with two eyes), as the bots look, not a robot box. */
export function BotFace({ size = 22, weight = "regular" }: { size?: number; weight?: "regular" | "fill" | "bold" }) {
  const fill = weight === "fill";
  const line = weight === "bold" ? 2.1 : 1.6; // bold: the sidebar's selected row
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <path
        d="M12 3.2c2.1 0 3.3 1 4.6 1.3 1.6.4 3.4 1 3.9 3.1.4 1.7-.4 2.8-.2 4.3.3 1.9 1.1 3.1.3 4.9-.9 2-2.9 2.6-4.7 3.3-1.4.5-2.5.7-3.9.7s-2.5-.2-3.9-.7c-1.8-.7-3.8-1.3-4.7-3.3-.8-1.8 0-3 .3-4.9.2-1.5-.6-2.6-.2-4.3.5-2.1 2.3-2.7 3.9-3.1 1.3-.3 2.5-1.3 4.6-1.3Z"
        fill={fill ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth={line}
        strokeLinejoin="round"
      />
      <circle cx="9.1" cy="11.6" r="1.55" fill={fill ? "var(--color-ink)" : "currentColor"} />
      <circle cx="14.9" cy="11.6" r="1.55" fill={fill ? "var(--color-ink)" : "currentColor"} />
      <path d="M10.4 15.1c1 .7 2.2.7 3.2 0" fill="none" stroke={fill ? "var(--color-ink)" : "currentColor"} strokeWidth={1.4} strokeLinecap="round" />
    </svg>
  );
}

const ITEMS: [Section, Mark, string][] = [
  ["chat", ChatCircleDots, "Chat"],
  ["bots", BotFace, "Bots"],
  ["workflows", Graph, "Workflows"],
];

/** An icon button on the rail; its name shows beside it on hover or focus. */
function RailButton({ on, label, mark: Mark, onClick, current }: { on: boolean; label: string; mark: Mark; onClick: () => void; current?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-current={current && on ? "page" : undefined}
      className={`group relative grid size-11 place-items-center rounded-xl transition-colors ${
        on ? "bg-ink text-white shadow-xs" : "text-muted-foreground hover:bg-[#ececec] hover:text-ink"
      }`}
    >
      <Mark size={22} weight={on ? "fill" : "regular"} />
      <span
        role="tooltip"
        className="pointer-events-none absolute left-full top-1/2 z-50 ml-2.5 -translate-x-1 -translate-y-1/2 whitespace-nowrap rounded-md bg-ink px-2.5 py-1.5 text-[11.5px] font-medium text-white opacity-0 shadow-lg transition duration-150 group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100"
      >
        {label}
      </span>
    </button>
  );
}

/** The narrow rail on the far left: Chat, Bots and Workflows as icons, with Settings at the bottom. */
export default function Rail({
  section,
  onSection,
  onSettings,
  settingsOpen,
}: {
  section: Section;
  onSection: (s: Section) => void;
  onSettings: () => void;
  settingsOpen: boolean;
}) {
  const t = useT();
  return (
    <nav aria-label={t("Sections")} className="relative z-30 flex w-[64px] shrink-0 flex-col items-center border-r border-line/70 pb-3 max-md:hidden">
      <Link href="/" aria-label={t("Stackee home")} className="grid h-14 shrink-0 place-items-center">
        <Logo size={32} />
      </Link>
      <div className="mt-3 flex flex-col items-center gap-2">
        {ITEMS.map(([key, mark, label]) => (
          <RailButton key={key} on={section === key} label={t(label)} mark={mark} onClick={() => onSection(key)} current />
        ))}
      </div>
      <div className="mt-auto flex flex-col items-center gap-2">
        <LanguageToggle />
        <RailButton on={settingsOpen} label={t("Settings")} mark={GearSix} onClick={onSettings} />
      </div>
    </nav>
  );
}

/** On a phone, in place of the rail: Chat, Bots, Workflows and Settings in a pill floating over the bottom. */
export function MobileTabs({
  section,
  onSection,
  onSettings,
  settingsOpen,
}: {
  section: Section;
  onSection: (s: Section) => void;
  onSettings: () => void;
  settingsOpen: boolean;
}) {
  const t = useT();
  const tab =(key: string, Mark: Mark, label: string, on: boolean, onClick: () => void, current = true) => (
    <button
      key={key}
      type="button"
      onClick={onClick}
      aria-current={current && on ? "page" : undefined}
      aria-label={label}
      title={label}
      className={`grid h-11 w-[60px] place-items-center rounded-full transition-colors active:scale-95 ${
        on ? "bg-ink text-white" : "text-muted-foreground hover:bg-surface-2 hover:text-ink"
      }`}
    >
      <Mark size={21} weight={on ? "fill" : "regular"} />
    </button>
  );
  return (
    <nav
      aria-label={t("Sections")}
      className="fixed bottom-[calc(0.875rem+env(safe-area-inset-bottom))] left-1/2 z-40 flex -translate-x-1/2 gap-1 rounded-full border border-line bg-surface/90 p-1 shadow-[0_12px_32px_-12px_rgba(15,23,42,0.4)] backdrop-blur-md md:hidden"
    >
      {ITEMS.map(([key, mark, label]) => tab(key, mark, t(label), section === key && !settingsOpen, () => onSection(key)))}
      {tab("settings", GearSix, t("Settings"), settingsOpen, onSettings, false)}
    </nav>
  );

  /* Old version: a flat, full-width bar along the bottom with a label under each icon.
     To bring it back, use this in place of the tab and return above, and set the
     max-md:pb-24 in ProjectV2.tsx (main, and the list aside) back to max-md:pb-16.

  const tab = (key: string, Mark: Mark, label: string, on: boolean, onClick: () => void, current = true) => (
    <button
      key={key}
      type="button"
      onClick={onClick}
      aria-current={current && on ? "page" : undefined}
      className={`flex flex-1 flex-col items-center gap-0.5 pb-1 pt-1.5 text-[10.5px] font-medium transition-colors ${on ? "text-ink" : "text-muted-foreground"}`}
    >
      <span className={`grid h-7 w-12 place-items-center rounded-full transition-colors ${on ? "bg-ink text-white" : ""}`}>
        <Mark size={20} weight={on ? "fill" : "regular"} />
      </span>
      {label}
    </button>
  );
  return (
    <nav
      aria-label={t("Sections")}
      className="fixed inset-x-0 bottom-0 z-40 flex border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      {ITEMS.map(([key, mark, label]) => tab(key, mark, t(label), section === key && !settingsOpen, () => onSection(key)))}
      {tab("settings", GearSix, t("Settings"), settingsOpen, onSettings, false)}
    </nav>
  );
  */
}
