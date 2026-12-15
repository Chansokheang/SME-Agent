"use client";

import { keep } from "@/lib/keep";
import { prefetchTeam, teamLoading } from "@/lib/teamCache";
import Link from "next/link";
import { useEffect, useState } from "react";
import { LeadOrb } from "@/components/team/Orb";
import { api, type LeadChatSummary, type SoloChatSummary } from "@/lib/api";
import { tr, useT } from "@/lib/i18n";

/* The lead chats: one per project, as a messenger lists its conversations. Shared by the desktop
 * sidebar and the phone's Chats screen, so both read the same list and never flicker. */

/** The lead chats, kept between pages. */
let chatsCache: LeadChatSummary[] | null = null;
/** Sent when a lead chat changed (a message went out), so the list reloads at once. */
export const CHATS_EVENT = "gagesite:chats-changed";

/**
 * Once per page, when the browser is idle: the teams in the list load in the background, so opening any
 * of them (a tap, the keyboard, not only a mouse pointing first) draws it at once, with no loader.
 */
let warmed = false;
function warm(list: LeadChatSummary[]) {
  if (warmed || typeof window === "undefined") return;
  warmed = true;
  const later = (go: () => void) =>
    typeof window.requestIdleCallback === "function" ? window.requestIdleCallback(go, { timeout: 4000 }) : window.setTimeout(go, 1500);
  // One at a time (each waits for the last to arrive), so the open chat's own requests always go first.
  const next = (n: number) => {
    if (n >= Math.min(list.length, 12)) return;
    prefetchTeam(list[n].id);
    (teamLoading(list[n].id) ?? Promise.resolve()).then(() => later(() => next(n + 1)));
  };
  later(() => next(0));
}

/** The lead chats, refreshed every few seconds while the page is in view. null: not loaded yet. */
export function useLeadChats(): LeadChatSummary[] | null {
  const [chats, setChats] = useState<LeadChatSummary[] | null>(chatsCache);
  useEffect(() => {
    const load = () =>
      api
        .leadChats()
        .then((list) => {
          chatsCache = list;
          setChats(keep(list));
          warm(list);
        })
        .catch(() => undefined);
    load();
    const timer = window.setInterval(() => document.visibilityState === "visible" && load(), 8000);
    window.addEventListener(CHATS_EVENT, load);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(CHATS_EVENT, load);
    };
  }, []);
  return chats;
}

/** The bots run on their own (one chat each, outside any project), refreshed like the lead chats. */
let soloCache: SoloChatSummary[] | null = null;
export function useSoloChats(): SoloChatSummary[] | null {
  const [chats, setChats] = useState<SoloChatSummary[] | null>(soloCache);
  useEffect(() => {
    const load = () =>
      api
        .soloChats()
        .then((list) => {
          soloCache = list;
          setChats(keep(list));
        })
        .catch(() => undefined);
    load();
    const timer = window.setInterval(() => document.visibilityState === "visible" && load(), 8000);
    window.addEventListener(CHATS_EVENT, load);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(CHATS_EVENT, load);
    };
  }, []);
  return chats;
}

export const chatTime = (iso: string) => {
  const at = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);
  const today = new Date().toDateString() === at.toDateString();
  return today
    ? at.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
    : at.toLocaleDateString(undefined, { month: "short", day: "numeric" });
};

