"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import BrandMark from "@/components/BrandMark";
import { chatTime, preview, useLeadChats, WorkingRing } from "@/components/shell/ChatList";
import { LeadOrb } from "@/components/team/Orb";

/** The /v2 preview's start: opens the latest project (its left column lists the others). */
export default function V2Home() {
  const chats = useLeadChats();
  const router = useRouter();
  useEffect(() => {
    if (chats?.length) router.replace(`/v2/${chats[0].id}`);
  }, [chats, router]);
  return (
    <div className="min-h-[100dvh] bg-sidebar">
      <header className="flex h-14 items-center justify-between px-5">
        <BrandMark />
        <Link href="/projects" className="text-xs text-muted-foreground hover:text-ink">
          Back to the current screens
        </Link>
      </header>
      <main className="mx-auto max-w-[640px] px-5 pb-16 pt-6">
        <h1 className="text-xl font-semibold tracking-tight">Projects</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">Preview of the chat-first layout. Your current screens are unchanged.</p>
        <div className="mt-5 overflow-hidden rounded-xl border border-line bg-surface">
          {chats === null ? (
            <div className="space-y-2 p-4" aria-label="Loading">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-12 animate-pulse rounded-lg bg-surface-2" />
              ))}
            </div>
          ) : chats.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">No projects yet.</p>
          ) : (
            chats.map((c) => (
              <Link key={c.id} href={`/v2/${c.id}`} className="flex items-center gap-3 border-b border-line px-4 py-3 last:border-b-0 hover:bg-surface-2/60">
                <WorkingRing busy={c.busy && !c.needs_you} className="size-[34px]">
                  <LeadOrb projectId={c.id} mark={false} state={c.needs_you ? "your_turn" : c.busy ? "working" : "idle"} size={c.busy && !c.needs_you ? 28 : 34} asleep />
                </WorkingRing>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{c.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{preview(c)}</span>
                </span>
                {c.needs_you && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">Needs you</span>}
                <span className="shrink-0 text-xs text-faint">{chatTime(c.last?.at ?? c.created_at)}</span>
              </Link>
            ))
          )}
        </div>
      </main>
    </div>
  );
}
