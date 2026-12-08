"use client";

import {
  Bell,
  CaretDown,
  CaretLeft,
  ChatCircleDots,
  Graph,
  Kanban,
  ListChecks,
  MagnifyingGlass,
  Plugs,
  Plus,
  SealCheck,
  Trash,
  UsersThree,
  X,
} from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import RemoveProjectDialog from "@/components/home/RemoveProjectDialog";
import { Toggle } from "@/components/ui/motion";
import { api, type Project } from "@/lib/api";
import LogoLoader from "@/components/LogoLoader";
import { preview, useLeadChats, useSoloChats, WorkingRing } from "@/components/shell/ChatList";
import type { LeadChatSummary, LeadInfo, SoloChatSummary } from "@/lib/api";
import { type AgentView, customLook, firstLine } from "@/components/team/agents";
import type { SavedAgent } from "@/components/team/library";
import { leadColor, LeadOrb, OrbFace, StateChip } from "@/components/team/Orb";
import AddServiceDialog from "./AddServiceDialog";
import { AddTeamDialog, NewProjectDialog } from "./Harnesses";
import ModelPicker from "./ModelPill";
import BotsHub, { BotDetail } from "./BotsHub";
import ChiefChat, { ChiefTile } from "./ChiefChat";
import { ChiefPanel } from "./ChiefDetails";
import PanelCard from "./PanelCard";
import ProjectMemory from "./ProjectMemory";
import Rail, { MobileTabs, type Section } from "./Rail";
import WorkflowsHub from "./WorkflowsHub";
import { ProjectHeader, ProjectHistory, ProjectMembers, type ProjectSettings } from "./ProjectPanel";
import SettingsDialog from "./SettingsDialog";

/** The chats in the middle (team chat and a bot's own chat) are drawn larger here than on the other
 * screens. CSS zoom also carries into the bot's embedded page, whose layout then fits the frame. */
const CHAT_ZOOM = 1.15;
/** Where the right panel's shown or hidden choice is kept (this browser). */
const DETAILS_KEY = "stackee.v2.details";

/** Where the open section (Chat, Bots or Workflows) is kept: the address, ?view=bots. */
const SECTIONS: Section[] = ["chat", "bots", "workflows"];

/** What's open in the middle: the team chat, one bot's chat, the task board or the team map. */
/** "none": no chat open (the open project clicked again), an empty page in the middle. */
type Pane = { kind: "none" } | { kind: "team" } | { kind: "tasks" } | { kind: "map" } | { kind: "bot"; key: string } | { kind: "chief" };
/** The right column, with a bot open: the project's details or the bot's settings (its chat and work open in the middle). */
type Side = "details" | "todo" | "settings";

export interface V2Props {
  projectId: string;
  name: string;
  /** This project only runs one saved bot on its own (the saved bot's id): no lead, no team. */
  solo?: string;
  /** The owner's saved bots (Bots): each runs on its own, apart from its copies in projects. */
  library: SavedAgent[];
  status: { label: string; tone: "blue" | "amber" | "green" | "gray" };
  /** The bots on the team, in the order the lead runs them. */
  agents: AgentView[];
  lead: LeadInfo | null;
  /** Bots whose finished work waits for the owner's approval. */
  approvable: Record<string, boolean>;
  onApprove: (key: string) => void;
  /** The team chat (the lead's chat, with every bot's reports), opening a bot's own chat on request. */
  teamChat: (openBot: (key: string) => void, openWork: (key: string) => void) => React.ReactNode;
  settings: (agent: AgentView) => React.ReactNode;
  actions: (agent: AgentView, close: () => void) => React.ReactNode;
  /** `compact`: in the side panel's To-do tab, one column. */
  tasks: (openBot: (key: string) => void, openTeam: () => void, compact?: boolean) => React.ReactNode;
  /** The team map (the canvas), opening a bot's chat or settings, the lead, or the Add bot panel. */
  map: (openBot: (key: string, tab: "chat" | "settings") => void, openTeam: () => void, add: () => void) => React.ReactNode;
  /** The Add bot panel, over the middle column. */
  /** The bot picker. `chat`: opened from the chat, so a bot picked joins it (wired from the lead). */
  picker: (close: () => void, chat?: boolean) => React.ReactNode;
  /** Opens the New bot dialog: a bot made for this project. */
  createBot?: () => void;
  /** A bot's instructions and skills on this team, for its details over the map. */
  botInfo?: (key: string) => { notes: string; skills: { name: string; description: string; body?: string }[] };
  /** Adds one of the owner's saved bots to this team (Bots). */
  addSaved?: (saved: SavedAgent) => void;
  /** The project's own settings in the details panel: name, instructions, and its chat's history. */
  project?: ProjectSettings;
  /** Adds a template's team (a harness) to this project; says what it added. */
  addTeam: (templateId: string) => Promise<string>;
  /** The models picked for a bot ("lead" for the lead), "" when none, and the Claude model it runs on by default. */
  model: (key: string) => { claude: string; openai: string; fallback: string };
  onModel: (key: string, engine: "claude" | "openai", id: string) => void;
  /** The project's services, on the lead itself: their connector ids and names, and how to change them. */
  services: { ids: string[]; names: string[]; onChange: (ids: string[]) => void };
  /** "Let the lead decide": how many of the team's bots approve automatically, and a switch for all of them. */
  autopilot: {
    auto: number;
    of: number;
    set: (on: boolean) => void;
    /** Each bot on the team and whether it approves on its own, to change them one by one in the same place. */
    bots: { key: string; auto: boolean }[];
    setOne: (key: string, on: boolean) => void;
  };
}

/** A bot's one-line status in the list, as a messenger shows a conversation's last line. */
/** A heading in the chat list: Projects, or Bots on their own. */
function SectionHead({ title, count, hint }: { title: string; count: number; hint?: string }) {
  return (
    <div className="flex items-baseline gap-2 px-2.5 pb-1 pt-3" title={hint}>
      <p className="text-[11.5px] font-semibold text-faint">{title}</p>
      <span className="text-[11px] tabular-nums text-faint">{count}</span>
    </div>
  );
}

