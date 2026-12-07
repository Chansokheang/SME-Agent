"use client";

import Link from "next/link";
import { useEffect } from "react";
import BrandMark from "@/components/BrandMark";
import { useLeadChats } from "@/components/shell/ChatList";
import TeamBoard from "@/components/team/TeamBoard";

/**
 * The /v3 start (Studio): the screen itself, on the latest project, whose folder opens in the
 * sidebar with the other projects below it. The address becomes /v3/<project> without a new page.
 */
export default function V3Home() {
  const chats = useLeadChats();
  const id = chats?.[0]?.id;
  useEffect(() => {
    if (id) window.history.replaceState(null, "", `/v3/${id}`);
  }, [id]);

  if (id) return <TeamBoard key={id} projectId={id} v3 />;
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
  return (
    <div className="flex h-[100dvh] bg-sidebar" aria-label="Loading">
      <div className="w-14 shrink-0 max-md:hidden" />
      <aside className="hidden w-[312px] shrink-0 flex-col gap-2 px-3 py-4 md:flex">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="h-11 animate-pulse rounded-lg bg-[#efefef]" />
        ))}
      </aside>
      <main className="m-2 flex-1 rounded-xl border border-line bg-surface md:ml-0" />
    </div>
  );
}
