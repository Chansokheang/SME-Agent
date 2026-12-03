"use client";

import {
  ArrowCounterClockwise,
  ChatCircleDots,
  Copy,
  FolderOpen,
  PencilSimple,
  Plus,
  Rows,
  SealCheck,
} from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import BrandMark from "@/components/BrandMark";
import { Badge, btn, RowMenu } from "@/components/ui/table";
import {
  api,
  type BuildArtifact,
  type BuildSetup,
  type ChatFile,
  type LeadInfo,
  type LeadMode,
  type Message,
  type ProjectDetail,
  type TeamInfo,
} from "@/lib/api";
import AgentsTable from "./AgentsTable";
import { SlidingTabs } from "@/components/ui/motion";
import TaskBoard from "./TaskBoard";
import {
  type AgentState,
  type AgentView,
  type Canvas,
  type CustomAgent,
  customLook,
  emptyCanvas,
  emptyPrefs,
  firstLine,
  joinNames,
  LEAD,
  loadPrefs,
  lookFor,
  planCanvas,
  type Prefs,
  savePrefs,
  shortDate,
  usualTeam,
  wouldLoop,
} from "./agents";
import BotPicker from "./BotPicker";
import BotSettings, { BotActions } from "./BotSettings";
import { CHATS_EVENT, ChatAvatar } from "@/components/shell/AppShell";
import LeadConsole, {
  LeadChat,
  type LeadNote,
  loadNotes,
  saveNotes,
} from "./LeadConsole";
import {
  fromLibrary,
  LIBRARY_EVENT,
  loadLibrary,
  type SavedAgent,
  saveToLibrary,
} from "./library";
import NewAgentDialog from "./NewAgentDialog";
import { OrbFace } from "./Orb";
import StageDrawer, { type DrawerTab } from "./StageDrawer";
import TeamCanvas, { type DropItem } from "./TeamCanvas";

/** Is a stage's work ready for approval? Asked only of the step that's waiting for the owner. */
async function stageReady(projectId: string, key: string): Promise<boolean> {
  switch (key) {
    case "01-scope": {
      const a = await api.getScope(projectId);
      return Boolean(a.approvable ?? a.ready);
    }
    case "02-database": {
      const a = await api.getDatabase(projectId);
      return Boolean(a?.approvable ?? a?.ready);
    }
    case "03-design":
      return Boolean((await api.getDesign(projectId))?.ready);
    case "04-build":
      return Boolean((await api.getBuild(projectId))?.ready);
    case "05-deploy":
      return Boolean((await api.getDeploy(projectId))?.ready);
    default:
      return false;
  }
}

/**
 * A project's home: the team on a canvas the owner lays out. Bots come in from the Add bot
 * panel, lines hand work from the lead (or one bot) to the next, every bot reports to the lead,
 * and the lead asks for approval (or approves, for bots set to). The layout and settings are a
 * preview kept in this browser; Gagesite's five steps still run one after another on the server.
 */
