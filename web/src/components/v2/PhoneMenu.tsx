"use client";

import { prefetchTeam } from "@/lib/teamCache";
import { ArrowsClockwise, Bell, FolderSimple, GearSix, Graph, MagnifyingGlass, PlugsConnected, PlusCircle, Pulse, X } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useT, useTText } from "@/lib/i18n";
import { ChiefAvatar, useChief } from "./ChiefChat";
import { TeamFolder, TeamWorking } from "./HubPages";
import { BotFace, type Section } from "./Rail";

export type MenuTeam = { id: string; name: string; waiting: boolean; busy: boolean };

/**
 * The phone's menu. It sits behind the app: the menu button in a chat slides the app to the right
 * and this shows beside it, as phone apps do. The places first (the Chief, Bots, Workflows,
 * Settings), then the teams. Picking anything, or tapping the app's edge, slides the app back.
 */
export default function PhoneMenu({
  open,
  onClose,
  chiefOn,
  onChief,
  teams,
  currentId,
  teamOn,
  onTeam,
  onNew,
  onSection,
  onSettings,
}: {
  open: boolean;
  onClose: () => void;
  chiefOn: boolean;
  onChief: () => void;
  teams: MenuTeam[];
  /** This screen's project: its row opens its chat here; the others open their own screens. */
  currentId: string;
  teamOn: boolean;
  onTeam: () => void;
  onNew: () => void;
  onSection: (s: Section) => void;
  onSettings: () => void;
}) {
  const t = useT();
  const tText = useTText();
  const { chat } = useChief();
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close.current();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  useEffect(() => {
    if (searching) field.current?.focus();
  }, [searching]);

  const q = query.trim().toLowerCase();
  const shown = teams.filter((c) => !q || c.name.toLowerCase().includes(q));
  const row = (on: boolean) =>
    `flex h-12 w-full items-center gap-3.5 rounded-2xl px-3 text-left text-[16px] transition-colors ${
      on ? "bg-[#e8e8e8] font-semibold text-ink" : "font-medium text-ink active:bg-[#ececec]"
    }`;
  const mark = "grid size-7 shrink-0 place-items-center";

  return (
    <div className="fixed inset-0 z-0 bg-sidebar md:hidden" aria-hidden={!open} inert={!open}>
      <nav
        aria-label={t("Menu")}
        className={`flex h-full w-[calc(80%-10px)] flex-col pt-[env(safe-area-inset-top)] transition duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${
          open ? "translate-x-0 opacity-100" : "-translate-x-8 opacity-0"
        }`}
      >
        {/* The name, and a search for the teams. */}
        <div className="flex h-[76px] shrink-0 items-center gap-2 pl-5 pr-3">
          {searching ? (
            <label className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full bg-[#ebebeb] px-3.5 text-muted-foreground">
              <MagnifyingGlass size={17} className="shrink-0" />
              <input
                ref={field}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("Search teams")}
                aria-label={t("Search teams")}
                className="min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-muted-foreground"
              />
            </label>
          ) : (
            <span className="min-w-0 flex-1 truncate text-[26px] font-semibold tracking-tight text-ink">Stackee</span>
          )}
          <button
            type="button"
            onClick={() => {
              if (searching) setQuery("");
              setSearching(!searching);
            }}
            aria-label={searching ? t("Close search") : t("Search teams")}
            className="grid size-11 shrink-0 place-items-center rounded-full bg-[#ebebeb] text-ink transition active:scale-95"
          >
            {searching ? <X size={18} weight="bold" /> : <MagnifyingGlass size={20} />}
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          {!q && (
            <>
              <p className="mb-1.5 mt-1 px-3 text-[13px] text-faint">{t("Go to")}</p>
              <div className="space-y-1">
                <button type="button" onClick={onChief} className={row(chiefOn)} aria-current={chiefOn || undefined}>
                  <span className={mark}>
                    <ChiefAvatar size={28} busy={chat?.busy} doing={chat?.doing} crown={false} />
                  </span>
                  {tText(chat?.name || "Chief")}
                </button>
                {(
                  [
                    ["waiting", Bell, "Waiting for you"],
                    ["routines", ArrowsClockwise, "Routines"],
                    ["activity", Pulse, "Activity"],
                    ["files", FolderSimple, "Files"],
                    ["connections", PlugsConnected, "Connections"],
                  ] as const
                ).map(([key, Mark, label]) => (
                  <button key={key} type="button" onClick={() => onSection(key)} className={row(false)}>
                    <span className={mark}>
                      <Mark size={23} />
                    </span>
                    <span className="flex-1">{t(label)}</span>
                    {key === "waiting" && teams.some((c) => c.waiting) && (
                      <span className="grid h-5 min-w-5 place-items-center rounded-full bg-amber-500 px-1 text-[11px] font-semibold text-white">
                        {teams.filter((c) => c.waiting).length}
                      </span>
                    )}
                  </button>
                ))}
                <button type="button" onClick={() => onSection("bots")} className={row(false)}>
                  <span className={mark}>
                    <BotFace size={23} />
                  </span>
                  {t("Bots")}
                </button>
                <button type="button" onClick={() => onSection("workflows")} className={row(false)}>
                  <span className={mark}>
                    <Graph size={23} />
                  </span>
                  {t("Workflows")}
                </button>
                <button type="button" onClick={onSettings} className={row(false)}>
                  <span className={mark}>
                    <GearSix size={23} />
                  </span>
                  {t("Settings")}
                </button>
                <button type="button" onClick={onNew} className={`${row(false)} !text-faint`}>
                  <span className={mark}>
                    <PlusCircle size={23} />
                  </span>
                  {t("New team")}
                </button>
              </div>
              <div className="mx-3 my-4 border-t border-line" />
            </>
          )}

          {/* The teams: each a lead and its bots. */}
          <p className="mb-1.5 px-3 text-[13px] text-faint">
            {t("Teams")} <span className="tabular-nums">{shown.length}</span>
          </p>
          <div className="space-y-1">
            {shown.map((c) => {
              const on = c.id === currentId && teamOn;
              const body = (
                <>
                  <span className={mark}>
                    <TeamFolder id={c.id} needsYou={c.waiting} size={22} />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{c.name}</span>
                  {c.waiting ? <span title={t("Waiting for you")} className="size-2 shrink-0 rounded-full bg-amber-500" /> : c.busy && <TeamWorking />}
                </>
              );
              return c.id === currentId ? (
                <button key={c.id} type="button" onClick={onTeam} className={row(on)} aria-current={on || undefined}>
                  {body}
                </button>
              ) : (
                <Link key={c.id} href={`/${c.id}`} onPointerEnter={() => prefetchTeam(c.id)} onPointerDown={() => prefetchTeam(c.id)} onFocus={() => prefetchTeam(c.id)} onClick={onClose} className={row(false)}>
                  {body}
                </Link>
              );
            })}
            {q && shown.length === 0 && <p className="px-3 py-2 text-[13px] text-faint">{t("No teams match.")}</p>}
          </div>
        </div>
      </nav>
    </div>
  );
}
