"use client";

import { Bell, GearSix, Graph, Hash, Info, Kanban, ListChecks, Plugs, Plus, Robot, SealCheck, SidebarSimple, Trash, X } from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import BrandMark from "@/components/BrandMark";
import RemoveProjectDialog from "@/components/home/RemoveProjectDialog";
import { preview, useLeadChats, WorkingRing } from "@/components/shell/ChatList";
import { type AgentView, firstLine } from "@/components/team/agents";
import { LeadOrb, OrbFace, StateChip } from "@/components/team/Orb";
import { Toggle } from "@/components/ui/motion";
import AddServiceDialog from "@/components/v2/AddServiceDialog";
import { NewProjectDialog } from "@/components/v2/Harnesses";
import ModelPicker from "@/components/v2/ModelPill";
import type { V2Props } from "@/components/v2/ProjectV2";
import ProjectMemory from "@/components/v2/ProjectMemory";
import SettingsDialog from "@/components/v2/SettingsDialog";
import { api, type Project } from "@/lib/api";

/** Where the right panel's shown or hidden choice is kept (this browser). Hidden until asked for. */
const DETAILS_KEY = "stackee.v3.panel";

/** What's open in the middle: the team channel, one bot's chat, the task board or the team map. */
type Pane = { kind: "team" } | { kind: "tasks" } | { kind: "map" } | { kind: "bot"; key: string };
/** The right panel, with a bot open: about the bot, its work, or its settings. */
type Side = "details" | "work" | "settings";

/** A bot's last line in the list, as a messenger shows a conversation's: what it said, else where it stands. */
function lastLine(a: AgentView, approvable: Record<string, boolean>): { text: string; tone: string } {
  if (a.state === "working") return { text: a.said ? firstLine(a.said, 60) : "Working", tone: "text-primary" };
  if (a.state === "your_turn")
    return { text: approvable[a.stage.key] ? "Done: waiting for your approval" : "Asked you something", tone: "text-amber-700" };
  if (a.said) return { text: firstLine(a.said, 60), tone: "text-muted-foreground" };
  if (a.state === "done") return { text: "Done", tone: "text-muted-foreground" };
  if (a.state === "skipped") return { text: "Covered by the brief", tone: "text-faint" };
  if (a.state === "new") return { text: "Not wired to the lead yet", tone: "text-faint" };
  return { text: a.needs.length ? "Waits for earlier steps" : "Ready to start", tone: "text-faint" };
}

/**
 * The Studio screen (the /v3 preview): every bot is a chat of its own. The sidebar lists this
 * project's team channel (the lead's chat) and its bots like a messenger, with the other projects
 * below; the middle shows the open chat with the same chat views as /v2. Details (model, work,
 * settings, project controls) stay out of the way in a panel the header opens.
 */
