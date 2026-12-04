"use client";

import {
  BookOpenText,
  ChatCircleDots,
  GearSix,
  OpenAiLogo,
  Plug,
  PencilSimple,
  Plus,
  Sparkle,
  TerminalWindow,
  UsersThree,
  X,
} from "@phosphor-icons/react";
import {
  applyEdgeChanges,
  applyNodeChanges,
  Background,
  BackgroundVariant,
  BaseEdge,
  type Connection,
  Controls,
  type Edge,
  type EdgeChange,
  type EdgeProps,
  EdgeLabelRenderer,
  getBezierPath,
  Handle,
  MarkerType,
  type Node,
  type NodeChange,
  type NodeProps,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { type AgentView, type Canvas, joinNames, LEAD, type McpServer, mcpState, shortDate, type Skill, wouldLoop } from "./agents";
import ClaudeLogo from "./ClaudeLogo";
import { leadColor, LeadOrb, OrbFace } from "./Orb";

/** What can be dropped on the canvas: a bot of this project, or a saved bot from Bots. */
export type DropItem =
  | { kind: "bot"; key: string }
  | { kind: "saved"; id: string }
  /** One ready-made bot from a template (a developer team's), with the settings it has there. */
  | { kind: "template"; template: string; id: string };
export const DRAG_TYPE = "application/x-gagesite-bot";

const CARD_W = 232;

/** What a bot thinks with: Claude (the default) or OpenAI (an OpenAI account, run with Codex). */
export type Engine = "claude" | "openai";
const ENGINE: Record<Engine, { name: string; icon: React.ComponentType<{ size?: number; weight?: "bold"; style?: React.CSSProperties }>; text: string; bg: string; border: string; ring: string }> = {
  claude: { name: "Claude", icon: ClaudeLogo, text: "#b4532f", bg: "#fbf1ec", border: "#f1d4c5", ring: "#d97757" },
  openai: { name: "OpenAI", icon: OpenAiLogo, text: "#0b6b55", bg: "#e9f6f1", border: "#c5e6da", ring: "#10a37f" },
};

interface Ctx {
  byKey: Record<string, AgentView>;
  mcp: Record<string, McpServer[]>;
  skills: Record<string, Skill[]>;
  setKeys: Set<string> | null;
  engines: Record<string, Engine>;
  ready: Record<string, boolean>;
  lead: { projectId: string; watching: number; needsYou: number; working: number; busy?: boolean };
  open: (key: string, tab: "chat" | "settings") => void;
  remove: (key: string) => void;
  openLead: () => void;
  cut: (from: string, to: string) => void;
}
const TeamCtx = createContext<Ctx | null>(null);

/**
 * The team as a canvas the owner lays out: the Stackee lead, the bots they drag in, and the
 * lines they draw. A line hands work on: a bot starts once every bot connected into it is done.
 * Every bot reports to the lead, so those lines aren't drawn.
 */
export default function TeamCanvas(props: {
  agents: AgentView[];
  canvas: Canvas;
  ready: Record<string, boolean>;
  lead: Ctx["lead"];
  banner?: React.ReactNode;
  onMove: (positions: Record<string, { x: number; y: number }>) => void;
  onConnect: (from: string, to: string) => void;
  onDisconnect: (from: string, to: string) => void;
  onRemove: (key: string) => void;
  onOpen: (key: string, tab: "chat" | "settings") => void;
  onLead: () => void;
  onDropItem: (item: DropItem, at: { x: number; y: number }) => void;
  onAdd: () => void;
  onUsualTeam: () => void;
  /** Each bot's MCP servers and skills, and the project keys that are set: shown on its card. */
  mcp?: Record<string, McpServer[]>;
  skills?: Record<string, Skill[]>;
  setKeys?: Set<string> | null;
  /** Each bot's engine, from the account it runs on (a bot not listed runs on Claude). */
  engines?: Record<string, Engine>;
}) {
  return (
    <ReactFlowProvider>
      <Flow {...props} />
    </ReactFlowProvider>
  );
}

function Flow({
  agents,
  canvas,
  ready,
  lead,
  banner,
  onMove,
  onConnect,
  onDisconnect,
  onRemove,
  onOpen,
  onLead,
  onDropItem,
  onAdd,
  onUsualTeam,
  mcp = {},
  skills = {},
  setKeys = null,
  engines = {},
}: React.ComponentProps<typeof TeamCanvas>) {
  const flow = useReactFlow();
  const byKey = useMemo(() => Object.fromEntries(agents.map((a) => [a.stage.key, a])), [agents]);
  const [nodes, setNodes] = useState<Node[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [over, setOver] = useState(false);
  const empty = agents.length === 0;

  // Nodes follow the saved layout, but keep what React Flow tracks (selection, a drag under way).
  const layout = useMemo(
    () =>
      Object.entries(canvas.nodes)
        .filter(([key]) => key === LEAD || byKey[key])
        .map(([key, at]) => ({ key, at })),
    [canvas.nodes, byKey],
  );
  useEffect(() => {
    setNodes((prev) =>
      layout.map(({ key, at }) => {
        const was = prev.find((n) => n.id === key);
        return {
          id: key,
          type: key === LEAD ? "lead" : "bot",
          position: was?.dragging ? was.position : at,
          selected: was?.selected,
          deletable: key !== LEAD,
          data: {},
        };
      }),
    );
  }, [layout]);

  const count = layout.length;
  const lastCount = useRef(count);
  useEffect(() => {
    const before = lastCount.current;
    lastCount.current = count;
    if (before === count || Math.abs(count - before) === 1) return;
    const frame = requestAnimationFrame(() => flow.fitView({ padding: 0.25, maxZoom: 1, duration: 300 }));
    return () => cancelAnimationFrame(frame);
  }, [count, flow]);

  useEffect(() => {
    setEdges((prev) =>
      canvas.edges
        .filter((e) => (e.from === LEAD || byKey[e.from]) && byKey[e.to])
        .map((e) => {
          const id = `${e.from}->${e.to}`;
          const source = e.from === LEAD ? null : byKey[e.from];
          const target = byKey[e.to];
          const color = source?.look.color ?? "#2266d4";
          // Below it: bottom to top. Beside it: side to side.
          const a = canvas.nodes[e.from];
          const b = canvas.nodes[e.to];
          const below = !a || !b || b.y - a.y > 140 || e.from === LEAD;
          return {
            id,
            source: e.from,
            target: e.to,
            sourceHandle: below ? "out-bottom" : b.x >= a.x ? "out-right" : "out-left",
            targetHandle: below ? "in-top" : b.x >= a.x ? "in-left" : "in-right",
            type: "team",
            selected: prev.find((x) => x.id === id)?.selected,
            animated: target.state === "working" || source?.state === "working",
            markerEnd: { type: MarkerType.ArrowClosed, color, width: 16, height: 16 },
            data: { color, live: target.state === "working" || target.state === "your_turn" },
          };
        }),
    );
  }, [canvas.edges, canvas.nodes, byKey]);

  const ctx: Ctx = { byKey, mcp, skills, setKeys, engines, ready, lead, open: onOpen, remove: onRemove, openLead: onLead, cut: onDisconnect };

  const valid = (c: Connection | Edge) =>
    Boolean(c.source && c.target) &&
    c.target !== LEAD &&
    !canvas.edges.some((e) => e.from === c.source && e.to === c.target) &&
    !wouldLoop(canvas.edges, c.source, c.target);

  return (
    <TeamCtx.Provider value={ctx}>
      <div
        className={`team-canvas team-motion relative h-full w-full transition-colors ${over ? "bg-accent/40" : "bg-canvas"}`}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
          setOver(true);
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as globalThis.Node) && setOver(false)}
        onDrop={(e) => {
          setOver(false);
          const raw = e.dataTransfer.getData(DRAG_TYPE);
          if (!raw) return;
          e.preventDefault();
          const at = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY });
          onDropItem(JSON.parse(raw) as DropItem, { x: Math.round(at.x - CARD_W / 2), y: Math.round(at.y - 50) });
        }}
      >
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          edgeTypes={EDGE_TYPES}
          onNodesChange={(changes: NodeChange[]) => setNodes((ns) => applyNodeChanges(changes, ns))}
          onEdgesChange={(changes: EdgeChange[]) => setEdges((es) => applyEdgeChanges(changes.filter((c) => c.type !== "remove"), es))}
          onNodeDragStop={(_, __, dragged) => onMove(Object.fromEntries(dragged.map((n) => [n.id, { x: Math.round(n.position.x), y: Math.round(n.position.y) }])))}
          onNodesDelete={(gone) => gone.filter((n) => n.id !== LEAD).forEach((n) => onRemove(n.id))}
          onEdgesDelete={(gone) => gone.forEach((e) => onDisconnect(e.source, e.target))}
          onConnect={(c) => valid(c) && onConnect(c.source, c.target)}
          isValidConnection={valid}
          onConnectEnd={(event, state) => {
            // Let go on a card rather than on its small dot: connect to that card all the same.
            if (state.isValid || !state.fromNode || !state.fromHandle) return;
            const point = "changedTouches" in event ? event.changedTouches[0] : event;
            const card = document.elementFromPoint(point.clientX, point.clientY)?.closest(".react-flow__node");
            const other = card?.getAttribute("data-id");
            if (!other || other === state.fromNode.id) return;
            const [source, target] = state.fromHandle.type === "source" ? [state.fromNode.id, other] : [other, state.fromNode.id];
            const c = { source, target, sourceHandle: null, targetHandle: null };
            if (valid(c)) onConnect(source, target);
          }}
          onNodeClick={(_, node) => (node.id === LEAD ? onLead() : onOpen(node.id, byKey[node.id]?.custom && !byKey[node.id]?.stage.implemented ? "settings" : "chat"))}
          fitView
          fitViewOptions={{ padding: 0.25, maxZoom: 1 }}
          minZoom={0.3}
          maxZoom={1.6}
          defaultEdgeOptions={{ type: "team" }}
          connectionLineStyle={{ stroke: "#a3a3a3", strokeWidth: 2, strokeDasharray: "6 4" }}
          proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} gap={20} size={1.4} color="#d4d4d4" />
          <Controls showInteractive={false} position="bottom-left" className="!rounded-lg !border !border-line !shadow-sm" />
          {banner && <Panel position="top-center">{banner}</Panel>}
          {empty ? (
            <Panel position="bottom-center" className="!mb-10">
              <div className="flex w-[min(1040px,calc(100vw-2rem))] flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-line bg-surface px-4 py-3 shadow-[0_16px_40px_-28px_rgba(14,27,44,0.45)] md:flex-nowrap">
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-primary">
                  <UsersThree size={18} weight="duotone" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">Put your team together</p>
                  <p className="text-[13px] text-muted-foreground md:truncate" title="Add bots, then drag from the lead's dot to a bot to hand it work, or from one bot to the next.">
                    Add bots, then drag from the lead&apos;s dot to a bot to hand it work, or from one bot to the next.
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <button type="button" onClick={onAdd} className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3.5 text-[13px] font-medium text-white hover:bg-primary/90">
                    <Plus size={14} weight="bold" /> Add bots
                  </button>
                  <button type="button" onClick={onUsualTeam} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line px-3.5 text-[13px] font-medium hover:bg-surface-2">
                    <Sparkle size={14} /> Use the usual five
                  </button>
                </div>
              </div>
            </Panel>
          ) : (
            <Panel position="bottom-right" className="hidden rounded-md border border-line bg-surface/90 px-2.5 py-1.5 text-[11px] text-muted-foreground backdrop-blur md:block">
              Drag from a bot&apos;s dot and drop it on another bot to hand on work. Bots with no line between them work at the same time. Click a line to remove it.
            </Panel>
          )}
        </ReactFlow>
      </div>
    </TeamCtx.Provider>
  );
}

