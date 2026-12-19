"use client";

import { prefetchTeam } from "@/lib/teamCache";
import {
  ArrowsClockwise,
  Bell,
  CaretDown,
  CaretLeft,
  ChatCircleDots,
  FolderSimple,
  GearSix,
  Graph,
  Kanban,
  ListChecks,
  MagnifyingGlass,
  Plugs,
  PlugsConnected,
  Plus,
  Pulse,
  SealCheck,
  SidebarSimple,
  Trash,
  UsersThree,
  X,
} from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import RemoveProjectDialog from "@/components/home/RemoveProjectDialog";
import { Toggle } from "@/components/ui/motion";
import { api, type Project } from "@/lib/api";
import { useT } from "@/lib/i18n";
import LogoLoader from "@/components/LogoLoader";
import { preview, useLeadChats, useSoloChats, WorkingRing } from "@/components/shell/ChatList";
import type { LeadChatSummary, LeadInfo, SoloChatSummary } from "@/lib/api";
import { type AgentView, customLook, firstLine } from "@/components/team/agents";
import type { SavedAgent } from "@/components/team/library";
import { leadColor, LeadOrb, OrbFace, StateChip } from "@/components/team/Orb";
import AddServiceDialog from "./AddServiceDialog";
import { AddTeamDialog, NewProjectDialog } from "./Harnesses";
import ModelPicker from "./ModelPill";
import NeedsYou from "./NeedsYou";
import TeamOrder from "./TeamOrder";
import ServersList from "./ServersList";
import ErpPanel from "./ErpPanel";
import BotsHub, { BotDetail } from "./BotsHub";
import ChiefChat, { ChiefTile } from "./ChiefChat";
import MenuButton from "./MenuButton";
import PhoneMenu from "./PhoneMenu";
import { ChiefPanel } from "./ChiefDetails";
import PanelCard from "./PanelCard";
import { showSend } from "./SendAsks";
import ProjectMemory from "./ProjectMemory";
import { BotFace, MobileTabs, type Section } from "./Rail";
import BrandMark from "@/components/BrandMark";
import { LanguageToggle } from "@/components/LanguageSwitch";
import { ActivityPage, ConnectionsPage, FilesPage, RoutinesPage, TeamFolder, TeamWorking, useActivityCount, useWaitingSends, sendLine, sendTo, WaitingPage } from "./HubPages";
import WorkflowsHub from "./WorkflowsHub";
import { ProjectHeader, ProjectHistory, ProjectMembers, type ProjectSettings } from "./ProjectPanel";
import SettingsDialog from "./SettingsDialog";

/** Where the right panel's shown or hidden choice is kept (this browser). */
const DETAILS_KEY = "stackee.v2.details";

/** Where the open section (Chat, Bots or Workflows) is kept: the address, ?view=bots. */
const SECTIONS: Section[] = ["chat", "bots", "workflows", "waiting", "routines", "activity", "files", "connections"];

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
  /** A bot on the team may use the ERP ("Use the ERP"): the details show the project's ERP panel. */
  erp?: boolean;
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
/** Below this width the right panel doesn't fit beside the chat: it slides over it, opened by a tap. */
const NARROW = "(max-width: 1279px)";
const onResize = (changed: () => void) => {
  const query = window.matchMedia(NARROW);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
};
/** The right panel on a phone or tablet: over the chat, full width on a phone. */
const PANEL =
  "my-2 mr-2 flex w-[clamp(420px,32vw,560px)] shrink-0 flex-col overflow-hidden rounded-xl border border-line bg-surface max-xl:fixed max-xl:inset-y-0 max-xl:right-0 max-xl:z-50 max-xl:m-0 max-xl:w-[440px] max-xl:rounded-none max-xl:border-y-0 max-xl:border-r-0 max-xl:shadow-[0_24px_60px_-20px_rgba(15,23,42,0.45)] max-xl:[animation:sheet-in_220ms_ease-out] max-md:w-full max-md:border-l-0";


