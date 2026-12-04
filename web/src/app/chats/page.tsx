"use client";

import { MagnifyingGlass, NotePencil, X } from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import BrandMark from "@/components/BrandMark";
import { ChatRows, useLeadChats } from "@/components/shell/ChatList";
import AppShell from "@/components/shell/AppShell";

const WIDE = "(min-width: 1024px)";

/**
 * The Chats page. On a phone it is the home screen, as in a messenger: every project's lead chat,
 * newest first, with the ones that need you marked. On a computer the chats are in the sidebar,
 * so this opens the latest one.
 */
export default function ChatsPage() {
  const router = useRouter();
  const chats = useLeadChats();
  const [wide, setWide] = useState<boolean | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    const media = window.matchMedia(WIDE);
    const sync = () => setWide(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  useEffect(() => {
    if (wide && chats?.length) router.replace(`/chats/${chats[0].id}`);
  }, [wide, chats, router]);

  const shown = (chats ?? []).filter((c) => c.name.toLowerCase().includes(query.trim().toLowerCase()));
  const waiting = chats?.filter((c) => c.needs_you).length ?? 0;

  if (wide !== false) {
    return (
      <AppShell>
        <div className="grid flex-1 place-items-center px-6 py-24 text-center">
          {chats && !chats.length ? <Empty /> : <div className="h-5 w-40 animate-pulse rounded bg-surface-2" aria-label="Opening your latest chat" />}
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="flex flex-1 flex-col bg-surface">
        <header className="sticky top-0 z-10 bg-surface/90 px-4 pb-2 pt-[calc(0.75rem+env(safe-area-inset-top))] backdrop-blur-md">
          <div className="flex h-10 items-center justify-between">
            <BrandMark />
            <Link
              href="/projects?new=1"
              aria-label="New project"
              className="grid size-9 place-items-center rounded-full bg-surface-2 text-ink transition-transform duration-150 active:scale-90"
            >
              <NotePencil size={18} />
            </Link>
          </div>
          <h1 className="mt-1 font-display text-[28px] font-bold leading-tight tracking-tight">Chats</h1>
          {waiting > 0 && (
            <p className="anim-in text-[13px] font-medium text-amber-700">
              {waiting} chat{waiting === 1 ? "" : "s"} need{waiting === 1 ? "s" : ""} you
            </p>
          )}
          <label className="relative mt-2.5 flex items-center">
            <MagnifyingGlass size={16} className="pointer-events-none absolute left-3 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search chats"
              aria-label="Search chats"
              className="h-10 w-full rounded-full bg-surface-2 pl-9 pr-9 text-[15px] outline-none transition-shadow placeholder:text-faint focus:ring-2 focus:ring-primary/15"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear search"
                className="anim-in absolute right-2 grid size-6 place-items-center rounded-full bg-line-strong/60 text-ink transition-transform active:scale-90"
              >
                <X size={12} weight="bold" />
              </button>
            )}
          </label>
        </header>

        {chats === null ? (
          <ul className="mt-1 space-y-1 px-4" aria-hidden>
            {[0, 1, 2, 3].map((i) => (
              <li key={i} className="flex items-center gap-3 py-2.5">
                <span className="size-[52px] animate-pulse rounded-full bg-surface-2" />
                <span className="flex-1 space-y-2">
                  <span className="block h-3.5 w-1/2 animate-pulse rounded bg-surface-2" />
                  <span className="block h-3 w-3/4 animate-pulse rounded bg-surface-2" />
                </span>
              </li>
            ))}
          </ul>
        ) : !chats.length ? (
          <div className="grid flex-1 place-items-center px-6 text-center">
            <Empty />
          </div>
        ) : shown.length ? (
          <div className="mt-1">
            <ChatRows chats={shown} variant="screen" />
          </div>
        ) : (
          <p className="anim-in px-6 py-10 text-center text-sm text-muted-foreground">No chat called &ldquo;{query.trim()}&rdquo;</p>
        )}
      </div>
    </AppShell>
  );
}

function Empty() {
  return (
    <div>
      <h1 className="text-base font-semibold">No chats yet</h1>
      <p className="mt-1 text-sm text-muted-foreground">Start a project, and its lead chat shows up here.</p>
      <Link href="/projects?new=1" className="mt-4 inline-flex h-9 items-center rounded-full bg-ink px-4 text-sm font-medium text-white transition-transform active:scale-95">
        Start a project
      </Link>
    </div>
  );
}
