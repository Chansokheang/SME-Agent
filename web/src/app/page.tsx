"use client";

import { ArrowClockwise, ArrowsClockwise, Bell, FolderSimple, GearSix, Graph, PlugsConnected, Plus, Pulse } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import BrandMark from "@/components/BrandMark";
import LogoLoader from "@/components/LogoLoader";
import { useLeadChats } from "@/components/shell/ChatList";
import TeamBoard from "@/components/team/TeamBoard";
import { LanguageToggle } from "@/components/LanguageSwitch";
import BotsHub from "@/components/v2/BotsHub";
import ChiefChat, { ChiefTile } from "@/components/v2/ChiefChat";
import { NewProjectDialog } from "@/components/v2/Harnesses";
import { ActivityPage, ConnectionsPage, FilesPage, RoutinesPage, useActivityCount, WaitingPage } from "@/components/v2/HubPages";
import { BotFace, MobileTabs, type Section } from "@/components/v2/Rail";
import SettingsDialog from "@/components/v2/SettingsDialog";
import WorkflowsHub from "@/components/v2/WorkflowsHub";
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
 * project with a fitting team. Once there is one, the start page opens it. The sidebar is the project
 * screen's (ProjectV2): what runs across teams, the teams (none yet, and a button to make one), Bots,
 * Workflows and Settings, so nothing is out of reach before the first project.
 */
function Welcome() {
  const t = useT();
  const [section, setSection] = useState<Section>("chat");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [startWith, setStartWith] = useState<string | undefined>(undefined);
  const activityCount = useActivityCount();
  const navItem = (key: Section, Mark: React.ComponentType<{ size?: number; weight?: "regular" | "bold" }>, label: string, badge = 0, tone = "bg-amber-500") => {
    const on = section === key;
    return (
      <button
        key={key}
        type="button"
        onClick={() => setSection(key)}
        aria-current={on ? "page" : undefined}
        className={`flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] transition ${
          on ? "bg-[#e7e7e7] font-medium text-ink" : "text-[#404040] hover:bg-[#ececec] hover:text-ink"
        }`}
      >
        <Mark size={18} weight={on ? "bold" : "regular"} />
        <span className="flex-1 truncate">{t(label)}</span>
        {badge > 0 && (
          <span className={`grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 text-[10px] font-semibold tabular-nums text-white ${tone}`}>
            {badge}
          </span>
        )}
      </button>
    );
  };
  const main = "relative m-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-line bg-canvas shadow-xs md:ml-0 max-md:m-0 max-md:rounded-none max-md:border-0 max-md:pb-24";
  return (
    <div className="flex h-[100dvh] bg-sidebar">
      <MobileTabs section={section} onSection={setSection} onSettings={() => setSettingsOpen(true)} settingsOpen={settingsOpen} />
      <aside className="hidden w-[272px] shrink-0 flex-col md:flex">
        <div className="flex h-14 shrink-0 items-center pl-4 pr-2">
          <BrandMark />
        </div>
        <ChiefTile selected={section === "chat"} onOpen={() => setSection("chat")} />
        <nav className="shrink-0 space-y-0.5 px-2" aria-label={t("Across your teams")}>
          {navItem("waiting", Bell, "Waiting for you")}
          {navItem("routines", ArrowsClockwise, "Routines")}
          {navItem("activity", Pulse, "Activity", activityCount, "bg-[#2266d4]")}
          {navItem("files", FolderSimple, "Files")}
          {navItem("connections", PlugsConnected, "Connections")}
        </nav>
        <div className="mt-4 flex shrink-0 items-center gap-0.5 pb-1 pl-4 pr-2">
          <p className="flex-1 text-[11.5px] font-medium text-faint">
            {t("Teams")} <span className="tabular-nums">0</span>
          </p>
          <button
            type="button"
            onClick={() => {
              setStartWith(undefined);
              setCreating(true);
            }}
            aria-label={t("New team")}
            title={t("New team")}
            className="grid size-7 place-items-center rounded-md text-muted-foreground transition hover:bg-[#ececec] hover:text-ink"
          >
            <Plus size={15} weight="bold" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          <p className="px-2.5 py-1 text-[11.5px] leading-relaxed text-muted-foreground">{t("Your teams and their chats show here once you make one.")}</p>
        </div>
        <div className="shrink-0 space-y-0.5 border-t border-line/70 p-2">
          {navItem("bots", BotFace, "Bots")}
          {navItem("workflows", Graph, "Workflows")}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="flex h-9 flex-1 items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] text-[#404040] transition hover:bg-[#ececec] hover:text-ink"
            >
              <GearSix size={18} />
              {t("Settings")}
            </button>
            <LanguageToggle />
          </div>
        </div>
      </aside>
      <main className={main}>
        {section === "chat" ? (
          <ChiefChat />
        ) : section === "bots" ? (
          <BotsHub />
        ) : section === "waiting" ? (
          <WaitingPage teams={[]} onChief={() => setSection("chat")} />
        ) : section === "routines" ? (
          <RoutinesPage />
        ) : section === "activity" ? (
          <ActivityPage />
        ) : section === "files" ? (
          <FilesPage />
        ) : section === "connections" ? (
          <ConnectionsPage />
        ) : (
          <WorkflowsHub
            onStartProject={(id) => {
              setStartWith(id);
              setCreating(true);
            }}
          />
        )}
      </main>
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
      {creating && <NewProjectDialog template={startWith} onClose={() => setCreating(false)} />}
    </div>
  );
}