export default function TeamBoard({ projectId, chatOnly = false }: {
  projectId: string;
  /** The Chats page: only the lead's chat, like a messenger, with the project one click away. */
  chatOnly?: boolean;
}) {
  const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [messages, setMessages] = useState<Record<string, Message[]>>({});
  /** The bot has a conversation already (so its work matters even when it's off the team). */
  const hasChat = (a: AgentView) => (messages[a.stage.key]?.length ?? 0) > 0;
  /** The project's keys that have a value (names only), to tell whether each MCP server is ready. */
  const [setKeys, setSetKeys] = useState<Set<string> | null>(null);
  useEffect(() => {
    api
      .getKeys(projectId)
      .then((k) => setSetKeys(new Set(k.keys.filter((x) => x.set).map((x) => x.name))))
      .catch(() => setSetKeys(null));
  }, [projectId]);
  const [team, setTeam] = useState<TeamInfo | null>(null);
  const [build, setBuild] = useState<BuildArtifact | null>(null);
  const [setup, setSetup] = useState<BuildSetup | null>(null);
  const [ready, setReady] = useState<Record<string, boolean>>({});
  const [lead, setLead] = useState<LeadInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<Prefs>(emptyPrefs);
  const [open, setOpen] = useState<{ key: string; tab: DrawerTab } | null>(
    null,
  );
  const [picking, setPicking] = useState(false);
  const [creating, setCreating] = useState(false);
  const [leadOpen, setLeadOpen] = useState(false);
  const [notes, setNotes] = useState<LeadNote[]>([]);
  const [view, setView] = useState<"team" | "agents" | "tasks">("team");
  const [copied, setCopied] = useState(false);
  const [library, setLibrary] = useState<SavedAgent[]>([]);
  const composer = useRef<HTMLTextAreaElement>(null);
  const autoTried = useRef(new Set<string>());
  const router = useRouter();

  useEffect(() => {
    const load = () => setLibrary(loadLibrary());
    load();
    window.addEventListener(LIBRARY_EVENT, load);
    return () => window.removeEventListener(LIBRARY_EVENT, load);
  }, []);

  // The team's layout lives on the server, so every browser shows the same team: this browser's
  // copy shows at once, then the server's replaces it. Nothing is sent until the server answered,
  // so an old copy here can't overwrite the team you wired somewhere else.
  const [layoutLoaded, setLayoutLoaded] = useState(false);
  useEffect(() => {
    setPrefs(loadPrefs(projectId));
    setNotes(loadNotes(projectId));
    setLayoutLoaded(false);
    let gone = false;
    api
      .getTeamLayout(projectId)
      .then((saved) => {
        if (gone || !saved.view) return;
        const next = { ...emptyPrefs(), ...(saved.view as Partial<Prefs>) };
        savePrefs(projectId, next);
        setPrefs(next);
      })
      .catch(() => undefined)
      .finally(() => !gone && setLayoutLoaded(true));
    return () => {
      gone = true;
    };
  }, [projectId]);

  const refresh = useCallback(async () => {
    try {
      const d = await api.getProject(projectId);
      setDetail(d);
      api
        .getLead(projectId)
        .then(setLead)
        .catch(() => undefined);
      const open = d.stages.filter((s) => s.status !== "locked");
      const lists = await Promise.all(
        open.map((s) =>
          api.getMessages(projectId, s.key).catch(() => [] as Message[]),
        ),
      );
      setMessages(Object.fromEntries(open.map((s, i) => [s.key, lists[i]])));
      if (open.some((s) => s.key === "04-build")) {
        api
          .getTeam(projectId)
          .then(setTeam)
          .catch(() => undefined);
        api
          .getBuild(projectId)
          .then(setBuild)
          .catch(() => undefined);
        api
          .getBuildSetup(projectId)
          .then(setSetup)
          .catch(() => undefined);
      }
      // Whether the step waiting for the owner has finished its work (then the lead asks to approve).
      const waiting = d.stages.find(
        (s) =>
          s.status === "active" &&
          d.active_run?.stage_key !== s.key &&
          !(d.handled_by_brief ?? []).includes(s.key),
      );
      const isReady = waiting
        ? await stageReady(projectId, waiting.key).catch(() => false)
        : false;
      setReady(waiting && isReady ? { [waiting.key]: true } : {});
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load the project");
    }
  }, [projectId]);

  useEffect(() => {
    refresh();
    const timer = window.setInterval(
      () => document.visibilityState === "visible" && refresh(),
      8000,
    );
    // A bot's chat open in the side panel tells us when it changed something.
    const heard = (e: MessageEvent) => {
      if (
        e.origin === window.location.origin &&
        e.data?.type === "gagesite:stage-changed"
      )
        refresh();
    };
    window.addEventListener("message", heard);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("message", heard);
    };
  }, [refresh]);

  // While the lead works, its chat follows along more closely.
  const leadBusy = Boolean(lead?.busy);
  useEffect(() => {
    if (!leadBusy) return;
    const timer = window.setInterval(() => document.visibilityState === "visible" && refresh(), 3000);
    return () => window.clearInterval(timer);
  }, [leadBusy, refresh]);

  const update = (change: (p: Prefs) => Prefs) =>
    setPrefs((p) => {
      const next = change(p);
      savePrefs(projectId, next);
      return next;
    });
  const canvas: Canvas = prefs.canvas ?? emptyCanvas();
  const setCanvas = (change: (c: Canvas) => Canvas) =>
    update((p) => ({ ...p, canvas: change(p.canvas ?? emptyCanvas()) }));

  const note = (text: string, tone?: "error") =>
    setNotes((list) => {
      const next = [
        ...list,
        {
          id: `n${Date.now().toString(36)}${list.length}`,
          at: Date.now(),
          text,
          tone,
        },
      ];
      saveNotes(projectId, next);
      return next;
    });

  /* ---------- every bot of this project, and the ones on the team ---------- */

  const { bots, agents } = useMemo(() => {
    if (!detail) return { bots: [] as AgentView[], agents: [] as AgentView[] };
    const skipped = new Set(detail.handled_by_brief ?? []);
    const core: AgentView[] = detail.stages.map((stage) => {
      const look = lookFor(stage);
      const teamRunning = stage.key === "04-build" && team?.state === "running";
      let state: AgentState = "waiting";
      if (skipped.has(stage.key)) state = "skipped";
      else if (detail.active_run?.stage_key === stage.key || detail.active_runs?.some((r) => r.stage_key === stage.key) || teamRunning)
        state = "working";
      else if (stage.status === "approved") state = "done";
      // A step that hasn't started (no messages yet) waits for the lead to hand it work: it doesn't
      // need the owner until it has asked something or finished.
      else if (stage.status === "active")
        state = (messages[stage.key] ?? []).some((m) => m.role === "assistant") || ready[stage.key] ? "your_turn" : "idle";

      const log: string[] = [];
      let badge: string | null = null;
      if (stage.key === "04-build") {
        const pages = build?.pages ?? [];
        const built = pages.filter((p) => p.status === "done").length;
        if (pages.length) log.push(`${built}/${pages.length} pages built`);
        if (team?.tasks.length) {
          const passed = team.tasks.filter((t) => t.status === "passed").length;
          badge = `+${passed} tasks`;
          log.push(`${passed}/${team.tasks.length} tasks passed`);
          if (team.current?.title)
            log.push(
              `${team.current.role ?? "team"}: ${firstLine(team.current.title, 30)}`,
            );
        } else if (built) badge = `+${built} pages`;
      }
      const replies = (messages[stage.key] ?? []).filter(
        (m) => m.role === "assistant",
      );
      if (!badge && replies.length)
        badge = `${replies.length} report${replies.length === 1 ? "" : "s"}`;
      for (const m of replies.slice(-2)) {
        const line = firstLine(m.content);
        if (line && log.length < 3) log.push(line);
      }
      if (state === "done")
        log.push(`approved ${shortDate(stage.approved_at)}`);
      else if (state === "working") log.push("working");
      else if (state === "skipped") log.push("covered by the landing brief");
      return {
        stage,
        look,
        state,
        log: log.slice(-3),
        badge,
        needs: [],
        wave: 0,
      };
    });
    const added: AgentView[] = prefs.custom.map((custom) => ({
      stage: {
        key: custom.id,
        order: 0,
        title: custom.name,
        description: custom.does,
        implemented: false,
        status: "locked",
        approved_at: null,
      },
      custom,
      look: customLook(custom),
      state: "new",
      log: [],
      badge: null,
      needs: [],
      wave: 0,
    }));
    const all = [...core, ...added];
    const placed = all.filter((a) => canvas.nodes[a.stage.key]);
    const plan = planCanvas(
      placed.map((a) => a.stage.key),
      canvas.edges,
    );
    const withPlan = all.map((a) => {
      const p = plan[a.stage.key];
      return p
        ? { ...a, needs: p.needs, wave: p.wave, connected: p.connected }
        : { ...a, connected: false };
    });
    const onTeam = withPlan
      .filter((a) => canvas.nodes[a.stage.key])
      .sort(
        (a, b) =>
          (a.wave || 99) - (b.wave || 99) ||
          canvas.nodes[a.stage.key].x - canvas.nodes[b.stage.key].x,
      )
      .map((a, i) => ({ ...a, stage: { ...a.stage, order: i + 1 } }));
    return { bots: withPlan, agents: onTeam };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail, messages, ready, team, build, prefs.custom, prefs.canvas]);

  const onTeam = useMemo(
    () => new Set(agents.map((a) => a.stage.key)),
    [agents],
  );
  const byKey = useMemo(
    () => Object.fromEntries(bots.map((b) => [b.stage.key, b])),
    [bots],
  );

  // The team as wired goes to the server, so the lead can run it (and its mode with it).
  const leadMode: LeadMode = prefs.leadMode ?? "both";
  const teamConfig = useMemo(() => {
    // The bots wired into each one. The server runs only Gagesite's own bots, so a line through a
    // bot you added (A → yours → B) still means B starts after A.
    const view = Object.fromEntries(agents.map((a) => [a.stage.key, a]));
    const wiredBefore = (key: string, seen = new Set<string>()): string[] =>
      (view[key]?.needs ?? []).flatMap((k) => {
        if (seen.has(k)) return [];
        seen.add(k);
        return view[k]?.custom ? wiredBefore(k, seen) : view[k] ? [k] : [];
      });
    return JSON.stringify({
        mode: leadMode,
        bots: agents
          .filter((a) => !a.custom)
          .map((a) => ({
            key: a.stage.key,
            name: a.look.name,
            does: a.look.does,
            wave: a.connected ? a.wave : 0,
            connected: Boolean(a.connected),
            needs: wiredBefore(a.stage.key),
            approval: prefs.approval[a.stage.key] ?? "ask",
            notes: prefs.notes[a.stage.key] ?? "",
            skills_off: prefs.skillsOff?.[a.stage.key] ?? [],
            skills: (prefs.skills?.[a.stage.key] ?? [])
              .filter((x) => x.enabled)
              .map((x) => ({ name: x.name, body: x.body })),
          })),
    });
  }, [agents, leadMode, prefs.approval, prefs.notes, prefs.skillsOff, prefs.skills]);
  const sentConfig = useRef("");
  const layout = useMemo(() => JSON.stringify(prefs), [prefs]);
  useEffect(() => {
    const payload = `${teamConfig}
${layout}`;
    if (!detail || !layoutLoaded || payload === sentConfig.current) return;
    const timer = window.setTimeout(() => {
      api
        .setTeam(projectId, { ...JSON.parse(teamConfig), view: JSON.parse(layout) })
        .then((info) => {
          sentConfig.current = payload;
          setLead((l) => (l ? { ...l, ...info } : info));
        })
        .catch(() => undefined);
    }, 600);
    return () => window.clearTimeout(timer);
  }, [teamConfig, layout, layoutLoaded, detail, projectId]);

  /* ---------- changing the team ---------- */

  // A free spot below the lead, right of the bots already there.
  const freeSpot = (c: Canvas) => {
    const placed = Object.entries(c.nodes).filter(([k]) => k !== LEAD);
    if (!placed.length)
      return { x: c.nodes[LEAD].x - 100, y: c.nodes[LEAD].y + 240 };
    const right = Math.max(...placed.map(([, at]) => at.x));
    const row = placed.reduce(
      (best, [, at]) => (at.x === right ? at.y : best),
      c.nodes[LEAD].y + 240,
    );
    return { x: right + 260, y: row };
  };
  const place = (key: string, at?: { x: number; y: number }) =>
    setCanvas((c) => ({
      ...c,
      nodes: { ...c.nodes, [key]: at ?? freeSpot(c) },
    }));

  const newId = () =>
    `agent-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  // A saved bot joins with the settings it was saved with, as this project's own copy.
  const addFromLibrary = (saved: SavedAgent, at?: { x: number; y: number }) => {
    const { agent, settings } = fromLibrary(saved, "");
    const id = newId();
    update((p) => {
      const c = p.canvas ?? emptyCanvas();
      return {
        ...p,
        custom: [...p.custom, { ...agent, id }],
        notes: settings.notes ? { ...p.notes, [id]: settings.notes } : p.notes,
        tools: settings.tools ? { ...p.tools, [id]: settings.tools } : p.tools,
        canvas: { ...c, nodes: { ...c.nodes, [id]: at ?? freeSpot(c) } },
      };
    });
  };
  const addItem = (item: DropItem, at?: { x: number; y: number }) => {
    if (item.kind === "saved") {
      const saved = library.find((s) => s.id === item.id);
      if (saved) addFromLibrary(saved, at);
    } else if (!canvas.nodes[item.key]) place(item.key, at);
    else if (at) place(item.key, at);
  };
  const createBot = (agent: Omit<CustomAgent, "id">) => {
    const id = newId();
    update((p) => {
      const c = p.canvas ?? emptyCanvas();
      return {
        ...p,
        custom: [...p.custom, { ...agent, after: "", id }],
        canvas: { ...c, nodes: { ...c.nodes, [id]: freeSpot(c) } },
      };
    });
  };
  const removeFromTeam = (key: string) => {
    setOpen((o) => (o?.key === key ? null : o));
    setCanvas((c) => {
      const nodes = { ...c.nodes };
      delete nodes[key];
      return {
        nodes,
        edges: c.edges.filter((e) => e.from !== key && e.to !== key),
      };
    });
  };
  const deleteBot = (id: string) =>
    update((p) => {
      const c = p.canvas ?? emptyCanvas();
      const nodes = { ...c.nodes };
      delete nodes[id];
      return {
        ...p,
        custom: p.custom.filter((x) => x.id !== id),
        canvas: {
          nodes,
          edges: c.edges.filter((e) => e.from !== id && e.to !== id),
        },
      };
    });
  const editBot = (id: string, change: Partial<CustomAgent>) =>
    update((p) => ({
      ...p,
      custom: p.custom.map((c) => (c.id === id ? { ...c, ...change } : c)),
    }));
  const connect = (from: string, to: string) =>
    setCanvas((c) =>
      c.edges.some((e) => e.from === from && e.to === to) ||
      wouldLoop(c.edges, from, to)
        ? c
        : { ...c, edges: [...c.edges, { from, to }] },
    );
  const disconnect = (from: string, to: string) =>
    setCanvas((c) => ({
      ...c,
      edges: c.edges.filter((e) => !(e.from === from && e.to === to)),
    }));
  const attach = (key: string, helper: string) =>
    update((p) => {
      const list = p.helpers[key] ?? [];
      return list.includes(helper)
        ? p
        : { ...p, helpers: { ...p.helpers, [key]: [...list, helper] } };
    });
  const detach = (key: string, helper: string) =>
    update((p) => ({
      ...p,
      helpers: {
        ...p.helpers,
        [key]: (p.helpers[key] ?? []).filter((h) => h !== helper),
      },
    }));

  /* ---------- the lead ---------- */

  const openLead = () => {
    setPicking(false);
    setLeadOpen(true);
    window.setTimeout(() => composer.current?.focus(), 80);
  };

  /** Your message goes to the lead (on the server): it hands the work to the bots you wired. */
  const send = async (text: string, files: ChatFile[]): Promise<boolean> => {
    if (!agents.some((a) => a.connected && !a.custom)) {
      note("Your team is empty, or no bot is connected to me. Wire the bots on the canvas, then I can hand them work.");
      return false;
    }
    try {
      const payload = `${teamConfig}