export default function ProjectV2(props: V2Props) {
  const { projectId, name, agents, lead, approvable, solo } = props;
  const t = useT();
  // A bot run on its own opens on its chat; a project on its team chat.
  const [pane, setPane] = useState<Pane>(solo ? { kind: "bot", key: agents[0]?.stage.key ?? "agent-solo" } : { kind: "team" });
  // The start page (localhost:3000/, signing in lands there) and "?chief" in the address open the Chief first.
  // A team's own address opens that team, on a phone too: a reload or a shared link lands where it points
  // (the Chief being open is in the address itself, "?chief", so a reload keeps it).
  useEffect(() => {
    if (!solo && (window.location.pathname === "/" || new URLSearchParams(window.location.search).has("chief"))) setPane({ kind: "chief" });
  }, [solo]);
  const [side, setSide] = useState<Side>("details");
  // Shown or hidden, the right panel stays that way: across bots, the team chat, other projects and visits.
  // On a phone or tablet it slides over the chat instead, closed until the header is tapped.
  const narrow = useSyncExternalStore(onResize, () => window.matchMedia(NARROW).matches, () => false);
  const [sheet, setSheet] = useState(false);
  // On a phone the chat's menu button opens the menu: a drawer from the left, over the chat.
  const [drawer, setDrawerNow] = useState(false);
  // Mounted from its first opening on, so it can slide shut as well as open.
  const [menuEver, setMenuEver] = useState(false);
  const setDrawer = (open: boolean) => {
    if (open) setMenuEver(true);
    setDrawerNow(open);
  };
  const [wide, setDetailsNow] = useState(() => typeof window === "undefined" || localStorage.getItem(DETAILS_KEY) !== "0");
  const details = narrow ? sheet : wide;
  // On a phone or tablet the panel covers the chat: Escape closes it too.
  useEffect(() => {
    if (!narrow || !sheet) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setSheet(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [narrow, sheet]);
  const setDetails = (v: boolean | ((was: boolean) => boolean)) =>
    narrow ? setSheet(v) : setDetailsNow((was) => {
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
  // The address says when the Chief's chat is on screen ("?chief"), so a reload opens it again. Leaving it
  // (another chat, or Bots or Workflows) drops the mark, and on the start page the address becomes the project's.
  const wasChief = useRef(false);
  useEffect(() => {
    if (solo) return;
    const url = new URL(window.location.href);
    if (pane.kind === "chief" && section === "chat") {
      wasChief.current = true;
      if (url.pathname === "/" || url.searchParams.has("chief")) return;
      url.searchParams.set("chief", "");
    } else {
      if (!wasChief.current) return;
      if (url.pathname === "/") url.pathname = `/${projectId}`;
      url.searchParams.delete("chief");
    }
    const next = url.pathname + url.search.replace(/([?&]chief)=(?=&|$)/, "$1") + url.hash;
    if (next !== window.location.pathname + window.location.search + window.location.hash) window.history.replaceState(window.history.state, "", next);
  }, [pane.kind, projectId, solo, section]);
  // The Chat list beside the rail: clicking Chat again while it's open hides it (and shows it again),
  // remembered on this browser.
  const [listHidden, setListHiddenNow] = useState(() => typeof window !== "undefined" && window.localStorage.getItem("stackee:list-hidden") === "1");
  const setListHidden = (hidden: boolean) => {
    setListHiddenNow(hidden);
    window.localStorage.setItem("stackee:list-hidden", hidden ? "1" : "0");
  };
  // The Teams heading's search: a magnifier that opens a box (Ctrl+K too).
  const [finding, setFinding] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const activityCount = useActivityCount();
  useEffect(() => {
    if (finding) search.current?.focus();
  }, [finding]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setFinding(true);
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
  // The open bot's views loaded so far (its chat, its work): kept on the page while that bot stays open.
  const [keptViews, setKeptViews] = useState<{ bot: string | null; views: ("chat" | "work")[] }>({ bot: null, views: [] });
  const openKey = pane.kind === "bot" ? pane.key : null;
  if (keptViews.bot !== openKey || (openKey && !keptViews.views.includes(botView)))
    setKeptViews((was) => (was.bot === openKey ? { bot: openKey, views: [...was.views, botView] } : { bot: openKey, views: openKey ? [botView] : [] }));
  // The bot whose settings are open over the team map (its Settings button on the map).
  const [mapBot, setMapBot] = useState<string | null>(null);
  const openBot = (key: string, tab?: "chat" | "settings" | "work") => {
    setSection("chat");
    setPane({ kind: "bot", key });
    setBotView(tab === "work" ? "work" : "chat");
    if (tab === "settings") {
      setSide("settings");
      setDetails(true);
    } else if (narrow) setSheet(false); // on a phone or tablet the panel covered the chat: show the bot
  };
  // A bot's work opened from the team chat (a checklist to finish, an output to review).
  const openWork = (key: string) => openBot(key, "work");
  const sends = useWaitingSends();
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
  const teamSends = sends.filter((r) => r.project_id === projectId);
  const panelCount = waitCount + teamSends.length;
  const working = agents.filter((a) => a.state === "working");
  // This project's face in the list: wide-eyed whenever it waits on the owner, as the other rows are
  // (the lead's question, a bot's work to approve, a website ready to go online, a pick to make).
  const needsYou = waitCount > 0 || lead?.state.status === "waiting_owner" || !!projects?.find((c) => c.id === projectId)?.needs_you;
  const busyNow = !needsYou && !!(working.length || lead?.busy);
  const lastLead = [...(lead?.messages ?? [])].reverse().find((m) => m.content?.trim());
  const teamLine = leadAsks
    ? t("Lead: {text}", { text: firstLine(leadAsks, 40) })
    : working.length
      ? t("{names} working", { names: working.map((w) => w.look.name).join(", ") })
      : lastLead
        ? t(lastLead.role === "user" ? "You: {text}" : "Lead: {text}", { text: firstLine(lastLead.content, 40) })
        : t("Tell the team what you need");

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
      aria-label={t("Close the map")}
      title={t("Back to the team chat")}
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
        <span className="block text-[14px] font-medium text-danger">{t("Delete team")}</span>
        <span className="block truncate text-[12px] text-muted-foreground">{t("Removes it and everything made for it")}</span>
      </span>
    </button>
  );
  // Closes the right panel; the chat's header brings it back.
  const closePanel = (
    <button
      type="button"
      onClick={() => setDetails(false)}
      aria-label={t("Close the panel")}
      title={t("Close")}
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
  const tasksDone = tasks.filter((x) => x.status === "done").length;

  const row = (selected: boolean) =>
    `flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors ${selected ? "bg-[#ececec]" : "hover:bg-[#f0f0f0]"}`;

  return (
    // Clipped to the screen: the app slid aside for the phone's menu mustn't widen the page.
    <div className="relative h-[100dvh] overflow-hidden">
      {/* The phone's menu sits behind the app: its menu button slides the app aside to show it. */}
      {menuEver && !solo && (
        <PhoneMenu
          open={drawer}
          onClose={() => setDrawer(false)}
          chiefOn={section === "chat" && pane.kind === "chief"}
          onChief={() => {
            setDrawer(false);
            setSection("chat");
            setPane({ kind: "chief" });
          }}
          teams={(projects?.some((c) => c.id === projectId) ? projects : [{ id: projectId, name } as LeadChatSummary]).map((c) =>
            c.id === projectId
              ? { id: c.id, name, waiting: needsYou, busy: busyNow }
              : { id: c.id, name: c.name, waiting: !!c.needs_you, busy: !!c.busy && !c.needs_you },
          )}
          currentId={projectId}
          teamOn={section === "chat" && pane.kind === "team"}
          onTeam={() => {
            setDrawer(false);
            setSection("chat");
            openTeam();
          }}
          onNew={() => {
            setDrawer(false);
            setStartWith(undefined);
            setCreating(true);
          }}
          onSection={(s) => {
            setDrawer(false);
            setSection(s);
          }}
          onSettings={() => {
            setDrawer(false);
            setSettingsOpen(true);
          }}
        />
      )}
    <div
      className={`relative z-10 flex h-[100dvh] overflow-hidden bg-sidebar transition-[transform,border-radius] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${
        drawer ? "max-md:translate-x-[80%] max-md:rounded-[28px] max-md:shadow-[-12px_0_40px_-12px_rgba(15,23,42,0.25)] max-md:ring-1 max-md:ring-line" : ""
      }`}
    >
      {/* Slid aside, the app is a way back: a tap anywhere on it closes the menu. */}
      {drawer && (
        <button type="button" aria-label={t("Close the menu")} onClick={() => setDrawer(false)} className="absolute inset-0 z-[70] cursor-default md:hidden" />
      )}
      {/* On a phone: the sections in a pill floating over the bottom, wherever no chat is open
          (in a chat, its menu button opens the menu instead). */}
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
      {/* The sidebar: the Chief, what runs across every team, then the teams as folders. Collapsed, a
          narrow strip keeps the button that opens it again. On a phone it's the home screen (no chat open). */}
      {listHidden && !solo && (
        <div className="flex w-12 shrink-0 flex-col items-center pt-3 max-md:hidden">
          <button
            type="button"
            onClick={() => setListHidden(false)}
            aria-label={t("Show the sidebar")}
            title={t("Show the sidebar")}
            className="grid size-9 place-items-center rounded-lg text-muted-foreground transition hover:bg-[#ececec] hover:text-ink"
          >
            <SidebarSimple size={19} />
          </button>
        </div>
      )}
      <aside
        className={`flex w-[272px] shrink-0 flex-col ${section === "chat" && pane.kind === "none" ? "max-md:w-full max-md:pb-24" : "max-md:hidden"} ${
          listHidden && !solo ? "md:hidden" : ""
        }`}
      >
        <div className="flex h-14 shrink-0 items-center justify-between pl-4 pr-2">
          <BrandMark />
          {!solo && (
            <button
              type="button"
              onClick={() => setListHidden(true)}
              aria-label={t("Hide the sidebar")}
              title={t("Hide the sidebar")}
              className="grid size-9 place-items-center rounded-lg text-muted-foreground transition hover:bg-[#ececec] hover:text-ink max-md:hidden"
            >
              <SidebarSimple size={19} />
            </button>
          )}
        </div>

        {(() => {
          // Every project in the list's own order (latest first); before it loads, this project alone.
          const q = query.trim().toLowerCase();
          const all = (solo || projects?.some((c) => c.id === projectId) ? (projects ?? []) : [{ id: projectId, name } as LeadChatSummary]).filter(
            (c) => !q || (c.id === projectId ? name : c.name).toLowerCase().includes(q),
          );
          const waits = (c: LeadChatSummary) => (c.id === projectId ? needsYou : c.needs_you);
          const waitingTeams = (projects ?? []).filter(waits).length;
          // Bots run on their own: shown only while its own workspace is open ("Open its work" from the Chief).
          const bots = (soloChats ?? []).filter((b) => b.bot_id === solo && (!q || b.name.toLowerCase().includes(q)));
          const botWaits = (b: SoloChatSummary) => (b.bot_id === solo ? agents[0]?.state === "your_turn" : b.needs_you);
          const waitingSends = sends.length;
          const waitingBots = (soloChats ?? []).filter(botWaits).length;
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
                {/* Selected: a bolder outline. Filled shapes turn line icons (the plug, the pulse) into blocks. */}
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
          const botRow = (b: SoloChatSummary) => {
            const look = customLook({ id: b.bot_id, name: b.name, does: b.does, color: b.color, icon: b.icon, character: b.character ?? undefined, after: "" });
            const selected = solo === b.bot_id;
            const me = selected ? agents[0] : undefined;
            const busy = me ? me.state === "working" : b.busy && !b.needs_you;
            const waiting = botWaits(b);
            const line = me ? t(statusLine(me, approvable, true).text) : b.does || t("Ready to start");
            return (
              <Link key={b.bot_id} href={`/v2/bot/${b.bot_id}`} title={b.does || undefined} className={row(selected)} aria-current={selected || undefined}>
                <WorkingRing busy={busy} className="size-8">
                  <OrbFace color={look.color} character={look.character} icon={look.icon} state={waiting ? "your_turn" : busy ? "working" : "idle"} size={busy ? 26 : 32} />
                </WorkingRing>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-ink">{b.name}</span>
                  <span className={`block truncate text-[11.5px] ${waiting ? "text-amber-700" : "text-muted-foreground"}`}>{line}</span>
                </span>
              </Link>
            );
          };
          // A team: a folder in its colour, its name, a dot when it works or needs you. This project's opens here.
          const teamRow = (c: LeadChatSummary) => {
            const here = c.id === projectId;
            const busy = here ? busyNow : c.busy && !c.needs_you;
            const waiting = waits(c) || sends.some((r) => r.project_id === c.id);
            const selected = here && section === "chat" && pane.kind !== "chief" && pane.kind !== "none";
            const cls = `flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] transition ${
              selected ? "bg-[#e7e7e7] font-medium text-ink" : "text-[#404040] hover:bg-[#ececec] hover:text-ink"
            }`;
            const body = (
              <>
                <TeamFolder id={c.id} needsYou={waiting} />
                <span className="min-w-0 flex-1 truncate">{here ? name : c.name}</span>
                {waiting ? <span className="shrink-0 text-[10.5px] font-medium text-amber-700">{t("Needs you")}</span> : busy && <TeamWorking />}
              </>
            );
            return here ? (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  setSection("chat");
                  openTeam();
                }}
                className={cls}
                aria-current={selected || undefined}
                title={here ? teamLine : undefined}
              >
                {body}
              </button>
            ) : (
              <Link
                key={c.id}
                href={`/${c.id}`}
                onPointerEnter={() => prefetchTeam(c.id)}
                onPointerDown={() => prefetchTeam(c.id)}
                onFocus={() => prefetchTeam(c.id)}
                className={cls}
                title={preview(c)}
              >
                {body}
              </Link>
            );
          };
          return (
            <>
              {/* One of the owner's own bots, on its own page: the Chief stays a click away (and from it, everything else). */}
              {solo && <ChiefTile selected={false} onOpen={() => router.push("/?chief")} />}
              {!solo && (
                <>
                  <ChiefTile
                    selected={section === "chat" && pane.kind === "chief"}
                    onOpen={() => {
                      setSection("chat");
                      setPane({ kind: "chief" });
                    }}
                  />
                  <nav className="shrink-0 space-y-0.5 px-2" aria-label={t("Across your teams")}>
                    {navItem("waiting", Bell, "Waiting for you", waitingTeams + waitingBots + waitingSends)}
                    {navItem("routines", ArrowsClockwise, "Routines")}
                    {navItem("activity", Pulse, "Activity", activityCount, "bg-[#2266d4]")}
                    {navItem("files", FolderSimple, "Files")}
                    {navItem("connections", PlugsConnected, "Connections")}
                  </nav>
                </>
              )}

              <div className="mt-4 flex shrink-0 items-center gap-0.5 pb-1 pl-4 pr-2">
                <p className="flex-1 text-[11.5px] font-medium text-faint">
                  {t("Teams")} <span className="tabular-nums">{all.length}</span>
                </p>
                <button
                  type="button"
                  onClick={() => {
                    if (finding) setQuery("");
                    setFinding(!finding);
                  }}
                  aria-label={t("Search teams")}
                  title={t("Search teams")}
                  className={`grid size-7 place-items-center rounded-md transition hover:bg-[#ececec] hover:text-ink ${finding ? "text-ink" : "text-muted-foreground"}`}
                >
                  <MagnifyingGlass size={15} />
                </button>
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
              {finding && (
                <label className="mx-2 mb-1 flex h-8 shrink-0 items-center gap-2 rounded-lg bg-surface px-2.5 text-muted-foreground ring-1 ring-line focus-within:ring-line-strong">
                  <MagnifyingGlass size={14} className="shrink-0" />
                  <input
                    ref={search}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        setQuery("");
                        setFinding(false);
                      }
                    }}
                    placeholder={t("Search")}
                    aria-label={t("Search teams")}
                    className="min-w-0 flex-1 bg-transparent text-[12.5px] text-ink outline-none placeholder:text-muted-foreground"
                  />
                  {query && (
                    <button type="button" onClick={() => setQuery("")} aria-label={t("Clear search")} className="text-faint hover:text-ink">
                      <X size={12} weight="bold" />
                    </button>
                  )}
                </label>
              )}

              <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
                <div className="space-y-0.5">{all.map(teamRow)}</div>
                {q && all.length === 0 && <p className="px-2.5 py-2 text-[12px] text-faint">{t("No teams match.")}</p>}
                {bots.length > 0 && (
                  <>
                    <SectionHead title={t("Bots")} count={bots.length} hint={t("One bot, its own chat, outside any team")} />
                    <div className="space-y-0.5">{bots.map(botRow)}</div>
                  </>
                )}
              </div>

              {!solo && (
                <div className="shrink-0 space-y-0.5 border-t border-line/70 p-2 max-md:hidden">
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
              )}
            </>
          );
        })()}
      </aside>

      {section !== "chat" && !solo ? (
        <main className="relative my-2 mr-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-line bg-canvas shadow-xs max-md:m-0 max-md:rounded-none max-md:border-0 max-md:pb-24">
          {section === "bots" ? (
            <BotsHub />
          ) : section === "waiting" ? (
            <WaitingPage
              teams={projects}
              onChief={() => {
                if (solo) return router.push("/?chief");
                setSection("chat");
                setPane({ kind: "chief" });
              }}
            />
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
      ) : (
      <>

      {/* Middle: the open chat. */}
      <main
        className={`relative my-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-line bg-canvas shadow-xs transition-colors md:mr-2 max-md:m-0 max-md:rounded-none max-md:border-0 ${pane.kind === "none" ? "max-md:hidden" : ""}`}
        style={bot ? { borderColor: `${bot.look.color}66` } : undefined}
      >
        {pane.kind === "none" && <EmptyChat onNew={() => setCreating(true)} />}
        {/* A bot's screen wears its colour (a band on top, a tinted header); the team chat stays plain. */}
        {pane.kind !== "none" && pane.kind !== "chief" && <header
          className="flex h-[72px] shrink-0 items-center gap-3 border-b border-line bg-surface px-5 max-md:gap-2 max-md:px-3"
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
          {pane.kind === "team" && !solo && <MenuButton onClick={() => setDrawer(true)} />}
          {(pane.kind === "map" || pane.kind === "tasks") && !solo && (
            <button
              type="button"
              onClick={openTeam}
              aria-label={t("Back to the team chat")}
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
              title={details ? t("Hide details") : t("Show details")}
              className="-mx-2 flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-surface-2"
            >
              <LeadOrb projectId={projectId} state={working.length || lead?.busy ? "working" : "idle"} size={44} />
              <span className="min-w-0 flex-1">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-[14.5px] font-semibold">{name}</span>
                  <span className="inline-flex h-5 shrink-0 items-center gap-1 rounded-full bg-ink px-2 text-[10px] font-semibold text-white">
                    <UsersThree size={12} weight="bold" /> {t("Team")}
                  </span>
                </span>
                <span className="block truncate text-[12px] text-muted-foreground">
                  {agents.length === 0
                    ? t("Team chat · you and Stackee")
                    : agents.length === 1
                      ? t("Team chat · you, Stackee and 1 bot")
                      : t("Team chat · you, Stackee and {n} bots", { n: agents.length })}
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
              title={details ? t("Hide details") : t("Show details")}
              className="-mx-2 min-w-0 flex-1 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-surface-2"
            >
              <span className="block text-[14.5px] font-semibold">{t("Team map")}</span>
              <span className="block truncate text-[12px] text-muted-foreground">{t("Who works with whom. Drag from a bot's dot to another to wire them.")}</span>
            </button>
          )}
          {pane.kind === "tasks" && (
            <button
              type="button"
              onClick={() => setDetails((v) => !v)}
              aria-expanded={details}
              title={details ? t("Hide details") : t("Show details")}
              className="-mx-2 min-w-0 flex-1 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-surface-2"
            >
              <span className="block text-[14.5px] font-semibold">{t("Tasks")}</span>
              <span className="block truncate text-[12px] text-muted-foreground">{t("What the lead planned, bot by bot")}</span>
            </button>
          )}
          {bot && pane.kind === "bot" && (
            <>
              {!solo && (
                <button
                  type="button"
                  onClick={openTeam}
                  aria-label={t("Back to the team chat")}
                  title={t("Back to the team chat")}
                  // On a phone a round floating button, like the menu button in the team and Chief chats.
                  className="-ml-2 grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground transition hover:bg-surface/80 hover:text-ink max-md:ml-0 max-md:size-10 max-md:rounded-full max-md:border max-md:border-line max-md:bg-surface max-md:text-ink max-md:shadow-[0_6px_18px_-10px_rgba(15,23,42,0.45)] max-md:active:scale-95"
                >
                  <CaretLeft size={20} weight="bold" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setDetails((v) => !v)}
                aria-expanded={details}
                title={details ? t("Hide details") : t("Show details")}
                className="-mx-2 flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-surface/70"
              >
                <span className="contents max-sm:hidden">
                  <OrbFace color={bot.look.color} character={bot.look.character} icon={bot.look.icon} state={bot.state} size={44} />
                </span>
                <span className="hidden max-sm:contents">
                  <OrbFace color={bot.look.color} character={bot.look.character} icon={bot.look.icon} state={bot.state} size={34} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-[14.5px] font-semibold">{bot.look.name}</span>
                    {/* On a phone the state moves to the line below, so the name keeps its room. */}
                    <span className="contents max-sm:hidden">
                      <StateChip state={bot.state} color={bot.look.color} />
                    </span>
                  </span>
                  <span className="mt-0.5 hidden max-sm:flex">
                    <StateChip state={bot.state} color={bot.look.color} />
                  </span>
                  <span className="block truncate text-[12px] text-muted-foreground max-sm:hidden">
                    <span className="font-medium" style={{ color: bot.look.color }}>
                      {t("Bot")}
                    </span>{" "}
                    · {bot.look.does}
                  </span>
                </span>
              </button>
              {!unsaved && (
                <div role="tablist" aria-label={t("{name}: chat or work", { name: bot.look.name })} className="flex shrink-0 rounded-lg bg-surface/80 p-0.5 ring-1 ring-line">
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
                        className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[12px] font-medium transition max-sm:px-2.5 ${
                          on ? "text-white shadow-xs" : "text-muted-foreground hover:bg-surface-2 hover:text-ink"
                        }`}
                        // The open one is filled with the bot's colour, so it reads at a glance on the tinted header.
                        style={on ? { background: bot.look.color } : undefined}
                      >
                        {/* On a phone the icon alone, so the bot's name keeps its room. */}
                        <Mark size={16} weight={on ? "bold" : "regular"} /> <span className="max-sm:sr-only">{t(label)}</span>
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
          {pane.kind === "chief" && <ChiefChat onBack={() => setDrawer(true)} onDetails={() => setDetails((v) => !v)} detailsOpen={details} />}
          {pane.kind === "team" && (
            <div className="flex min-h-0 flex-1 flex-col">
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
                  editLabel={t("All settings")}
                  note={t("Its tools, model, files and wiring are in All settings.")}
                />
              )}
            </div>
          )}
          {bot &&
            (unsaved ? (
              <p className="m-auto max-w-[360px] px-6 text-center text-[13px] text-muted-foreground">
                {t("Finish setting up {name} in Settings on the right. Its chat and work open here once it's on the team.", { name: bot.look.name })}
              </p>
            ) : (
              // Chat and Work each load once and then stay: switching between them is instant, not a
              // fresh page each time (the other one is only hidden).
              (["chat", "work"] as const)
                .filter((view) => view === botView || (keptViews.bot === bot.stage.key && keptViews.views.includes(view)))
                .map((view) => (
                  <iframe
                    key={`${bot.stage.key}-${view}`}
                    src={`/projects/${projectId}/${bot.stage.key}?embed=1&view=${view === "work" ? "output" : "chat"}&box=pill`}
                    title={view === "work" ? t("{name}'s work", { name: bot.look.name }) : t("{name}'s chat", { name: bot.look.name })}
                    className={`min-h-0 w-full flex-1 border-0 ${view === "work" ? "bg-surface" : "bg-canvas"} ${view === botView ? "" : "hidden"}`}
                  />
                ))
            ))}
          {pane.kind === "bot" && !bot && (
            solo ? (
              <div className="m-6 flex-1 animate-pulse rounded-lg bg-surface-2" aria-label={t("Opening the bot")} />
            ) : (
              <p className="m-auto text-[13px] text-muted-foreground">{t("That bot is no longer on the team.")}</p>
            )
          )}
        </div>
        {picking && props.picker(() => setPicking(false), picking === "chat")}
      </main>

      {/* Right, beside the Chief's chat: its card, then its details (memory, history) or settings. */}
      {/* On a phone or tablet the panel covers the chat: a tap beside it closes it. */}
      {details && narrow && pane.kind !== "none" && (
        <button
          type="button"
          aria-label={t("Close the panel")}
          tabIndex={-1}
          onClick={() => setDetails(false)}
          className="fixed inset-0 z-40 cursor-default bg-ink/25 [animation:overlay-in_160ms_ease-out] xl:hidden"
        />
      )}
      {details && pane.kind === "chief" && (
        <aside className={PANEL}>
          <ChiefPanel close={closePanel} />
        </aside>
      )}

      {/* Right: details; with a bot open, also its settings. */}
      {details && pane.kind !== "none" && pane.kind !== "chief" && (
        <aside className={PANEL}>
          {bot ? (
            // The bot as its card: its colour band, its face, its name; under it, Details and Settings.
            <PanelCard
              color={bot.look.color}
              face={<OrbFace color={bot.look.color} character={bot.look.character} icon={bot.look.icon} state={bot.state} size={74} />}
              name={bot.look.name}
              does={bot.look.does}
              close={closePanel}
              tabs={[
                { id: "details", label: t("Details"), disabled: unsaved },
                { id: "settings", label: t("Settings") },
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
              does={
                agents.length === 1
                  ? t(website.length ? (online ? "The lead and 1 bot, online" : "The lead and 1 bot, not online yet") : "The lead and 1 bot")
                  : t(website.length ? (online ? "The lead and {n} bots, online" : "The lead and {n} bots, not online yet") : "The lead and {n} bots", {
                      n: agents.length,
                    })
              }
              close={closePanel}
              tabs={[
                { id: "details", label: t("Details") },
                { id: "todo", label: t("To-do") },
                { id: "settings", label: t("Settings") },
              ]}
              tab={sideNow}
              onTab={setSide}
            />
          ) : (
            <div className="flex shrink-0 items-center justify-between gap-2 pl-4 pr-2 pt-2.5">
              <p className="text-[15px] font-semibold">{t("Details")}</p>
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
              {modelPicker("lead", t("The lead"))}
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
              <p className="mb-2.5 text-[12px] font-medium text-faint">{t("About")}</p>
              <p className="text-[14px] text-ink">{agents[0].look.does}</p>
              <p className="mt-2 text-[12px] leading-relaxed text-muted-foreground">
                {t("Runs on its own, without a team. Its chat and files here are separate from its copies in your teams.")}
              </p>
            </section>
          )}

          {website.length > 0 && (
            <section>
              <p className="mb-2.5 text-[12px] font-medium text-faint">{t("Website")}</p>
              <div className="flex gap-1">
                {website.map((a) => (
                  <span
                    key={a.stage.key}
                    title={`${a.look.name}: ${t(statusLine(a, approvable, false).text)}`}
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
                {stepAt === -1 ? t("All steps done") : t("Step {n} of {total}, {name}", { n: stepAt + 1, total: website.length, name: website[stepAt].look.name })}
              </p>
              <p className="text-[12px] text-muted-foreground">{online ? t("Online") : t("Not online yet")}</p>
            </section>
          )}
          {website.length > 0 && !bot && <ServersList key={projectId} projectId={projectId} />}
          {!bot && !solo && (
            <ErpPanel key={`erp-${projectId}`} projectId={projectId} wanted={!!props.erp} names={Object.fromEntries(agents.map((a) => [a.stage.key, a.look.name]))} />
          )}
          {!solo && (
            <TeamOrder agents={agents.filter((a) => a.connected)} tasks={lead?.tasks ?? []} onMap={() => setPane({ kind: "map" })} />
          )}

          <section>
            <p className="mb-2.5 text-[12px] font-medium text-faint">{panelCount > 0 ? t("Needs you ({n})", { n: panelCount }) : t("Needs you")}</p>
            {panelCount === 0 ? (
              <p className="text-[14px] text-muted-foreground">{t("Nothing right now.")}</p>
            ) : (
              <div className="space-y-2">
                {teamSends.map((r) => (
                  <button
                    key={`send-${r.id}`}
                    type="button"
                    onClick={() => {
                      showSend(r.id);
                      if (!solo) openTeam();
                    }}
                    className="block w-full rounded-lg border border-line px-3 py-2 text-left transition hover:bg-surface-2"
                  >
                    <span className="line-clamp-2 break-words text-[14px] text-ink">{t("Message to {who}", { who: sendTo(r) })}</span>
                    <span className="mt-0.5 block text-[12px] text-muted-foreground">{sendLine(t, r)}</span>
                  </button>
                ))}
                {leadAsks && (
                  <button type="button" onClick={openTeam} className="block w-full rounded-lg border border-line px-3 py-2 text-left transition hover:bg-surface-2">
                    <span className="line-clamp-2 text-[14px] text-ink">{leadAsks}</span>
                    <span className="mt-0.5 block text-[12px] text-muted-foreground">{t("The lead asks")}</span>
                  </button>
                )}
                <NeedsYou
                  projectId={projectId}
                  waiting={waiting}
                  asks={lead?.asks ?? []}
                  approvable={approvable}
                  onApprove={props.onApprove}
                  openBot={openBot}
                />
              </div>
            )}
          </section>

          {!solo && (
            <section>
              <p className="mb-2.5 text-[12px] font-medium text-faint">{t("Team")}</p>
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
                        <span className="block text-[14px] font-medium text-ink">{t("Let the lead decide")}</span>
                        <span
                          className="block truncate text-[12px] text-muted-foreground"
                          title={on ? t("Every bot's work is approved without you, putting the site online and saving to GitHub included. You're still asked for facts only you know.") : undefined}
                        >
                          {on ? t("Approves all work, going online included") : auto > 0 ? t("{n} of {total} bots approve on their own", { n: auto, total: of }) : t("Approves the bots' work for you")}
                        </span>
                      </span>
                      <Toggle on={on} size="md" label={t("Let the lead decide")} disabled={of === 0} onClick={() => set(!on)} />
                    </div>
                    {rows.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setPerBot((v) => !v)}
                        aria-expanded={perBot}
                        className="flex w-full items-center gap-1.5 border-t border-line px-3 py-2 text-left text-[12px] font-medium text-muted-foreground transition hover:text-ink"
                      >
                        <CaretDown size={12} weight="bold" className={`transition-transform ${perBot ? "rotate-180" : ""}`} />
                        {perBot ? t("Hide the bots") : t("Choose for each bot")}
                      </button>
                    )}
                    {perBot && rows.length > 0 && (
                      <ul className="space-y-0.5 px-1.5 pb-1.5">
                        {rows.map(({ key, auto: mine, a }) => (
                          <li key={key} className="flex items-center gap-2.5 rounded-md px-1.5 py-1.5">
                            <OrbFace color={a.look.color} character={a.look.character} icon={a.look.icon} state="idle" size={24} />
                            <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{a.look.name}</span>
                            <span role="group" aria-label={t("{name}: who approves its work", { name: a.look.name })} className="flex shrink-0 rounded-md bg-surface-2 p-0.5">
                              {([false, true] as const).map((choice) => (
                                <button
                                  key={String(choice)}
                                  type="button"
                                  aria-pressed={mine === choice}
                                  onClick={() => mine !== choice && setOne(key, choice)}
                                  title={choice ? t("The lead approves its work") : t("Waits for your approval")}
                                  className={`h-6 rounded px-2 text-[11.5px] font-medium transition ${
                                    mine === choice ? "bg-white text-ink shadow-sm" : "text-muted-foreground hover:text-ink"
                                  }`}
                                >
                                  {choice ? t("Auto") : t("Ask me")}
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
                    <span className="block text-[14px] font-medium text-ink">{t("Add a team")}</span>
                    <span className="block truncate text-[12px] text-muted-foreground">{t("Bug fixing, full-stack, review and test")}</span>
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
                    <span className="block text-[14px] font-medium text-ink">{t("Add a service")}</span>
                    <span className="block truncate text-[12px] text-muted-foreground">
                      {props.services.ids.length === 0
                        ? t("GitHub, Vercel, Slack and more, for the lead")
                        : props.services.names.length === props.services.ids.length
                          ? t("The lead uses {names}", { names: props.services.names.join(", ") })
                          : t("{n} on the lead", { n: props.services.ids.length })}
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
                    <span className="block text-[14px] font-medium text-ink">{t("Team map")}</span>
                    <span className="block truncate text-[12px] text-muted-foreground">
                      {pane.kind === "map" ? t("Open. Click again to go back to the chat") : t("Who works with whom, and wiring bots together")}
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
                      <span className="text-[14px] font-medium text-ink">{t("Tasks")}</span>
                      {tasks.length > 0 && (
                        <span className="text-[12px] tabular-nums text-muted-foreground">
                          {tasksDone}/{tasks.length}
                        </span>
                      )}
                    </span>
                    {tasks.length === 0 ? (
                      <span className="block truncate text-[12px] text-muted-foreground">{t("None yet. Ask the team for something.")}</span>
                    ) : (
                      <>
                        <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-surface-2">
                          <span className="block h-full rounded-full bg-ink transition-[width] duration-500" style={{ width: `${(tasksDone / tasks.length) * 100}%` }} />
                        </span>
                        <span className="mt-1 block truncate text-[12px] text-muted-foreground">
                          {tasks.some((x) => x.status === "doing")
                            ? t("{done} of {total} done, {doing} doing", {
                                done: tasksDone,
                                total: tasks.length,
                                doing: tasks.filter((x) => x.status === "doing").length,
                              })
                            : t("{done} of {total} done", { done: tasksDone, total: tasks.length })}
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
              <p className="mb-2.5 text-[12px] font-medium text-faint">{t("Working now")}</p>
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
    </div>
  );
}

/** The middle with no chat open: the open project's row was clicked again. */
function EmptyChat({ onNew }: { onNew: () => void }) {
  const t = useT();
  return (
    <div className="m-auto flex max-w-[360px] flex-col items-center px-6 text-center">
      <LogoLoader size={64} once />
      <h2 className="mt-5 text-[17.5px] font-semibold tracking-tight text-ink">{t("No chat open")}</h2>
      <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted-foreground">{t("Pick a team on the left to open its chat, or start a new one.")}</p>
      <button
        type="button"
        onClick={onNew}
        className="mt-5 inline-flex h-10 items-center gap-2 rounded-full bg-ink px-5 text-[12.5px] font-medium text-white transition hover:bg-ink/85"
      >
        <Plus size={15} weight="bold" /> {t("New team")}
      </button>
    </div>
  );
}