/** The lead may lay a message out (lists, a table, bold labels): one line of its words for the preview. */
const plain = (text: string) =>
  text
    .replace(/^\s*\|?\s*:?-{2,}.*$/gm, "") // a table's divider row
    .replace(/^\s*(#{1,4}\s|[-*+]\s|\d+[.)]\s)/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\s*\|\s*/g, " · ")
    .replace(/\s+/g, " ")
    .replace(/^ · | · $/g, "")
    .trim();

/** The last line of a chat, as a messenger shows it: who said it, then what. Called while rendering (tr). */
export function preview(chat: LeadChatSummary): string {
  const last = chat.last;
  if (!last) return tr("Say hello to the lead");
  if (last.role === "user") return tr("You: {text}", { text: last.text });
  const text = plain(last.text);
  if (last.kind === "to_bot") return tr("Lead to {name}: {text}", { name: last.bot_name ?? tr("a bot"), text });
  if (last.kind === "from_bot") return tr("{name}: {text}", { name: last.bot_name ?? tr("A bot"), text });
  // Waiting on the owner: said plainly, not as the chat's internal "@Human" mention.
  if (last.kind === "ask" || last.kind === "permit" || last.kind === "approve") return tr("Needs you: {text}", { text });
  return tr("Lead: {text}", { text });
}

/** The spectrum the ring turns through while a project's lead or bots are working. */
export const WORKING_RING =
  "conic-gradient(#ef4444, #f59e0b, #eab308, #22c55e, #06b6d4, #2266d4, #7c5cf0, #ec4899, #ef4444)";

/**
 * The working ring: a spectrum turning around whatever it holds (a project's face) while `busy`.
 * The box keeps its size either way; the caller shrinks what's inside while the ring shows.
 */
export function WorkingRing({ busy, className, children }: { busy: boolean; className: string; children: React.ReactNode }) {
  return (
    <span className={`relative grid ${className} shrink-0 place-items-center rounded-full`}>
      {busy && (
        <>
          <span
            className="absolute inset-0 animate-[orbit_2.4s_linear_infinite] rounded-full motion-reduce:animate-none"
            style={{ background: WORKING_RING }}
            aria-hidden
          />
          <span className="absolute inset-[2px] rounded-full bg-surface" aria-hidden />
        </>
      )}
      <span className="relative grid place-items-center">{children}</span>
    </span>
  );
}

/**
 * A chat's avatar: the project's own character. While the project is working a gradient ring
 * turns around it; when it needs the owner an amber dot sits on it; otherwise it rests.
 */
export function ChatAvatar({
  id,
  busy,
  needsYou,
  size = "md",
}: {
  id: string;
  busy: boolean;
  needsYou: boolean;
  /** md: lists and headers; lg: the phone's Chats screen. */
  size?: "md" | "lg";
}) {
  const t = useT();
  const [box, orb, ringed] = size === "lg" ? ["size-[52px]", 46, 40] : ["size-9", 32, 26];
  return (
    <span className={`relative grid ${box} shrink-0 place-items-center rounded-full`} title={needsYou ? t("Needs you") : busy ? t("Working") : undefined}>
      {busy && (
        <>
          <span
            className="absolute inset-0 animate-[orbit_2.4s_linear_infinite] rounded-full motion-reduce:animate-none"
            style={{ background: WORKING_RING }}
            aria-hidden
          />
          <span className="absolute inset-[2px] rounded-full bg-surface" aria-hidden />
        </>
      )}
      <span className="relative grid place-items-center">
        <LeadOrb projectId={id} state={needsYou ? "your_turn" : busy ? "working" : "idle"} size={busy ? ringed : orb} mark={false} />
      </span>
      {needsYou && (
        <span
          className={`absolute rounded-full border-2 border-surface bg-amber-500 ${size === "lg" ? "right-0 bottom-0 size-3.5" : "-right-0.5 -bottom-0.5 size-2.5"}`}
        />
      )}
      <span className="sr-only">{needsYou ? t("Needs you") : busy ? t("Working") : ""}</span>
    </span>
  );
}

/**
 * The chats as rows. "sidebar" is the desktop's compact list; "screen" is the phone's Chats screen:
 * larger rows that give under the thumb and arrive one after another the first time they show.
 */
export function ChatRows({ chats, activeId, variant }: { chats: LeadChatSummary[]; activeId?: string; variant: "sidebar" | "screen" }) {
  const screen = variant === "screen";
  return (
    <ul className={screen ? "" : "space-y-0.5"}>
      {chats.map((c, i) => {
        const active = c.id === activeId;
        return (
          <li
            key={c.id}
            style={screen ? { animation: `appear 260ms cubic-bezier(0.2, 0, 0, 1) ${Math.min(i, 10) * 35}ms both` } : undefined}
          >
            <Link
              href={`/${c.id}`}
              onPointerEnter={() => prefetchTeam(c.id)} onPointerDown={() => prefetchTeam(c.id)} onFocus={() => prefetchTeam(c.id)}
              aria-current={active ? "page" : undefined}
              className={
                screen
                  ? "flex items-center gap-3 px-4 py-2.5 transition-[background-color,transform] duration-150 active:scale-[0.985] active:bg-surface-2"
                  : `flex items-center gap-2.5 rounded-md px-2 py-1.5 transition-colors ${active ? "bg-[#f0f0f0]" : "hover:bg-[#f0f0f0]"}`
              }
            >
              <ChatAvatar id={c.id} busy={c.busy} needsYou={c.needs_you} size={screen ? "lg" : "md"} />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-2">
                  <span
                    className={`min-w-0 flex-1 truncate text-ink ${screen ? "text-[14px]" : "text-[12.5px]"} ${
                      active || (screen && c.needs_you) ? "font-semibold" : "font-medium"
                    }`}
                  >
                    {c.name}
                  </span>
                  <span className={`shrink-0 tabular-nums ${screen ? "text-[10.5px]" : "text-[10px]"} ${screen && c.needs_you ? "font-semibold text-amber-700" : "text-faint"}`}>
                    {chatTime(c.last?.at ?? c.created_at)}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <span
                    className={`min-w-0 flex-1 truncate ${screen ? "text-[12px]" : "text-[11.5px]"} ${
                      c.needs_you ? "font-medium text-amber-700" : "text-muted-foreground"
                    }`}
                  >
                    {preview(c)}
                  </span>
                  {screen && c.needs_you && <span className="size-2.5 shrink-0 rounded-full bg-amber-500" aria-hidden />}
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