/* ---------- nodes ---------- */

function LeadNode() {
  const ctx = useContext(TeamCtx)!;
  const engine = ctx.engines[LEAD] ?? "claude";
  const busy = Boolean(ctx.lead.busy);
  return (
    <div className={`relative w-[260px] rounded-2xl border bg-surface p-3.5 shadow-[0_12px_32px_-20px_rgba(14,27,44,0.45)] ${busy ? "border-transparent" : "border-line"}`}>
      {busy && <WorkingRing color={leadColor(ctx.lead.projectId)} engine={engine} />}
      <EngineTag engine={engine} />
      <div className="flex items-center gap-3">
        <LeadOrb projectId={ctx.lead.projectId} state={ctx.lead.needsYou ? "your_turn" : ctx.lead.working ? "working" : "idle"} size={56} />
        <div className="min-w-0">
          <p className="text-[15px] font-semibold leading-tight">Stackee lead</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {ctx.lead.watching ? `Watching ${ctx.lead.watching} bot${ctx.lead.watching === 1 ? "" : "s"}` : "No bots yet"}
            {ctx.lead.needsYou ? ` · ${ctx.lead.needsYou} need${ctx.lead.needsYou === 1 ? "s" : ""} you` : ""}
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          ctx.openLead();
        }}
        className="nodrag mt-3 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-surface-2 text-[13px] font-medium text-ink transition hover:bg-accent hover:text-accent-foreground"
      >
        <ChatCircleDots size={15} /> Chat with the lead
      </button>
      <p className="mt-2 text-center text-[11px] text-faint">Every bot reports here</p>
      <Handle id="out-bottom" type="source" position={Position.Bottom} style={{ background: leadColor(ctx.lead.projectId) }} />
    </div>
  );
}

