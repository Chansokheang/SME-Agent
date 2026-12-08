"use client";

import {
  BookOpenText,
  ChatCircleDots,
  CornersOut,
  Database,
  GithubLogo,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  GearSix,
  OpenAiLogo,
  Plug,
  PencilSimple,
  Plus,
  Sparkle,
  TerminalWindow,
  Triangle,
  UsersThree,
  Warning,
  X,
} from "@phosphor-icons/react";
import Link from "next/link";
import {
  applyEdgeChanges,
  applyNodeChanges,
  Background,
  BackgroundVariant,
  BaseEdge,
  type Connection,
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
import { CONNECTORS_CHANGED } from "@/components/connectors/AttachConnectors";
import { CATALOG, catalogFor } from "@/components/connectors/catalog";
import { ConnectorTile, stillNeeds } from "@/components/connectors/ConnectorsPanel";
import { openSignInWindow, signInToService } from "@/components/connectors/signin";
import { api, type Connector } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { ACCOUNTS_CHANGED, AccountsCard, type CardContext, ServiceCard } from "./ChatCards";
import { type AgentView, type Canvas, LEAD, type McpServer, mcpState, shortDate, type Skill, wouldLoop } from "./agents";
import ClaudeLogo from "./ClaudeLogo";
import { leadColor, LeadOrb, OrbFace } from "./Orb";

/** What can be dropped on the canvas: a bot of this project, or a saved bot from Bots. */
export type DropItem =
  | { kind: "bot"; key: string }
  | { kind: "saved"; id: string }
  /** One ready-made bot from a template (a developer team's), with the settings it has there. */
  | { kind: "template"; template: string; id: string };
export const DRAG_TYPE = "application/x-gagesite-bot";
/** A service (connector) dragged from the map's Services tray onto a bot or the lead. */
const SERVICE_DRAG = "application/x-stackee-service";
/** A service's node on the map: its connector's id behind this prefix. */
const SVC = "svc:";
const SVC_W = 196;
/**
 * Ship Bot's own accounts (GitHub, Vercel, the live database) on the map, as services under it:
 * "svc:@github". Not connectors: they're connected in its panel, or right here.
 */
const ACCOUNT = "@";
const ACCOUNTS: Record<string, { name: string; icon: React.ReactNode; bg: string }> = {
  github: { name: "GitHub", icon: <GithubLogo size={19} weight="fill" />, bg: "#111111" },
  vercel: { name: "Vercel", icon: <Triangle size={15} weight="fill" />, bg: "#000000" },
  database: { name: "Live database", icon: <Database size={18} weight="fill" />, bg: "#1f6f5c" },
};
/** A moved service stays where it was put while it's near its card; farther off, it comes back under it. */
const NEAR = 420;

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
  services: Record<string, Connector>;
  /** How many cards on the map use each service (by connector id). */
  users: Record<string, number>;
  /** Ship Bot's accounts: connected or not (absent when it isn't on the map). */
  accounts: Record<string, boolean>;
  detach: (holder: string, id: string) => void;
}
const TeamCtx = createContext<Ctx | null>(null);