export default function ProjectV3(props: V2Props) {
  const { projectId, name, agents, lead, approvable } = props;
  const router = useRouter();
  const [pane, setPane] = useState<Pane>({ kind: "team" });
  const [side, setSide] = useState<Side>("details");
  const [panel, setPanelNow] = useState(() => typeof window !== "undefined" && localStorage.getItem(DETAILS_KEY) === "1");
  const setPanel = (v: boolean | ((was: boolean) => boolean)) =>
    setPanelNow((was) => {
      const next = typeof v === "function" ? v(was) : v;
      try {
        localStorage.setItem(DETAILS_KEY, next ? "1" : "0");
      } catch {}
      return next;
    });
  const [picking, setPicking] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [addingService, setAddingService] = useState(false);
  const [removing, setRemoving] = useState<Project | null>(null);
  const [peek, setPeek] = useState<string | null>(null);
  const [lastChat, setLastChat] = useState<Pane>({ kind: "team" });
  const projects = useLeadChats();

  const byKey = Object.fromEntries(agents.map((a) => [a.stage.key, a]));
  // The team in the order the lead runs it.
  const team = [...agents].sort((a, b) => a.wave - b.wave);
  const openBot = (key: string, tab?: "chat" | "settings") => {
    setPeek(null);
    setPane({ kind: "bot", key });
    if (tab === "settings") {
      setSide("settings");
      setPanel(true);
    }
  };
  // A bot's work opened from the team chat: in the panel beside it, or its own chat where that doesn't fit.
  const openWork = (key: string) => {
    if (!window.matchMedia("(min-width: 1280px)").matches) {
      setPane({ kind: "bot", key });
      setSide("work");
      return;
    }
    setPeek(key);
    setPanel(true);
  };
  const openTeam = () => setPane({ kind: "team" });
  const toggleView = (kind: "tasks" | "map") => {
    if (pane.kind === kind) return setPane(lastChat);
    if (pane.kind === "team" || pane.kind === "bot") setLastChat(pane);
    setPane({ kind });
  };

  // What waits for the owner, here and in the other projects.
  const leadAsks =
    lead?.state.status === "waiting_owner" && lead.state.question && !["approve", "ask"].includes(lead.state.question) ? lead.state.question : null;
  const waiting = agents.filter((a) => a.state === "your_turn" && a.connected);
  const working = agents.filter((a) => a.state === "working");
  const teamNeedsYou = !!leadAsks || lead?.state.status === "waiting_owner";
  const teamBusy = !teamNeedsYou && !!(lead?.busy || working.length);
  const others = (projects ?? []).filter((c) => c.id !== projectId);
  const othersWaiting = others.filter((c) => c.needs_you);
  const waitHere = waiting.length + (teamNeedsYou ? 1 : 0);
  const waitTotal = waitHere + othersWaiting.length;
  const openWaiting = () => {
    if (teamNeedsYou) return openTeam();
    if (waiting[0]) return openBot(waiting[0].stage.key);
    if (othersWaiting[0]) router.push(`/v3/${othersWaiting[0].id}`);
  };
  const lastLead = [...(lead?.messages ?? [])].reverse().find((m) => m.content?.trim());
  const teamLine = leadAsks
    ? { text: `Lead: ${firstLine(leadAsks, 60)}`, tone: "text-amber-700" }
    : working.length
      ? { text: `${working.map((w) => w.look.name).join(", ")} working`, tone: "text-primary" }
      : lastLead
        ? { text: `${lastLead.role === "user" ? "You" : "Lead"}: ${firstLine(lastLead.content, 60)}`, tone: "text-muted-foreground" }
        : { text: "Tell the team what you need", tone: "text-faint" };

  const bot = pane.kind === "bot" ? byKey[pane.key] : null;
  const unsaved = Boolean(bot?.custom && !bot.stage.implemented);
  const sideNow: Side = !bot ? "details" : unsaved ? "settings" : side;
  const peekBot = !bot && pane.kind === "team" && peek ? (byKey[peek] ?? null) : null;
  const tasks = lead?.tasks ?? [];
  const tasksDone = tasks.filter((t) => t.status === "done").length;

  const row = (selected: boolean) =>
    `flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors ${selected ? "bg-[#ececec]" : "hover:bg-[#f0f0f0]"}`;
  const headerButton = (on: boolean) =>
    `inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 text-[12px] font-medium transition ${
      on ? "bg-ink text-white hover:bg-ink/85" : "text-muted-foreground hover:bg-surface-2 hover:text-ink"
    }`;
  const amberDot = <span className="absolute -bottom-0.5 -right-0.5 size-3 rounded-full bg-amber-500 ring-2 ring-sidebar" aria-label="needs you" />;

  return (
    <div className="flex h-[100dvh] overflow-hidden bg-sidebar">
      {/* Left: this project's team channel and bots, like a messenger's chats; the other projects below. */}
      <aside className="flex w-[300px] shrink-0 flex-col max-md:hidden">
        <div className="flex h-14 shrink-0 items-center justify-between px-4">
          <BrandMark />
          <Link
            href={`/v2/${projectId}`}
            title="The lead in front: plain words and approvals"
            className="rounded-md px-2 py-1 text-[11.5px] font-medium text-muted-foreground transition hover:bg-[#f0f0f0] hover:text-ink"
          >
            Guided view
          </Link>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {waitTotal > 0 && (
            <button
              type="button"
              onClick={openWaiting}
              className="mb-2 flex w-full items-center gap-2.5 rounded-lg bg-amber-50 px-3 py-2.5 text-left text-[13px] font-medium text-amber-800 transition-colors hover:bg-amber-100"
            >
              <Bell size={18} weight="fill" />
              <span className="flex-1">Waiting for you</span>
              <span className="tabular-nums">{waitTotal}</span>
            </button>
          )}

          <p className="truncate px-2.5 pb-1 pt-1 text-[11.5px] font-medium text-faint" title={name}>
            {name}
          </p>
          <div className="space-y-0.5">
            <button type="button" onClick={openTeam} className={row(pane.kind === "team")} aria-current={pane.kind === "team" || undefined}>
              <span className="relative shrink-0">
                <WorkingRing busy={teamBusy} className="size-10">
                  <span className={`grid place-items-center rounded-full bg-[#e8e8e8] text-muted-foreground ${teamBusy ? "size-8" : "size-10"}`}>
                    <Hash size={18} weight="bold" />
                  </span>
                </WorkingRing>
                {teamNeedsYou && amberDot}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-semibold text-ink">Team</span>
                <span className={`block truncate text-[12px] ${teamLine.tone}`}>{teamLine.text}</span>
              </span>
            </button>
            {team.map((a) => {
              const line = lastLine(a, approvable);
              const selected = pane.kind === "bot" && pane.key === a.stage.key;
              return (
                <button key={a.stage.key} type="button" onClick={() => openBot(a.stage.key)} className={row(selected)} aria-current={selected || undefined} title={a.look.does}>
                  <span className="relative shrink-0">
                    <WorkingRing busy={a.state === "working"} className="size-10">
                      <OrbFace color={a.look.color} character={a.look.character} icon={a.look.icon} state={a.state} size={a.state === "working" ? 32 : 40} />
                    </WorkingRing>
                    {a.state === "your_turn" && amberDot}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium text-ink">{a.look.name}</span>
                    <span className={`block truncate text-[12px] ${line.tone}`}>{line.text}</span>
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setPicking(true)}
              className="flex w-full items-center gap-3 rounded-lg px-2.5 py-1.5 text-left text-[12px] font-medium text-muted-foreground transition hover:bg-[#f0f0f0] hover:text-ink"
            >
              <span className="grid size-10 place-items-center">
                <Plus size={16} weight="bold" />
              </span>
              Add a bot
            </button>
          </div>

          <div className="flex items-center justify-between pb-1 pl-2.5 pr-1 pt-5">
            <p className="text-[11.5px] font-medium text-faint">Other projects</p>
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11.5px] font-medium text-muted-foreground transition hover:bg-[#f0f0f0] hover:text-ink"
            >
              <Plus size={13} weight="bold" /> New
            </button>
          </div>
          <div className="space-y-0.5">
            {others.map((c) => (
              <Link key={c.id} href={`/v3/${c.id}`} title={preview(c)} className="flex w-full items-center gap-3 rounded-lg px-2.5 py-1.5 transition-colors hover:bg-[#f0f0f0]">
                <WorkingRing busy={c.busy && !c.needs_you} className="size-7">
                  <LeadOrb projectId={c.id} state={c.needs_you ? "your_turn" : c.busy ? "working" : "idle"} size={c.busy && !c.needs_you ? 22 : 28} mark={false} asleep />
                </WorkingRing>
                <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{c.name}</span>
                {c.needs_you && <span className="size-2 shrink-0 rounded-full bg-amber-500" aria-label="needs you" />}
              </Link>
            ))}
          </div>
        </div>

        <div className="shrink-0 border-t border-line p-2">
          <button type="button" onClick={() => setSettingsOpen(true)} className={`${row(settingsOpen)} text-[13px] font-medium text-[#525252]`}>
            <GearSix size={20} weight={settingsOpen ? "fill" : "regular"} />
            Settings
          </button>
        </div>
      </aside>

      {/* Middle: the open chat, with the same chat views as the other screens. */}
      <main className="relative my-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-line bg-canvas shadow-xs md:mr-2 max-md:m-0 max-md:rounded-none max-md:border-0">
        <header className="flex h-16 shrink-0 items-center gap-3 border-b border-line bg-surface px-4">
          {pane.kind === "team" && (
            <>
              <WorkingRing busy={teamBusy} className="size-10">
                <LeadOrb projectId={projectId} state={teamNeedsYou ? "your_turn" : teamBusy ? "working" : "idle"} size={teamBusy ? 32 : 40} />
              </WorkingRing>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-semibold">Team</span>
                <span className="block truncate text-[11.5px] text-muted-foreground">
                  You, the lead and {agents.length} bot{agents.length === 1 ? "" : "s"}
                </span>
              </span>
            </>
          )}
          {pane.kind === "map" && <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">Team map</span>}
          {pane.kind === "tasks" && <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">Tasks</span>}
          {bot && (
            <>
              <WorkingRing busy={bot.state === "working"} className="size-10">
                <OrbFace color={bot.look.color} character={bot.look.character} icon={bot.look.icon} state={bot.state} size={bot.state === "working" ? 32 : 40} />
              </WorkingRing>
              <span className="min-w-0 flex-1">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-[14px] font-semibold">{bot.look.name}</span>
                  <StateChip state={bot.state} color={bot.look.color} />
                </span>
                <span className="block truncate text-[11.5px] text-muted-foreground">{bot.look.does}</span>
              </span>
              {props.actions(bot, openTeam)}
            </>
          )}
          {pane.kind === "bot" && !bot && <span className="flex-1" />}
          <button type="button" onClick={() => toggleView("map")} aria-pressed={pane.kind === "map"} className={headerButton(pane.kind === "map")} title="Team map">
            <Graph size={17} /> Map
          </button>
          <button
            type="button"
            onClick={() => setPanel((v) => !v)}
            aria-pressed={panel}
            title={panel ? "Hide details" : "Show details"}
            className={`${headerButton(false)} max-xl:hidden`}
          >
            <SidebarSimple size={17} className="-scale-x-100" /> Details
          </button>
        </header>

        <div className="flex min-h-0 flex-1 flex-col">
          {pane.kind === "team" && <div className="flex min-h-0 flex-1 flex-col">{props.teamChat(openBot, openWork)}</div>}
          {pane.kind === "tasks" && <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">{props.tasks(openBot, openTeam)}</div>}
          {pane.kind === "map" && <div className="relative min-h-0 flex-1">{props.map(openBot, openTeam, () => setPicking(true))}</div>}
          {bot &&
            (unsaved ? (
              <p className="m-auto max-w-[360px] px-6 text-center text-[13px] text-muted-foreground">
                Finish setting up {bot.look.name} in Details, then Settings. Its chat opens here once it&apos;s on the team.
              </p>
            ) : (
              <iframe
                key={bot.stage.key}
                src={`/projects/${projectId}/${bot.stage.key}?embed=1&view=chat&box=pill`}
                title={`${bot.look.name}'s chat`}
                className="min-h-0 w-full flex-1 border-0 bg-canvas"
              />
            ))}
          {pane.kind === "bot" && !bot && <p className="m-auto text-[13px] text-muted-foreground">That bot is no longer on the team.</p>}
        </div>
        {picking && props.picker(() => setPicking(false))}
      </main>

      {/* Right, when asked for: the open bot (about it, its work, its settings) or the project. */}
      {(panel || peekBot) && (
        <aside className="my-2 mr-2 flex w-[clamp(340px,28vw,460px)] shrink-0 flex-col overflow-hidden rounded-xl border border-line bg-surface max-xl:hidden">
          <div className="flex shrink-0 items-center gap-1.5 border-b border-line p-2">
            {bot ? (
              <div role="tablist" aria-label={bot.look.name} className="grid min-w-0 flex-1 grid-cols-3 rounded-lg bg-surface-2 p-0.5">
                {(
                  [
                    ["details", Info, "About"],
                    ["work", Kanban, "Work"],
                    ["settings", GearSix, "Settings"],
                  ] as const
                ).map(([key, Mark, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={sideNow === key}
                    disabled={unsaved && key !== "settings"}
                    onClick={() => setSide(key)}
                    className={`inline-flex h-8 min-w-0 items-center justify-center gap-1.5 rounded-md text-[12px] font-medium transition disabled:opacity-40 ${
                      sideNow === key ? "bg-surface text-ink shadow-xs" : "text-muted-foreground hover:text-ink"
                    }`}
                  >
                    <Mark size={16} /> {label}
                  </button>
                ))}
              </div>
            ) : peekBot ? (
              <>
                <OrbFace color={peekBot.look.color} character={peekBot.look.character} icon={peekBot.look.icon} state={peekBot.state} size={30} />
                <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{peekBot.look.name}&apos;s work</span>
                <button
                  type="button"
                  onClick={() => openBot(peekBot.stage.key)}
                  className="inline-flex h-8 shrink-0 items-center rounded-lg border border-line px-2.5 text-[11.5px] font-medium text-ink transition hover:bg-surface-2"
                >
                  Open chat
                </button>
              </>
            ) : (
              <p className="min-w-0 flex-1 pl-2 text-[13px] font-semibold">Project</p>
            )}
            <button
              type="button"
              onClick={() => (peekBot ? setPeek(null) : setPanel(false))}
              aria-label="Close"
              title="Close"
              className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground transition hover:bg-surface-2 hover:text-ink"
            >
              <X size={16} weight="bold" />
            </button>
          </div>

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
              <div className="px-4 pb-10">{props.settings(bot)}</div>
            </div>
          )}

          {/* About the open bot: the model it thinks with, and its work to approve. */}
          {bot && sideNow === "details" && (
            <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4">
              <ModelPicker
                key={bot.stage.key}
                projectId={projectId}
                bot={bot.stage.key}
                name={bot.look.name}
                {...props.model(bot.stage.key)}
                onModel={(engine, id) => props.onModel(bot.stage.key, engine, id)}
              />
              <section>
                <p className="mb-2 text-[11.5px] font-medium text-faint">Status</p>
                <p className="text-[13px] text-ink">{lastLine(bot, approvable).text}</p>
                {bot.needs.length > 0 && (
                  <p className="mt-1 text-[11.5px] text-muted-foreground">Starts after {bot.needs.map((k) => byKey[k]?.look.name ?? k).join(", ")}.</p>
                )}
                {approvable[bot.stage.key] && (
                  <div className="mt-3 flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => props.onApprove(bot.stage.key)}
                      className="inline-flex h-8 items-center gap-1 rounded-md bg-primary px-3 text-[12px] font-medium text-primary-foreground transition hover:bg-primary/90"
                    >
                      <SealCheck size={13} weight="bold" /> Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => setSide("work")}
                      className="inline-flex h-8 items-center rounded-md border border-line px-3 text-[12px] font-medium transition hover:bg-surface-2"
                    >
                      Look first
                    </button>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* The project: the lead's model, and the few things you set for the whole team. */}
          {!bot && !peekBot && (
            <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4">
              <ModelPicker
                key="lead"
                projectId={projectId}
                bot="lead"
                name="The lead"
                {...props.model("lead")}
                onModel={(engine, id) => props.onModel("lead", engine, id)}
              />
              <div className="space-y-1.5">
                {(() => {
                  const { auto, of, set } = props.autopilot;
                  const on = of > 0 && auto === of;
                  return (
                    <div className="flex items-center gap-3 rounded-lg border border-line px-3 py-2.5">
                      <Robot size={19} className="shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-medium text-ink">Let the lead decide</span>
                        <span className="block truncate text-[11.5px] text-muted-foreground">
                          {on ? "Approves all work, going online included" : auto > 0 ? `${auto} of ${of} bots approve on their own` : "Approves the bots' work for you"}
                        </span>
                      </span>
                      <Toggle on={on} size="md" label="Let the lead decide" disabled={of === 0} onClick={() => set(!on)} />
                    </div>
                  );
                })()}
                <button
                  type="button"
                  onClick={() => toggleView("tasks")}
                  className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition hover:bg-surface-2 ${pane.kind === "tasks" ? "border-ink/30 bg-surface-2" : "border-line"}`}
                >
                  <ListChecks size={19} className="shrink-0 text-muted-foreground" />
                  <span className="flex-1 text-[13px] font-medium text-ink">Tasks</span>
                  {tasks.length > 0 && (
                    <span className="text-[11.5px] tabular-nums text-muted-foreground">
                      {tasksDone}/{tasks.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setAddingService(true)}
                  className="flex w-full items-center gap-3 rounded-lg border border-line px-3 py-2.5 text-left transition hover:bg-surface-2"
                >
                  <Plugs size={19} className="shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-medium text-ink">Services</span>
                    <span className="block truncate text-[11.5px] text-muted-foreground">
                      {props.services.names.length ? props.services.names.join(", ") : "GitHub, Vercel, Slack and more"}
                    </span>
                  </span>
                </button>
                <ProjectMemory projectId={projectId} />
              </div>
              <button
                type="button"
                onClick={() =>
                  api
                    .getProject(projectId)
                    .then((d) => setRemoving(d.project))
                    .catch(() => undefined)
                }
                className="mt-auto inline-flex h-9 items-center justify-center gap-2 rounded-lg text-[12px] font-medium text-danger transition hover:bg-danger-soft"
              >
                <Trash size={15} weight="bold" /> Delete project
              </button>
            </div>
          )}
        </aside>
      )}

      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
      {creating && <NewProjectDialog base="/v3" onClose={() => setCreating(false)} />}
      {addingService && <AddServiceDialog value={props.services.ids} onChange={props.services.onChange} onClose={() => setAddingService(false)} />}
      {removing && <RemoveProjectDialog project={removing} onClose={() => setRemoving(null)} onRemoved={() => router.push("/v3")} />}
    </div>
  );
}