function BotNode({ id, selected }: NodeProps) {
  const ctx = useContext(TeamCtx)!;
  const agent = ctx.byKey[id];
  if (!agent) return null;
  const { look } = agent;
  const status = statusOf(agent, ctx.ready[id], (k) => ctx.byKey[k]?.look.name ?? k);
  const loose = !agent.connected;
  const engine = ctx.engines[id] ?? "claude";
  const working = agent.state === "working";
  return (
    <div
      className={`group relative w-[232px] rounded-2xl border bg-surface p-3 transition-shadow ${working ? "border-transparent" : loose ? "border-dashed border-line-strong" : "border-line"} ${
        selected ? "shadow-[0_0_0_2px_var(--color-primary),0_16px_36px_-22px_rgba(14,27,44,0.5)]" : "shadow-[0_12px_32px_-22px_rgba(14,27,44,0.45)] hover:shadow-[0_16px_36px_-20px_rgba(14,27,44,0.5)]"
      }`}
      style={agent.state === "your_turn" ? { borderColor: `${look.color}88`, boxShadow: selected ? undefined : `0 0 0 3px ${look.color}1a, 0 12px 32px -22px rgba(14,27,44,0.45)` } : undefined}
    >
      {working && <WorkingRing color={look.color} engine={engine} />}
      <EngineTag engine={engine} />
      <Handle id="in-top" type="target" position={Position.Top} style={{ background: look.color }} />
      <Handle id="in-left" type="target" position={Position.Left} style={{ background: look.color, top: "38%" }} />
      <Handle id="in-right" type="target" position={Position.Right} style={{ background: look.color, top: "38%" }} />
      <Handle id="out-left" type="source" position={Position.Left} style={{ background: look.color, top: "62%" }} />
      <Handle id="out-right" type="source" position={Position.Right} style={{ background: look.color, top: "62%" }} />
      {agent.connected && (
        <span className="absolute -top-2.5 left-3 rounded-full border border-line bg-surface px-1.5 font-mono text-[10px] leading-4 text-muted-foreground">step {agent.wave}</span>
      )}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          ctx.remove(id);
        }}
        aria-label={`Take ${look.name} off the team`}
        title="Take off the team"
        className="nodrag absolute right-2 top-2 grid size-6 place-items-center rounded-md text-faint opacity-0 transition hover:bg-surface-2 hover:text-danger focus-visible:opacity-100 group-hover:opacity-100"
      >
        <X size={12} weight="bold" />
      </button>

      <div className="flex items-center gap-3 pr-5">
        <span className="relative shrink-0">
          <OrbFace color={look.color} icon={look.icon} state={agent.state} size={58} />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              ctx.open(id, "settings");
            }}
            aria-label={`Edit ${look.name}`}
            title="Settings"
            className="nodrag absolute -bottom-1 -left-1 grid size-6 place-items-center rounded-full bg-surface text-ink shadow-[0_0_0_1.5px_var(--color-surface),0_1px_4px_rgba(14,27,44,0.25)] transition hover:text-primary"
          >
            <PencilSimple size={12} weight="bold" />
          </button>
        </span>
        <div className="min-w-0">
          <p className="truncate text-[15px] font-semibold leading-tight">{look.name}</p>
          <p className="mt-1 flex items-center gap-1.5 text-xs" style={{ color: status.color }}>
            <span className={`size-1.5 shrink-0 rounded-full ${status.pulse ? "animate-pulse" : ""}`} style={{ background: status.color }} />
            <span className="truncate">{status.label}</span>
          </p>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-1.5">
        <button
          type="button"
          // A bot you made has its chat once the team with it is saved on the server.
          disabled={Boolean(agent.custom) && !agent.stage.implemented}
          onClick={(e) => {
            e.stopPropagation();
            ctx.open(id, "chat");
          }}
          className="nodrag inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-surface-2 text-[13px] font-medium transition hover:bg-line disabled:cursor-not-allowed disabled:opacity-45"
        >
          <ChatCircleDots size={14} /> Chat
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            ctx.open(id, "settings");
          }}
          className="nodrag inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-surface-2 text-[13px] font-medium transition hover:bg-line"
        >
          <GearSix size={14} /> Settings
        </button>
      </div>
      <Connects id={id} />
      <p className="mt-2.5 flex items-center gap-1.5 truncate text-[11px] text-faint" title={agent.log[agent.log.length - 1]}>
        <TerminalWindow size={12} className="shrink-0" />
        <span className="truncate">{agent.log[agent.log.length - 1] ?? look.does}</span>
      </p>
      <Handle id="out-bottom" type="source" position={Position.Bottom} style={{ background: look.color }} />
    </div>
  );
}