type T = ReturnType<typeof useT>;
/** "A", "A and B", "A, B and C", in the owner's language. */
const joinNames = (names: string[], t: T) =>
  names.length < 2 ? (names[0] ?? "") : t("{list} and {last}", { list: names.slice(0, -1).join(", "), last: names[names.length - 1] });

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
  /**
   * Services (the connectors set up on the Connectors page), shown on the map as things a bot or the
   * lead uses: a round node per service in use, joined by a dashed line to each card that uses it (drawn
   * while either is selected or pointed at). Dragging one from the Services tray onto a card attaches it.
   */
  services?: Connector[] | null;
  /** The connector ids attached to each bot, and to the lead ("lead"). */
  attached?: Record<string, string[]>;
  servicePos?: Record<string, { x: number; y: number }>;
  onAttach?: (holder: string, id: string, on: boolean) => void;
  onMoveService?: (positions: Record<string, { x: number; y: number }>) => void;
  /** For the service panel's forms (a repository name to suggest). */
  projectName?: string;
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
  services = null,
  attached = {},
  servicePos = {},
  onAttach,
  onMoveService,
  projectName = "",
}: React.ComponentProps<typeof TeamCanvas>) {
  const t = useT();
  const flow = useReactFlow();
  const byKey = useMemo(() => Object.fromEntries(agents.map((a) => [a.stage.key, a])), [agents]);
  const [nodes, setNodes] = useState<Node[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [over, setOver] = useState(false);
  const empty = agents.length === 0;
  // The service line picked (to take it off with its X), the card under the pointer, and a word after a drop.
  const [svcPick, setSvcPick] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [dropNote, setDropNote] = useState<string | null>(null);
  const [tray, setTray] = useState(false);
  useEffect(() => {
    if (!dropNote) return;
    const t = window.setTimeout(() => setDropNote(null), 4000);
    return () => window.clearTimeout(t);
  }, [dropNote]);

  // Nodes follow the saved layout, but keep what React Flow tracks (selection, a drag under way).
  const layout = useMemo(
    () =>
      Object.entries(canvas.nodes)
        .filter(([key]) => key === LEAD || byKey[key])
        .map(([key, at]) => ({ key, at })),
    [canvas.nodes, byKey],
  );
  // Services in use on the map: each attached to the lead or to a bot on it, and who uses it.
  const byId = useMemo(() => Object.fromEntries((services ?? []).map((c) => [c.id, c])), [services]);
  const shipOn = layout.some((l) => l.key === "05-deploy");
  const accounts = useAccounts(lead.projectId, shipOn);
  const holders = useMemo(() => {
    const on = new Set(layout.map((l) => l.key));
    const out: Record<string, string[]> = {};
    // Ship Bot's accounts first, right under it.
    if (shipOn && accounts) for (const name of Object.keys(accounts)) out[ACCOUNT + name] = ["05-deploy"];
    for (const [holder, ids] of Object.entries(attached)) {
      if (!on.has(holder)) continue;
      for (const id of ids) if (byId[id]) (out[id] ??= []).push(holder);
    }
    return out;
  }, [attached, layout, byId, shipOn, accounts]);
  const svcLayout = useMemo(() => {
    // Under the first card that uses it, stacked when several share that card (the lead's: to its
    // right, clear of the lines down to the bots). A service the owner moved stays put while it's still
    // near its own spot.
    const at = Object.fromEntries(layout.map((l) => [l.key, l.at]));
    const under: Record<string, number> = {};
    return Object.entries(holders).map(([id, keys]) => {
      const first = keys[0];
      const card = at[first] ?? { x: 0, y: 0 };
      const n = (under[first] = (under[first] ?? -1) + 1);
      const spot =
        first === LEAD
          ? { x: card.x + 260 + 48, y: card.y + 12 + n * 60 }
          : { x: card.x + (CARD_W - SVC_W) / 2, y: card.y + 236 + n * 60 };
      const moved = servicePos[id];
      if (moved && Math.abs(moved.x - spot.x) < NEAR && Math.abs(moved.y - spot.y) < NEAR) return { id, at: moved };
      return { id, at: spot };
    });
  }, [holders, layout, servicePos]);
  // Ready to use: a connector with every key set, an account that's connected.
  const svcOk = (id: string) => {
    if (id.startsWith(ACCOUNT)) return Boolean(accounts?.[id.slice(1)]);
    const c = byId[id];
    return Boolean(c) && stillNeeds(c, setKeys).length === 0;
  };

  useEffect(() => {
    setNodes((prev) => [
      ...layout.map(({ key, at }) => {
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
      ...svcLayout.map(({ id, at }) => {
        const was = prev.find((n) => n.id === SVC + id);
        return { id: SVC + id, type: "service", position: was?.dragging ? was.position : at, selected: was?.selected, deletable: false, data: {} };
      }),
    ]);
  }, [layout, svcLayout]);

  // Every service's lines show all the time (amber while it isn't ready); they stand out while it, or
  // a card using it, is selected or under the pointer.
  const focus = useMemo(() => new Set([...nodes.filter((n) => n.selected).map((n) => n.id), ...(hover ? [hover] : [])]), [nodes, hover]);
  const svcEdges: Edge[] = useMemo(() => {
    const where = Object.fromEntries(nodes.map((n) => [n.id, n.position]));
    return Object.entries(holders).flatMap(([id, keys]) =>
      keys.map((holder) => {
        const edge = `${SVC}${id}->${holder}`;
        const from = where[SVC + id];
        const to = where[holder];
        // Under the card: from its top to the card's bottom. Beside it: side to side.
        const under = Boolean(from && to && from.y > to.y + 90);
        const leftOf = !from || !to || from.x + SVC_W / 2 < to.x + (holder === LEAD ? 130 : CARD_W / 2);
        return {
          id: edge,
          source: SVC + id,
          target: holder,
          sourceHandle: under ? "svc-t" : leftOf ? "svc-r" : "svc-l",
          targetHandle: under ? "svc-in-b" : holder === LEAD ? (leftOf ? "svc-in-l" : "svc-in-r") : leftOf ? "in-left" : "in-right",
          type: "service",
          selected: svcPick === edge,
          deletable: !id.startsWith(ACCOUNT),
          data: { holder, id, ok: svcOk(id), lit: focus.has(SVC + id) || focus.has(holder) },
        };
      }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- svcOk reads byId, accounts and setKeys
  }, [holders, nodes, focus, svcPick, byId, accounts, setKeys]);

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

  // The service selected on the map: a panel to set it up (its keys, or the account) and who uses it.
  const chosen = nodes.find((n) => n.selected && n.id.startsWith(SVC))?.id.slice(SVC.length) ?? null;
  const deselect = () => setNodes((ns) => ns.map((n) => (n.selected ? { ...n, selected: false } : n)));
  const cardCtx: CardContext = {
    projectId: lead.projectId,
    projectName,
    agents,
    tasks: [],
    openWork: (key) => onOpen(key, "settings"),
    openBot: (key) => onOpen(key, "chat"),
    setKeys: setKeys ?? undefined,
  };
  const users = Object.fromEntries(Object.entries(holders).map(([id, keys]) => [id, keys.length]));
  const detach = (holder: string, id: string) => {
    setSvcPick(null);
    onAttach?.(holder, id, false);
  };
  const ctx: Ctx = {
    byKey,
    mcp,
    skills,
    setKeys,
    engines,
    ready,
    lead,
    open: onOpen,
    remove: onRemove,
    openLead: onLead,
    cut: onDisconnect,
    services: byId,
    users,
    detach,
    accounts: accounts ?? {},
  };

  // A service dropped on a card is attached there (the lead or a bot). Elsewhere: a word on where to drop it.
  const dropService = (id: string, x: number, y: number) =>
    attachTo(document.elementFromPoint(x, y)?.closest(".react-flow__node")?.getAttribute("data-id") ?? null, id);
  // Picked in the tray (a tap, or a click): the next card tapped gets it. Works where dragging doesn't (phones).
  const [placing, setPlacing] = useState<string | null>(null);
  useEffect(() => {
    if (!placing) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setPlacing(null);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [placing]);
  const attachTo = (card: string | null, id: string) => {
    const service = byId[id];
    if (!service) return;
    if (!card || card.startsWith(SVC)) return setDropNote(t("Drop {service} on a bot, or on the lead.", { service: service.name }));
    const name = card === LEAD ? t("the lead") : t(byKey[card]?.look.name ?? "this bot");
    if ((attached[card] ?? []).includes(id))
      return setDropNote(
        card === LEAD
          ? t("The lead already uses {service}.", { service: service.name })
          : t("{name} already uses {service}.", { name, service: service.name }),
      );
    onAttach?.(card, id, true);
    setHover(SVC + id);
    window.setTimeout(() => setHover((h) => (h === SVC + id ? null : h)), 2500);
    // A new service sits beside its card, which can be off screen (a phone): then show the whole map.
    window.setTimeout(() => {
      const node = flow.getInternalNode(SVC + id);
      const pane = document.querySelector(".react-flow")?.getBoundingClientRect();
      if (!node || !pane) return;
      const at = flow.flowToScreenPosition(node.internals.positionAbsolute);
      const w = (node.measured.width ?? SVC_W) * flow.getZoom();
      if (at.x < pane.left || at.y < pane.top || at.x + w > pane.right || at.y > pane.bottom - 40)
        flow.fitView({ padding: 0.2, maxZoom: 1, duration: 300 });
    }, 150);
    const lacking = stillNeeds(service, setKeys);
    setDropNote(
      lacking.length
        ? t("{service} is on {name}. It still needs {keys}: click it on the map to set it up.", { service: service.name, name, keys: lacking.join(", ") })
        : t("{service} is on {name}.", { service: service.name, name }),
    );
  };

  const tools = (vertical: boolean) => (
    <div
      role="toolbar"
      aria-label={t("Map tools")}
      aria-orientation={vertical ? "vertical" : "horizontal"}
      className={`flex gap-1 rounded-xl border border-line bg-surface/95 p-1 shadow-[0_12px_32px_-22px_rgba(14,27,44,0.45)] backdrop-blur ${vertical ? "flex-col" : "items-center"}`}
    >
      <ToolButton label={t("Add bots")} onClick={onAdd}>
        <Plus size={18} weight="bold" />
      </ToolButton>
      {services && onAttach && (
        <ToolButton label={t("Services")} on={tray} onClick={() => setTray((v) => !v)}>
          <Plug size={18} />
        </ToolButton>
      )}
      <span className={vertical ? "mx-1.5 my-0.5 h-px bg-line" : "mx-0.5 h-5 w-px bg-line"} aria-hidden />
      <ToolButton label={t("Zoom in")} onClick={() => flow.zoomIn({ duration: 200 })}>
        <MagnifyingGlassPlus size={18} />
      </ToolButton>
      <ToolButton label={t("Zoom out")} onClick={() => flow.zoomOut({ duration: 200 })}>
        <MagnifyingGlassMinus size={18} />
      </ToolButton>
      <ToolButton label={t("Fit the team on screen")} onClick={() => flow.fitView({ padding: 0.25, maxZoom: 1, duration: 300 })}>
        <CornersOut size={18} />
      </ToolButton>
    </div>
  );
  const serviceTray = (width: string) =>
    services && onAttach ? (
      <ServiceTray
        className={width}
        services={services}
        users={users}
        setKeys={setKeys}
        onClose={() => setTray(false)}
        onPick={(id) => {
          setTray(false);
          setPlacing(id);
        }}
      />
    ) : null;

  const valid = (c: Connection | Edge) =>
    Boolean(c.source && c.target) &&
    !c.source?.startsWith(SVC) &&
    !c.target?.startsWith(SVC) &&
    c.target !== LEAD &&
    !canvas.edges.some((e) => e.from === c.source && e.to === c.target) &&
    !wouldLoop(canvas.edges, c.source, c.target);

  return (
    <TeamCtx.Provider value={ctx}>
      <div
        className={`team-canvas team-motion relative h-full w-full transition-colors ${over ? "bg-accent/40" : "bg-canvas"}`}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes(DRAG_TYPE) && !e.dataTransfer.types.includes(SERVICE_DRAG)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
          setOver(true);
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as globalThis.Node) && setOver(false)}
        onDrop={(e) => {
          setOver(false);
          const service = e.dataTransfer.getData(SERVICE_DRAG);
          if (service) {
            e.preventDefault();
            return dropService(service, e.clientX, e.clientY);
          }
          const raw = e.dataTransfer.getData(DRAG_TYPE);
          if (!raw) return;
          e.preventDefault();
          const at = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY });
          onDropItem(JSON.parse(raw) as DropItem, { x: Math.round(at.x - CARD_W / 2), y: Math.round(at.y - 50) });
        }}
      >
        <ReactFlow
          nodes={nodes}
          edges={[...edges, ...svcEdges]}
          nodeTypes={NODE_TYPES}
          edgeTypes={EDGE_TYPES}
          onNodesChange={(changes: NodeChange[]) => setNodes((ns) => applyNodeChanges(changes, ns))}
          onEdgesChange={(changes: EdgeChange[]) => {
            // Service lines are drawn from the attachments, not kept: only which one is picked is.
            for (const c of changes)
              if (c.type === "select" && c.id.startsWith(SVC) && !c.id.startsWith(SVC + ACCOUNT))
                setSvcPick((was) => (c.selected ? c.id : was === c.id ? null : was));
            setEdges((es) => applyEdgeChanges(changes.filter((c) => c.type !== "remove" && !("id" in c && c.id.startsWith(SVC))), es));
          }}
          onNodeDragStop={(_, __, dragged) => {
            const at = (n: Node) => ({ x: Math.round(n.position.x), y: Math.round(n.position.y) });
            const cards = dragged.filter((n) => !n.id.startsWith(SVC));
            const svcs = dragged.filter((n) => n.id.startsWith(SVC));
            if (cards.length) onMove(Object.fromEntries(cards.map((n) => [n.id, at(n)])));
            if (svcs.length) onMoveService?.(Object.fromEntries(svcs.map((n) => [n.id.slice(SVC.length), at(n)])));
          }}
          onNodesDelete={(gone) => gone.filter((n) => n.id !== LEAD && !n.id.startsWith(SVC)).forEach((n) => onRemove(n.id))}
          onEdgesDelete={(gone) =>
            gone.forEach((e) =>
              e.id.startsWith(SVC + ACCOUNT) ? undefined : e.id.startsWith(SVC) ? detach(e.target, e.source.slice(SVC.length)) : onDisconnect(e.source, e.target),
            )
          }
          onNodeMouseEnter={(_, node) => setHover(node.id)}
          onNodeMouseLeave={() => setHover(null)}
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
          onNodeClick={(_, node) => {
            if (placing) {
              if (node.id.startsWith(SVC)) return;
              attachTo(node.id, placing);
              return setPlacing(null);
            }
            if (node.id.startsWith(SVC)) return;
            if (node.id === LEAD) return onLead();
            onOpen(node.id, byKey[node.id]?.custom && !byKey[node.id]?.stage.implemented ? "settings" : "chat");
          }}
          onPaneClick={() => setPlacing(null)}
          onKeyDown={(e) => e.key === "Escape" && chosen && deselect()}
          fitView
          fitViewOptions={{ padding: 0.25, maxZoom: 1 }}
          minZoom={0.3}
          maxZoom={1.6}
          defaultEdgeOptions={{ type: "team" }}
          connectionLineStyle={{ stroke: "#a3a3a3", strokeWidth: 2, strokeDasharray: "6 4" }}
          proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} gap={20} size={1.4} color="#d4d4d4" />
          {(banner || placing || dropNote) && (
            <Panel position="top-center" className="flex w-[min(520px,calc(100vw-1.5rem))] flex-col items-center gap-2">
              {banner}
              {placing ? (
                <div role="status" className="anim-in flex w-full items-center gap-2.5 rounded-xl bg-ink py-2 pl-3.5 pr-2 text-[11.5px] text-white shadow-lg">
                  <span className="min-w-0 flex-1">{t("Tap a bot or the lead to give it {service}.", { service: byId[placing]?.name ?? t("this service") })}</span>
                  <button type="button" onClick={() => setPlacing(null)} className="h-7 shrink-0 rounded-md bg-white/15 px-2.5 text-[10.5px] font-medium transition hover:bg-white/25">
                    {t("Cancel")}
                  </button>
                </div>
              ) : (
                dropNote && (
                  <p role="status" className="anim-in w-full rounded-xl border border-line bg-surface px-3.5 py-2 text-center text-[11.5px] text-ink shadow-[0_12px_32px_-22px_rgba(14,27,44,0.45)]">
                    {dropNote}
                  </p>
                )
              )}
            </Panel>
          )}
          {chosen && !placing && (
            // The service picked on the map: set it up right here, and see (or change) who uses it.
            <Panel position="top-right" className="!m-3 max-md:!left-0 max-md:!right-0 max-md:!mx-3 md:w-[340px]">
              <ServicePanel
                id={chosen}
                ok={svcOk(chosen)}
                holders={holders[chosen] ?? []}
                ctx={ctx}
                cardCtx={cardCtx}
                onClose={deselect}
              />
            </Panel>
          )}
          {!empty && (
            <>
              {/* The map's tools, floating, so it works without the details panel: a column on the left on
                  wider screens, a dock along the bottom on phones. The Services tray opens beside or above it. */}
              <Panel position="center-left" className="!ml-3 flex items-center gap-2 max-md:!hidden">
                {tools(true)}
                {tray && serviceTray("w-[248px]")}
              </Panel>
              <Panel position="bottom-center" className="!mb-3 flex w-[calc(100vw-1.5rem)] max-w-[420px] flex-col items-center gap-2 md:!hidden">
                {tray && serviceTray("w-full")}
                {tools(false)}
              </Panel>
            </>
          )}
          {empty ? (
            <Panel position="bottom-center" className="!mb-10">
              <div className="flex w-[min(1040px,calc(100vw-2rem))] flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-line bg-surface px-4 py-3 shadow-[0_16px_40px_-28px_rgba(14,27,44,0.45)] md:flex-nowrap">
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-primary">
                  <UsersThree size={18} weight="duotone" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{t("Put your team together")}</p>
                  <p className="text-[11.5px] text-muted-foreground md:truncate" title={t("Add bots, then drag from the lead's dot to a bot to hand it work, or from one bot to the next.")}>
                    {t("Add bots, then drag from the lead's dot to a bot to hand it work, or from one bot to the next.")}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <button type="button" onClick={onAdd} className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3.5 text-[11.5px] font-medium text-white hover:bg-primary/90">
                    <Plus size={14} weight="bold" /> {t("Add bots")}
                  </button>
                  <button type="button" onClick={onUsualTeam} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line px-3.5 text-[11.5px] font-medium hover:bg-surface-2">
                    <Sparkle size={14} /> {t("Use the usual five")}
                  </button>
                </div>
              </div>
            </Panel>
          ) : (
            <Panel position="bottom-right" className="hidden rounded-md border border-line bg-surface/90 px-2.5 py-1.5 text-[10px] text-muted-foreground backdrop-blur md:block">
              {byKey["04-build"] && byKey["05-deploy"]
                ? t(
                    "Drag from a bot's dot and drop it on another bot to hand on work. Bots with no line between them work at the same time (except {build} and {deploy}, which always take turns). A bot with no line from the lead gets no work. Click a line to remove it.",
                    { build: t(byKey["04-build"].look.name), deploy: t(byKey["05-deploy"].look.name) },
                  )
                : t(
                    "Drag from a bot's dot and drop it on another bot to hand on work. Bots with no line between them work at the same time. A bot with no line from the lead gets no work. Click a line to remove it.",
                  )}
            </Panel>
          )}
        </ReactFlow>
      </div>
    </TeamCtx.Provider>
  );
}

/* ---------- nodes ---------- */

function LeadNode() {
  const t = useT();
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
          <p className="text-[13px] font-semibold leading-tight">{t("Stackee lead")}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {ctx.lead.watching
              ? ctx.lead.watching === 1
                ? t("Watching 1 bot")
                : t("Watching {n} bots", { n: ctx.lead.watching })
              : t("No bots yet")}
            {ctx.lead.needsYou ? (ctx.lead.needsYou === 1 ? t(" · 1 needs you") : t(" · {n} need you", { n: ctx.lead.needsYou })) : ""}
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          ctx.openLead();
        }}
        className="nodrag mt-3 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-surface-2 text-[11.5px] font-medium text-ink transition hover:bg-accent hover:text-accent-foreground"
      >
        <ChatCircleDots size={15} /> {t("Chat with the lead")}
      </button>
      <p className="mt-2 text-center text-[10px] text-faint">{t("Every bot reports here")}</p>
      <Handle id="out-bottom" type="source" position={Position.Bottom} style={{ background: leadColor(ctx.lead.projectId) }} />
      {/* Where service lines end (not for drawing lines by hand). */}
      <Handle id="svc-in-l" type="target" position={Position.Left} isConnectable={false} className="!pointer-events-none !opacity-0" />
      <Handle id="svc-in-r" type="target" position={Position.Right} isConnectable={false} className="!pointer-events-none !opacity-0" />
      <Handle id="svc-in-b" type="target" position={Position.Bottom} isConnectable={false} className="!pointer-events-none !opacity-0" style={{ left: "24%" }} />
    </div>
  );
}

