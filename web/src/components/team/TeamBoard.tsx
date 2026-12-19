"use client";

import {
  ArrowCounterClockwise,
  CaretLeft,
  ChatCircleDots,
  Copy,
  FolderOpen,
  PencilSimple,
  Plus,
  Rows,
  SealCheck,
  SquaresFour,
  Stack,
} from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import ModelPicker from "@/components/v2/ModelPill";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import BrandMark from "@/components/BrandMark";
import { Badge, btn, RowMenu } from "@/components/ui/kit";
import {
  api,
  type BuildArtifact,
  type BuildSetup,
  type ChatFile,
  type DeployQuick,
  type HandoverBot,
  type LeadInfo,
  type LeadMode,
  type Message,
  type ProjectDetail,
  runsOn,
  type TeamInfo,
} from "@/lib/api";
import { useT, useTText } from "@/lib/i18n";
import AgentsTable from "./AgentsTable";
import { SlidingTabs } from "@/components/ui/motion";
import TaskBoard from "./TaskBoard";
import {
  AGENT_COLORS,
  type AgentState,
  type AgentView,
  type Canvas,
  builtInSkillsFor,
  type CustomAgent,
  customLook,
  emptyCanvas,
  emptyPrefs,
  firstLine,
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
import { attachedServers, useConnectors } from "@/components/connectors/AttachConnectors";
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
  syncLibrary,
  type SavedAgent,
  saveToLibrary,
} from "./library";
import NewAgentDialog from "./NewAgentDialog";
import { mergeTeam, oneBot } from "./harness";
import { leadColor, OrbFace } from "./Orb";
import StageDrawer, { type DrawerTab } from "./StageDrawer";
import SaveTemplateDialog from "@/components/templates/SaveTemplateDialog";
import TeamCanvas, { type DropItem, type Engine } from "./TeamCanvas";
import ProjectV2 from "@/components/v2/ProjectV2";
import { keep } from "@/lib/keep";
import { keepTeam, teamLoading, teamSnap } from "@/lib/teamCache";
import LogoLoader from "@/components/LogoLoader";
import ProjectV3 from "@/components/v3/ProjectV3";

/** "A", "A and B", "A, B and C", in the owner's language. */
function joinNames(names: string[], t: ReturnType<typeof useT>): string {
  if (names.length < 2) return names[0] ?? "";
  return t("{list} and {last}", { list: names.slice(0, -1).join(", "), last: names[names.length - 1] });
}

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
    default: // a bot the owner made: its output says
      return Boolean((a => a?.approvable ?? a?.ready)(await api.getBotArtifact(projectId, key)));
  }
}

/**
 * A project's home: the team on a canvas the owner lays out. Bots come in from the Add bot
 * panel, lines hand work from the lead (or one bot) to the next, every bot reports to the lead,
 * and the lead asks for approval (or approves, for bots set to). The layout and settings are a
 * preview kept in this browser; Stackee's five steps still run one after another on the server.
 */