/** A ring of light running around a card while its bot (or the lead) works: its colour and its engine's. */
function WorkingRing({ color, engine }: { color: string; engine: Engine }) {
  const style = { ["--ring-a" as string]: color, ["--ring-b" as string]: ENGINE[engine].ring };
  return (
    <>
      <span aria-hidden className="bot-ring-glow" style={style} />
      <span aria-hidden className="bot-ring" style={style} />
    </>
  );
}

/** Which AI a card's bot runs on, on the card's top edge: Claude or OpenAI, each in its own colours. */
function EngineTag({ engine }: { engine: Engine }) {
  const e = ENGINE[engine];
  return (
    <span
      className="absolute -top-2.5 right-3 inline-flex h-[18px] items-center gap-1 rounded-full border px-1.5 text-[10px] font-semibold leading-none tracking-wide"
      style={{ color: e.text, background: e.bg, borderColor: e.border }}
      title={engine === "openai" ? "Runs on an OpenAI account (Codex)" : "Runs on Claude"}
    >
      <e.icon size={12} weight="bold" style={{ color: e.ring }} />
      {e.name}
    </span>
  );
}

/** A bot's MCP servers (with whether each is ready) and its skills, on its card. */
function Connects({ id }: { id: string }) {
  const ctx = useContext(TeamCtx)!;
  const servers = (ctx.mcp[id] ?? []).filter((s) => s.enabled);
  const skills = (ctx.skills[id] ?? []).filter((s) => s.enabled);
  if (!servers.length && !skills.length) return null;
  const shown = servers.slice(0, 2);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        ctx.open(id, "settings");
      }}
      className="nodrag mt-2 flex w-full flex-wrap items-center gap-1 text-left"
      title="MCP servers and skills: open settings"
    >
      {shown.map((s) => {
        const st = mcpState(s, ctx.setKeys).state;
        return (
          <span key={s.id} className="inline-flex h-5 max-w-[110px] items-center gap-1 rounded border border-line bg-surface-2/60 px-1.5 text-[10.5px] font-medium text-muted-foreground">
            <span className={`size-1.5 shrink-0 rounded-full ${st === "needs_key" ? "bg-[#d97706]" : st === "ready" ? "bg-[#1c9b62]" : "bg-line-strong"}`} />
            <Plug size={10} className="shrink-0" />
            <span className="truncate">{s.name}</span>
          </span>
        );
      })}
      {servers.length > shown.length && <span className="text-[10.5px] text-faint">+{servers.length - shown.length} MCP</span>}
      {skills.length > 0 && (
        <span className="inline-flex h-5 items-center gap-1 rounded border border-line bg-surface-2/60 px-1.5 text-[10.5px] font-medium text-muted-foreground">
          <BookOpenText size={10} /> {skills.length} skill{skills.length === 1 ? "" : "s"}
        </span>
      )}
    </button>
  );
}