function BotNode({ id, selected }: NodeProps) {
  const t = useT();
  const ctx = useContext(TeamCtx)!;
  const agent = ctx.byKey[id];
  if (!agent) return null;
  const { look } = agent;
  const status = statusOf(agent, ctx.ready[id], (k) => t(ctx.byKey[k]?.look.name ?? k), t);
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
        <span className="absolute -top-2.5 left-3 rounded-full border border-line bg-surface px-1.5 font-mono text-[10px] leading-4 text-muted-foreground">{t("step {n}", { n: agent.wave })}</span>
      )}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          ctx.remove(id);
        }}
        aria-label={t("Take {name} off the team", { name: t(look.name) })}
        title={t("Take off the team")}
        className="nodrag absolute right-2 top-2 grid size-6 place-items-center rounded-md text-faint opacity-0 transition hover:bg-surface-2 hover:text-danger focus-visible:opacity-100 group-hover:opacity-100"
      >
        <X size={12} weight="bold" />
      </button>

      <div className="flex items-center gap-3 pr-5">
        <span className="relative shrink-0">
          <OrbFace color={look.color} character={look.character} icon={look.icon} state={agent.state} size={58} />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              ctx.open(id, "settings");
            }}
            aria-label={t("Edit {name}", { name: t(look.name) })}
            title={t("Settings")}
            className="nodrag absolute -bottom-1 -left-1 grid size-6 place-items-center rounded-full bg-surface text-ink shadow-[0_0_0_1.5px_var(--color-surface),0_1px_4px_rgba(14,27,44,0.25)] transition hover:text-primary"
          >
            <PencilSimple size={12} weight="bold" />
          </button>
        </span>
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold leading-tight">{t(look.name)}</p>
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
          className="nodrag inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-surface-2 text-[11.5px] font-medium transition hover:bg-line disabled:cursor-not-allowed disabled:opacity-45"
        >
          <ChatCircleDots size={14} /> {t("Chat")}
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            ctx.open(id, "settings");
          }}
          className="nodrag inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-surface-2 text-[11.5px] font-medium transition hover:bg-line"
        >
          <GearSix size={14} /> {t("Settings")}
        </button>
      </div>
      <Connects id={id} />
      <p className="mt-2.5 flex items-center gap-1.5 truncate text-[10px] text-faint" title={agent.log[agent.log.length - 1]}>
        <TerminalWindow size={12} className="shrink-0" />
        <span className="truncate">{agent.log[agent.log.length - 1] ?? t(look.does)}</span>
      </p>
      <Handle id="out-bottom" type="source" position={Position.Bottom} style={{ background: look.color }} />
      {/* Where the lines from its services end (not for drawing lines by hand). */}
      <Handle id="svc-in-b" type="target" position={Position.Bottom} isConnectable={false} className="!pointer-events-none !opacity-0" style={{ left: "24%" }} />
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
  const t = useT();
  const e = ENGINE[engine];
  return (
    <span
      className="absolute -top-2.5 right-3 inline-flex h-[18px] items-center gap-1 rounded-full border px-1.5 text-[10px] font-semibold leading-none tracking-wide"
      style={{ color: e.text, background: e.bg, borderColor: e.border }}
      title={engine === "openai" ? t("Runs on an OpenAI account (Codex)") : t("Runs on Claude")}
    >
      <e.icon size={12} weight="bold" style={{ color: e.ring }} />
      {e.name}
    </span>
  );
}

