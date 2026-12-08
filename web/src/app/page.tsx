"use client";

import { ArrowClockwise } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import BrandMark from "@/components/BrandMark";
import LogoLoader from "@/components/LogoLoader";
import { useLeadChats } from "@/components/shell/ChatList";
import TeamBoard from "@/components/team/TeamBoard";
import ChiefChat, { ChiefTile } from "@/components/v2/ChiefChat";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";

/** How long the start page waits for the server before saying it isn't answering. */
const SERVER_WAIT_MS = 10_000;

/**
 * The start page: the chat-first project screen itself, on the latest project (its left column lists the
 * others). No list page in between: the address becomes /<project> without loading a new page. With
 * no projects yet, a welcome that starts the first one.
 */
export default function Home() {
  const t = useT();
  const router = useRouter();
  const chats = useLeadChats();
  // Setup (AI sign-in, GitHub, channels) comes first, once: until it's finished or skipped, go there.
  // An older server without it, or one that doesn't answer, never holds the start page up.
  const [setup, setSetup] = useState<"checking" | "done">("checking");
  useEffect(() => {
    let live = true;
    api
      .getSetup()
      .then((s) => {
        if (!live) return;
        if (s.done) setSetup("done");
        else router.replace("/setup");
      })
      .catch(() => live && setSetup("done"));
    return () => {
      live = false;
    };
  }, [router]);
  // The address stays localhost:3000/ with the Chief open; opening a project's chat changes it (ProjectV2).
  const id = chats?.[0]?.id;
  // The server not answering: say so instead of loading for ever.
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (chats) return;
    const timer = window.setTimeout(() => setLate(true), SERVER_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [chats]);

  if (setup === "done" && id) return <TeamBoard key={id} projectId={id} v2 />;
  if (setup === "done" && chats && !chats.length) return <Welcome />;
  // Loading: the screen's outline (left column and chat), so nothing jumps when it opens.
  return (
    <Shell>
      {late ? (
        <div className="max-w-[380px] px-6 text-center">
          <LogoLoader size={56} once />
          <h1 className="mt-5 text-[17.5px] font-semibold tracking-tight">{t("Stackee's server isn't answering")}</h1>
          <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
            {t("It may still be starting. If it doesn't come up, start the backend again and try once more.")}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 inline-flex h-10 items-center gap-2 rounded-lg border border-line bg-surface px-4 text-[13px] font-medium transition hover:bg-surface-2"
          >
            <ArrowClockwise size={16} /> {t("Try again")}
          </button>
        </div>
      ) : (
        <LogoLoader label={t("Opening your teams")} />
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
  const t = useT();
  return (
    <div className="flex h-[100dvh] bg-sidebar">
      <aside className="hidden w-[332px] shrink-0 flex-col px-4 py-4 md:flex">
        <BrandMark />
        <div className="mt-6">
          <ChiefTile selected onOpen={() => undefined} />
        </div>
        <p className="mt-4 px-2.5 text-[11.5px] leading-relaxed text-muted-foreground">{t("Your teams and their chats show here once you make one.")}</p>
      </aside>
      <main className="m-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-line bg-canvas md:ml-0">
        <ChiefChat />
      </main>
    </div>
  );
}