function statusOf(agent: AgentView, ready: boolean | undefined, name: (key: string) => string): { label: string; color: string; pulse?: boolean } {
  if (!agent.connected) return { label: "Not connected", color: "var(--color-faint)" };
  switch (agent.state) {
    case "working":
      return { label: "Working now", color: agent.look.color, pulse: true };
    case "your_turn":
      return ready ? { label: "Ready for your approval", color: "#b45309", pulse: true } : { label: "Needs your reply", color: "#b45309", pulse: true };
    case "done":
      return { label: `Done${agent.stage.approved_at ? ` · ${shortDate(agent.stage.approved_at)}` : ""}`, color: "#1c9b62" };
    case "skipped":
      return { label: "Not needed", color: "var(--color-faint)" };
    case "new":
      return { label: "Not wired in yet", color: agent.look.color };
    default:
      return { label: agent.needs.length ? `After ${joinNames(agent.needs.map(name))}` : "Starts when you talk to the lead", color: "var(--color-muted-foreground)" };
  }
}

/* ---------- edges ---------- */

function TeamEdge({ id, source, target, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerEnd, selected, data }: EdgeProps) {
  const ctx = useContext(TeamCtx)!;
  const [path, labelX, labelY] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition });
  const color = (data?.color as string) ?? "#2266d4";
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        interactionWidth={24}
        style={{ stroke: color, strokeWidth: selected ? 3 : 2, opacity: data?.live || selected ? 1 : 0.7 }}
      />
      {selected && (
        <EdgeLabelRenderer>
          <button
            type="button"
            onClick={() => ctx.cut(source, target)}
            aria-label="Remove this connection"
            className="nodrag nopan absolute grid size-6 place-items-center rounded-full border border-line bg-surface text-muted-foreground shadow-sm hover:text-danger"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`, pointerEvents: "all" }}
          >
            <X size={11} weight="bold" />
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const NODE_TYPES = { lead: LeadNode, bot: BotNode };
const EDGE_TYPES = { team: TeamEdge };