/** A bot's MCP servers (with whether each is ready) and its skills, on its card. */
function Connects({ id }: { id: string }) {
  const t = useT();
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
      title={t("MCP servers and skills: open settings")}
    >
      {shown.map((s) => {
        const st = mcpState(s, ctx.setKeys).state;
        return (
          <span key={s.id} className="inline-flex h-5 max-w-[110px] items-center gap-1 rounded border border-line bg-surface-2/60 px-1.5 text-[10px] font-medium text-muted-foreground">
            <span className={`size-1.5 shrink-0 rounded-full ${st === "needs_key" ? "bg-[#d97706]" : st === "ready" ? "bg-[#1c9b62]" : "bg-line-strong"}`} />
            <Plug size={10} className="shrink-0" />
            <span className="truncate">{s.name}</span>
          </span>
        );
      })}
      {servers.length > shown.length && <span className="text-[10px] text-faint">+{servers.length - shown.length} MCP</span>}
      {skills.length > 0 && (
        <span className="inline-flex h-5 items-center gap-1 rounded border border-line bg-surface-2/60 px-1.5 text-[10px] font-medium text-muted-foreground">
          <BookOpenText size={10} /> {skills.length === 1 ? t("1 skill") : t("{n} skills", { n: skills.length })}
        </span>
      )}
    </button>
  );
}