${layout}`;
      if (layoutLoaded && sentConfig.current !== payload) {
        await api.setTeam(projectId, { ...JSON.parse(teamConfig), view: JSON.parse(layout) });
        sentConfig.current = payload;
      }
      setLead(await api.tellLead(projectId, text || "Please look at the attached files.", files.map((f) => f.file)));
      refresh();
      window.dispatchEvent(new Event(CHATS_EVENT));
      return true;
    } catch (e) {
      note(`Couldn't reach the lead: ${e instanceof Error ? e.message : "it didn't go through"}`, "error");
      return false;
    }
  };

  const approve = useCallback(
    async (key: string, auto = false) => {
      const name = byKey[key]?.look.name ?? key;
      try {
        await api.approve(projectId, key);
        note(
          auto
            ? `${name} finished, and I approved it automatically, as you set.`
            : `Approved ${name}'s work.`,
        );
        refresh();
      } catch (e) {
        note(
          `Couldn't approve ${name}'s work: ${e instanceof Error ? e.message : "it didn't go through"}`,
          "error",
        );
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [byKey, projectId, refresh],
  );

  // Bots set to approve automatically: the lead approves their finished work once. While the lead
  // is running the team, it does that itself on the server.
  useEffect(() => {
    if (leadBusy) return;
    for (const key of Object.keys(ready)) {
      const bot = byKey[key];
      if (!ready[key] || !bot || bot.state !== "your_turn" || !bot.connected)
        continue;
      if (
        (prefs.approval[key] ?? "ask") !== "auto" ||
        autoTried.current.has(key)
      )
        continue;
      autoTried.current.add(key);
      approve(key, true);
    }
  }, [ready, byKey, prefs.approval, approve, leadBusy]);

  const copyId = () => {
    navigator.clipboard?.writeText(projectId).catch(() => undefined);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  if (error || !detail) {
    return (
      <div className="flex h-[100dvh] flex-col bg-canvas">
        {error ? (
          <div className="grid flex-1 place-items-center px-4">
            <p className="rounded-md bg-danger-soft px-4 py-3 text-[13px] text-danger">
              {error}
            </p>
          </div>
        ) : (
          <div
            className="animate-pulse px-6 py-4"
            aria-label="Loading the project"
          >
            <div className="h-6 w-64 rounded bg-surface-2" />
            <div className="mt-6 h-[70dvh] rounded-lg bg-surface-2" />
          </div>
        )}
      </div>
    );
  }

  const classic =
    detail.stages.find((s) => s.status === "active" && s.implemented) ??
    detail.stages.find((s) => s.status === "active") ??
    detail.stages[0];
  const drawer = open ? byKey[open.key] : null;
  const connected = agents.filter((a) => a.connected);
  // Only a bot you put on the team and connected can need you. (A new project's first stage is
  // "active" from the start, but it isn't asking anything until it's on the team.)
  const needsYou = bots.find((a) => a.state === "your_turn" && !a.custom && a.connected);
  const working = bots.filter((a) => a.state === "working");
  const status = detail.active_run || leadBusy
    ? { label: "Working", tone: "blue" as const }
    : detail.stages.every((s) => s.status === "approved")
      ? { label: "Complete", tone: "green" as const }
      : needsYou || lead?.state.status === "waiting_owner"
        ? { label: "Needs you", tone: "amber" as const }
        : connected.length
          ? Object.values(messages).some((list) => list.length) || detail.stages.some((s) => s.status === "approved")
            ? { label: "In progress", tone: "gray" as const }
            : { label: "Ready to start", tone: "blue" as const }
          : { label: "No team yet", tone: "gray" as const };
  const who = (key: string) =>
    key === LEAD
      ? { name: "Gagesite lead", color: "#2266d4" }
      : {
          name: byKey[key]?.look.name ?? key,
          color: byKey[key]?.look.color ?? "#64748b",
        };

  const leadAsks = lead?.state.status === "waiting_owner" && lead.state.question && lead.state.question !== "approve";
  const banner = leadAsks ? (
    <div className="flex max-w-[min(720px,90vw)] items-center gap-2.5 rounded-full border border-amber-200 bg-surface py-1 pl-3 pr-1 shadow-[0_12px_28px_-18px_rgba(14,27,44,0.45)]">
      <span className="size-2 shrink-0 animate-pulse rounded-full bg-amber-500" aria-hidden />
      <p className="min-w-0 truncate text-[13px]">
        <span className="font-semibold">The lead needs you</span>
        <span className="text-muted">
          {lead.state.bot && byKey[lead.state.bot] ? ` for ${byKey[lead.state.bot].look.name}` : ""}:{" "}
          {lead.state.question === "more" ? "a bot keeps asking for more." : lead.state.question}
        </span>
      </p>
      <button
        type="button"
        onClick={openLead}
        className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full bg-ink px-3 text-xs font-medium text-white hover:bg-ink/85"
      >
        <ChatCircleDots size={13} /> Reply
      </button>
    </div>
  ) : needsYou ? (
    <div className="flex items-center gap-2.5 whitespace-nowrap rounded-full border border-amber-200 bg-surface py-1 pl-1 pr-1 shadow-[0_12px_28px_-18px_rgba(14,27,44,0.45)]">
      <OrbFace
        color={needsYou.look.color}
        icon={needsYou.look.icon}
        state="your_turn"
        size={28}
      />
      <p className="text-[13px]">
        <span className="font-semibold">{needsYou.look.name}</span>{" "}
        <span className="text-muted">
          {ready[needsYou.stage.key] ? "finished" : "needs you"}
          <span className="hidden sm:inline">
            {ready[needsYou.stage.key]
              ? ". The lead is waiting for your approval."
              : ": it's waiting for your reply."}
          </span>
        </span>
      </p>
      <button
        type="button"
        onClick={openLead}
        className="inline-flex h-7 items-center gap-1.5 rounded-full bg-ink px-3 text-xs font-medium text-white hover:bg-ink/85"
      >
        {ready[needsYou.stage.key] ? (
          <SealCheck size={13} weight="bold" />
        ) : (
          <ChatCircleDots size={13} />
        )}
        {ready[needsYou.stage.key] ? "Review" : "Reply"}
      </button>
    </div>
  ) : working.length ? (
    <div className="flex items-center gap-2 rounded-full border border-line bg-surface py-1 pl-1 pr-3 text-[13px] shadow-sm">
      <OrbFace
        color={working[0].look.color}
        icon={working[0].look.icon}
        state="working"
        size={28}
      />
      <span className="font-semibold">
        {joinNames(working.map((w) => w.look.name))}
      </span>
      <span className="text-muted">
        {working.length > 1 ? "are" : "is"} working
      </span>
    </div>
  ) : null;

  if (chatOnly) {
    return (
      <div className="flex h-[calc(100dvh-3rem)] min-h-0 flex-col bg-canvas lg:h-[100dvh]">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface px-4">
          <ChatAvatar busy={status.tone === "blue" && status.label === "Working"} needsYou={status.label === "Needs you"} />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-sm font-semibold">{detail.project.name}</h1>
            <p className="truncate text-xs text-muted">
              Gagesite lead and {connected.filter((a) => !a.custom).length} bot
              {connected.filter((a) => !a.custom).length === 1 ? "" : "s"}
              {working.length ? ` · ${joinNames(working.map((w) => w.look.name))} ${working.length > 1 ? "are" : "is"} working` : ""}
            </p>
          </div>
          <span className="hidden sm:block">
            <Badge tone={status.tone} pulse={status.tone === "blue"}>
              {status.label}
            </Badge>
          </span>
          <Link href={`/projects/${projectId}`} className={btn.secondary}>
            Open project
          </Link>
        </header>
        <div className="min-h-0 flex-1">
          <LeadChat
            bare
            projectId={projectId}
            detail={detail}
            agents={bots.filter((b) => onTeam.has(b.stage.key) || hasChat(b) || b.state === "working")}
            onTeam={onTeam}
            messages={messages}
            notes={notes}
            lead={lead}
            mode={leadMode}
            onMode={(mode) => update((p) => ({ ...p, leadMode: mode }))}
            ready={ready}
            approval={prefs.approval}
            onSend={send}
            onApprove={(key) => approve(key)}
            onOpenChat={() => router.push(`/projects/${projectId}`)}
            onAddToTeam={() => router.push(`/projects/${projectId}`)}
            inputRef={composer}
            onClose={() => undefined}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-canvas">
      <header className="shrink-0 border-b border-line bg-surface">
        {/* Left: where you are. Centre: the project's sections. Right: its status and actions. */}
        <div className="flex h-14 items-center gap-3 px-4 md:grid md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <span className="hidden shrink-0 sm:block">
              <BrandMark />
            </span>
            <span className="hidden h-5 w-px shrink-0 bg-line sm:block" aria-hidden />
            <nav
              aria-label="Breadcrumb"
              className="flex min-w-0 items-center gap-0.5 rounded-full border border-line bg-surface-2/70 p-0.5 text-[13px]"
            >
              <Link
                href="/projects"
                className="flex h-7 shrink-0 items-center rounded-full px-2.5 text-muted transition hover:bg-surface hover:text-ink"
              >
                Projects
              </Link>
              <span className="shrink-0 text-line-strong" aria-hidden>
                /
              </span>
              <ProjectTitle
                name={detail.project.name}
                onRename={async (name) => {
                  const saved = await api.renameProject(projectId, name);
                  setDetail((d) => (d ? { ...d, project: { ...d.project, name: saved.name } } : d));
                }}
              />
            </nav>
          </div>
          <div className="hidden md:block">
            <SlidingTabs
              group="project-view"
              label="Project sections"
              value={view}
              onChange={setView}
              tabs={[
                ["team", "Team"],
                ["agents", `Bots · ${agents.length}`],
                ["tasks", `Tasks · ${(lead?.tasks ?? []).filter((t) => t.status !== "done").length}`],
              ]}
            />
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1.5 md:justify-self-end">
            <span className="mr-1.5 hidden sm:block">
              <Badge tone={status.tone} pulse={status.tone === "blue"}>
                {status.label}
              </Badge>
            </span>
            <button
              type="button"
              onClick={() => {
                setLeadOpen(false);
                setView("team");
                setPicking((v) => !v);
              }}
              aria-pressed={picking}
              className={
                picking
                  ? `${btn.secondary} border-accent/40 bg-accent-soft text-accent-ink hover:bg-accent-soft`
                  : btn.secondary
              }
            >
              <Plus size={14} weight="bold" />{" "}
              <span className="hidden sm:inline">Add bot</span>
            </button>
            <button type="button" onClick={openLead} className={btn.primary}>
              <ChatCircleDots size={14} weight="fill" /> Lead
              {needsYou && (
                <span
                  className="size-1.5 rounded-full bg-amber-300"
                  aria-label="needs you"
                />
              )}
            </button>
            <RowMenu
              label="Project actions"
              items={[
                {
                  label: "Open stage view",
                  icon: Rows,
                  onClick: () =>
                    router.push(`/projects/${projectId}/${classic.key}`),
                },
                ...(detail.project.folder
                  ? [
                      {
                        label: "Open folder on this PC",
                        icon: FolderOpen,
                        onClick: () =>
                          api.openFolder(projectId).catch((e: Error) => window.alert(e.message)),
                      },
                    ]
                  : []),
                {
                  label: copied ? "Copied" : "Copy project ID",
                  icon: Copy,
                  onClick: copyId,
                },
                {
                  label: "Clear the team",
                  icon: ArrowCounterClockwise,
                  danger: true,
                  onClick: () =>
                    update((p) => ({ ...p, canvas: emptyCanvas() })),
                },
              ]}
            />
          </div>
        </div>
      </header>

      <main className="relative min-h-0 flex-1">
        {view === "team" ? (
          <TeamCanvas
            agents={agents}
            canvas={canvas}
            ready={ready}
            lead={{
              watching: agents.length,
              needsYou: needsYou && onTeam.has(needsYou.stage.key) ? 1 : 0,
              working: working.length,
            }}
            banner={banner}
            onMove={(positions) =>
              setCanvas((c) => ({ ...c, nodes: { ...c.nodes, ...positions } }))
            }
            onConnect={connect}
            onDisconnect={disconnect}
            onRemove={removeFromTeam}
            onOpen={(key, tab) => setOpen({ key, tab })}
            onLead={openLead}
            onDropItem={addItem}
            onAdd={() => setPicking(true)}
            onUsualTeam={() => update((p) => ({ ...p, canvas: usualTeam() }))}
            mcp={prefs.mcp}
            skills={prefs.skills ?? {}}
            setKeys={setKeys}
          />
        ) : view === "tasks" ? (
          <div className="h-full overflow-y-auto px-4 py-5 md:px-6">
            <TaskBoard
              tasks={lead?.tasks ?? []}
              upNext={agents
                .filter(
                  (a) =>
                    a.connected &&
                    !a.custom &&
                    a.stage.status !== "approved" &&
                    a.state !== "skipped" &&
                    !(lead?.tasks ?? []).some((t) => t.bot === a.stage.key && ["todo", "doing", "waiting", "done"].includes(t.status)),
                )
                .map((a) => ({ key: a.stage.key, after: a.needs.map((k) => byKey[k]?.look.name ?? k) }))}
              who={who}
              onOpenBot={(key) => setOpen({ key, tab: "chat" })}
              onLead={openLead}
              onCancel={async (id) => {
                try {
                  const next = await api.cancelLeadTask(projectId, id);
                  setLead((l) => (l ? { ...l, ...next, messages: l.messages } : l));
                } catch (e) {
                  window.alert(e instanceof Error ? e.message : "Couldn't remove the task");
                }
              }}
            />
          </div>
        ) : (
          <div className="h-full overflow-y-auto px-4 py-5 md:px-6">
            <AgentsTable
              agents={agents}
              offTeam={bots.filter((b) => !onTeam.has(b.stage.key))}
              prefs={prefs}
              messages={messages}
              onOpen={(key) =>
                setOpen({ key, tab: byKey[key]?.custom ? "settings" : "chat" })
              }
              onChat={(key) => setOpen({ key, tab: "chat" })}
              onSettings={(key) => setOpen({ key, tab: "settings" })}
              onSave={(a) => saveToLibrary(a, prefs, detail.project.name)}
              onDetach={removeFromTeam}
              onAttach={(key) => place(key)}
              onDelete={deleteBot}
              onAdd={() => {
                setView("team");
                setPicking(true);
              }}
            />
            <p className="mt-3 text-xs text-faint">
              The team layout and bot settings are a preview kept in this
              browser. Gagesite&apos;s five built-in bots still run one after
              another on the server for now.
            </p>
          </div>
        )}
        {picking && view === "team" && (
          <BotPicker
            bots={bots}
            onTeam={onTeam}
            saved={library}
            onAdd={(item) => addItem(item)}
            onCreate={() => setCreating(true)}
            onDelete={deleteBot}
            onClose={() => setPicking(false)}
          />
        )}
      </main>

      {leadOpen && (
        <LeadConsole
          projectId={projectId}
          detail={detail}
          agents={bots.filter(
            (b) =>
              onTeam.has(b.stage.key) || hasChat(b) || b.state === "working",
          )}
          onTeam={onTeam}
          messages={messages}
          notes={notes}
          lead={lead}
          mode={leadMode}
          onMode={(mode) => update((p) => ({ ...p, leadMode: mode }))}
          ready={ready}
          approval={prefs.approval}
          onSend={send}
          onApprove={(key) => approve(key)}
          onOpenChat={(key) => {
            setLeadOpen(false);
            setOpen({ key, tab: "chat" });
          }}
          onAddToTeam={(key) => {
            place(key);
            setLeadOpen(false);
          }}
          inputRef={composer}
          onClose={() => setLeadOpen(false)}
        />
      )}

      {drawer && (
        <StageDrawer
          projectId={projectId}
          agent={drawer}
          tab={open!.tab}
          onTab={(tab) => setOpen((o) => (o ? { ...o, tab } : o))}
          onClose={() => setOpen(null)}
          actions={
            <BotActions
              agent={drawer}
              onTeam={onTeam.has(drawer.stage.key)}
              update={update}
              onSave={() => saveToLibrary(drawer, prefs, detail.project.name)}
              onRemove={() => {
                removeFromTeam(drawer.stage.key);
                setOpen(null);
              }}
            />
          }
          settings={
            <BotSettings
              projectId={projectId}
              agent={drawer}
              prefs={prefs}
              isApi={setup?.setup === "api_service"}
              update={update}
              attach={(h) => attach(drawer.stage.key, h)}
              detach={(h) => detach(drawer.stage.key, h)}
              who={who}
              onDisconnect={disconnect}
              setKeys={setKeys}
              projectName={detail?.project.name ?? ""}
              onEdit={
                drawer.custom
                  ? (change) => editBot(drawer.stage.key, change)
                  : undefined
              }
            />
          }
        />
      )}
      {creating && (
        <NewAgentDialog
          mode="project"
          agents={agents}
          onClose={() => setCreating(false)}
          onCreate={(a) => {
            createBot(a);
            setCreating(false);
          }}
        />
      )}
    </div>
  );
}

/** The project's name in the header. Click it (or press Enter on it) to rename the project. */
function ProjectTitle({ name, onRename }: { name: string; onRename: (name: string) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const save = async () => {
    const next = draft.replace(/\s+/g, " ").trim();
    if (!next || next === name) {
      setEditing(false);
      setError("");
      return;
    }
    setSaving(true);
    try {
      await onRename(next);
      setEditing(false);
      setError("");
    } catch (e) {
      setError((e as Error).message || "Couldn't rename the project");
    } finally {
      setSaving(false);
    }
  };

  if (!editing)
    return (
      <button
        type="button"
        onClick={() => {
          setDraft(name);
          setEditing(true);
        }}
        title="Rename project"
        className="group flex h-7 min-w-0 items-center gap-1.5 rounded-full px-2.5 font-semibold text-ink transition hover:bg-surface hover:shadow-[0_1px_3px_rgba(14,27,44,0.12)]"
      >
        <span className="truncate">{name}</span>
        <PencilSimple
          size={12}
          className="shrink-0 -translate-x-1 text-faint opacity-0 transition duration-200 group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100"
        />
      </button>
    );

  return (
    <span className="relative flex min-w-0 items-center">
      <span className="pointer-events-none absolute right-2 z-10 hidden items-center gap-1 text-[10px] text-faint sm:flex" aria-hidden>
        <kbd className="rounded border border-line bg-surface-2 px-1 font-sans">Enter</kbd> to save
      </span>
      <input
        autoFocus
        value={draft}
        maxLength={120}
        disabled={saving}
        aria-label="Project name"
        aria-invalid={!!error}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setDraft(name);
            setError("");
            setEditing(false);
          }
        }}
        style={{ width: `calc(${Math.min(Math.max(draft.length, 24), 52)}ch + 92px)`, maxWidth: "min(30vw, 400px)" }}
        className={`h-7 min-w-0 rounded-full border bg-surface pl-3 pr-[92px] text-[13px] font-semibold text-ink shadow-[0_1px_3px_rgba(14,27,44,0.1)] outline-none transition-[width,box-shadow] duration-300 ease-out focus:ring-4 ${
          error ? "border-danger focus:ring-danger/15" : "border-accent/60 focus:ring-accent/15"
        }`}
      />
      {error && (
        <span role="alert" className="anim-in absolute top-full left-0 z-20 mt-1 whitespace-nowrap rounded-md bg-danger-soft px-2 py-1 text-xs text-danger">
          {error}
        </span>
      )}
    </span>
  );
}
