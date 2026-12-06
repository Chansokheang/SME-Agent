"use client";

import {
  Bell,
  GearSix,
  Graph,
  Info,
  Kanban,
  ListChecks,
  Plugs,
  Plus,
  Robot,
  SealCheck,
  Trash,
  UsersThree,
  X,
} from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import RemoveProjectDialog from "@/components/home/RemoveProjectDialog";
import { Toggle } from "@/components/ui/motion";
import { api, type Project } from "@/lib/api";
import BrandMark from "@/components/BrandMark";
import { preview, useLeadChats, WorkingRing } from "@/components/shell/ChatList";
import type { LeadChatSummary, LeadInfo } from "@/lib/api";
import { type AgentView, customLook, firstLine } from "@/components/team/agents";
import type { SavedAgent } from "@/components/team/library";
import { LeadOrb, OrbFace, StateChip } from "@/components/team/Orb";
import { useSoloBots } from "./bots";
import AddServiceDialog from "./AddServiceDialog";
import { AddTeamDialog, NewProjectDialog } from "./Harnesses";
import ModelPicker from "./ModelPill";
import ProjectMemory from "./ProjectMemory";
import SettingsDialog from "./SettingsDialog";

/** The chats in the middle (team chat and a bot's own chat) are drawn larger here than on the other
 * screens. CSS zoom also carries into the bot's embedded page, whose layout then fits the frame. */
const CHAT_ZOOM = 1.15;
/** Where the right panel's shown or hidden choice is kept (this browser). */
const DETAILS_KEY = "stackee.v2.details";

/** The sidebar's "Bots" section (saved bots run on their own, without a project). Hidden for now. */
const SHOW_SOLO_BOTS = false;

/** What's open in the middle: the team chat, one bot's chat, the task board or the team map. */
type Pane = { kind: "team" } | { kind: "tasks" } | { kind: "map" } | { kind: "bot"; key: string };
/** The right column, with a bot open: the project's details, or the bot's work or settings. */
type Side = "details" | "work" | "settings";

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
  tasks: (openBot: (key: string) => void, openTeam: () => void) => React.ReactNode;
  /** The team map (the canvas), opening a bot's chat or settings, the lead, or the Add bot panel. */
  map: (openBot: (key: string, tab: "chat" | "settings") => void, openTeam: () => void, add: () => void) => React.ReactNode;
  /** The Add bot panel, over the middle column. */
  picker: (close: () => void) => React.ReactNode;
  /** Adds a template's team (a harness) to this project; says what it added. */
  addTeam: (templateId: string) => Promise<string>;
  /** The models picked for a bot ("lead" for the lead), "" when none, and the Claude model it runs on by default. */
  model: (key: string) => { claude: string; openai: string; fallback: string };
  onModel: (key: string, engine: "claude" | "openai", id: string) => void;
  /** The project's services, on the lead itself: their connector ids and names, and how to change them. */
  services: { ids: string[]; names: string[]; onChange: (ids: string[]) => void };
  /** "Let the lead decide": how many of the team's bots approve automatically, and a switch for all of them. */
  autopilot: { auto: number; of: number; set: (on: boolean) => void };
}

