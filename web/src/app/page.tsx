"use client";

import { ArrowClockwise } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import BrandMark from "@/components/BrandMark";
import LogoLoader from "@/components/LogoLoader";
import { useLeadChats } from "@/components/shell/ChatList";
import TeamBoard from "@/components/team/TeamBoard";
import ChiefChat, { ChiefTile } from "@/components/v2/ChiefChat";

/** How long the start page waits for the server before saying it isn't answering. */
const SERVER_WAIT_MS = 10_000;

/**
 * The start page: the chat-first project screen itself, on the latest project (its left column lists the
 * others). No list page in between: the address becomes /<project> without loading a new page. With
 * no projects yet, a welcome that starts the first one.
 */
export default function Home() {
  const chats = useLeadChats();
  // The address stays localhost:3000/ with the Chief open; opening a project's chat changes it (ProjectV2).
  const id = chats?.[0]?.id;
  // The server not answering: say so instead of loading for ever.
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (chats) return;
    const timer = window.setTimeout(() => setLate(true), SERVER_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [chats]);

  if (id) return <TeamBoard key={id} projectId={id} v2 />;
  if (chats && !chats.length) return <Welcome />;
  // Loading: the screen's outline (left column and chat), so nothing jumps when it opens.
  return (
    <Shell>
      {late ? (
        <div className="max-w-[380px] px-6 text-center">
          <LogoLoader size={56} once />
          <h1 className="mt-5 text-[17.5px] font-semibold tracking-tight">Stackee&apos;s server isn&apos;t answering</h1>
          <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
            It may still be starting. If it doesn&apos;t come up, start the backend again and try once more.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 inline-flex h-10 items-center gap-2 rounded-lg border border-line bg-surface px-4 text-[13px] font-medium transition hover:bg-surface-2"
          >
            <ArrowClockwise size={16} /> Try again
          </button>
        </div>
      ) : (
        <LogoLoader label="Opening your teams" />
      )}
    </Shell>
  );
}

/** The /v2 frame: the left column (projects) and the middle card. */
function Shell({ children, side }: { children: React.ReactNode; side?: React.ReactNode }) {
  return (
    <div className="flex h-[100dvh] bg-sidebar">
      <aside className="hidden w-[332px] shrink-0 flex-col px-4 py-4 md:flex">
        <BrandMark />
        {side ?? (
          <div className="mt-6 space-y-2">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-12 animate-pulse rounded-lg bg-[#efefef]" />
            ))}
          </div>
        )}
      </aside>
      <main className="m-2 grid flex-1 place-items-center overflow-y-auto rounded-xl border border-line bg-surface md:ml-0">
        {children}
      </main>
    </div>
  );
}

/**
 * No projects yet: the Chief greets the newcomer, finds out what they want to make and starts the first
 * project with a fitting team. Once there is one, the start page opens it.
 */
function Welcome() {
  return (
    <div className="flex h-[100dvh] bg-sidebar">
      <aside className="hidden w-[332px] shrink-0 flex-col px-4 py-4 md:flex">
        <BrandMark />
        <div className="mt-6">
          <ChiefTile selected onOpen={() => undefined} />
        </div>
        <p className="mt-4 px-2.5 text-[11.5px] leading-relaxed text-muted-foreground">Your teams and their chats show here once you make one.</p>
      </aside>
      <main className="m-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-line bg-canvas md:ml-0">
        <ChiefChat />
      </main>
    </div>
  );
}