export default function TeamBoard({ projectId, chatOnly = false, v2 = false, v3 = false, solo }: {
  projectId: string;
  /** The Chats page: only the lead's chat, like a messenger, with the project one click away. */
  chatOnly?: boolean;
  /** The chat-first preview at /v2: the same project and team, laid out as team chat, bots and details. */
  v2?: boolean;
  /** The Studio preview at /v3: the same data as /v2, with projects as folders and every bot a chat. */
  v3?: boolean;
  /** In /v2: this project only runs one saved bot on its own (the saved bot's id). */
  solo?: string;
}) {
  const t = useT();
  const tText = useTText();
  // A team opened before in this tab (or loaded as the owner pointed at it) shows at once from what it
  // showed then, and refreshes in the background: no loader over the whole page, no chat filling in late.
  const [detail, setDetail] = useState<ProjectDetail | null>(() => teamSnap(projectId)?.detail ?? null);
  const [messages, setMessages] = useState<Record<string, Message[]>>(() => teamSnap(projectId)?.messages ?? {});
  /** The bot has a conversation already (so its work matters even when it's off the team). */
  const hasChat = (a: AgentView) => (messages[a.stage.key]?.length ?? 0) > 0;
  /** The project's keys that have a value (names only), to tell whether each MCP server is ready. */
  const [setKeys, setSetKeys] = useState<Set<string> | null>(null);
  const connectorList = useConnectors();
  // Which bots run on an OpenAI account (Codex): their cards say so. The rest run on Claude.
  const [engines, setEngines] = useState<Record<string, Engine>>({});
  const loadKeys = useCallback(() => {
    api
      .getKeys(projectId)
      .then((k) => setSetKeys(new Set(k.keys.filter((x) => x.set).map((x) => x.name))))
      .catch(() => setSetKeys(null));
  }, [projectId]);
  useEffect(loadKeys, [loadKeys]);
  const [team, setTeam] = useState<TeamInfo | null>(null);
  const [build, setBuild] = useState<BuildArtifact | null>(null);
  const [setup, setSetup] = useState<BuildSetup | null>(null);
  const [ready, setReady] = useState<Record<string, boolean>>({});
  // Ship Bot has the website ready to go online, and it isn't online yet: the owner's button to press.
  const [shipping, setShipping] = useState<DeployQuick | null>(null);
  const [lead, setLead] = useState<LeadInfo | null>(() => teamSnap(projectId)?.lead ?? null);
  useEffect(() => {
    if (detail) keepTeam(projectId, { detail, lead, messages });
  }, [projectId, detail, lead, messages]);
  const [error, setError] = useState<string | null>(null);
  // This browser's copy of the team's layout from the first frame (the server's replaces it): a team
  // opened from the list draws its bots right away, not empty first.
  const [prefs, setPrefs] = useState<Prefs>(() => (typeof window === "undefined" ? emptyPrefs() : loadPrefs(projectId)));
  // The latest layout for the team's refresh (a stable callback), and the bots it already read the team again for.
  const prefsRef = useRef(prefs);
  useEffect(() => {
    prefsRef.current = prefs;
  }, [prefs]);
  const reread = useRef(new Set<string>());
  const [open, setOpen] = useState<{ key: string; tab: DrawerTab } | null>(
    null,
  );
  const [picking, setPicking] = useState(false);
  const [creating, setCreating] = useState(false);
  const [leadOpen, setLeadOpen] = useState(false);
  const [notes, setNotes] = useState<LeadNote[]>([]);
  const [view, setView] = useState<"team" | "agents" | "tasks">("team");
  const [copied, setCopied] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [library, setLibrary] = useState<SavedAgent[]>([]);
  const composer = useRef<HTMLTextAreaElement>(null);
  const autoTried = useRef(new Set<string>());
  const router = useRouter();

  useEffect(() => {
    const load = () => setLibrary(loadLibrary());
    load();
    syncLibrary(); // the lead can suggest the owner's saved bots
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
      // The team and its lead's chat together: the chat shows whole, not its first lines and then the rest.
      await teamLoading(projectId);
      const early = teamSnap(projectId);
      if (early) {
        // Loaded while the owner was on its way here: shown now, fetched fresh just below.
        setDetail((was) => was ?? early.detail);
        setLead((was) => was ?? early.lead);
      }
      const [d, l] = await Promise.all([api.getProject(projectId), api.getLead(projectId).catch(() => undefined)]);
      if (l) setLead(keep(l));
      setDetail(keep(d));
      setError(null); // back after a failed try: the team shows again
      // A bot the lead put on the team itself (the bug bots, when the owner reports a bug): the saved team is
      // read again, so this page never saves its older copy over it. Once per bot, so it can't loop.
      const fresh = (d.bots ?? []).map((b) => b.key).filter((k) => !prefsRef.current.custom.some((c) => c.id === k) && !reread.current.has(k));
      if (fresh.length) {
        fresh.forEach((k) => reread.current.add(k));
        api
          .getTeamLayout(projectId)
          .then((saved) => {
            if (!saved.view) return;
            const next = { ...emptyPrefs(), ...(saved.view as Partial<Prefs>) };
            savePrefs(projectId, next);
            setPrefs(next);
          })
          .catch(() => undefined);
      }
      api
        .getBotAccounts(projectId)
        .then((b) => {
          // Each bot's account, its own or the lead's (a bot with none follows the lead).
          const keys = ["lead", ...d.stages.map((s) => s.key), ...(d.bots ?? []).map((x) => x.key)];
          setEngines(keep(Object.fromEntries(keys.map((k) => [k, runsOn(b, k).startsWith("openai:") ? "openai" : "claude"])) as Record<string, Engine>));
        })
        .catch(() => undefined);
      const open = [
        ...d.stages.filter((s) => s.status !== "locked").map((s) => s.key),
        ...(d.bots ?? []).map((b) => b.key),
      ];
      const lists = await Promise.all(
        open.map((key) =>
          api
            .getMessages(projectId, key)
            .then((list) => list.filter((m) => m.role !== "queued"))
            .catch(() => [] as Message[]),
        ),
      );
      // Each bot's list kept as it was when nothing in it changed: the chats it feeds don't redraw.
      setMessages((was) => {
        const next = Object.fromEntries(open.map((key, i) => [key, keep(lists[i])(was[key])]));
        const same = Object.keys(was).length === open.length && open.every((key) => next[key] === was[key]);
        return same ? was : next;
      });
      // Ship Bot open, or done with the website online: then only changes made since bring the card back.
      const deployOpen = d.stages.some((s) => s.key === "05-deploy" && (s.status === "active" || s.status === "approved"));
      if (deployOpen && !(d.active_runs ?? []).some((r) => r.stage_key === "05-deploy"))
        api
          .getDeployQuick(projectId)
          .then((q) => setShipping(keep(q.ready && (q.status !== "live" || q.changes) ? q : null)))
          .catch(() => undefined);
      else setShipping(null);
      if (open.includes("04-build")) {
        api
          .getTeam(projectId)
          .then((x) => setTeam(keep(x)))
          .catch(() => undefined);
        api
          .getBuild(projectId)
          .then((x) => setBuild(keep(x)))
          .catch(() => undefined);
        api
          .getBuildSetup(projectId)
          .then((x) => setSetup(keep(x)))
          .catch(() => undefined);
      }
      // Whether the step waiting for the owner has finished its work (then the lead asks to approve).
      // Every step whose work is waiting for the owner: with the lead running the team, a later step
      // (the database) can finish while an earlier one (the plan) still waits for its OK.
      const running = new Set((d.active_runs ?? []).map((r) => r.stage_key));
      const waiting = d.stages.filter(
        (s) => s.status === "active" && !running.has(s.key) && d.active_run?.stage_key !== s.key && !(d.handled_by_brief ?? []).includes(s.key),
      );
      // The owner's own bots don't wait in line: each one that has finished can be approved.
      const candidates = [
        ...waiting.map((s) => s.key),
        ...(d.bots ?? []).filter((b) => b.status === "active" && !running.has(b.key)).map((b) => b.key),
      ];
      const checked = await Promise.all(
        candidates.map((key) => stageReady(projectId, key).catch(() => false)),
      );
      setReady(keep(Object.fromEntries(candidates.filter((_, i) => checked[i]).map((key) => [key, true]))));
    } catch (e) {
      // A team already on screen stays (the reconnecting notice says what's going on); the polling
      // below tries again, and the first answer brings it back.
      setError(e instanceof Error ? e.message : t("Couldn't load the team"));
    }
  }, [projectId, t]);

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
      // A bot's chat changed its model from its message box: the same setting the panel shows.
      if (e.origin === window.location.origin && e.data?.type === "gagesite:prefs-changed" && e.data.projectId === projectId)
        setPrefs(loadPrefs(projectId));
    };
    window.addEventListener("message", heard);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("message", heard);
    };
  }, [refresh, projectId]);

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
  // Services on the team map: drag one onto a bot or the lead to attach it (the same list as its Connectors switches).
  const serviceMap = {
    services: connectorList,
    attached: prefs.connectors ?? {},
    servicePos: prefs.servicePos ?? {},
    projectName: detail?.project.name ?? "",
    onAttach: (holder: string, id: string, on: boolean) =>
      update((p) => {
        const now = p.connectors?.[holder] ?? [];
        const next = on ? (now.includes(id) ? now : [...now, id]) : now.filter((x) => x !== id);
        return { ...p, connectors: { ...(p.connectors ?? {}), [holder]: next } };
      }),
    onMoveService: (positions: Record<string, { x: number; y: number }>) =>
      update((p) => ({ ...p, servicePos: { ...(p.servicePos ?? {}), ...positions } })),
  };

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

  // "?addTeam=<template>" in the address (the Chief's "Add a team" card): add that team once the saved
  // layout is in, the way "Add a team" does, and take it out of the address so a reload doesn't add it twice.
  useEffect(() => {
    if (!layoutLoaded) return;
    const url = new URL(window.location.href);
    const templateId = url.searchParams.get("addTeam");
    if (!templateId) return;
    url.searchParams.delete("addTeam");
    window.history.replaceState(null, "", url.pathname + url.search);
    api
      .getTemplateView(templateId)
      .then(({ name, view }) => {
        const { added } = mergeTeam(prefs, view as Partial<Prefs>);
        update((p) => mergeTeam(p, view as Partial<Prefs>).next);
        note(
          added.length
            ? t("Added {team}: {bots}.", { team: name, bots: added.map((b) => t(b)).join(", ") })
            : t("{team}: its bots are already on this team.", { team: name }),
        );
      })
      .catch((e) => note(e instanceof Error ? e.message : t("Couldn't add that team"), "error"));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the layout has loaded
  }, [layoutLoaded]);

  /* ---------- every bot of this project, and the ones on the team ---------- */

  const { bots, agents } = useMemo(() => {
    if (!detail) return { bots: [] as AgentView[], agents: [] as AgentView[] };
    const skipped = new Set(detail.handled_by_brief ?? []);
    // Whose move it is once a bot has spoken: the owner's only when the bot waits on them (its finished
    // work needs their OK, the lead passed its questions on, or it answered the owner's own message in
    // its chat). A bot that reported back to the lead is the lead's to handle, so the owner isn't told
    // "Your turn" (or counted as waited on) for it.
    const ownersTurn = (key: string) => {
      if (ready[key] && (prefs.approval[key] ?? "ask") !== "auto") return true;
      if (lead?.asks?.some((a) => a.bot === key)) return true;
      if (lead?.state.status === "waiting_owner" && lead.state.bot === key) return true;
      const list = messages[key] ?? [];
      if (list[list.length - 1]?.role !== "assistant") return false;
      const asked = [...list].reverse().find((m) => m.role === "user");
      return !asked || asked.author !== "lead";
    };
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
        state = ownersTurn(stage.key) ? "your_turn" : "idle";

      const log: string[] = [];
      let badge: string | null = null;
      if (stage.key === "04-build") {
        const pages = build?.pages ?? [];
        const built = pages.filter((p) => p.status === "done").length;
        if (pages.length) log.push(t("{done}/{total} pages built", { done: built, total: pages.length }));
        if (team?.tasks.length) {
          const passed = team.tasks.filter((t) => t.status === "passed").length;
          badge = `+${passed} tasks`;
          log.push(t("{done}/{total} tasks passed", { done: passed, total: team.tasks.length }));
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
        log.push(t("approved {date}", { date: shortDate(stage.approved_at) }));
      else if (state === "working") log.push(t("working"));
      else if (state === "skipped") log.push(t("covered by the landing brief"));
      return {
        stage,
        look,
        state,
        log: log.slice(-3),
        badge,
        // The start of its latest reply: what it waits on, when it waits on the owner.
        said: replies.length ? firstLine(replies[replies.length - 1].content, 240) : undefined,
        needs: [],
        wave: 0,
      };
    });
    const made = Object.fromEntries((detail.bots ?? []).map((b) => [b.key, b]));
    const added: AgentView[] = prefs.custom.map((custom) => {
      const saved = made[custom.id];
      const replies = (messages[custom.id] ?? []).filter((m) => m.role === "assistant");
      let state: AgentState = "new";
      if (saved) {
        if (detail.active_runs?.some((r) => r.stage_key === custom.id)) state = "working";
        else if (saved.status === "approved") state = "done";
        else state = ownersTurn(custom.id) ? "your_turn" : "idle";
      }
      const log = replies.slice(-2).map((m) => firstLine(m.content)).filter(Boolean);
      if (state === "done") log.push(t("approved {date}", { date: shortDate(saved?.approved_at ?? null) }));
      else if (state === "working") log.push(t("working"));
      return {
        stage: {
          key: custom.id,
          order: 0,
          title: custom.name,
          description: custom.does,
          implemented: Boolean(saved),
          status: saved?.status ?? "locked",
          approved_at: saved?.approved_at ?? null,
        },
        custom,
        look: customLook(custom),
        state,
        log: log.slice(-3),
        badge: replies.length ? `${replies.length} report${replies.length === 1 ? "" : "s"}` : null,
        said: replies.length ? firstLine(replies[replies.length - 1].content, 240) : undefined,
        needs: [],
        wave: 0,
      };
    });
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
  }, [detail, messages, ready, team, build, prefs.custom, prefs.canvas, prefs.approval, lead?.asks, lead?.state, t]);

  const onTeam = useMemo(
    () => new Set(agents.map((a) => a.stage.key)),
    [agents],
  );
  const byKey = useMemo(
    () => Object.fromEntries(bots.map((b) => [b.stage.key, b])),
    [bots],
  );
  // Finished work waits for approval only while it's the latest word: once the owner writes again,
  // or the lead still has open work for that bot (a question, a newer task), the approval steps aside.
  const approvable = useMemo(() => {
    const at = (m: { created_at: string }) => new Date(m.created_at).getTime();
    const said = lead?.messages ?? [];
    const lastOwner = Math.max(-Infinity, ...said.filter((m) => m.role === "user").map(at));
    const out: Record<string, boolean> = {};
    for (const key of Object.keys(ready)) {
      if (!ready[key]) continue;
      // The lead asking the owner to approve this bot's work: its task waits for exactly that.
      const askedToApprove =
        lead?.state.status === "waiting_owner" && lead.state.bot === key && lead.state.question === "approve";
      if (
        !askedToApprove &&
        (lead?.tasks ?? []).some((t) => t.bot === key && ["todo", "doing", "waiting"].includes(t.status))
      )
        continue;
      const fromBot = said.filter((m) => {
        try {
          const step = JSON.parse(m.steps ?? "[]")[0] ?? {};
          return step.bot === key && (step.kind === "from_bot" || step.kind === "approve");
        } catch {
          return false;
        }
      });
      if (fromBot.length && lastOwner > Math.max(...fromBot.map(at))) continue;
      out[key] = true;
    }
    return out;
  }, [ready, lead]);

  // The team as wired goes to the server, so the lead can run it (and its mode with it).
  // The lead always plans the work itself and follows the wiring ("both"): there's no other mode to pick.
  const leadMode: LeadMode = "both";
  const teamConfig = useMemo(() => {
    // Every bot on the team, Stackee's and the owner's own, with the bots wired straight into it:
    // the server runs them all, each starting once the bots before it are approved.
    return JSON.stringify({
        mode: leadMode,
        bots: agents
          .map((a) => ({
            key: a.stage.key,
            name: a.look.name,
            does: a.look.does,
            wave: a.connected ? a.wave : 0,
            connected: Boolean(a.connected),
            needs: a.needs,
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
  // A bot added from the chat joins it: a line from the lead, unless something already hands it work.
  /** Wires a bot that nothing feeds yet: from the lead, or after the bot it waits for. */
  const wireTo = (key: string, from: string = LEAD) =>
    setCanvas((c) => (c.edges.some((e) => e.to === key) ? c : { ...c, edges: [...c.edges, { from, to: key }] }));
  const wireFromLead = (key: string) => wireTo(key);
  // "Create a new bot" from the chat's picker: the new bot joins the chat too.
  const wireNew = useRef(false);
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
        skills: settings.skills?.length ? { ...p.skills, [id]: settings.skills } : p.skills,
        canvas: { ...c, nodes: { ...c.nodes, [id]: at ?? freeSpot(c) } },
      };
    });
    return id;
  };
  /** Puts a bot on the team. wire: from the lead (true), or after that bot (its key). Returns its key. */
  const addItem = (item: DropItem, at?: { x: number; y: number }, wire: boolean | string = false): string | undefined => {
    const from = typeof wire === "string" ? wire : LEAD;
    if (item.kind === "saved") {
      const saved = library.find((s) => s.id === item.id);
      if (!saved) return undefined;
      const id = addFromLibrary(saved, at);
      if (wire) wireTo(id, from);
      return id;
    } else if (item.kind === "template") {
      // A ready-made bot: its settings and skills as in its team, wired to the bots here that feed it there
      // (or, when it's added after a given bot, only after that one: its own team's order doesn't apply here).
      api
        .getTemplateView(item.template)
        .then(({ view }) =>
          update((p) => {
            const one = oneBot(view as Partial<Prefs>, item.id);
            if (wire && one.canvas) one.canvas = { ...one.canvas, edges: [] };
            const { next } = mergeTeam(p, one);
            if (at && next.canvas?.nodes[item.id]) next.canvas = { ...next.canvas, nodes: { ...next.canvas.nodes, [item.id]: at } };
            return next;
          }),
        )
        .then(() => wire && wireTo(item.id, from))
        .catch(() => undefined);
      return item.id;
    } else {
      if (!canvas.nodes[item.key] || at) place(item.key, at);
      if (wire) wireTo(item.key, from);
      return item.key;
    }
  };
  // A bot the lead suggested (its "add_bot" card): "bot:<key>", "ready:<template>:<id>" or "saved:<id>"
  // (backend bot_catalog). It joins wired from the lead, ready for work. False: it can't be found here.
  const addSuggested = (id: string) => !!addCatalogued(id);
  /** The same, wired after `from` (a bot's key, or the lead); returns its key, or undefined. */
  const addCatalogued = (id: string, from: string = LEAD) => {
    const [kind, ...rest] = id.split(":");
    const tail = rest.join(":");
    if (kind === "bot" && tail) return addItem({ kind: "bot", key: tail }, undefined, from);
    if (kind === "ready" && rest.length >= 2) return addItem({ kind: "template", template: rest[0], id: rest.slice(1).join(":") }, undefined, from);
    if (kind === "saved" && library.some((s) => s.id === tail)) return addItem({ kind: "saved", id: tail }, undefined, from);
    return undefined;
  };
  // A bot the Chief designed for a handover that no bot in the catalogue covers: made here, with the
  // instructions it wrote and the skills the owner saw on its card, wired after `from`.
  const addDesigned = (bot: HandoverBot, n: number, from: string = LEAD) => {
    const id = `${newId()}${n}`;
    const notes = [`Your job on this team: ${bot.job}`, bot.instructions?.trim()].filter(Boolean).join("\n\n");
    const skills = (bot.skills ?? []).map((s, i) => ({ id: `${id}-skill-${i}`, name: s.name, description: s.description, body: s.body, enabled: true }));
    update((p) => {
      const c = p.canvas ?? emptyCanvas();
      return {
        ...p,
        custom: [...p.custom, { id, name: bot.name, does: bot.job, color: AGENT_COLORS[n % AGENT_COLORS.length], icon: "sparkle", after: "" }],
        notes: { ...p.notes, [id]: notes },
        skills: skills.length ? { ...p.skills, [id]: skills } : p.skills,
        canvas: { ...c, nodes: { ...c.nodes, [id]: freeSpot(c) } },
      };
    });
    wireTo(id, from);
    return id;
  };
  /** One more line into `to` (a bot that waits for several others). */
  const addEdge = (from: string, to: string) =>
    setCanvas((c) => (c.edges.some((e) => e.from === from && e.to === to) ? c : { ...c, edges: [...c.edges, { from, to }] }));
  const createBot = (agent: Omit<CustomAgent, "id">, notes = "") => {
    const id = newId();
    update((p) => {
      const c = p.canvas ?? emptyCanvas();
      return {
        ...p,
        custom: [...p.custom, { ...agent, after: "", id }],
        notes: notes ? { ...p.notes, [id]: notes } : p.notes,
        canvas: { ...c, nodes: { ...c.nodes, [id]: freeSpot(c) } },
      };
    });
    if (wireNew.current) wireFromLead(id);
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
    setOpen(null);
    setLeadOpen(true);
    window.setTimeout(() => composer.current?.focus(), 80);
  };

  /** Your message goes to the lead (on the server): it hands the work to the bots you wired. */
  const send = async (text: string, files: ChatFile[]): Promise<boolean> => {
    if (!agents.some((a) => a.connected)) {
      note(t("Your team is empty, or no bot is connected to me. Wire the bots on the canvas, then I can hand them work."));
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
      note(t("Couldn't reach the lead: {error}", { error: e instanceof Error ? e.message : t("it didn't go through") }), "error");
      return false;
    }
  };

  // "?handover=<message>.<card>" (the Chief's handover card, with the team it designed): put that team
  // together here, wired from the lead, then give the lead the brief once the bots are on the team, and
  // tell the Chief's card how it went. Out of the address at once, so a reload doesn't do it twice.
  const handover = useRef<{ message: number; index: number; brief: string; files: ChatFile[]; expect: number; since: number; auto: boolean } | null>(null);
  const [handoverTick, setHandoverTick] = useState(0);
  useEffect(() => {
    if (!layoutLoaded) return;
    const url = new URL(window.location.href);
    const ref = url.searchParams.get("handover");
    // Without the address (the owner said yes in the Chief's chat, or opened the team from the sidebar):
    // the Chief's handover still waiting for this team, only while it has no bots yet (never twice).
    if (!ref && agents.some((a) => a.connected)) return;
    if (ref) {
      url.searchParams.delete("handover");
      window.history.replaceState(null, "", url.pathname + url.search);
    }
    api
      .getChief()
      .then((chat) => {
        let [message, index] = ref ? ref.split(".").map(Number) : [-1, -1];
        if (!ref) {
          for (const m of [...chat.messages].reverse()) {
            const i = m.cards.findIndex((c) => c.type === "handover" && c.handover === "pending" && c.project === projectId);
            if (i >= 0) {
              [message, index] = [m.id, i];
              break;
            }
          }
        }
        const card = chat.messages.find((m) => m.id === message)?.cards[index];
        if (!card || card.type !== "handover" || card.handover !== "pending" || card.project !== projectId) return;
        // Wired as the Chief said: a bot waits for the earlier bots it names ("after"; none: it starts
        // right after the lead, beside the others). Without that, in a row in the Chief's order, each bot
        // after the one before it. The GitHub bot hangs off the lead beside the row: the lead calls it when
        // it's needed, and nothing waits for it (as in a ready-made team, main.py _GITHUB).
        let expect = 0;
        let prev = LEAD;
        const made: Record<string, string> = {}; // a bot's name on the card -> its key here
        card.bots.forEach((b, n) => {
          const aside = b.id.endsWith(":agent-github");
          const froms = aside
            ? [LEAD]
            : b.after
              ? b.after.map((name) => made[name.toLowerCase()]).filter((k): k is string => !!k)
              : [prev];
          const from = froms[0] ?? LEAD;
          const key = b.new ? addDesigned(b, n, from) : addCatalogued(b.id, from);
          if (!key) return;
          froms.slice(1).forEach((f) => addEdge(f, key));
          made[b.name.toLowerCase()] = key;
          expect++;
          if (!aside) prev = key;
        });
        note(t("The Chief put your team together: {names}.", { names: joinNames(card.bots.map((b) => t(b.name)), t) }));
        handover.current = { message, index, brief: card.brief, files: card.project_files ?? [], expect, since: Date.now(), auto: !!card.auto };
        setHandoverTick((t) => t + 1);
      })
      .catch((e) => note(e instanceof Error ? e.message : t("Couldn't read the Chief's handover"), "error"));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the layout has loaded
  }, [layoutLoaded]);
  useEffect(() => {
    const h = handover.current;
    if (!h) return;
    const wired = agents.filter((a) => a.connected).length;
    // Ready-made bots join once their team's settings load: wait for them, but not for ever.
    if (wired < h.expect && Date.now() - h.since < 15000) {
      const timer = window.setTimeout(() => setHandoverTick((t) => t + 1), 800);
      return () => window.clearTimeout(timer);
    }
    handover.current = null;
    // The owner left the decisions to the lead: every bot on the team approves its work automatically.
    if (h.auto) {
      const keys = agents.filter((a) => a.connected).map((a) => a.stage.key);
      update((p) => ({ ...p, approval: { ...p.approval, ...Object.fromEntries(keys.map((k) => [k, "auto" as const])) } }));
    }
    send(h.brief, h.files).then((ok) =>
      api
        .chiefHanded(h.message, h.index, ok, ok ? "" : "no bot was on the team yet. Open the team, wire its bots and send the brief.")
        .catch(() => undefined),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- send reads this render's team
  }, [agents, handoverTick]);

  const decide = async () => {
    try {
      setLead(await api.leadDecide(projectId));
      refresh();
    } catch (e) {
      note(t("The lead couldn't decide: {error}", { error: e instanceof Error ? e.message : t("it didn't go through") }), "error");
    }
  };

  const approve = useCallback(
    async (key: string, auto = false) => {
      const name = t(byKey[key]?.look.name ?? key);
      try {
        await api.approve(projectId, key);
        // A bot made in Stackee: its work card in the chat turns into the approved state (or its pull request).
        if (auto) note(t("{name} finished, and I approved it automatically, as you set.", { name }));
        else if (!byKey[key]?.custom) note(t("Approved {name}'s work.", { name }));
        refresh();
      } catch (e) {
        note(
          t("Couldn't approve {name}'s work: {error}", { name, error: e instanceof Error ? e.message : t("it didn't go through") }),
          "error",
        );
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [byKey, projectId, refresh, t],
  );

  // Bots set to approve automatically: the lead approves their finished work once. While the lead
  // is running the team, it does that itself on the server.
  useEffect(() => {
    if (leadBusy) return;
    for (const key of Object.keys(approvable)) {
      const bot = byKey[key];
      if (!approvable[key] || !bot || bot.state !== "your_turn" || !bot.connected)
        continue;
      if (
        (prefs.approval[key] ?? "ask") !== "auto" ||
        autoTried.current.has(key)
      )
        continue;
      // The lead asked the owner to look first (questions only they can answer, a GitHub save...):
      // that bot waits for the owner's own Approve, even when it's set to approve automatically.
      if (lead?.state.status === "waiting_owner" && lead.state.bot === key && lead.state.question === "approve")
        continue;
      autoTried.current.add(key);
      approve(key, true);
    }
  }, [approvable, byKey, prefs.approval, approve, leadBusy, lead]);

  const copyId = () => {
    navigator.clipboard?.writeText(projectId).catch(() => undefined);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  if (!error && !detail && (v2 || v3))
    return (
      <div className="grid h-[100dvh] place-items-center bg-sidebar">
        <LogoLoader label={t("Opening the team")} />
      </div>
    );
  if (!detail) {
    return (
      <div className="flex h-[100dvh] flex-col bg-canvas">
        {error ? (
          <div className="grid flex-1 place-items-center px-4">
            <p className="rounded-md bg-danger-soft px-4 py-3 text-[11.5px] text-danger">
              {error}
            </p>
          </div>
        ) : (
          <div
            className="animate-pulse px-6 py-4"
            aria-label={t("Loading the team")}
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
  const needsYou = bots.find((a) => a.state === "your_turn" && a.connected);
  const working = bots.filter((a) => a.state === "working");
  // Waiting on the owner wins over "Complete": a finished team can still have changes to put online.
  const shippingWaits = Boolean(shipping && shipping.status !== "running");
  const status = detail.active_run || leadBusy
    ? { label: "Working", tone: "blue" as const }
    : needsYou || lead?.state.status === "waiting_owner" || shippingWaits
      ? { label: "Needs you", tone: "amber" as const }
      : connected.length && connected.every((a) => a.state === "done" || a.state === "skipped")
        ? { label: "Complete", tone: "green" as const }
        : connected.length
          ? Object.values(messages).some((list) => list.length) || connected.some((a) => a.state === "done")
            ? { label: "In progress", tone: "gray" as const }
            : { label: "Ready to start", tone: "blue" as const }
          : { label: "No team yet", tone: "gray" as const };
  const who = (key: string) =>
    key === LEAD
      ? { name: "Stackee lead", color: leadColor(projectId) }
      : {
          name: byKey[key]?.look.name ?? key,
          color: byKey[key]?.look.color ?? "#64748b",
        };

  const leadAsks = lead?.state.status === "waiting_owner" && lead.state.question && lead.state.question !== "approve";
  const banner = leadAsks ? (
    <div className="flex max-w-[min(720px,90vw)] items-center gap-2.5 rounded-full border border-amber-200 bg-surface py-1 pl-3 pr-1 shadow-[0_12px_28px_-18px_rgba(14,27,44,0.45)]">
      <span className="size-2 shrink-0 animate-pulse rounded-full bg-amber-500" aria-hidden />
      <p className="min-w-0 truncate text-[11.5px]">
        <span className="font-semibold">{t("The lead needs you")}</span>
        <span className="text-muted-foreground">
          {lead.state.bot && byKey[lead.state.bot] ? t(" for {name}", { name: t(byKey[lead.state.bot].look.name) }) : ""}:{" "}
          {lead.state.question === "more" ? t("a bot keeps asking for more.") : tText(lead.state.question ?? "")}
        </span>
      </p>
      <button
        type="button"
        onClick={openLead}
        className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full bg-ink px-3 text-xs font-medium text-white hover:bg-ink/85"
      >
        <ChatCircleDots size={13} /> {t("Reply")}
      </button>
    </div>
  ) : needsYou ? (
    <div className="flex items-center gap-2.5 whitespace-nowrap rounded-full border border-amber-200 bg-surface py-1 pl-1 pr-1 shadow-[0_12px_28px_-18px_rgba(14,27,44,0.45)]">
      <OrbFace
        color={needsYou.look.color}
        character={needsYou.look.character}
        icon={needsYou.look.icon}
        state="your_turn"
        size={28}
      />
      <p className="text-[11.5px]">
        <span className="font-semibold">{t(needsYou.look.name)}</span>{" "}
        <span className="text-muted-foreground">
          {approvable[needsYou.stage.key] ? t("finished") : t("needs you")}
          <span className="hidden sm:inline">
            {approvable[needsYou.stage.key]
              ? t(". The lead is waiting for your approval.")
              : t(": it's waiting for your reply.")}
          </span>
        </span>
      </p>
      <button
        type="button"
        onClick={openLead}
        className="inline-flex h-7 items-center gap-1.5 rounded-full bg-ink px-3 text-xs font-medium text-white hover:bg-ink/85"
      >
        {approvable[needsYou.stage.key] ? (
          <SealCheck size={13} weight="bold" />
        ) : (
          <ChatCircleDots size={13} />
        )}
        {approvable[needsYou.stage.key] ? t("Review") : t("Reply")}
      </button>
    </div>
  ) : working.length ? (
    <div className="flex items-center gap-2 rounded-full border border-line bg-surface py-1 pl-1 pr-3 text-[11.5px] shadow-sm">
      <OrbFace
        color={working[0].look.color}
        character={working[0].look.character}
        icon={working[0].look.icon}
        state="working"
        size={28}
      />
      <span className="font-semibold">
        {joinNames(working.map((w) => t(w.look.name)), t)}
      </span>
      <span className="text-muted-foreground">
        {working.length > 1 ? t("are working") : t("is working")}
      </span>
    </div>
  ) : null;

  if (v2 || v3) {
    const Screen = v3 ? ProjectV3 : ProjectV2;
    const chatBots = bots.filter((b) => onTeam.has(b.stage.key) || hasChat(b) || b.state === "working");
    return (
      <>
        <Screen
          projectId={projectId}
          name={detail.project.name}
          solo={solo}
          library={library}
          status={status}
          agents={agents}
          lead={lead}
          approvable={approvable}
          onApprove={(key) => approve(key)}
          teamChat={(openBot, openWork) => (
            <LeadChat
              bare
              projectId={projectId}
              detail={detail}
              agents={chatBots}
              onTeam={onTeam}
              messages={messages}
              notes={notes}
              lead={lead}
              ready={approvable}
              shipping={shipping}
              approval={prefs.approval}
              attached={prefs.connectors ?? {}}
              onAttachService={(bot, id) => serviceMap.onAttach(bot, id, true)}
              onSend={send}
              onDecide={decide}
              onApprove={(key) => approve(key)}
              onOpenChat={openBot}
              onOpenBot={openBot}
              onOpenWork={openWork}
              pill
              composerModel={
                <ModelPicker
                  compact
                  projectId={projectId}
                  bot="lead"
                  name={t("The lead")}
                  claude={prefs.models.lead ?? ""}
                  openai={prefs.openai?.lead ?? ""}
                  fallback="sonnet"
                  onModel={(engine, id) =>
                    update((p) => {
                      if (engine === "claude") return { ...p, models: { ...p.models, lead: id as Prefs["models"][string] } };
                      const next = { ...(p.openai ?? {}) };
                      if (id) next.lead = id;
                      else delete next.lead;
                      return { ...p, openai: next };
                    })
                  }
                />
              }
              onAddToTeam={(key) => place(key)}
              onAddBot={addSuggested}
              inputRef={composer}
              onClose={() => undefined}
            />
          )}
          settings={(agent) => (
            <BotSettings
              projectId={projectId}
              agent={agent}
              prefs={prefs}
              isApi={setup?.setup === "api_service"}
              update={update}
              attach={(h) => attach(agent.stage.key, h)}
              detach={(h) => detach(agent.stage.key, h)}
              who={who}
              onDisconnect={disconnect}
              setKeys={setKeys}
              onKeysChanged={loadKeys}
              projectName={detail.project.name}
              onEdit={agent.custom ? (change) => editBot(agent.stage.key, change) : undefined}
            />
          )}
          actions={(agent, close) => (
            <BotActions
              agent={agent}
              onTeam={onTeam.has(agent.stage.key)}
              update={update}
              onRemove={() => {
                removeFromTeam(agent.stage.key);
                close();
              }}
            />
          )}
          tasks={(openBot, openTeam, compact) => (
            <TaskBoard
              compact={compact}
              tasks={lead?.tasks ?? []}
              who={who}
              onOpenBot={openBot}
              onLead={openTeam}
              onCancel={async (id) => {
                try {
                  const next = await api.cancelLeadTask(projectId, id);
                  setLead((l) => (l ? { ...l, ...next, messages: l.messages } : l));
                } catch (e) {
                  window.alert(e instanceof Error ? e.message : t("Couldn't remove the task"));
                }
              }}
            />
          )}
          map={(openBot, openTeam, add) => (
            <TeamCanvas
              agents={agents}
              canvas={canvas}
              ready={approvable}
              lead={{
                projectId,
                watching: agents.length,
                needsYou: needsYou && onTeam.has(needsYou.stage.key) ? 1 : 0,
                working: working.length,
                busy: leadBusy,
              }}
              onMove={(positions) => setCanvas((c) => ({ ...c, nodes: { ...c.nodes, ...positions } }))}
              onConnect={connect}
              onDisconnect={disconnect}
              onRemove={removeFromTeam}
              onOpen={openBot}
              onLead={openTeam}
              onDropItem={addItem}
              onAdd={add}
              onUsualTeam={() => update((p) => ({ ...p, canvas: usualTeam() }))}
              mcp={attachedServers(connectorList, prefs.connectors)}
              {...serviceMap}
              skills={prefs.skills ?? {}}
              setKeys={setKeys}
              engines={engines}
            />
          )}
          model={(key) => ({
            claude: prefs.models[key] ?? "",
            openai: prefs.openai?.[key] ?? "",
            // As the backend runs them: the lead and bots you made on Sonnet, Stackee's own bots on their stage's model.
            fallback: key === "lead" || agents.find((a) => a.stage.key === key)?.custom ? "sonnet" : "opus",
          })}
          onModel={(key, engine, id) =>
            update((p) => {
              if (engine === "claude") return { ...p, models: { ...p.models, [key]: id as Prefs["models"][string] } };
              const next = { ...(p.openai ?? {}) };
              if (id) next[key] = id;
              else delete next[key];
              return { ...p, openai: next };
            })
          }
          erp={agents.some((a) => onTeam.has(a.stage.key) && (prefs.tools[a.stage.key]?.erp || a.stage.key.startsWith("agent-erp-")))}
          autopilot={{
            auto: agents.filter((a) => onTeam.has(a.stage.key) && prefs.approval[a.stage.key] === "auto").length,
            of: agents.filter((a) => onTeam.has(a.stage.key)).length,
            // Every bot at once, the website bots not on the team too, so putting one on later keeps the choice.
            set: (on) =>
              update((p) => ({
                ...p,
                approval: { ...p.approval, ...Object.fromEntries(agents.map((a) => [a.stage.key, on ? "auto" : "ask"])) },
              })),
            bots: agents.filter((a) => onTeam.has(a.stage.key)).map((a) => ({ key: a.stage.key, auto: prefs.approval[a.stage.key] === "auto" })),
            setOne: (key, on) => update((p) => ({ ...p, approval: { ...p.approval, [key]: on ? "auto" : "ask" } })),
          }}
          services={{
            ids: prefs.connectors?.lead ?? [],
            names: (prefs.connectors?.lead ?? []).flatMap((id) => connectorList?.find((c) => c.id === id)?.name ?? []),
            onChange: (ids) => update((p) => ({ ...p, connectors: { ...(p.connectors ?? {}), lead: ids } })),
          }}
          addTeam={async (templateId) => {
            const { name, view } = await api.getTemplateView(templateId);
            const { added } = mergeTeam(prefs, view as Partial<Prefs>);
            update((p) => mergeTeam(p, view as Partial<Prefs>).next);
            return added.length
              ? t("Added {bots}.", { bots: added.map((b) => t(b)).join(", ") })
              : t("{team}: its bots are already on this team.", { team: name });
          }}
          createBot={() => {
            wireNew.current = false;
            setCreating(true);
          }}
          addSaved={(saved) => addFromLibrary(saved)}
          botInfo={(key) => ({
            notes: prefs.notes[key] ?? "",
            // Stackee's own skills it keeps on, then the ones added to it.
            skills: [
              ...builtInSkillsFor(key, !!agents.find((a) => a.stage.key === key)?.custom, prefs.tools[key]?.code ?? false).filter((b) => !(prefs.skillsOff?.[key] ?? []).includes(b.id)),
              ...(prefs.skills?.[key] ?? []).filter((k) => k.enabled),
            ].map((k) => ({ name: k.name, description: k.description, body: "body" in k ? k.body : undefined })),
          })}
          project={{
            rename: async (next) => {
              const saved = await api.renameProject(projectId, next);
              setDetail((d) => (d ? { ...d, project: { ...d.project, name: saved.name } } : d));
            },
            instructions: prefs.notes.lead ?? "",
            setInstructions: (text) =>
              update((p) => {
                const notes = { ...p.notes };
                if (text) notes.lead = text;
                else delete notes.lead;
                return { ...p, notes };
              }),
            clearHistory: async () => {
              const next = await api.deleteTeamHistory(projectId);
              setLead((l) => (l ? { ...l, ...next, messages: [] } : l));
            },
          }}
          picker={(close, chat = false) => (
            <BotPicker
              bots={bots}
              onTeam={onTeam}
              saved={library}
              onAdd={(item) => addItem(item, undefined, chat)}
              onCreate={() => {
                wireNew.current = chat;
                setCreating(true);
              }}
              onDelete={deleteBot}
              onClose={close}
              hint={chat ? t("Pick a bot to add it to this chat. The lead can hand it work right away.") : undefined}
            />
          )}
        />
        {creating && (
          <NewAgentDialog
            mode="project"
            agents={agents}
            onClose={() => setCreating(false)}
            onCreate={(a, notes) => {
              createBot(a, notes);
              setCreating(false);
            }}
          />
        )}
      </>
    );
  }

  if (chatOnly) {
    return (
      // On a phone the chat fills the screen and slides in over the list, as in a messenger.
      <div className="flex h-[100dvh] min-h-0 flex-col bg-canvas max-lg:animate-[chat-push_300ms_cubic-bezier(0.2,0,0,1)_both] lg:h-[calc(100dvh-1rem-2px)]">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface/90 px-4 backdrop-blur-md max-lg:sticky max-lg:top-0 max-lg:z-10 max-lg:gap-2.5 max-lg:pl-1.5 max-lg:pt-[env(safe-area-inset-top)] max-lg:h-[calc(3.5rem+env(safe-area-inset-top))]">
          <Link
            href="/"
            aria-label={t("Back to chats")}
            className="grid size-10 shrink-0 place-items-center rounded-full text-ink transition-transform duration-150 active:scale-90 lg:hidden"
          >
            <CaretLeft size={22} weight="bold" />
          </Link>
          <ChatAvatar id={projectId} busy={status.tone === "blue" && status.label === "Working"} needsYou={status.label === "Needs you"} />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-sm font-semibold">{detail.project.name}</h1>
            <p className="truncate text-xs text-muted-foreground">
              {connected.length === 1 ? t("Stackee lead and 1 bot") : t("Stackee lead and {n} bots", { n: connected.length })}
              {working.length
                ? ` · ${
                    working.length > 1
                      ? t("{names} are working", { names: joinNames(working.map((w) => t(w.look.name)), t) })
                      : t("{names} is working", { names: t(working[0].look.name) })
                  }`
                : ""}
            </p>
          </div>
          <span className="hidden sm:block">
            <Badge tone={status.tone} pulse={status.tone === "blue"}>
              {t(status.label)}
            </Badge>
          </span>
          <Link href={`/${projectId}`} className={`${btn.secondary} max-lg:hidden`}>
            {t("Open team")}
          </Link>
          <Link
            href={`/${projectId}`}
            aria-label={t("Open team")}
            className="grid size-10 shrink-0 place-items-center rounded-full text-ink transition-transform duration-150 active:scale-90 lg:hidden"
          >
            <SquaresFour size={21} />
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
            ready={approvable}
            shipping={shipping}
            approval={prefs.approval}
            attached={prefs.connectors ?? {}}
            onAttachService={(bot, id) => serviceMap.onAttach(bot, id, true)}
            onSend={send}
              onDecide={decide}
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
              aria-label={t("Breadcrumb")}
              className="flex min-w-0 items-center gap-0.5 rounded-full border border-line bg-surface-2/70 p-0.5 text-[11.5px]"
            >
              <Link
                href="/"
                className="flex h-7 shrink-0 items-center rounded-full px-2.5 text-muted-foreground transition hover:bg-surface hover:text-ink"
              >
                {t("Teams")}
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
              label={t("Team sections")}
              value={view}
              onChange={setView}
              tabs={[
                ["team", t("Team")],
                ["agents", t("Bots · {n}", { n: agents.length })],
                ["tasks", t("Tasks · {n}", { n: (lead?.tasks ?? []).filter((x) => x.status !== "done").length })],
              ]}
            />
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1.5 md:justify-self-end">
            {/* "Working" shows on the canvas already (the floating status and the cards' rings). */}
            {status.label !== "Working" && (
              <span className="mr-1.5 hidden sm:block">
                <Badge tone={status.tone} pulse={status.tone === "blue"}>
                  {t(status.label)}
                </Badge>
              </span>
            )}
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
                  ? `${btn.secondary} border-primary/40 bg-accent text-accent-foreground hover:bg-accent`
                  : btn.secondary
              }
            >
              <Plus size={14} weight="bold" />{" "}
              <span className="hidden sm:inline">{t("Add bot")}</span>
            </button>
            <button type="button" onClick={openLead} className={btn.primary}>
              <ChatCircleDots size={14} weight="fill" /> {t("Lead")}
              {needsYou && (
                <span
                  className="size-1.5 rounded-full bg-amber-300"
                  aria-label={t("needs you")}
                />
              )}
            </button>
            <RowMenu
              label={t("Team actions")}
              items={[
                {
                  label: t("Open stage view"),
                  icon: Rows,
                  onClick: () =>
                    router.push(`/projects/${projectId}/${classic.key}`),
                },
                ...(detail.project.folder
                  ? [
                      {
                        label: t("Open folder on this PC"),
                        icon: FolderOpen,
                        onClick: () =>
                          api.openFolder(projectId).catch((e: Error) => window.alert(e.message)),
                      },
                    ]
                  : []),
                {
                  label: copied ? t("Copied") : t("Copy team ID"),
                  icon: Copy,
                  onClick: copyId,
                },
                {
                  label: t("Save as template"),
                  icon: Stack,
                  onClick: () => setSavingTemplate(true),
                },
                {
                  label: t("Clear the team"),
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

      {/* The page and its right column side by side: a chat opens beside the team, not over it. */}
      <div className="flex min-h-0 flex-1">
      <main className="relative min-h-0 min-w-0 flex-1">
        {view === "team" ? (
          <TeamCanvas
            agents={agents}
            canvas={canvas}
            ready={approvable}
            lead={{
              projectId,
              watching: agents.length,
              needsYou: needsYou && onTeam.has(needsYou.stage.key) ? 1 : 0,
              working: working.length,
              busy: leadBusy,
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
            mcp={attachedServers(connectorList, prefs.connectors)}
            {...serviceMap}
            skills={prefs.skills ?? {}}
            setKeys={setKeys}
            engines={engines}
          />
        ) : view === "tasks" ? (
          <div className="h-full overflow-y-auto px-4 py-5 md:px-6">
            <TaskBoard
              tasks={lead?.tasks ?? []}
              upNext={agents
                .filter(
                  (a) =>
                    a.connected &&
                    a.stage.status !== "approved" &&
                    a.state !== "skipped" &&
                    !(lead?.tasks ?? []).some((t) => t.bot === a.stage.key && ["todo", "doing", "waiting", "done"].includes(t.status)),
                )
                .map((a) => ({ key: a.stage.key, after: a.needs.map((k) => t(byKey[k]?.look.name ?? k)) }))}
              who={who}
              onOpenBot={(key) => setOpen({ key, tab: "chat" })}
              onLead={openLead}
              onCancel={async (id) => {
                try {
                  const next = await api.cancelLeadTask(projectId, id);
                  setLead((l) => (l ? { ...l, ...next, messages: l.messages } : l));
                } catch (e) {
                  window.alert(e instanceof Error ? e.message : t("Couldn't remove the task"));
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
                setOpen({ key, tab: byKey[key]?.custom && byKey[key]?.state === "new" ? "settings" : "chat" })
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
              {t(
                "Bots you make run like Stackee's own: the lead hands them work along the lines you drew, and each keeps a report and a task board you can download from its chat.",
              )}
            </p>
          </div>
        )}
        {picking && view === "team" && (
          <BotPicker
            bots={bots}
            onTeam={onTeam}
            saved={library}
            onAdd={(item) => addItem(item)}
            onCreate={() => {
              wireNew.current = false;
              setCreating(true);
            }}
            onDelete={deleteBot}
            onClose={() => setPicking(false)}
          />
        )}
      </main>

      {leadOpen && !drawer && (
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
          ready={approvable}
          shipping={shipping}
          approval={prefs.approval}
          attached={prefs.connectors ?? {}}
          onAttachService={(bot, id) => serviceMap.onAttach(bot, id, true)}
          onSend={send}
              onDecide={decide}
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
              onKeysChanged={loadKeys}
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
      </div>
      {creating && (
        <NewAgentDialog
          mode="project"
          agents={agents}
          onClose={() => setCreating(false)}
          onCreate={(a, notes) => {
            createBot(a, notes);
            setCreating(false);
          }}
        />
      )}
      {savingTemplate && (
        <SaveTemplateDialog
          project={{ id: projectId, name: detail.project.name }}
          onClose={() => setSavingTemplate(false)}
          // It's listed under "Your templates" when starting a team.
          onSaved={() => setSavingTemplate(false)}
        />
      )}
    </div>
  );
}

/** The project's name in the header. Click it (or press Enter on it) to rename the project. */
function ProjectTitle({ name, onRename }: { name: string; onRename: (name: string) => Promise<void> }) {
  const t = useT();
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
      setError((e as Error).message || t("Couldn't rename the team"));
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
        title={t("Rename team")}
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
        <kbd className="rounded border border-line bg-surface-2 px-1 font-sans">Enter</kbd>{t(" to save")}
      </span>
      <input
        autoFocus
        value={draft}
        maxLength={120}
        disabled={saving}
        aria-label={t("Team name")}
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
        className={`h-7 min-w-0 rounded-full border bg-surface pl-3 pr-[92px] text-[11.5px] font-semibold text-ink shadow-[0_1px_3px_rgba(14,27,44,0.1)] outline-none transition-[width,box-shadow] duration-300 ease-out focus:ring-4 ${
          error ? "border-danger focus:ring-danger/15" : "border-primary/60 focus:ring-primary/15"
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