/** A bot's one-line status in the list, as a messenger shows a conversation's last line. */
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
  const { projectId, name, agents, lead, approvable, solo, library } = props;
  // A bot run on its own opens on its chat; a project on its team chat.
  const [pane, setPane] = useState<Pane>(solo ? { kind: "bot", key: agents[0]?.stage.key ?? "agent-solo" } : { kind: "team" });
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
  const [picking, setPicking] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [addingTeam, setAddingTeam] = useState(false);
  const [addingService, setAddingService] = useState(false);
  const [removing, setRemoving] = useState<Project | null>(null);
  const router = useRouter();
  // Every project's lead chat, like the bots: this one first is open, the others a click away.
  const projects = useLeadChats();
  // Bots that run on their own: saved ones and every bot made in a project, each an independent copy.
  const soloBots = useSoloBots(library);

  const website = agents.filter((a) => !a.custom).sort((a, b) => a.stage.key.localeCompare(b.stage.key));
  const byKey = Object.fromEntries(agents.map((a) => [a.stage.key, a]));
  // A bot's chat opens in the middle; its work or settings stay open on the right as you switch bots.
  // A bot's work opened from the team chat (a checklist to finish, an output to review): on the right,
  // with the team chat staying in the middle. Where the right panel doesn't fit, the bot opens instead.
  const [peek, setPeek] = useState<string | null>(null);
  const openWork = (key: string) => {
    if (!window.matchMedia("(min-width: 1280px)").matches) {
      setPane({ kind: "bot", key });
      setSide("work");
      return;
    }
    setPeek(key);
    setDetails(true);
  };
  const openBot = (key: string, tab?: "chat" | "settings") => {
    setPeek(null);
    setPane({ kind: "bot", key });
    if (tab === "settings") {
      setSide("settings");
      setDetails(true);
    }
  };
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
  // The banner counts every project that waits on the owner (the dots in the list), this one included.
  const otherWaiting = (projects ?? []).filter((c) => c.id !== projectId && c.needs_you);
  const projectsWaiting = otherWaiting.length + (needsYou ? 1 : 0);
  const openWaiting = () => {
    if (waiting[0]) return openBot(waiting[0].stage.key);
    if (needsYou) return openTeam();
    if (otherWaiting[0]) router.push(`/v2/${otherWaiting[0].id}`);
  };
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
  // A bot you made has its chat once the team with it is saved on the server; until then, its settings.
  const unsaved = Boolean(bot?.custom && !bot.stage.implemented);
  const sideNow: Side = !bot ? "details" : unsaved ? "settings" : side;
  // The team map, one click from the team chat's header (and back again from the map).
  const mapButton = (
    <button
      type="button"
      onClick={() => toggleView("map")}
      aria-pressed={pane.kind === "map"}
      aria-label="Team map"
      title="Team map"
      className={`order-last grid size-10 shrink-0 place-items-center rounded-lg transition ${
        pane.kind === "map" ? "bg-ink text-white hover:bg-ink/85" : "text-muted-foreground hover:bg-surface-2 hover:text-ink"
      }`}
    >
      <Graph size={21} />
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
  // The bot whose work is open beside the team chat (see openWork).
  const peekBot = !bot && pane.kind === "team" && peek ? (byKey[peek] ?? null) : null;
  // The next website step: the first that isn't done.
  const stepAt = website.findIndex((a) => a.state !== "done" && a.state !== "skipped");
  const online = website.find((a) => a.stage.key === "05-deploy")?.state === "done";
  const tasks = lead?.tasks ?? [];
  const tasksDone = tasks.filter((t) => t.status === "done").length;

  const row = (selected: boolean) =>
    `flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors ${selected ? "bg-[#ececec]" : "hover:bg-[#f0f0f0]"}`;

  return (
    <div className="flex h-[100dvh] overflow-hidden bg-sidebar">
      {/* Left: the team chat and the bots, like a messenger's conversations. */}
      <aside className="flex w-[332px] shrink-0 flex-col max-md:hidden">
        <div className="flex h-14 shrink-0 items-center px-4">
          <BrandMark />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {projectsWaiting > 0 && (
            <button
              type="button"
              onClick={openWaiting}
              title={projectsWaiting === 1 ? "1 project waits for you" : `${projectsWaiting} projects wait for you`}
              className="mb-2 flex w-full items-center gap-2.5 rounded-lg bg-amber-50 px-3 py-2.5 text-left text-[15px] font-medium text-amber-800 transition-colors hover:bg-amber-100"
            >
              <Bell size={18} weight="fill" />
              <span className="flex-1">Waiting for you</span>
              <span className="tabular-nums">{projectsWaiting}</span>
            </button>
          )}

          {/* Projects: each one's lead, the team chat. This project's opens here; another opens its own screen. */}
          <div className="flex items-center justify-between pb-1 pl-2 pr-1 pt-1">
            <p className="text-[13.5px] font-medium text-faint">Projects</p>
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[13.5px] font-medium text-muted-foreground transition hover:bg-[#f0f0f0] hover:text-ink"
            >
              <Plus size={13} weight="bold" /> New project
            </button>
          </div>
          <div className="space-y-0.5">
            {/* In the list's own order (latest first); before it loads, this project alone. */}
            {(solo || projects?.some((c) => c.id === projectId) ? (projects ?? []) : [{ id: projectId } as LeadChatSummary]).map((c) =>
              c.id === projectId ? (
                <button key={c.id} type="button" onClick={openTeam} className={row(pane.kind === "team")} aria-current={pane.kind === "team" || undefined}>
                  <WorkingRing busy={busyNow} className="size-10">
                    <LeadOrb
                      projectId={projectId}
                      state={needsYou ? "your_turn" : busyNow ? "working" : "idle"}
                      size={busyNow ? 32 : 40}
                      asleep
                    />
                  </WorkingRing>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[16.5px] font-semibold text-ink">{name}</span>
                    <span className="block truncate text-[14px] text-muted-foreground">{teamLine}</span>
                  </span>
                  {needsYou && <span className="size-2 shrink-0 rounded-full bg-amber-500" aria-label="needs you" />}
                </button>
              ) : (
                <Link key={c.id} href={`/v2/${c.id}`} className={row(false)}>
                  <WorkingRing busy={c.busy && !c.needs_you} className="size-10">
                    <LeadOrb projectId={c.id} state={c.needs_you ? "your_turn" : c.busy ? "working" : "idle"} size={c.busy && !c.needs_you ? 32 : 40} asleep />
                  </WorkingRing>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[16.5px] font-medium text-ink">{c.name}</span>
                    <span className="block truncate text-[14px] text-muted-foreground">{preview(c)}</span>
                  </span>
                  {c.needs_you && <span className="size-2 shrink-0 rounded-full bg-amber-500" aria-label="needs you" />}
                </Link>
              ),
            )}
          </div>

          {/* Bots on their own: run one without a project. Each has its own chat and files, apart
              from its copies in projects. Off for now: Stackee centres on projects (the harness a
              software team needs); /v2/bot/<id> still opens one. */}
          {SHOW_SOLO_BOTS && (
          <>
          <div className="flex items-center justify-between pb-1 pl-2 pr-1 pt-5">
            <p className="text-[13.5px] font-medium text-faint">Bots</p>
            <Link
              href="/bots"
              className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[13.5px] font-medium text-muted-foreground transition hover:bg-[#f0f0f0] hover:text-ink"
            >
              <Plus size={13} weight="bold" /> New bot
            </Link>
          </div>
          <div className="space-y-0.5">
            {soloBots.map((b) => {
              const look = customLook({ id: b.id, name: b.name, does: b.does, color: b.color, icon: b.icon, after: "" });
              const selected = solo === b.id;
              const me = selected ? agents[0] : undefined;
              return (
                <Link key={b.id} href={`/v2/bot/${b.id}`} title={b.does || undefined} className={row(selected)} aria-current={selected || undefined}>
                  <OrbFace color={look.color} icon={look.icon} state={me?.state ?? "idle"} size={40} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[16.5px] font-medium text-ink">{b.name}</span>
                    <span className="block truncate text-[14px] text-muted-foreground">
                      {me ? statusLine(me, approvable, true).text : "Ready to start"}
                    </span>
                  </span>
                </Link>
              );
            })}
          </div>
          {soloBots.length === 0 && <p className="px-2.5 py-1 text-[14px] text-faint">No bots yet. Make one with New bot.</p>}
          </>
          )}
        </div>

        {/* Settings (AI accounts, connectors, skills, keys) open as a popup over this screen. */}
        <div className="shrink-0 border-t border-line p-2">
          <button type="button" onClick={() => setSettingsOpen(true)} className={`${row(settingsOpen)} text-[15px] font-medium text-[#525252]`}>
            <GearSix size={20} weight={settingsOpen ? "fill" : "regular"} />
            Settings
          </button>
        </div>
      </aside>

      {/* Middle: the open chat. */}
      <main className="relative my-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-line bg-canvas shadow-xs md:mr-2 max-md:m-0 max-md:rounded-none max-md:border-0">
        <header className="flex h-[72px] shrink-0 items-center gap-3 border-b border-line bg-surface px-5">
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
                <span className="block truncate text-[16.5px] font-semibold">{name}</span>
                <span className="block truncate text-[14px] text-muted-foreground">
                  Team chat · you, the lead and {agents.length} bot{agents.length === 1 ? "" : "s"}
                </span>
              </span>
            </button>
          )}
          {(pane.kind === "team" || pane.kind === "map") && !solo && mapButton}
          {pane.kind === "map" && (
            <button
              type="button"
              onClick={() => setDetails((v) => !v)}
              aria-expanded={details}
              title={details ? "Hide details" : "Show details"}
              className="-mx-2 min-w-0 flex-1 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-surface-2"
            >
              <span className="block text-[16.5px] font-semibold">Team map</span>
              <span className="block truncate text-[14px] text-muted-foreground">Who works with whom. Drag from a bot&apos;s dot to another to wire them.</span>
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
              <span className="block text-[16.5px] font-semibold">Tasks</span>
              <span className="block truncate text-[14px] text-muted-foreground">What the lead planned, bot by bot</span>
            </button>
          )}
          {bot && pane.kind === "bot" && (
            <>
              <button
                type="button"
                onClick={() => setDetails((v) => !v)}
                aria-expanded={details}
                title={details ? "Hide details" : "Show details"}
                className="-mx-2 flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-surface-2"
              >
                <OrbFace color={bot.look.color} icon={bot.look.icon} state={bot.state} size={44} />
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-[16.5px] font-semibold">{bot.look.name}</span>
                    <StateChip state={bot.state} color={bot.look.color} />
                  </span>
                  <span className="block truncate text-[14px] text-muted-foreground">{bot.look.does}</span>
                </span>
              </button>
              {!solo && props.actions(bot, openTeam)}
            </>
          )}
        </header>

        <div className="flex min-h-0 flex-1 flex-col">
          {pane.kind === "team" && (
            <div className="flex min-h-0 flex-1 flex-col" style={{ zoom: CHAT_ZOOM }}>
              {props.teamChat(openBot, openWork)}
            </div>
          )}
          {pane.kind === "tasks" && <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">{props.tasks(openBot, openTeam)}</div>}
          {pane.kind === "map" && <div className="relative min-h-0 flex-1">{props.map(openBot, openTeam, () => setPicking(true))}</div>}
          {bot &&
            (unsaved ? (
              <p className="m-auto max-w-[360px] px-6 text-center text-[15px] text-muted-foreground">
                Finish setting up {bot.look.name} in Settings on the right. Its chat opens here once it&apos;s on the team.
              </p>
            ) : (
              <iframe
                key={bot.stage.key}
                src={`/projects/${projectId}/${bot.stage.key}?embed=1&view=chat&box=pill`}
                title={`${bot.look.name}'s chat`}
                className="min-h-0 w-full flex-1 border-0 bg-canvas"
                style={{ zoom: CHAT_ZOOM }}
              />
            ))}
          {pane.kind === "bot" && !bot && (
            solo ? (
              <div className="m-6 flex-1 animate-pulse rounded-lg bg-surface-2" aria-label="Opening the bot" />
            ) : (
              <p className="m-auto text-[15px] text-muted-foreground">That bot is no longer on the team.</p>
            )
          )}
        </div>
        {picking && props.picker(() => setPicking(false))}
      </main>

      {/* Right: details; with a bot open, also its work and its settings. */}
      {details && (
        <aside
          className="my-2 mr-2 flex w-[clamp(420px,32vw,560px)] shrink-0 flex-col overflow-hidden rounded-xl border border-line bg-surface max-xl:hidden"
        >
          {bot ? (
            <div className="flex shrink-0 items-center gap-1.5 border-b border-line p-2">
              <div role="tablist" aria-label={bot.look.name} className="grid min-w-0 flex-1 grid-cols-3 rounded-lg bg-surface-2 p-0.5">
                {(
                  [
                    ["details", Info, "Details"],
                    ["work", Kanban, "Work"],
                    ["settings", GearSix, "Settings"],
                  ] as const
                ).map(([tab, Mark, label]) => {
                  const on = sideNow === tab;
                  return (
                    <button
                      key={tab}
                      type="button"
                      role="tab"
                      aria-selected={on}
                      disabled={unsaved && tab !== "settings"}
                      onClick={() => setSide(tab)}
                      className={`inline-flex h-9 min-w-0 items-center justify-center gap-1.5 rounded-md text-[14.5px] font-medium transition disabled:opacity-40 ${
                        on ? "bg-surface text-ink shadow-xs" : "text-muted-foreground hover:text-ink"
                      }`}
                    >
                      <Mark size={17} /> {label}
                    </button>
                  );
                })}
              </div>
              {closePanel}
            </div>
          ) : peekBot ? (
            // A bot's work beside the team chat: finish or review it here, or go to its own chat.
            <div className="flex shrink-0 items-center gap-2.5 border-b border-line px-3 py-2.5">
              <OrbFace color={peekBot.look.color} icon={peekBot.look.icon} state={peekBot.state} size={32} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold">{peekBot.look.name}&apos;s work</span>
                <span className="block truncate text-[13px] text-muted-foreground">{peekBot.look.does}</span>
              </span>
              <button
                type="button"
                onClick={() => openBot(peekBot.stage.key)}
                className="inline-flex h-8 shrink-0 items-center rounded-lg border border-line px-2.5 text-[13px] font-medium text-ink transition hover:bg-surface-2"
              >
                Open chat
              </button>
              <button
                type="button"
                onClick={() => setPeek(null)}
                aria-label="Close and show details"
                title="Close"
                className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground transition hover:bg-surface-2 hover:text-ink"
              >
                <X size={16} weight="bold" />
              </button>
            </div>
          ) : (
            <div className="flex shrink-0 items-center justify-between gap-2 pl-4 pr-2 pt-2.5">
              <p className="text-[17px] font-semibold">Details</p>
              {closePanel}
            </div>
          )}

          {peekBot && (
            <iframe
              key={`peek-${peekBot.stage.key}`}
              src={`/projects/${projectId}/${peekBot.stage.key}?embed=1&view=output&box=pill`}
              title={`${peekBot.look.name}'s work`}
              className="min-h-0 w-full flex-1 border-0 bg-surface"
            />
          )}

          {bot && sideNow === "work" && (
            <iframe
              key={bot.stage.key}
              src={`/projects/${projectId}/${bot.stage.key}?embed=1&view=output&box=pill`}
              title={`${bot.look.name}'s work`}
              className="min-h-0 w-full flex-1 border-0 bg-surface"
            />
          )}
          {bot && sideNow === "settings" && (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <div className="px-5 pb-10">{props.settings(bot)}</div>
            </div>
          )}

          {sideNow === "details" && !peekBot && (
          <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-4">
            {/* The model the open chat's bot thinks with: the lead's on the team chat. */}
            {(() => {
              const who = bot ? bot.stage.key : solo ? null : "lead";
              if (!who) return null;
              const m = props.model(who);
              return (
                <ModelPicker
                  key={who}
                  projectId={projectId}
                  bot={who}
                  name={bot ? bot.look.name : "The lead"}
                  claude={m.claude}
                  openai={m.openai}
                  fallback={m.fallback}
                  onModel={(engine, id) => props.onModel(who, engine, id)}
                />
              );
            })()}

          {solo && agents[0] && (
            <section>
              <p className="mb-2.5 text-[14px] font-medium text-faint">About</p>
              <p className="text-[16px] text-ink">{agents[0].look.does}</p>
              <p className="mt-2 text-[14px] leading-relaxed text-muted-foreground">
                Runs on its own, without a project. Its chat and files here are separate from its copies in
                your projects.
              </p>
            </section>
          )}

          {website.length > 0 && (
            <section>
              <p className="mb-2.5 text-[14px] font-medium text-faint">Website</p>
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
              <p className="mt-2 text-[16px] text-ink">
                {stepAt === -1 ? "All steps done" : `Step ${stepAt + 1} of ${website.length}, ${website[stepAt].look.name}`}
              </p>
              <p className="text-[14px] text-muted-foreground">{online ? "Online" : "Not online yet"}</p>
            </section>
          )}

          <section>
            <p className="mb-2.5 text-[14px] font-medium text-faint">Waiting for you</p>
            {waitCount === 0 ? (
              <p className="text-[16px] text-muted-foreground">Nothing right now.</p>
            ) : (
              <div className="space-y-2">
                {leadAsks && (
                  <button type="button" onClick={openTeam} className="block w-full rounded-lg border border-line px-3 py-2 text-left transition hover:bg-surface-2">
                    <span className="line-clamp-2 text-[16px] text-ink">{leadAsks}</span>
                    <span className="mt-0.5 block text-[14px] text-muted-foreground">The lead asks</span>
                  </button>
                )}
                {waiting.map((a) => (
                  <div key={a.stage.key} className="rounded-lg border border-line px-3 py-2">
                    <div className="flex items-center gap-2">
                      <OrbFace color={a.look.color} icon={a.look.icon} state={a.state} size={32} />
                      <span className="min-w-0 flex-1 truncate text-[16px] font-medium">{a.look.name}</span>
                    </div>
                    <p className="mt-1 text-[14px] text-muted-foreground">
                      {approvable[a.stage.key] ? "Finished. Its work is ready for your approval." : "Asked you something."}
                    </p>
                    <div className="mt-2 flex gap-1.5">
                      {approvable[a.stage.key] && (
                        <button
                          type="button"
                          onClick={() => props.onApprove(a.stage.key)}
                          className="inline-flex h-8 items-center gap-1 rounded-md bg-primary px-3 text-[14px] font-medium text-primary-foreground transition hover:bg-primary/90"
                        >
                          <SealCheck size={13} weight="bold" /> Approve
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openBot(a.stage.key)}
                        className="inline-flex h-8 items-center rounded-md border border-line px-3 text-[14px] font-medium transition hover:bg-surface-2"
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
              <p className="mb-2.5 text-[14px] font-medium text-faint">Project</p>
              <div className="space-y-1.5">
                {(() => {
                  const { auto, of, set } = props.autopilot;
                  const on = of > 0 && auto === of;
                  return (
                    <div className="flex items-center gap-3 rounded-lg border border-line px-3 py-2.5">
                      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-ink">
                        <Robot size={19} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[16px] font-medium text-ink">Let the lead decide</span>
                        <span
                          className="block truncate text-[14px] text-muted-foreground"
                          title={on ? "Every bot's work is approved without you, putting the site online and saving to GitHub included. You're still asked for facts only you know." : undefined}
                        >
                          {on ? "Approves all work, going online included" : auto > 0 ? `${auto} of ${of} bots approve on their own` : "Approves the bots' work for you"}
                        </span>
                      </span>
                      <Toggle on={on} size="md" label="Let the lead decide" disabled={of === 0} onClick={() => set(!on)} />
                    </div>
                  );
                })()}
                <button
                  type="button"
                  onClick={() => setPicking(true)}
                  className="flex w-full items-center gap-3 rounded-lg border border-line px-3 py-2.5 text-left transition hover:bg-surface-2"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-ink">
                    <Plus size={17} weight="bold" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[16px] font-medium text-ink">Add a bot</span>
                    <span className="block truncate text-[14px] text-muted-foreground">Put one of your bots on this team</span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setAddingTeam(true)}
                  className="flex w-full items-center gap-3 rounded-lg border border-line px-3 py-2.5 text-left transition hover:bg-surface-2"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-ink">
                    <UsersThree size={19} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[16px] font-medium text-ink">Add a team</span>
                    <span className="block truncate text-[14px] text-muted-foreground">Bug fixing, full-stack, review and test</span>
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
                    <span className="block text-[16px] font-medium text-ink">Add a service</span>
                    <span className="block truncate text-[14px] text-muted-foreground">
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
                      <span className="text-[16px] font-medium text-ink">Tasks</span>
                      {tasks.length > 0 && (
                        <span className="text-[14px] tabular-nums text-muted-foreground">
                          {tasksDone}/{tasks.length}
                        </span>
                      )}
                    </span>
                    {tasks.length === 0 ? (
                      <span className="block truncate text-[14px] text-muted-foreground">None yet. Ask the team for something.</span>
                    ) : (
                      <>
                        <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-surface-2">
                          <span className="block h-full rounded-full bg-ink transition-[width] duration-500" style={{ width: `${(tasksDone / tasks.length) * 100}%` }} />
                        </span>
                        <span className="mt-1 block truncate text-[14px] text-muted-foreground">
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

          {working.length > 0 && (
            <section>
              <p className="mb-2.5 text-[14px] font-medium text-faint">Working now</p>
              <div className="space-y-1.5">
                {working.map((a) => (
                  <button key={a.stage.key} type="button" onClick={() => openBot(a.stage.key)} className="flex w-full items-center gap-2 text-left">
                    <OrbFace color={a.look.color} icon={a.look.icon} state="working" size={32} />
                    <span className="truncate text-[16px]">{a.look.name}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {!solo && (
            <button
              type="button"
              onClick={() =>
                api
                  .getProject(projectId)
                  .then((d) => setRemoving(d.project))
                  .catch(() => undefined)
              }
              className="group mt-auto flex w-full items-center gap-3 rounded-lg bg-danger px-3 py-2.5 text-left text-white shadow-xs transition hover:bg-danger/90 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger"
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-white/15">
                <Trash size={19} weight="bold" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[16px] font-semibold">Delete project</span>
                <span className="block truncate text-[14px] text-white/80">Removes it and everything made for it</span>
              </span>
            </button>
          )}
          </div>
          )}
        </aside>
      )}
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
      {creating && <NewProjectDialog onClose={() => setCreating(false)} />}
      {addingTeam && <AddTeamDialog onAdd={props.addTeam} onClose={() => setAddingTeam(false)} />}
      {addingService && <AddServiceDialog value={props.services.ids} onChange={props.services.onChange} onClose={() => setAddingService(false)} />}
      {removing && <RemoveProjectDialog project={removing} onClose={() => setRemoving(null)} onRemoved={() => router.push("/v2")} />}
    </div>
  );
}
