"use client";

import { ArrowCounterClockwise, ArrowLeft, Rows } from "@phosphor-icons/react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, type BuildArtifact, type BuildSetup, type Message, type ProjectDetail, type TeamInfo } from "@/lib/api";
import AgentPanel from "./AgentPanel";
import {
  AFTER,
  type AgentState,
  type CustomAgent,
  customLook,
  type AgentView,
  emptyPrefs,
  firstLine,
  loadPrefs,
  lookFor,
  type Prefs,
  savePrefs,
  shortDate,
} from "./agents";
import NewAgentDialog from "./NewAgentDialog";
import Pipeline from "./Pipeline";
import StageDrawer from "./StageDrawer";
import TeamGraph from "./TeamGraph";

/**
 * A project's home: its stages as a team of agents under Gagesite's lead. A card opens its stage
 * in a side panel, its gear opens the agent's settings, and helpers are dragged in from the
 * library. The settings are a preview, kept in this browser: the stages still run as before.
 */
export default function TeamBoard({ projectId }: { projectId: string }) {
  const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [messages, setMessages] = useState<Record<string, Message[]>>({});
  const [team, setTeam] = useState<TeamInfo | null>(null);
  const [build, setBuild] = useState<BuildArtifact | null>(null);
  const [setup, setSetup] = useState<BuildSetup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<Prefs>(emptyPrefs);
  const [openStage, setOpenStage] = useState<string | null>(null);
  const [openAgent, setOpenAgent] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  useEffect(() => setPrefs(loadPrefs(projectId)), [projectId]);

  const refresh = useCallback(async () => {
    try {
      const d = await api.getProject(projectId);
      setDetail(d);
      const open = d.stages.filter((s) => s.status !== "locked");
      const lists = await Promise.all(open.map((s) => api.getMessages(projectId, s.key).catch(() => [] as Message[])));
      setMessages(Object.fromEntries(open.map((s, i) => [s.key, lists[i]])));
      if (open.some((s) => s.key === "04-build")) {
        api.getTeam(projectId).then(setTeam).catch(() => undefined);
        api.getBuild(projectId).then(setBuild).catch(() => undefined);
        api.getBuildSetup(projectId).then(setSetup).catch(() => undefined);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load the project");
    }
  }, [projectId]);

  useEffect(() => {
    refresh();
    const timer = window.setInterval(() => document.visibilityState === "visible" && refresh(), 8000);
    // A stage open in the side panel tells us when it changed something.
    const heard = (e: MessageEvent) => {
      if (e.origin === window.location.origin && e.data?.type === "gagesite:stage-changed") refresh();
    };
    window.addEventListener("message", heard);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("message", heard);
    };
  }, [refresh]);

  const update = (change: (p: Prefs) => Prefs) =>
    setPrefs((p) => {
      const next = change(p);
      savePrefs(projectId, next);
      return next;
    });
  const attach = (stage: string, helper: string) =>
    update((p) => {
      const list = p.helpers[stage] ?? [];
      return list.includes(helper) ? p : { ...p, helpers: { ...p.helpers, [stage]: [...list, helper] } };
    });
  const detach = (stage: string, helper: string) =>
    update((p) => ({ ...p, helpers: { ...p.helpers, [stage]: (p.helpers[stage] ?? []).filter((h) => h !== helper) } }));

  // The team itself: add agents, take any agent off the team and put it back, delete added ones.
  const addAgent = (agent: Omit<CustomAgent, "id">) =>
    update((p) => ({ ...p, custom: [...p.custom, { ...agent, id: `agent-${Date.now().toString(36)}` }] }));
  const editAgent = (id: string, change: Partial<CustomAgent>) =>
    update((p) => ({ ...p, custom: p.custom.map((c) => (c.id === id ? { ...c, ...change } : c)) }));
  const detachAgent = (key: string) => {
    setOpenAgent(null);
    update((p) => ({ ...p, detached: [...new Set([...p.detached, key])] }));
  };
  const reattachAgent = (key: string) => update((p) => ({ ...p, detached: p.detached.filter((k) => k !== key) }));
  const deleteAgent = (id: string) =>
    update((p) => ({
      ...p,
      custom: p.custom.filter((c) => c.id !== id).map((c) => (c.after === id ? { ...c, after: p.custom.find((x) => x.id === id)?.after ?? "" } : c)),
      detached: p.detached.filter((k) => k !== id),
    }));
  // An added agent has no stage page yet: "open" shows its settings.
  const openStageOrAgent = (key: string) => (prefs.custom.some((c) => c.id === key) ? setOpenAgent(key) : setOpenStage(key));

  const { agents, offTeam } = useMemo(() => {
    if (!detail) return { agents: [] as AgentView[], offTeam: [] as AgentView[] };
    const skipped = new Set(detail.handled_by_brief ?? []);
    const core: AgentView[] = detail.stages.map((stage) => {
      const look = lookFor(stage);
      const teamRunning = stage.key === "04-build" && team?.state === "running";
      let state: AgentState = "waiting";
      if (skipped.has(stage.key)) state = "skipped";
      else if (detail.active_run?.stage_key === stage.key || teamRunning) state = "working";
      else if (stage.status === "approved") state = "done";
      else if (stage.status === "active") state = "your_turn";

      const log: string[] = [];
      let badge: string | null = null;
      if (stage.key === "04-build") {
        const pages = build?.pages ?? [];
        const built = pages.filter((p) => p.status === "done").length;
        if (pages.length) log.push(`${built}/${pages.length} pages built`);
        if (team?.tasks.length) {
          const passed = team.tasks.filter((t) => t.status === "passed").length;
          const bugs = team.tasks.reduce((n, t) => n + t.bugs.filter((b) => b.status === "open").length, 0);
          badge = `+${passed} tasks`;
          log.push(`${passed}/${team.tasks.length} tasks → passed`);
          if (bugs) log.push(`qa: ${bugs} open bug${bugs === 1 ? "" : "s"}`);
          if (team.current?.title) log.push(`${team.current.role ?? "team"}: ${firstLine(team.current.title, 30)}`);
        } else if (built) badge = `+${built} pages`;
      }
      const replies = (messages[stage.key] ?? []).filter((m) => m.role === "assistant");
      if (!badge && replies.length) badge = `${replies.length} repl${replies.length === 1 ? "y" : "ies"}`;
      for (const m of replies.slice(-3)) {
        const line = firstLine(m.content);
        if (line && log.length < 3) log.push(line);
      }
      if (state === "done") log.push(`approved ${shortDate(stage.approved_at)}`);
      else if (state === "working") log.push("working");
      else if (state === "your_turn") log.push("waiting for your reply");
      else if (state === "skipped") log.push("covered by the landing brief");
      else log.push(AFTER);
      return { stage, look, state, log: log.slice(-4), badge };
    });

    // Added agents: a stand-in stage each, placed after the agent the owner chose.
    const added: AgentView[] = prefs.custom.map((custom) => ({
      stage: { key: custom.id, order: 0, title: custom.name, description: custom.does, implemented: false, status: "locked", approved_at: null },
      custom,
      look: customLook(custom),
      state: "new",
      log: [],
      badge: null,
    }));
    const off = new Set(prefs.detached);
    const list = core.filter((a) => !off.has(a.stage.key));
    for (const agent of added.filter((a) => !off.has(a.stage.key))) {
      const after = agent.custom?.after ?? "";
      const at = after ? list.findIndex((a) => a.stage.key === after) : -1;
      if (after && at < 0) list.push(agent);
      else list.splice(at + 1, 0, agent);
    }
    const ordered: AgentView[] = list.map((agent, i) => {
      const before = list[i - 1]?.look.short.toLowerCase() ?? "your idea";
      const log = agent.custom
        ? ["new agent on the team", `runs after ${before}`, "not wired to the pipeline yet"]
        : agent.log.map((line) => (line === AFTER ? `starts after ${before}` : line));
      return { ...agent, log, stage: { ...agent.stage, order: i + 1 } };
    });
    return { agents: ordered, offTeam: [...core, ...added].filter((a) => off.has(a.stage.key)) };
  }, [detail, messages, team, build, prefs.custom, prefs.detached]);

  if (error) {
    return (
      <main className="grid min-h-[100dvh] place-items-center px-4">
        <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger">{error}</p>
      </main>
    );
  }
  if (!detail) {
    return (
      <main className="w-full animate-pulse px-4 py-6 md:px-8 2xl:px-12" aria-label="Loading the team">
        <div className="h-6 w-56 rounded bg-surface-2" />
        <div className="mt-5 h-[560px] rounded-3xl bg-surface-2" />
        <div className="mt-5 h-32 rounded-3xl bg-surface-2" />
      </main>
    );
  }

  const idea = (messages["01-scope"] ?? []).find((m) => m.role === "user");
  const classic =
    detail.stages.find((s) => s.status === "active" && s.implemented) ?? detail.stages.find((s) => s.status === "active") ?? detail.stages[0];
  const agent = agents.find((a) => a.stage.key === openAgent) ?? null;
  const stage = agents.find((a) => a.stage.key === openStage) ?? null;

  return (
    <main className="team-motion w-full overflow-x-hidden px-4 py-5 md:px-8 md:py-6 2xl:px-12">
      <header className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-2">
        <Link
          href="/#start"
          className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-sm text-muted hover:bg-surface-2 hover:text-ink"
        >
          <ArrowLeft size={14} /> Projects
        </Link>
        <h1 className="min-w-0 truncate font-display text-xl font-bold tracking-tight">{detail.project.name}</h1>
        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            onClick={() => update(() => emptyPrefs())}
            className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs text-muted hover:bg-surface-2 hover:text-ink"
          >
            <ArrowCounterClockwise size={13} /> Reset team
          </button>
          <Link
            href={`/projects/${projectId}/${classic.key}`}
            className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs text-muted hover:bg-surface-2 hover:text-ink"
          >
            <Rows size={13} /> Stage view
          </Link>
        </div>
      </header>

      <TeamGraph
        detail={detail}
        agents={agents}
        prefs={prefs}
        idea={idea ? firstLine(idea.content, 90) : null}
        isApi={setup?.setup === "api_service"}
        offTeam={offTeam}
        onOpenStage={openStageOrAgent}
        onOpenAgent={setOpenAgent}
        attach={attach}
        detach={detach}
        onAddAgent={() => setAdding(true)}
        onDetachAgent={detachAgent}
        onReattachAgent={reattachAgent}
        onDeleteAgent={deleteAgent}
      />

      <Pipeline agents={agents} onOpenStage={openStageOrAgent} />

      <p className="mt-4 text-center text-xs text-faint">
        The team&apos;s agents, helpers, models, tools and instructions are a preview kept in this browser. The five stages still run as before.
      </p>

      {stage && <StageDrawer projectId={projectId} agent={stage} onClose={() => setOpenStage(null)} />}
      {agent && (
        <AgentPanel
          agent={agent}
          prefs={prefs}
          isApi={setup?.setup === "api_service"}
          onClose={() => setOpenAgent(null)}
          update={update}
          attach={(h) => attach(agent.stage.key, h)}
          detach={(h) => detach(agent.stage.key, h)}
          onOpenStage={
            agent.custom
              ? undefined
              : () => {
                  setOpenAgent(null);
                  setOpenStage(agent.stage.key);
                }
          }
          agents={agents}
          onDetach={() => detachAgent(agent.stage.key)}
          onEdit={agent.custom ? (change) => editAgent(agent.stage.key, change) : undefined}
        />
      )}
      {adding && (
        <NewAgentDialog
          agents={agents}
          onClose={() => setAdding(false)}
          onCreate={(a) => {
            addAgent(a);
            setAdding(false);
          }}
        />
      )}
    </main>
  );
}