function statusOf(agent: AgentView, ready: boolean | undefined, name: (key: string) => string, t: T): { label: string; color: string; pulse?: boolean } {
  if (!agent.connected) return { label: t("Not connected"), color: "var(--color-faint)" };
  switch (agent.state) {
    case "working":
      return { label: t("Working now"), color: agent.look.color, pulse: true };
    case "your_turn":
      return ready ? { label: t("Ready for your approval"), color: "#b45309", pulse: true } : { label: t("Needs your reply"), color: "#b45309", pulse: true };
    case "done":
      return { label: agent.stage.approved_at ? t("Done · {date}", { date: shortDate(agent.stage.approved_at) }) : t("Done"), color: "#1c9b62" };
    case "skipped":
      return { label: t("Not needed"), color: "var(--color-faint)" };
    case "new":
      return { label: t("Not wired in yet"), color: agent.look.color };
    default:
      return { label: agent.needs.length ? t("After {names}", { names: joinNames(agent.needs.map(name), t) }) : t("Starts when you talk to the lead"), color: "var(--color-muted-foreground)" };
  }
}

/* ---------- edges ---------- */

function TeamEdge({ id, source, target, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerEnd, selected, data }: EdgeProps) {
  const t = useT();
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
            aria-label={t("Remove this connection")}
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

/* ---------- services ---------- */

/** Ship Bot's accounts: connected or not, read again when one changes (the chat's card, the panel). */
function useAccounts(projectId: string, on: boolean): Record<string, boolean> | null {
  const [state, setState] = useState<Record<string, boolean> | null>(null);
  useEffect(() => {
    if (!on) {
      setState(null);
      return;
    }
    let live = true;
    const load = () =>
      Promise.all([
        api.getGitHub(projectId).catch(() => null),
        api.getVercel(projectId).catch(() => null),
        api.getConnection(projectId).catch(() => null),
        api.getDeploy(projectId).catch(() => null),
      ]).then(([github, vercel, database, deploy]) => {
        if (!live) return;
        const next: Record<string, boolean> = { github: !!github, vercel: !!vercel };
        if (deploy?.has_database) next.database = !!database;
        setState(next);
      });
    load();
    window.addEventListener(ACCOUNTS_CHANGED, load);
    return () => {
      live = false;
      window.removeEventListener(ACCOUNTS_CHANGED, load);
    };
  }, [projectId, on]);
  return state;
}

function AccountTile({ name, size = 34 }: { name: string; size?: number }) {
  const a = ACCOUNTS[name];
  return (
    <span className="grid shrink-0 place-items-center rounded-full text-white" style={{ width: size, height: size, background: a?.bg ?? "#333" }}>
      {a?.icon}
    </span>
  );
}

/**
 * A service a card uses: its logo and name, and whether it's ready. One that isn't (a key not set, an
 * account not connected) is amber, with what it needs: click it to set it up right on the map.
 */
function ServiceNode({ id, selected }: NodeProps) {
  const t = useT();
  const ctx = useContext(TeamCtx)!;
  const key = id.slice(SVC.length);
  const accountName = key.startsWith(ACCOUNT) ? key.slice(ACCOUNT.length) : null;
  const account = accountName ? ACCOUNTS[accountName] : null;
  const service = account ? null : ctx.services[key];
  if (!account && !service) return null;
  const lacking = service ? stillNeeds(service, ctx.setKeys) : [];
  const ok = accountName ? Boolean(ctx.accounts[accountName]) : lacking.length === 0;
  const users = ctx.users[key] ?? 0;
  const name = account ? t(account.name) : service!.name;
  const line = ok
    ? account
      ? t("Connected")
      : users === 1
        ? t("Ready · 1 card")
        : t("Ready · {n} cards", { n: users })
    : account
      ? t("Not connected")
      : lacking.length > 1
        ? t("Needs {key} +{n}", { key: lacking[0], n: lacking.length - 1 })
        : t("Needs {key}", { key: lacking[0] });
  return (
    <div
      className={`relative flex cursor-pointer items-center gap-2.5 rounded-full border py-1.5 pl-1.5 pr-3 transition-shadow ${
        ok ? "border-line bg-surface" : "border-amber-300 bg-[#fff8eb]"
      } ${
        selected
          ? "shadow-[0_0_0_2px_var(--color-primary),0_12px_28px_-20px_rgba(14,27,44,0.5)]"
          : "shadow-[0_10px_26px_-20px_rgba(14,27,44,0.45)] hover:shadow-[0_14px_30px_-18px_rgba(14,27,44,0.5)]"
      }`}
      style={{ width: SVC_W }}
      title={ok ? t("{name}: ready. Click it to see or change its set-up.", { name }) : t("{name}: {status}. Click it to set it up here.", { name, status: line.toLowerCase() })}
    >
      <Handle id="svc-t" type="source" position={Position.Top} isConnectable={false} className="!pointer-events-none !opacity-0" />
      <Handle id="svc-l" type="source" position={Position.Left} isConnectable={false} className="!pointer-events-none !opacity-0" />
      <Handle id="svc-r" type="source" position={Position.Right} isConnectable={false} className="!pointer-events-none !opacity-0" />
      {accountName ? <AccountTile name={accountName} /> : <ConnectorTile brand={service!.brand ?? catalogFor(service!)?.brand} transport={service!.transport} size={34} />}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="min-w-0 flex-1 truncate text-[11.5px] font-semibold leading-tight">{name}</span>
          {!ok && (
            <span className="shrink-0 rounded-full bg-amber-500 px-1.5 py-[3px] text-[10px] font-semibold leading-none text-white">{t("Set up")}</span>
          )}
        </span>
        <span className={`flex items-center gap-1 text-[10px] ${ok ? "text-[#16714a]" : "font-medium text-[#94570f]"}`}>
          {ok ? <span className="size-1.5 shrink-0 rounded-full bg-[#1c9b62]" aria-hidden /> : <Warning size={11} weight="fill" className="shrink-0" />}
          <span className="truncate">{line}</span>
        </span>
      </span>
    </div>
  );
}

/** "Can use": a dashed line with no arrow, so it never reads as work handed on. Amber while the service isn't ready. */
function ServiceEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, selected, data }: EdgeProps) {
  const t = useT();
  const ctx = useContext(TeamCtx)!;
  const [path, labelX, labelY] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition });
  const { holder, id: service, ok, lit } = (data ?? {}) as { holder: string; id: string; ok: boolean; lit: boolean };
  const name = holder === LEAD ? t("the lead") : t(ctx.byKey[holder]?.look.name ?? "this bot");
  const strong = selected || lit;
  const stroke = ok ? (strong ? "#525252" : "#b5b5b5") : strong ? "#c07a12" : "#e3a63c";
  return (
    <>
      <BaseEdge id={id} path={path} interactionWidth={22} style={{ stroke, strokeWidth: strong ? 2.2 : 1.6, strokeDasharray: "5 5" }} />
      {selected && !service.startsWith(ACCOUNT) && (
        <EdgeLabelRenderer>
          <button
            type="button"
            onClick={() => ctx.detach(holder, service)}
            aria-label={t("Take {service} off {name}", { service: ctx.services[service]?.name ?? t("this service"), name })}
            title={t("Take it off {name}", { name })}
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

/** The service picked on the map: whether it's ready, its set-up form, and the cards that use it. */
function ServicePanel({
  id,
  ok,
  holders,
  ctx,
  cardCtx,
  onClose,
}: {
  id: string;
  ok: boolean;
  holders: string[];
  ctx: Ctx;
  cardCtx: CardContext;
  onClose: () => void;
}) {
  const t = useT();
  const accountName = id.startsWith(ACCOUNT) ? id.slice(ACCOUNT.length) : null;
  const service = accountName ? null : ctx.services[id];
  const name = accountName ? t(ACCOUNTS[accountName]?.name ?? accountName) : (service?.name ?? t("Service"));
  const who = (holder: string) => (holder === LEAD ? t("The lead") : t(ctx.byKey[holder]?.look.name ?? "A bot"));
  return (
    <div className="anim-in flex max-h-[min(560px,calc(100dvh-9rem))] flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-[0_18px_44px_-24px_rgba(14,27,44,0.5)]">
      <div className={`flex items-center gap-2.5 border-b px-3.5 py-2.5 ${ok ? "border-line" : "border-amber-200 bg-[#fff8eb]"}`}>
        {accountName ? (
          <AccountTile name={accountName} size={30} />
        ) : service ? (
          <ConnectorTile brand={service.brand ?? catalogFor(service)?.brand} transport={service.transport} size={30} />
        ) : null}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12px] font-semibold">{name}</span>
          <span className={`block text-[10.5px] ${ok ? "text-[#16714a]" : "font-medium text-[#94570f]"}`}>
            {ok ? (accountName ? t("Connected") : t("Ready to use")) : accountName ? t("Not connected yet") : t("Not set up yet")}
          </span>
        </span>
        <button type="button" onClick={onClose} aria-label={t("Close")} className="grid size-7 place-items-center rounded-md text-muted-foreground transition hover:bg-surface-2 hover:text-ink">
          <X size={14} weight="bold" />
        </button>
      </div>
      <div className="min-h-0 overflow-y-auto px-3.5 py-3">
        <p className="mb-1.5 text-[10px] font-medium uppercase tracking-wide text-faint">{t("Used by")}</p>
        <div className="mb-3.5 flex flex-wrap gap-1.5">
          {holders.map((holder) => (
            <span key={holder} className="flex h-7 items-center gap-1.5 rounded-full bg-surface-2 pl-2.5 pr-1 text-[11px]">
              {holder !== LEAD && ctx.byKey[holder] && <span className="size-1.5 rounded-full" style={{ background: ctx.byKey[holder].look.color }} />}
              {who(holder)}
              {accountName ? (
                <span className="w-1.5" />
              ) : (
                <button
                  type="button"
                  onClick={() => ctx.detach(holder, id)}
                  aria-label={t("Take {service} off {name}", { service: name, name: holder === LEAD ? t("the lead") : who(holder) })}
                  title={t("Take it off {name}", { name: holder === LEAD ? t("the lead") : who(holder) })}
                  className="grid size-5 place-items-center rounded-full text-muted-foreground transition hover:bg-surface hover:text-danger"
                >
                  <X size={10} weight="bold" />
                </button>
              )}
            </span>
          ))}
        </div>
        {accountName ? (
          <AccountsCard ctx={cardCtx} bare />
        ) : (
          <ServiceCard id={id} bot={holders.find((h) => h !== LEAD) ?? null} ctx={cardCtx} bare />
        )}
      </div>
    </div>
  );
}

/**
 * Every service: the ones set up on the Connectors page, to drag onto a bot (or the lead) or to pick
 * and then tap a card (on a phone, where nothing drags), then the rest of the catalog, to connect in
 * one click.
 */
function ServiceTray({
  services,
  users,
  setKeys,
  onClose,
  onPick,
  className = "",
}: {
  services: Connector[];
  users: Record<string, number>;
  setKeys: Set<string> | null;
  onClose: () => void;
  /** Picked with a tap or a click: the next card tapped on the map gets it. */
  onPick: (id: string) => void;
  className?: string;
}) {
  const t = useT();
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // One click each; a service that needs a folder (Obsidian's vault) is set up on the Connectors page.
  const more = CATALOG.filter((item) => !item.folder && !services.some((c) => (c.brand ?? catalogFor(c)?.brand) === item.brand));
  const connect = async (brand: string) => {
    const item = CATALOG.find((i) => i.brand === brand);
    if (!item || busy) return;
    const win = item.signin ? openSignInWindow() : null; // opened on the click, or it's blocked
    setBusy(brand);
    setProblem(null);
    try {
      const before = (await api.getServices()).connectors;
      const { connectors } = await api.addService({ name: item.name, brand: item.brand, transport: item.transport, url: item.url, command: item.command, keys: item.keys });
      window.dispatchEvent(new Event(CONNECTORS_CHANGED));
      const added = connectors.find((c) => !before.some((b) => b.id === c.id));
      if (added && item.signin) await signInToService(added.id, win);
    } catch (e) {
      win?.close();
      setProblem(e instanceof Error ? e.message : t("Couldn't connect {service}", { service: item.name }));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className={`anim-in ${className} overflow-hidden rounded-xl border border-line bg-surface/95 shadow-[0_12px_32px_-22px_rgba(14,27,44,0.45)] backdrop-blur`}>
      <div className="flex items-center gap-2 py-1.5 pl-3 pr-1.5">
        <Plug size={15} className="text-muted-foreground" />
        <span className="flex-1 text-[11.5px] font-semibold">{t("Services")}</span>
        <span className="text-[10px] text-faint">{services.length + more.length}</span>
        <button type="button" onClick={onClose} aria-label={t("Close services")} className="grid size-7 place-items-center rounded-md text-muted-foreground transition hover:bg-surface-2 hover:text-ink">
          <X size={13} weight="bold" />
        </button>
      </div>
      <div className="max-h-[min(420px,55dvh)] overflow-y-auto border-t border-line">
        {services.length ? (
          <>
            <p className="px-3 pt-2 text-[10px] font-medium text-muted-foreground">{t("Connected")}</p>
            <p className="px-3 text-[10px] text-faint">
              <span className="max-md:hidden">{t("Drag one onto a bot or the lead, or click it and then a card.")}</span>
              <span className="md:hidden">{t("Tap one, then tap a bot or the lead.")}</span>
            </p>
            <ul className="space-y-0.5 p-1.5">
              {services.map((c) => {
                const lacking = stillNeeds(c, setKeys);
                const n = users[c.id] ?? 0;
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData(SERVICE_DRAG, c.id);
                        e.dataTransfer.effectAllowed = "copy";
                      }}
                      onClick={() => onPick(c.id)}
                      title={t("Drag onto a bot or the lead, or click it and then a card")}
                      className="flex w-full cursor-grab items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-left transition hover:bg-surface-2 active:cursor-grabbing"
                    >
                      <ConnectorTile brand={c.brand ?? catalogFor(c)?.brand} transport={c.transport} size={28} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[11.5px] font-medium">{c.name}</span>
                        <span className={`block truncate text-[10px] ${lacking.length ? "text-[#94570f]" : "text-muted-foreground"}`}>
                          {lacking.length
                            ? t("Needs {key}", { key: lacking.join(", ") })
                            : n
                              ? n === 1
                                ? t("Used by 1 card")
                                : t("Used by {n} cards", { n })
                              : t("Not used yet")}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <p className="px-3 py-3 text-[10.5px] text-muted-foreground">{t("None connected yet. Connect one below, then drag it onto a bot.")}</p>
        )}
        {more.length > 0 && (
          <div className="border-t border-line">
            <p className="px-3 pt-2 text-[10px] font-medium text-muted-foreground">{t("Not connected yet")}</p>
            <ul className="space-y-0.5 p-1.5">
              {more.map((item) => (
                <li key={item.brand}>
                  <button
                    type="button"
                    onClick={() => connect(item.brand)}
                    disabled={busy !== null}
                    title={t("Connect {service}", { service: item.name })}
                    className="group flex w-full items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-left transition hover:bg-surface-2 disabled:opacity-60"
                  >
                    <ConnectorTile brand={item.brand} transport={item.transport} size={28} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[11.5px] font-medium">{item.name}</span>
                      <span className="block truncate text-[10px] text-muted-foreground">{t(item.does)}</span>
                    </span>
                    <span className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full border border-line px-2 text-[10px] font-medium text-muted-foreground transition group-hover:border-ink group-hover:text-ink">
                      {busy === item.brand ? (item.signin ? t("Signing in…") : t("Connecting…")) : (
                        <>
                          <Plus size={10} weight="bold" /> {t("Connect")}
                        </>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {problem && <p className="px-3 pb-2 text-[10.5px] text-danger">{problem}</p>}
        <Link
          href="/settings/connectors"
          className="flex items-center gap-1.5 border-t border-line px-3 py-2 text-[10.5px] font-medium text-muted-foreground transition hover:bg-surface-2 hover:text-ink"
        >
          <Plus size={12} weight="bold" /> {t("Another service, or tokens")}
        </Link>
      </div>
    </div>
  );
}

/** One of the map's floating tools: an icon, its name on hover. */
function ToolButton({ label, on = false, onClick, children }: { label: string; on?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={on || undefined}
      title={label}
      className={`grid size-9 place-items-center rounded-lg transition active:scale-[0.94] ${on ? "bg-ink text-white hover:bg-ink/85" : "text-muted-foreground hover:bg-surface-2 hover:text-ink"}`}
    >
      {children}
    </button>
  );
}

const NODE_TYPES = { lead: LeadNode, bot: BotNode, service: ServiceNode };
const EDGE_TYPES = { team: TeamEdge, service: ServiceEdge };