function statusLine(a: AgentView, approvable: Record<string, boolean>, first: boolean): { text: string; tone: string } {
  switch (a.state) {
    case "working":
      return { text: "Working", tone: "text-primary" };
    case "your_turn":
      return approvable[a.stage.key]
        ? { text: "Waiting for your approval", tone: "text-amber-700" }
        : { text: "Waiting for your reply", tone: "text-amber-700" };
    case "done":
      return { text: "Done", tone: "text-emerald-700" };
    case "skipped":
      return { text: "Covered by the brief", tone: "text-faint" };
    case "new":
      return { text: "Getting ready", tone: "text-faint" };
    case "idle":
      return { text: first ? "Ready to start" : "Ready", tone: "text-muted-foreground" };
    default:
      return { text: first ? "Next" : "Waits for earlier steps", tone: "text-muted-foreground" };
  }
}

/**
 * The project screen, chat first (the /v2 preview): the team chat and every bot on the left, the
 * open chat in the middle, and what's waiting for the owner, the website's progress and the tasks
 * on the right.
 */
export default function ProjectV2(props: V2Props) {
  const { projectId, name, agents, lead, approvable, solo } = props;
  // A bot run on its own opens on its chat; a project on its team chat.
  const [pane, setPane] = useState<Pane>(solo ? { kind: "bot", key: agents[0]?.stage.key ?? "agent-solo" } : { kind: "team" });
  // The start page (localhost:3000/, signing in lands there) and "?chief" in the address open the Chief first.
  useEffect(() => {
    if (!solo && (window.location.pathname === "/" || new URLSearchParams(window.location.search).has("chief"))) setPane({ kind: "chief" });
  }, [solo]);
  // Leaving the Chief on the start page for this project's chats: the address becomes the project's.
  const wasChief = useRef(false);
  useEffect(() => {
    if (pane.kind === "chief") wasChief.current = true;
    else if (wasChief.current && window.location.pathname === "/") window.history.replaceState(null, "", `/${projectId}`);
  }, [pane.kind, projectId]);
  const [side, setSide] = useState<Side>("details");
  // Shown or hidden, the right panel stays that way: across bots, the team chat, other projects and visits.
  const [details, setDetailsNow] = useState(() => typeof window === "undefined" || localStorage.getItem(DETAILS_KEY) !== "0");
  const setDetails = (v: boolean | ((was: boolean) => boolean)) =>
    setDetailsNow((was) => {
      const next = typeof v === "function" ? v(was) : v;
      try {
        localStorage.setItem(DETAILS_KEY, next ? "1" : "0");
      } catch {}
      return next;
    });
  // The bot picker: from the chat (a bot picked joins the chat) or from the map (placed, wired by hand).
  const [picking, setPicking] = useState<false | "chat" | "map">(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [addingTeam, setAddingTeam] = useState(false);
  const [addingService, setAddingService] = useState(false);
  const [perBot, setPerBot] = useState(false);
  const [removing, setRemoving] = useState<Project | null>(null);
  // The sidebar's search (projects by name); its + starts a new project.
  const [query, setQuery] = useState("");
  const [startWith, setStartWith] = useState<string | undefined>(undefined);
  // The open section, kept in the address so a reload stays there.
  const [section, setSectionNow] = useState<Section>(() => {
    if (typeof window === "undefined") return "chat";
    const v = new URLSearchParams(window.location.search).get("view") as Section | null;
    return v && SECTIONS.includes(v) ? v : "chat";
  });
  const setSection = (s: Section) => {
    setSectionNow(s);
    const url = new URL(window.location.href);
    if (s === "chat") url.searchParams.delete("view");
    else url.searchParams.set("view", s);
    window.history.replaceState(window.history.state, "", url);
  };
  // The Chat list beside the rail: clicking Chat again while it's open hides it (and shows it again),
  // remembered on this browser.
  const [listHidden, setListHiddenNow] = useState(() => typeof window !== "undefined" && window.localStorage.getItem("stackee:list-hidden") === "1");
  const setListHidden = (hidden: boolean) => {
    setListHiddenNow(hidden);
    window.localStorage.setItem("stackee:list-hidden", hidden ? "1" : "0");
  };
  // The project list's tab: every project, or only the ones waiting for the owner (remembered here).
  const [listTab, setListTabNow] = useState<"all" | "waiting">(() =>
    typeof window !== "undefined" && window.localStorage.getItem("stackee:list-tab") === "waiting" ? "waiting" : "all",
  );
  const setListTab = (tab: "all" | "waiting") => {
    setListTabNow(tab);
    window.localStorage.setItem("stackee:list-tab", tab);
  };
  const onRail = (s: Section) => {
    if (s === section && s === "chat") return setListHidden(!listHidden);
    if (s === "chat") setListHidden(false);
    setSection(s);
  };
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        search.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const router = useRouter();
  // Every project's lead chat, like the bots: this one first is open, the others a click away.
  const projects = useLeadChats();
  // Bots run on their own, each with its own chat outside any project: the list's Bots section.
  const soloChats = useSoloChats();

  const website = agents.filter((a) => !a.custom).sort((a, b) => a.stage.key.localeCompare(b.stage.key));
  const byKey = Object.fromEntries(agents.map((a) => [a.stage.key, a]));
  // A bot opens in the middle, where there's room: its chat, or its work (Work). The right panel
  // keeps the project's details, or the bot's settings.
  const [botView, setBotView] = useState<"chat" | "work">("chat");
  // The bot whose settings are open over the team map (its Settings button on the map).
  const [mapBot, setMapBot] = useState<string | null>(null);
  const openBot = (key: string, tab?: "chat" | "settings" | "work") => {
    setSection("chat");
    setPane({ kind: "bot", key });
    setBotView(tab === "work" ? "work" : "chat");
    if (tab === "settings") {
      setSide("settings");
      setDetails(true);
    }
  };
  // A bot's work opened from the team chat (a checklist to finish, an output to review).
  const openWork = (key: string) => openBot(key, "work");
  const openTeam = () => setPane({ kind: "team" });
  // Tasks and the team map open in the middle; clicking them again goes back to the chat you were in.
  const [lastChat, setLastChat] = useState<Pane>({ kind: "team" });
  const toggleView = (kind: "tasks" | "map") => {
    if (pane.kind === kind) return setPane(lastChat);
    if (pane.kind === "team" || pane.kind === "bot") setLastChat(pane);
    setPane({ kind });
  };

  // What waits for the owner: the lead's own question, and every bot that finished or asked.
  const leadAsks = lead?.state.status === "waiting_owner" && lead.state.question && !["approve", "ask"].includes(lead.state.question) ? lead.state.question : null;
  const waiting = agents.filter((a) => a.state === "your_turn" && a.connected);
  const waitCount = waiting.length + (leadAsks ? 1 : 0);
  const working = agents.filter((a) => a.state === "working");
  // This project's face in the list: wide-eyed whenever it waits on the owner, as the other rows are
  // (the lead's question, a bot's work to approve, a website ready to go online, a pick to make).
  const needsYou = waitCount > 0 || lead?.state.status === "waiting_owner" || !!projects?.find((c) => c.id === projectId)?.needs_you;
  const busyNow = !needsYou && !!(working.length || lead?.busy);
  const lastLead = [...(lead?.messages ?? [])].reverse().find((m) => m.content?.trim());
  const teamLine = leadAsks
    ? `Lead: ${firstLine(leadAsks, 40)}`
    : working.length
      ? `${working.map((w) => w.look.name).join(", ")} working`
      : lastLead
        ? `${lastLead.role === "user" ? "You" : "Lead"}: ${firstLine(lastLead.content, 40)}`
        : "Tell the team what you need";

  const bot = pane.kind === "bot" ? byKey[pane.key] : null;
  const mapAgent = pane.kind === "map" && mapBot ? (byKey[mapBot] ?? null) : null;
  // A bot you made has its chat once the team with it is saved on the server; until then, its settings.
  const unsaved = Boolean(bot?.custom && !bot.stage.implemented);
  // A bot's card has no To-do tab: the team's tasks show on the team's card.
  const sideNow: Side = bot ? (unsaved ? "settings" : side === "todo" ? "details" : side) : solo ? "details" : side;
  // The team map opens from Details (beside Tasks); this closes it, back to the team chat.
  const closeMap = (
    <button
      type="button"
      onClick={() => toggleView("map")}
      aria-label="Close the map"
      title="Back to the team chat"
      className="order-last grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground transition hover:bg-surface-2 hover:text-ink max-md:hidden"
    >
      <X size={18} weight="bold" />
    </button>
  );
  // The model a bot (or the lead) thinks with, and the project's delete: in the panel's tabs.
  const modelPicker = (who: string, label: string) => {
    const m = props.model(who);
    return (
      <ModelPicker
        key={who}
        projectId={projectId}
        bot={who}
        name={label}
        claude={m.claude}
        openai={m.openai}
        fallback={m.fallback}
        onModel={(engine, id) => props.onModel(who, engine, id)}
      />
    );
  };
  const deleteProject = (
    <button
      type="button"
      onClick={() =>
        api
          .getProject(projectId)
          .then((d) => setRemoving(d.project))
          .catch(() => undefined)
      }
      className="flex w-full items-center gap-3 rounded-lg border border-line px-3 py-2.5 text-left transition hover:border-danger/30 hover:bg-danger-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger"
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-danger-soft text-danger">
        <Trash size={19} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-medium text-danger">Delete team</span>
        <span className="block truncate text-[12px] text-muted-foreground">Removes it and everything made for it</span>
      </span>
    </button>
  );
  // Closes the right panel; the chat's header brings it back.
  const closePanel = (
    <button
      type="button"
      onClick={() => setDetails(false)}
      aria-label="Close the panel"
      title="Close"
      className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground transition hover:bg-surface-2 hover:text-ink"
    >
      <X size={18} weight="bold" />
    </button>
  );
  // The next website step: the first that isn't done.
  // The step the team is on: the first unfinished one after the last finished step, so an earlier
  // step left open (a plan still a draft) doesn't hold the label back. Its own bar still shows it open.
  const finished = (a: AgentView) => a.state === "done" || a.state === "skipped";
  const lastDone = website.reduce((n, a, i) => (finished(a) ? i : n), -1);
  const ahead = website.findIndex((a, i) => i > lastDone && !finished(a));
  const stepAt = ahead !== -1 ? ahead : website.findIndex((a) => !finished(a));
  const online = website.find((a) => a.stage.key === "05-deploy")?.state === "done";
  const tasks = lead?.tasks ?? [];
  const tasksDone = tasks.filter((t) => t.status === "done").length;

  const row = (selected: boolean) =>
    `flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors ${selected ? "bg-[#ececec]" : "hover:bg-[#f0f0f0]"}`;

  return (
    <div className="flex h-[100dvh] overflow-hidden bg-sidebar">
      {!solo && <Rail section={section} onSection={onRail} onSettings={() => setSettingsOpen(true)} settingsOpen={settingsOpen} />}
      {/* On a phone: the sections along the bottom, wherever no chat is open. */}
      {!solo && (section !== "chat" || pane.kind === "none") && (
        <MobileTabs
          section={section}
          onSection={(s) => {
            setSection(s);
            // Chat on a phone is the list of projects.
            if (s === "chat") setPane({ kind: "none" });
          }}
          onSettings={() => setSettingsOpen(true)}
          settingsOpen={settingsOpen}
        />
      )}
      {section !== "chat" && !solo ? (
        <main className="relative my-2 mr-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-line bg-canvas shadow-xs max-md:m-0 max-md:rounded-none max-md:border-0 max-md:pb-16">
          {section === "bots" ? (
            <BotsHub />
          ) : (
            <WorkflowsHub
              onStartProject={(id) => {
                setStartWith(id);
                setCreating(true);
              }}
            />
          )}
        </main>
      ) : (
      <>
      {/* Left: the team chat and the bots, like a messenger's conversations. */}
      {/* On a phone the list is its own screen: shown when no chat is open. */}
      <aside className={`flex w-[332px] shrink-0 flex-col ${pane.kind === "none" ? "max-md:w-full max-md:pb-16" : "max-md:hidden"} ${listHidden && !solo ? "md:hidden" : ""}`}>
        <div className="flex h-14 shrink-0 items-center px-4">
          <h1 className="text-[17.5px] font-semibold tracking-tight text-ink">Chat</h1>
        </div>

        {/* The Chief, the bot over every project: centred above the search. */}
        <ChiefTile selected={pane.kind === "chief"} onOpen={() => setPane(pane.kind === "chief" ? { kind: "none" } : { kind: "chief" })} />

        {/* Search and New project, as a messenger has them. */}
        <div className="relative flex shrink-0 items-center gap-2 px-3 pb-2">
          <label className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-full bg-[#ececec] px-3.5 text-muted-foreground transition focus-within:bg-surface focus-within:ring-1 focus-within:ring-line-strong">
            <MagnifyingGlass size={17} className="shrink-0" />
            <input
              ref={search}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search"
              aria-label="Search teams"
              className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-muted-foreground"
            />
            {query && (
              <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="text-faint hover:text-ink">
                <X size={14} weight="bold" />
              </button>
            )}
          </label>
          <button
            type="button"
            onClick={() => {
              setStartWith(undefined);
              setCreating(true);
            }}
            aria-label="New team"
            title="New team"
            className="grid size-10 shrink-0 place-items-center rounded-full bg-surface text-ink shadow-xs ring-1 ring-line transition hover:bg-[#f5f5f5]"
          >
            <Plus size={19} weight="bold" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {(() => {
            // Every project in the list's own order (latest first); before it loads, this project alone.
            const q = query.trim().toLowerCase();
            const all = (solo || projects?.some((c) => c.id === projectId) ? (projects ?? []) : [{ id: projectId, name } as LeadChatSummary]).filter(
              (c) => !q || (c.id === projectId ? name : c.name).toLowerCase().includes(q),
            );
            const waits = (c: LeadChatSummary) => (c.id === projectId ? needsYou : c.needs_you);
            const waitingList = all.filter(waits);
            // Bots run on their own: one chat each, outside any project (their own section, below).
            // The owner reaches their bots through the Chief (it asks them and shows their answers), so the
            // list shows one only while its own workspace is open ("Open its work" from the Chief's chat).
            const bots = (soloChats ?? []).filter((b) => b.bot_id === solo && (!q || b.name.toLowerCase().includes(q)));
            const botWaits = (b: SoloChatSummary) => (b.bot_id === solo ? agents[0]?.state === "your_turn" : b.needs_you);
            const waitingBots = bots.filter(botWaits);
            const botRow = (b: SoloChatSummary) => {
              const look = customLook({ id: b.bot_id, name: b.name, does: b.does, color: b.color, icon: b.icon, character: b.character ?? undefined, after: "" });
              const selected = solo === b.bot_id;
              const me = selected ? agents[0] : undefined;
              const busy = me ? me.state === "working" : b.busy && !b.needs_you;
              const waiting = botWaits(b);
              const line = me
                ? statusLine(me, approvable, true).text
                : b.last
                  ? `${b.last.role === "user" ? "You: " : ""}${firstLine(b.last.text, 60)}`
                  : b.does || "Ready to start";
              return (
                <Link key={b.bot_id} href={`/v2/bot/${b.bot_id}`} title={b.does || undefined} className={row(selected)} aria-current={selected || undefined}>
                  <WorkingRing busy={busy} className="size-10">
                    <OrbFace color={look.color} character={look.character} icon={look.icon} state={waiting ? "your_turn" : busy ? "working" : "idle"} size={busy ? 32 : 40} />
                  </WorkingRing>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14.5px] font-medium text-ink">{b.name}</span>
                    <span className={`block truncate text-[12px] ${waiting ? "text-amber-700" : "text-muted-foreground"}`}>{line}</span>
                  </span>
                </Link>
              );
            };
            const shownBots = listTab === "waiting" ? waitingBots : bots;
            // A project's row: its lead, the team chat. This project's opens here; another opens its own screen.
            const projectRow = (c: LeadChatSummary) =>
              c.id === projectId ? (
                <button
                  key={c.id}
                  type="button"
                  // The open chat, clicked again, closes: an empty page in the middle.
                  onClick={() => (pane.kind === "team" ? setPane({ kind: "none" }) : openTeam())}
                  className={row(pane.kind === "team")}
                  aria-current={pane.kind === "team" || undefined}
                  title={pane.kind === "team" ? "Close this chat" : undefined}
                >
                  <WorkingRing busy={busyNow} className="size-10">
                    <LeadOrb projectId={projectId} state={needsYou ? "your_turn" : busyNow ? "working" : "idle"} size={busyNow ? 32 : 40} mark={false} asleep />
                  </WorkingRing>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14.5px] font-semibold text-ink">{name}</span>
                    <span className={`block truncate text-[12px] ${needsYou ? "text-amber-700" : "text-muted-foreground"}`}>{teamLine}</span>
                  </span>
                </button>
              ) : (
                <Link key={c.id} href={`/${c.id}`} className={row(false)}>
                  <WorkingRing busy={c.busy && !c.needs_you} className="size-10">
                    <LeadOrb projectId={c.id} state={c.needs_you ? "your_turn" : c.busy ? "working" : "idle"} size={c.busy && !c.needs_you ? 32 : 40} mark={false} asleep />
                  </WorkingRing>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14.5px] font-medium text-ink">{c.name}</span>
                    <span className={`block truncate text-[12px] ${c.needs_you ? "text-amber-700" : "text-muted-foreground"}`}>{preview(c)}</span>
                  </span>
                </Link>
              );
            const shown = listTab === "waiting" ? waitingList : all;
            return (
              <>
                {/* Two tabs: every project (latest first), or only those waiting on an answer or an approval. */}
                <div role="tablist" aria-label="Which chats" className="mx-1 mb-2 grid grid-cols-2 rounded-lg bg-[#ececec] p-0.5">
                  {(
                    [
                      ["all", "All"],
                      ["waiting", "Waiting for you"],
                    ] as const
                  ).map(([key, label]) => {
                    const on = listTab === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={on}
                        onClick={() => setListTab(key)}
                        className={`flex h-8 items-center justify-center gap-1.5 rounded-md text-[12px] font-medium transition ${
                          on ? "bg-surface text-ink shadow-xs" : "text-muted-foreground hover:text-ink"
                        }`}
                      >
                        {label}
                        {key === "waiting" && waitingList.length + waitingBots.length > 0 && (
                          <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-amber-500 px-1 text-[10px] font-semibold tabular-nums text-white">
                            {waitingList.length + waitingBots.length}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {/* Two sections: projects (a lead and its team) and bots on their own (one bot, one chat). */}
                <SectionHead title="Teams" count={shown.length} />
                <div className="space-y-0.5">{shown.map(projectRow)}</div>
                {q && shown.length === 0 && <p className="px-2.5 py-2 text-[12px] text-faint">No teams match.</p>}
                {shownBots.length > 0 && (
                  <>
                    <SectionHead title="Bots" count={shownBots.length} hint="One bot, its own chat, outside any team" />
                    <div className="space-y-0.5">{shownBots.map(botRow)}</div>
                  </>
                )}
                {!q && listTab === "waiting" && shown.length === 0 && shownBots.length === 0 && (
                  <p className="flex flex-col items-center gap-1.5 px-4 py-8 text-center text-[12px] text-faint">
                    <Bell size={20} />
                    Nothing is waiting for you.
                  </p>
                )}
              </>
            );
          })()}

        </div>

      </aside>

      {/* Middle: the open chat. */}
      <main
        className={`relative my-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-line bg-canvas shadow-xs transition-colors md:mr-2 max-md:m-0 max-md:rounded-none max-md:border-0 ${pane.kind === "none" ? "max-md:hidden" : ""}`}
        style={bot ? { borderColor: `${bot.look.color}66` } : undefined}
      >
        {pane.kind === "none" && <EmptyChat onNew={() => setCreating(true)} />}
        {/* A bot's screen wears its colour (a band on top, a tinted header); the team chat stays plain. */}
        {pane.kind !== "none" && pane.kind !== "chief" && <header
          className="flex h-[72px] shrink-0 items-center gap-3 border-b border-line bg-surface px-5"
          style={
            bot
              ? {
                  background: `linear-gradient(90deg, ${bot.look.color}1f, ${bot.look.color}08 60%, var(--color-surface))`,
                  boxShadow: `inset 0 3px 0 ${bot.look.color}`,
                  borderBottomColor: `${bot.look.color}33`,
                }
              : undefined
          }
        >
          {/* On a phone: back to the list (from the team chat) or to the team chat (from the map or tasks). */}
          {(pane.kind === "team" || pane.kind === "map" || pane.kind === "tasks") && !solo && (
            <button
              type="button"
              onClick={() => (pane.kind === "team" ? setPane({ kind: "none" }) : openTeam())}
              aria-label={pane.kind === "team" ? "Back to your teams" : "Back to the team chat"}
              className="-ml-2 grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground transition hover:bg-surface-2 hover:text-ink md:hidden"
            >
              <CaretLeft size={20} weight="bold" />
            </button>
          )}
          {pane.kind === "team" && (
            <button
              type="button"
              onClick={() => setDetails((v) => !v)}
              aria-expanded={details}
              title={details ? "Hide details" : "Show details"}
              className="-mx-2 flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-surface-2"
            >
              <LeadOrb projectId={projectId} state={working.length || lead?.busy ? "working" : "idle"} size={44} />
              <span className="min-w-0 flex-1">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-[14.5px] font-semibold">{name}</span>
                  <span className="inline-flex h-5 shrink-0 items-center gap-1 rounded-full bg-ink px-2 text-[10px] font-semibold text-white">
                    <UsersThree size={12} weight="bold" /> Team
                  </span>
                </span>
                <span className="block truncate text-[12px] text-muted-foreground">
                  Team chat · {agents.length ? `you, Stackee and ${agents.length} bot${agents.length === 1 ? "" : "s"}` : "you and Stackee"}
                </span>
              </span>
            </button>
          )}
          {pane.kind === "map" && !solo && closeMap}
          {pane.kind === "map" && (
            <button
              type="button"
              onClick={() => setDetails((v) => !v)}
              aria-expanded={details}
              title={details ? "Hide details" : "Show details"}
              className="-mx-2 min-w-0 flex-1 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-surface-2"
            >
              <span className="block text-[14.5px] font-semibold">Team map</span>
              <span className="block truncate text-[12px] text-muted-foreground">Who works with whom. Drag from a bot&apos;s dot to another to wire them.</span>
            </button>
          )}
          {pane.kind === "tasks" && (
            <button
              type="button"
              onClick={() => setDetails((v) => !v)}
              aria-expanded={details}
              title={details ? "Hide details" : "Show details"}
              className="-mx-2 min-w-0 flex-1 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-surface-2"
            >
              <span className="block text-[14.5px] font-semibold">Tasks</span>
              <span className="block truncate text-[12px] text-muted-foreground">What the lead planned, bot by bot</span>
            </button>
          )}
          {bot && pane.kind === "bot" && (
            <>
              {!solo && (
                <button
                  type="button"
                  onClick={openTeam}
                  aria-label="Back to the team chat"
                  title="Back to the team chat"
                  className="-ml-2 grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground transition hover:bg-surface/80 hover:text-ink"
                >
                  <CaretLeft size={20} weight="bold" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setDetails((v) => !v)}
                aria-expanded={details}
                title={details ? "Hide details" : "Show details"}
                className="-mx-2 flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-surface/70"
              >
                <OrbFace color={bot.look.color} character={bot.look.character} icon={bot.look.icon} state={bot.state} size={44} />
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-[14.5px] font-semibold">{bot.look.name}</span>
                    <StateChip state={bot.state} color={bot.look.color} />
                  </span>
                  <span className="block truncate text-[12px] text-muted-foreground">
                    <span className="font-medium" style={{ color: bot.look.color }}>
                      Bot
                    </span>{" "}
                    · {bot.look.does}
                  </span>
                </span>
              </button>
              {!unsaved && (
                <div role="tablist" aria-label={`${bot.look.name}: chat or work`} className="flex shrink-0 rounded-lg bg-surface/80 p-0.5 ring-1 ring-line">
                  {(
                    [
                      ["chat", ChatCircleDots, "Chat"],
                      ["work", Kanban, "Work"],
                    ] as const
                  ).map(([view, Mark, label]) => {
                    const on = botView === view;
                    return (
                      <button
                        key={view}
                        type="button"
                        role="tab"
                        aria-selected={on}
                        onClick={() => setBotView(view)}
                        className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[12px] font-medium transition ${
                          on ? "text-white shadow-xs" : "text-muted-foreground hover:bg-surface-2 hover:text-ink"
                        }`}
                        // The open one is filled with the bot's colour, so it reads at a glance on the tinted header.
                        style={on ? { background: bot.look.color } : undefined}
                      >
                        <Mark size={16} weight={on ? "bold" : "regular"} /> {label}
                      </button>
                    );
                  })}
                </div>
              )}
              {!solo && props.actions(bot, openTeam)}
            </>
          )}
        </header>}

        <div className={`min-h-0 flex-1 flex-col ${pane.kind === "none" ? "hidden" : "flex"}`}>
          {pane.kind === "chief" && <ChiefChat onBack={() => setPane({ kind: "none" })} onDetails={() => setDetails((v) => !v)} detailsOpen={details} />}
          {pane.kind === "team" && (
            <div className="flex min-h-0 flex-1 flex-col" style={{ zoom: CHAT_ZOOM }}>
              {props.teamChat(openBot, openWork)}
            </div>
          )}
          {pane.kind === "tasks" && <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">{props.tasks(openBot, openTeam)}</div>}
          {pane.kind === "map" && (
            <div className="relative min-h-0 flex-1">
              {props.map(
                // On the map, a bot's settings slide in over it; its chat opens as usual.
                (key, tab) => (tab === "settings" ? setMapBot(key) : openBot(key, tab)),
                openTeam,
                () => setPicking("map"),
              )}
              {mapAgent && (
                <BotDetail
                  key={mapAgent.stage.key}
                  bot={{
                    id: mapAgent.stage.key,
                    kind: "On this team",
                    name: mapAgent.look.name,
                    does: mapAgent.look.does,
                    color: mapAgent.look.color,
                    character: mapAgent.look.character,
                    tools: [],
                    meta: "",
                    ...props.botInfo?.(mapAgent.stage.key),
                  }}
                  onClose={() => setMapBot(null)}
                  onEdit={() => {
                    setMapBot(null);
                    openBot(mapAgent.stage.key, "settings");
                  }}
                  editLabel="All settings"
                  note="Its tools, model, files and wiring are in All settings."
                />
              )}
            </div>
          )}
          {bot &&
            (unsaved ? (
              <p className="m-auto max-w-[360px] px-6 text-center text-[13px] text-muted-foreground">
                Finish setting up {bot.look.name} in Settings on the right. Its chat and work open here once it&apos;s on the team.
              </p>
            ) : (
              <iframe
                key={`${bot.stage.key}-${botView}`}
                src={`/projects/${projectId}/${bot.stage.key}?embed=1&view=${botView === "work" ? "output" : "chat"}&box=pill`}
                title={`${bot.look.name}'s ${botView}`}
                className={`min-h-0 w-full flex-1 border-0 ${botView === "work" ? "bg-surface" : "bg-canvas"}`}
                style={botView === "chat" ? { zoom: CHAT_ZOOM } : undefined}
              />
            ))}
          {pane.kind === "bot" && !bot && (
            solo ? (
              <div className="m-6 flex-1 animate-pulse rounded-lg bg-surface-2" aria-label="Opening the bot" />
            ) : (
              <p className="m-auto text-[13px] text-muted-foreground">That bot is no longer on the team.</p>
            )
          )}
        </div>
        {picking && props.picker(() => setPicking(false), picking === "chat")}
      </main>

      {/* Right, beside the Chief's chat: its card, then its details (memory, history) or settings. */}
      {details && pane.kind === "chief" && (
        <aside className="my-2 mr-2 flex w-[clamp(420px,32vw,560px)] shrink-0 flex-col overflow-hidden rounded-xl border border-line bg-surface max-xl:hidden">
          <ChiefPanel close={closePanel} />
        </aside>
      )}

      {/* Right: details; with a bot open, also its settings. */}
      {details && pane.kind !== "none" && pane.kind !== "chief" && (
        <aside
          className="my-2 mr-2 flex w-[clamp(420px,32vw,560px)] shrink-0 flex-col overflow-hidden rounded-xl border border-line bg-surface max-xl:hidden"
        >
          {bot ? (
            // The bot as its card: its colour band, its face, its name; under it, Details and Settings.
            <PanelCard
              color={bot.look.color}
              face={<OrbFace color={bot.look.color} character={bot.look.character} icon={bot.look.icon} state={bot.state} size={74} />}
              name={bot.look.name}
              does={bot.look.does}
              close={closePanel}
              tabs={[
                { id: "details", label: "Details", disabled: unsaved },
                { id: "settings", label: "Settings" },
              ]}
              tab={sideNow}
              onTab={setSide}
            />
          ) : !solo ? (
            // The team as a card: the lead's face and colour, the project's name.
            <PanelCard
              color={leadColor(projectId)}
              face={<LeadOrb projectId={projectId} state={needsYou ? "your_turn" : busyNow ? "working" : "idle"} size={74} />}
              name={name}
              does={`The lead and ${agents.length} ${agents.length === 1 ? "bot" : "bots"}${website.length ? `, ${online ? "online" : "not online yet"}` : ""}`}
              close={closePanel}
              tabs={[
                { id: "details", label: "Details" },
                { id: "todo", label: "To-do" },
                { id: "settings", label: "Settings" },
              ]}
              tab={sideNow}
              onTab={setSide}
            />
          ) : (
            <div className="flex shrink-0 items-center justify-between gap-2 pl-4 pr-2 pt-2.5">
              <p className="text-[15px] font-semibold">Details</p>
              {closePanel}
            </div>
          )}

          {bot && sideNow === "settings" && (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <div className="px-5 pb-10">{props.settings(bot)}</div>
            </div>
          )}

          {/* The team's tasks: what's to do, in progress, waiting on you, and done. */}
          {!bot && !solo && sideNow === "todo" && (
            <div className="min-h-0 flex-1 overflow-y-auto p-4 pb-10">{props.tasks(openBot, openTeam, true)}</div>
          )}

          {/* The team's settings: its name and instructions, the lead's model, its history, deleting it. */}
          {!bot && !solo && sideNow === "settings" && (
            <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-4 pb-10">
              {props.project && <ProjectHeader projectId={projectId} name={name} agents={agents} settings={props.project} bare />}
              {modelPicker("lead", "The lead")}
              {props.project && <ProjectHistory projectId={projectId} settings={props.project} />}
              {deleteProject}
            </div>
          )}

          {sideNow === "details" && (
          <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-4">
            {/* The model the open bot thinks with (the lead's is in the team's settings). */}
            {bot && modelPicker(bot.stage.key, bot.look.name)}

          {solo && agents[0] && (
            <section>
              <p className="mb-2.5 text-[12px] font-medium text-faint">About</p>
              <p className="text-[14px] text-ink">{agents[0].look.does}</p>
              <p className="mt-2 text-[12px] leading-relaxed text-muted-foreground">
                Runs on its own, without a team. Its chat and files here are separate from its copies in
                your teams.
              </p>
            </section>
          )}

          {website.length > 0 && (
            <section>
              <p className="mb-2.5 text-[12px] font-medium text-faint">Website</p>
              <div className="flex gap-1">
                {website.map((a) => (
                  <span
                    key={a.stage.key}
                    title={`${a.look.name}: ${statusLine(a, approvable, false).text}`}
                    className={`h-2 flex-1 rounded-full ${
                      a.state === "done" || a.state === "skipped"
                        ? "bg-ink"
                        : a.state === "your_turn"
                          ? "bg-amber-400"
                          : a.state === "working"
                            ? "animate-pulse bg-primary/60"
                            : "bg-surface-2"
                    }`}
                  />
                ))}
              </div>
              <p className="mt-2 text-[14px] text-ink">
                {stepAt === -1 ? "All steps done" : `Step ${stepAt + 1} of ${website.length}, ${website[stepAt].look.name}`}
              </p>
              <p className="text-[12px] text-muted-foreground">{online ? "Online" : "Not online yet"}</p>
            </section>
          )}

          <section>
            <p className="mb-2.5 text-[12px] font-medium text-faint">Waiting for you</p>
            {waitCount === 0 ? (
              <p className="text-[14px] text-muted-foreground">Nothing right now.</p>
            ) : (
              <div className="space-y-2">
                {leadAsks && (
                  <button type="button" onClick={openTeam} className="block w-full rounded-lg border border-line px-3 py-2 text-left transition hover:bg-surface-2">
                    <span className="line-clamp-2 text-[14px] text-ink">{leadAsks}</span>
                    <span className="mt-0.5 block text-[12px] text-muted-foreground">The lead asks</span>
                  </button>
                )}
                {waiting.map((a) => (
                  <div key={a.stage.key} className="rounded-lg border border-line px-3 py-2">
                    <div className="flex items-center gap-2">
                      <OrbFace color={a.look.color} character={a.look.character} icon={a.look.icon} state={a.state} size={32} />
                      <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{a.look.name}</span>
                    </div>
                    <p className="mt-1 text-[12px] text-muted-foreground">
                      {approvable[a.stage.key] ? "Finished. Its work is ready for your approval." : "Asked you something."}
                    </p>
                    <div className="mt-2 flex gap-1.5">
                      {approvable[a.stage.key] && (
                        <button
                          type="button"
                          onClick={() => props.onApprove(a.stage.key)}
                          className="inline-flex h-8 items-center gap-1 rounded-md bg-primary px-3 text-[12px] font-medium text-primary-foreground transition hover:bg-primary/90"
                        >
                          <SealCheck size={13} weight="bold" /> Approve
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openBot(a.stage.key)}
                        className="inline-flex h-8 items-center rounded-md border border-line px-3 text-[12px] font-medium transition hover:bg-surface-2"
                      >
                        {approvable[a.stage.key] ? "Look first" : "Reply"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {!solo && (
            <section>
              <p className="mb-2.5 text-[12px] font-medium text-faint">Team</p>
              <div className="space-y-1.5">
                {(() => {
                  const { auto, of, set, bots, setOne } = props.autopilot;
                  const on = of > 0 && auto === of;
                  const rows = bots.flatMap((b) => {
                    const a = agents.find((x) => x.stage.key === b.key);
                    return a ? [{ ...b, a }] : [];
                  });
                  return (
                    <div className="rounded-lg border border-line">
                    <div className="flex items-center gap-3 px-3 py-2.5">
                      {/* The lead itself, with an approval seal: green while it approves for you. */}
                      <span className="relative shrink-0" aria-hidden>
                        <LeadOrb projectId={projectId} state="idle" size={34} />
                        <span className="absolute -bottom-1 -right-1 grid size-[18px] place-items-center rounded-full bg-surface shadow-[0_0_0_2px_var(--color-surface)]">
                          <SealCheck size={16} weight="fill" className={on ? "text-[#1c9b62]" : "text-faint"} />
                        </span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[14px] font-medium text-ink">Let the lead decide</span>
                        <span
                          className="block truncate text-[12px] text-muted-foreground"
                          title={on ? "Every bot's work is approved without you, putting the site online and saving to GitHub included. You're still asked for facts only you know." : undefined}
                        >
                          {on ? "Approves all work, going online included" : auto > 0 ? `${auto} of ${of} bots approve on their own` : "Approves the bots' work for you"}
                        </span>
                      </span>
                      <Toggle on={on} size="md" label="Let the lead decide" disabled={of === 0} onClick={() => set(!on)} />
                    </div>
                    {rows.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setPerBot((v) => !v)}
                        aria-expanded={perBot}
                        className="flex w-full items-center gap-1.5 border-t border-line px-3 py-2 text-left text-[12px] font-medium text-muted-foreground transition hover:text-ink"
                      >
                        <CaretDown size={12} weight="bold" className={`transition-transform ${perBot ? "rotate-180" : ""}`} />
                        {perBot ? "Hide the bots" : "Choose for each bot"}
                      </button>
                    )}
                    {perBot && rows.length > 0 && (
                      <ul className="space-y-0.5 px-1.5 pb-1.5">
                        {rows.map(({ key, auto: mine, a }) => (
                          <li key={key} className="flex items-center gap-2.5 rounded-md px-1.5 py-1.5">
                            <OrbFace color={a.look.color} character={a.look.character} icon={a.look.icon} state="idle" size={24} />
                            <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{a.look.name}</span>
                            <span role="group" aria-label={`${a.look.name}: who approves its work`} className="flex shrink-0 rounded-md bg-surface-2 p-0.5">
                              {([false, true] as const).map((choice) => (
                                <button
                                  key={String(choice)}
                                  type="button"
                                  aria-pressed={mine === choice}
                                  onClick={() => mine !== choice && setOne(key, choice)}
                                  title={choice ? "The lead approves its work" : "Waits for your approval"}
                                  className={`h-6 rounded px-2 text-[11.5px] font-medium transition ${
                                    mine === choice ? "bg-white text-ink shadow-sm" : "text-muted-foreground hover:text-ink"
                                  }`}
                                >
                                  {choice ? "Auto" : "Ask me"}
                                </button>
                              ))}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    </div>
                  );
                })()}
                <button
                  type="button"
                  onClick={() => setAddingTeam(true)}
                  className="flex w-full items-center gap-3 rounded-lg border border-line px-3 py-2.5 text-left transition hover:bg-surface-2"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-ink">
                    <UsersThree size={19} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-medium text-ink">Add a team</span>
                    <span className="block truncate text-[12px] text-muted-foreground">Bug fixing, full-stack, review and test</span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setAddingService(true)}
                  className="flex w-full items-center gap-3 rounded-lg border border-line px-3 py-2.5 text-left transition hover:bg-surface-2"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-ink">
                    <Plugs size={19} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-medium text-ink">Add a service</span>
                    <span className="block truncate text-[12px] text-muted-foreground">
                      {props.services.ids.length === 0
                        ? "GitHub, Vercel, Slack and more, for the lead"
                        : props.services.names.length === props.services.ids.length
                          ? `The lead uses ${props.services.names.join(", ")}`
                          : `${props.services.ids.length} on the lead`}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => toggleView("map")}
                  aria-current={pane.kind === "map" || undefined}
                  className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition hover:bg-surface-2 ${
                    pane.kind === "map" ? "border-ink/30 bg-surface-2" : "border-line"
                  }`}
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-ink">
                    <Graph size={19} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-medium text-ink">Team map</span>
                    <span className="block truncate text-[12px] text-muted-foreground">
                      {pane.kind === "map" ? "Open. Click again to go back to the chat" : "Who works with whom, and wiring bots together"}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => toggleView("tasks")}
                  aria-current={pane.kind === "tasks" || undefined}
                  className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition hover:bg-surface-2 ${
                    pane.kind === "tasks" ? "border-ink/30 bg-surface-2" : "border-line"
                  }`}
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-ink">
                    <ListChecks size={19} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="text-[14px] font-medium text-ink">Tasks</span>
                      {tasks.length > 0 && (
                        <span className="text-[12px] tabular-nums text-muted-foreground">
                          {tasksDone}/{tasks.length}
                        </span>
                      )}
                    </span>
                    {tasks.length === 0 ? (
                      <span className="block truncate text-[12px] text-muted-foreground">None yet. Ask the team for something.</span>
                    ) : (
                      <>
                        <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-surface-2">
                          <span className="block h-full rounded-full bg-ink transition-[width] duration-500" style={{ width: `${(tasksDone / tasks.length) * 100}%` }} />
                        </span>
                        <span className="mt-1 block truncate text-[12px] text-muted-foreground">
                          {tasksDone} of {tasks.length} done
                          {tasks.some((t) => t.status === "doing") ? `, ${tasks.filter((t) => t.status === "doing").length} doing` : ""}
                        </span>
                      </>
                    )}
                  </span>
                </button>
                <ProjectMemory projectId={projectId} />
              </div>
            </section>
          )}

          {!bot && !solo && (
            <ProjectMembers projectId={projectId} agents={agents} onOpenLead={openTeam} onOpenBot={(key) => openBot(key)} onAdd={() => setPicking("chat")} />
          )}

          {working.length > 0 && (
            <section>
              <p className="mb-2.5 text-[12px] font-medium text-faint">Working now</p>
              <div className="space-y-1.5">
                {working.map((a) => (
                  <button key={a.stage.key} type="button" onClick={() => openBot(a.stage.key)} className="flex w-full items-center gap-2 text-left">
                    <OrbFace color={a.look.color} character={a.look.character} icon={a.look.icon} state="working" size={32} />
                    <span className="truncate text-[14px]">{a.look.name}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          </div>
          )}
        </aside>
      )}
      </>
      )}
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
      {creating && <NewProjectDialog template={startWith} onClose={() => setCreating(false)} />}
      {addingTeam && <AddTeamDialog onAdd={props.addTeam} onClose={() => setAddingTeam(false)} />}
      {addingService && <AddServiceDialog value={props.services.ids} onChange={props.services.onChange} onClose={() => setAddingService(false)} />}
      {removing && <RemoveProjectDialog project={removing} onClose={() => setRemoving(null)} onRemoved={() => router.push("/")} />}
    </div>
  );
}

/** The middle with no chat open: the open project's row was clicked again. */
function EmptyChat({ onNew }: { onNew: () => void }) {
  return (
    <div className="m-auto flex max-w-[360px] flex-col items-center px-6 text-center">
      <LogoLoader size={64} once />
      <h2 className="mt-5 text-[17.5px] font-semibold tracking-tight text-ink">No chat open</h2>
      <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted-foreground">Pick a team on the left to open its chat, or start a new one.</p>
      <button
        type="button"
        onClick={onNew}
        className="mt-5 inline-flex h-10 items-center gap-2 rounded-full bg-ink px-5 text-[12.5px] font-medium text-white transition hover:bg-ink/85"
      >
        <Plus size={15} weight="bold" /> New team
      </button>
    </div>
  );
}
