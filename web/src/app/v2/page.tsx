"use client";

import Link from "next/link";
import { useEffect } from "react";
import BrandMark from "@/components/BrandMark";
import { useLeadChats } from "@/components/shell/ChatList";
import TeamBoard from "@/components/team/TeamBoard";

/**
 * The /v2 start: the chat-first screen itself, on the latest project (its left column lists the
 * others). No list page in between: the address becomes /v2/<project> without loading a new page.
 */
export default function V2Home() {
  const chats = useLeadChats();
  const id = chats?.[0]?.id;
  useEffect(() => {
    if (id) window.history.replaceState(null, "", `/v2/${id}`);
  }, [id]);

  if (id) return <TeamBoard key={id} projectId={id} v2 />;
  if (chats && !chats.length)
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-3 bg-sidebar px-5 text-center">
        <BrandMark />
        <p className="text-sm text-muted-foreground">No projects yet.</p>
        <Link href="/projects" className="text-sm font-medium text-ink underline-offset-4 hover:underline">
          Start your first project
        </Link>
      </div>
    );
  // Loading: the screen's outline (left column and chat), so nothing jumps when it opens.
  return (
    <div className="flex h-[100dvh] bg-sidebar" aria-label="Loading">
      <aside className="hidden w-[300px] shrink-0 flex-col gap-2 px-3 py-4 md:flex">
        <BrandMark />
        <div className="mt-4 space-y-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded-lg bg-[#efefef]" />
          ))}
        </div>
      </aside>
      <main className="m-2 flex-1 rounded-xl border border-line bg-surface md:ml-0" />
    </div>
  );
}
