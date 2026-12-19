import {
  ChartLine,
  ChatsCircle,
  Envelope,
  Flask,
  Megaphone,
  Package,
  ShoppingCart,
  Sparkle,
  Binoculars,
  Browser,
  Bug,
  Calculator,
  Camera,
  Code,
  Database,
  Eye,
  FileText,
  GithubLogo,
  Gauge,
  Globe,
  ImageSquare,
  Kanban,
  Lightbulb,
  MagnifyingGlass,
  PaintBrush,
  PencilLine,
  Receipt,
  RocketLaunch,
  SealCheck,
  ShieldCheck,
  Table,
  Terminal,
  TestTube,
  HardDrives,
  Translate,
  TreeStructure,
  type Icon,
  CalendarBlank,
  UsersThree,
  Wrench,
} from "@phosphor-icons/react";
import type { StageInfo } from "@/lib/api";

/* The team view's cast: each stage as an agent, the helpers that can work under them, and the
 * choices the owner makes (kept in this browser for now: the stages still run as before). */

export type Model = "opus" | "sonnet" | "haiku";

export interface AgentLook {
  short: string;
  name: string;
  does: string;
  icon: Icon;
  color: string;
  /** The owner's bots: the character they picked. */
  character?: string;
  soft: string;
  turns: number;
}

export const AGENTS: Record<string, AgentLook> = {
  "01-scope": { short: "Scope", name: "Scope analyst", does: "agrees what to build", icon: Lightbulb, color: "#ec7a2f", soft: "#fff3e9", turns: 20 },
  "02-database": { short: "Data", name: "Data architect", does: "designs the database", icon: Database, color: "#0f9fb0", soft: "#e4f7f9", turns: 30 },
  "03-design": { short: "Design", name: "UI designer", does: "designs every page", icon: PaintBrush, color: "#d9478f", soft: "#fdecf5", turns: 80 },
  "04-build": { short: "Build", name: "Build team", does: "builds the website", icon: Code, color: "#3466e0", soft: "#e9effd", turns: 250 },
  "05-deploy": { short: "Deploy", name: "Ship Bot", does: "puts it online", icon: RocketLaunch, color: "#1c9b62", soft: "#e5f6ed", turns: 120 },
};

export function lookFor(stage: StageInfo): AgentLook {
  return AGENTS[stage.key] ?? { ...AGENTS["01-scope"], short: stage.title, name: stage.title, does: stage.description };
}

export interface Helper {
  id: string;
  name: string;
  does: string;
  icon: Icon;
  /** The agents this helper can work under. */
  stages: string[];
}

export const HELPERS: Helper[] = [
  { id: "research", name: "Market scout", does: "looks at similar businesses", icon: Binoculars, stages: ["01-scope"] },
  { id: "copy", name: "Copywriter", does: "writes headlines and page text", icon: PencilLine, stages: ["01-scope", "03-design", "04-build"] },
  { id: "seed", name: "Sample data", does: "fills the database with realistic rows", icon: Table, stages: ["02-database"] },
  { id: "photos", name: "Photo scout", does: "finds openly licensed photos", icon: ImageSquare, stages: ["03-design"] },
  { id: "a11y", name: "Accessibility", does: "contrast, labels, keyboard use", icon: Eye, stages: ["03-design", "04-build"] },
  { id: "i18n", name: "Translator", does: "Korean and English versions", icon: Translate, stages: ["04-build"] },
  { id: "security", name: "Security review", does: "logins, secrets, permissions", icon: ShieldCheck, stages: ["04-build", "05-deploy"] },
  { id: "seo", name: "SEO check", does: "titles, descriptions, sitemap", icon: MagnifyingGlass, stages: ["04-build", "05-deploy"] },
  { id: "speed", name: "Speed check", does: "page speed and image sizes", icon: Gauge, stages: ["05-deploy"] },
];

export const helperById = (id: string) => HELPERS.find((h) => h.id === id);

/** The build stage's own team: always there, so they can't be detached. */
export const BUILT_IN: Record<string, { name: string; icon: Icon; apiOnly?: boolean }[]> = {
  "04-build": [
    { name: "Advisor", icon: Kanban },
    { name: "Developer", icon: Code },
    { name: "API developer", icon: Database, apiOnly: true },
    { name: "QA", icon: Bug },
  ],
};

export interface Tool {
  id: string;
  name: string;
  does: string;
  icon: Icon;
  /** Always on for this agent (its job needs it). */
  required?: boolean;
  /** On unless the owner turns it off. */
  on: boolean;
}

/** The tools a bot of your own (or a saved bot) can use, until it has a job in the pipeline. */
export const CUSTOM_TOOLS: Tool[] = [
  { id: "files", name: "Project files", does: "read the project, write its own report", icon: FileText, required: true, on: true },
  { id: "links", name: "Read your links", does: "open pages you paste in the chat", icon: Globe, on: true },
  { id: "web", name: "Web search", does: "look things up on its own", icon: MagnifyingGlass, on: false },
  { id: "code", name: "Change code", does: "edit the website or the repository", icon: Code, on: false },
  { id: "github", name: "GitHub repository", does: "work on a repository you connect", icon: GithubLogo, on: false },
  { id: "images", name: "Generate images", does: "make pictures with OpenAI (ChatGPT plan or API key)", icon: ImageSquare, on: false },
  { id: "browser", name: "Use a browser", does: "open sites, click and fill in forms while you watch", icon: Browser, on: true },
  // Off by default, but on for a bot that changes code unless you set it (backend custom_bots.tools).
  { id: "checks", name: "Use a computer", does: "run commands, installs, builds and tests on its own Linux computer", icon: TestTube, on: false },
  // Each command waits for the owner's OK (backend server_bot.py); the servers are in Settings, Your servers.
  { id: "server", name: "Use my server", does: "run commands on your own server, each one only after your OK", icon: HardDrives, on: false },
  // Drafts only: each entry waits for the owner's Approve before it counts (backend erp_bot.py, erp.py).
  { id: "erp", name: "Use the ERP", does: "find, add and draft entries in the project's ERP; you approve each entry", icon: Calculator, on: false },
];

/** What each agent may use. Required tools mirror backend/app/stages.py; the rest are options. */
export const TOOLS: Record<string, Tool[]> = {
  "01-scope": [
    { id: "files", name: "Project files", does: "read and write its plan", icon: FileText, required: true, on: true },
    { id: "links", name: "Read your links", does: "open pages you paste in the chat", icon: Globe, on: true },
    { id: "web", name: "Web search", does: "look things up on its own", icon: MagnifyingGlass, on: false },
    { id: "browser", name: "Use a browser", does: "open your links and competitors' sites while you watch", icon: Browser, on: true },
  ],
  "02-database": [
    { id: "files", name: "Project files", does: "read the plan, write the schema", icon: FileText, required: true, on: true },
    { id: "diagram", name: "Diagram", does: "draw tables and links", icon: TreeStructure, required: true, on: true },
    { id: "web", name: "Web search", does: "look things up on its own", icon: MagnifyingGlass, on: false },
    { id: "browser", name: "Use a browser", does: "read docs and your links while you watch", icon: Browser, on: true },
  ],
  "03-design": [
    { id: "files", name: "Project files", does: "write the pages and components", icon: FileText, required: true, on: true },
    { id: "photos", name: "Photo search", does: "openly licensed photos", icon: ImageSquare, on: true },
    { id: "shots", name: "Screenshots", does: "check its own previews", icon: Camera, on: true },
    { id: "browser", name: "Use a browser", does: "look at real sites in your field before it designs", icon: Browser, on: true },
  ],
  "04-build": [
    { id: "files", name: "Project files", does: "write the website's code", icon: FileText, required: true, on: true },
    { id: "scripts", name: "Build commands", does: "install, database, typecheck, build", icon: Terminal, required: true, on: true },
    { id: "shots", name: "Screenshots", does: "QA opens each page", icon: Camera, on: true },
    { id: "web", name: "Web search", does: "look up library docs", icon: MagnifyingGlass, on: false },
    { id: "browser", name: "Use a browser", does: "click through the website it builds while you watch", icon: Browser, on: true },
    // Its own Linux computer (backend lead.COMPUTER_CAPABLE): tests and checks its build commands don't cover.
    { id: "checks", name: "Use a computer", does: "run tests and checks on its own Linux computer", icon: TestTube, on: true },
  ],
  "05-deploy": [
    { id: "files", name: "Project files", does: "fix what blocks the release", icon: FileText, required: true, on: true },
    { id: "scripts", name: "Build commands", does: "build before it goes online", icon: Terminal, required: true, on: true },
    { id: "browser", name: "Use a browser", does: "check the live website while you watch", icon: Browser, on: true },
  ],
};

/** Built-in bots with a browser of their own (backend lead.BROWSER_CAPABLE). */
export const BROWSER_BOTS = new Set(["01-scope", "02-database", "03-design", "04-build", "05-deploy"]);
/** The browsers a bot works in: the Build team's developers side by side each have their own. */
export const browserKeys = (key: string) => (key === "04-build" ? ["04-build", "04-build-api", "04-build-ui"] : [key]);

/* ---------- agents the owner adds ---------- */

export interface CustomAgent {
  id: string;
  name: string;
  does: string;
  color: string;
  icon: string;
  /** Its character (see CHARACTERS in Orb.tsx); unset: Fuzz. */
  character?: string;
  /** The agent it runs after ("" = first). */
  after: string;
  /** Added from the agent library: the saved agent it came from. */
  libraryId?: string;
}

/** The icon key of each stage's agent, for saving it to the library. */
export const STAGE_ICON: Record<string, string> = {
  "01-scope": "lightbulb",
  "02-database": "database",
  "03-design": "brush",
  "04-build": "code",
  "05-deploy": "rocket",
};

export const AGENT_ICONS: Record<string, Icon> = {
  sparkle: Sparkle,
  lightbulb: Lightbulb,
  database: Database,
  brush: PaintBrush,
  code: Code,
  rocket: RocketLaunch,
  pencil: PencilLine,
  megaphone: Megaphone,
  chart: ChartLine,
  flask: Flask,
  shield: ShieldCheck,
  search: MagnifyingGlass,
  chat: ChatsCircle,
  mail: Envelope,
  cart: ShoppingCart,
  translate: Translate,
  image: ImageSquare,
  github: GithubLogo,
  bug: Bug,
  calendar: CalendarBlank,
  people: UsersThree,
  map: TreeStructure,
  wrench: Wrench,
  verified: SealCheck,
  package: Package,
  server: HardDrives,
  receipt: Receipt,
};

export const AGENT_COLORS = ["#7c5cf0", "#e0a21b", "#0c8a8a", "#e2533c", "#5b6cff", "#c2410c", "#0f766e", "#9333ea"];

/** Ready-made agents to start from. */
export const AGENT_TEMPLATES: Omit<CustomAgent, "id" | "after">[] = [
  { name: "Content writer", does: "writes every page's text", color: "#7c5cf0", icon: "pencil", character: "sprout" },
  { name: "SEO specialist", does: "makes pages easy to find", color: "#e0a21b", icon: "search", character: "pebble" },
  { name: "Test engineer", does: "tests every flow end to end", color: "#e2533c", icon: "flask", character: "bolt" },
  { name: "Launch marketer", does: "plans the launch posts", color: "#c2410c", icon: "megaphone", character: "fuzz" },
  { name: "Analytics", does: "sets up visitor stats", color: "#0c8a8a", icon: "chart", character: "wisp" },
  { name: "Support bot", does: "answers customers' questions", color: "#5b6cff", icon: "chat", character: "mochi" },
];

export function customLook(agent: CustomAgent): AgentLook {
  return {
    short: agent.name.split(/\s+/)[0] || "Agent",
    name: agent.name,
    does: agent.does || "a new agent",
    icon: AGENT_ICONS[agent.icon] ?? Sparkle,
    color: agent.color,
    character: agent.character,
    soft: `${agent.color}17`,
    turns: 60,
  };
}

export const DEFAULT_HELPERS: Record<string, string[]> = { "03-design": ["photos"] };

/**
 * An MCP server a bot can use: a remote one by its URL, or a local one started by a command.
 * Secrets never live here: `keyName` names a project key that holds the token.
 */
export interface McpServer {
  id: string;
  name: string;
  transport: "http" | "sse" | "stdio";
  url?: string;
  command?: string;
  /** Older copies: one project key. Read with mcpKeys(). */
  keyName?: string;
  /** Names of the project keys that hold its tokens. The values themselves are never kept here. */
  keys?: string[];
  enabled: boolean;
}

/** The project keys an MCP server needs (names only). */
export const mcpKeys = (s: McpServer): string[] => s.keys ?? (s.keyName ? [s.keyName] : []);

/** Can the server be used: off, ready, or waiting for project keys that aren't set. */
export function mcpState(s: McpServer, setKeys: Set<string> | null): { state: "off" | "ready" | "needs_key" | "unknown"; missing: string[] } {
  if (!s.enabled) return { state: "off", missing: [] };
  const need = mcpKeys(s);
  if (!need.length) return { state: "ready", missing: [] };
  if (!setKeys) return { state: "unknown", missing: [] };
  const missing = need.filter((k) => !setKeys.has(k));
  return { state: missing.length ? "needs_key" : "ready", missing };
}

/** A Claude Code skill a bot can use: a SKILL.md (its name, when to use it, and the steps). */
export interface Skill {
  id: string;
  /** lower-case-with-dashes, as in the SKILL.md front matter. */
  name: string;
  description: string;
  /** The whole SKILL.md, front matter included. */
  body: string;
  enabled: boolean;
}

/** Skills Stackee gives a bot by default (backend: bot_skills.BUILT_IN). The owner can turn each off. */
export interface BuiltInSkill {
  id: string;
  name: string;
  description: string;
  source: string;
}
const GPT_TASTE: BuiltInSkill = {
  id: "gpt-taste",
  name: "gpt-taste",
  description: "Motion: hover physics, one scroll moment on marketing pages, quiet on tools and forms.",
  source: "gpt-taste",
};
const SCALE: BuiltInSkill = {
  id: "enterprise-scale",
  name: "enterprise-scale",
  description: "Compact, enterprise-grade sizes: 14-16px text, tight spacing, real tables with pagination.",
  source: "Stackee",
};
const ACCESSIBLE: BuiltInSkill = {
  id: "accessible-ui",
  name: "accessible-ui",
  description: "Everyone can use it: contrast, visible focus, real labels, 44px tap targets, readable forms.",
  source: "Stackee",
};
const PRODUCT_UI: BuiltInSkill = {
  id: "enterprise-product-ui",
  name: "enterprise-product-ui",
  description: "Software products look shipped: a full app shell, busy realistic data, one icon set, Linear-level detail.",
  source: "Stackee",
};
const HUMAN_CRAFT: BuiltInSkill = {
  id: "human-craft",
  name: "human-craft",
  description: "Studies real, well-made sites first, then designs one memorable idea with no AI-slop patterns and the visitor's needs first.",
  source: "Stackee",
};

/** A bot you made that may change code follows this (backend bot_skills.CUSTOM_BUILT_IN); you can turn it off. */
export const SECURE_CODING: BuiltInSkill = {
  id: "secure-coding",
  name: "secure-coding",
  description: "Code it writes checks who may do what, validates input, handles errors without leaking details, and keeps secrets out.",
  source: "Stackee",
};

/** Stackee's own skills on a bot: its stage's, or for a bot you made, secure-coding while "Change code" is on. */
export function builtInSkillsFor(key: string, custom: boolean, codeOn: boolean): BuiltInSkill[] {
  return BUILT_IN_SKILLS[key] ?? (custom && codeOn ? [SECURE_CODING] : []);
}

export const BUILT_IN_SKILLS: Record<string, BuiltInSkill[]> = {
  "01-scope": [
    {
      id: "what-can-go-wrong",
      name: "what-can-go-wrong",
      description: "Walks every flow for cancellations, no-shows, full days, duplicates and refunds.",
      source: "Stackee",
    },
    {
      id: "personal-data",
      name: "personal-data",
      description: "Notices personal details, payments and marketing, and plans a privacy page and consent.",
      source: "Stackee",
    },
  ],
  "02-database": [
    {
      id: "design-review",
      name: "design-review",
      description: "Checks the design before it's ready: no duplicates, unique fields, money and time, deletes.",
      source: "Stackee",
    },
    {
      id: "protect-personal-data",
      name: "protect-personal-data",
      description: "Keeps less: no card numbers or plain passwords, sensitive details apart, consent recorded.",
      source: "Stackee",
    },
  ],
  "03-design": [GPT_TASTE, SCALE, ACCESSIBLE, PRODUCT_UI, HUMAN_CRAFT],
  "04-build": [
    GPT_TASTE,
    SCALE,
    {
      id: "apple-design",
      name: "apple-design",
      description: "How it feels: instant presses, springs without bounce, physical dragging, comfort settings.",
      source: "Emil Kowalski, MIT",
    },
    ACCESSIBLE,
    PRODUCT_UI,
    HUMAN_CRAFT,
    {
      id: "secure-by-default",
      name: "secure-by-default",
      description: "The server checks who may do what, validates every input, and keeps secrets out of the page.",
      source: "Stackee",
    },
    {
      id: "fix-reported-bugs",
      name: "fix-reported-bugs",
      description: "For a reported bug: makes it happen first, finds the cause, fixes it small, then shows it's gone.",
      source: "Stackee",
    },
  ],
  "05-deploy": [
    {
      id: "launch-checklist",
      name: "launch-checklist",
      description: "Before going online: no sample text, real details, working forms, titles and a 404 page.",
      source: "Stackee",
    },
    {
      id: "safe-recovery",
      name: "safe-recovery",
      description: "Fixes a failed launch one cause at a time, and never risks the live data.",
      source: "Stackee",
    },
  ],
};

export interface Prefs {
  helpers: Record<string, string[]>;
  models: Record<string, Model>;
  /** The OpenAI model per bot, used when it runs on an OpenAI account (Codex). Unset: Codex's default. */
  openai?: Record<string, string>;
  turns: Record<string, number>;
  notes: Record<string, string>;
  tools: Record<string, Record<string, boolean>>;
  /** Agents the owner added. */
  custom: CustomAgent[];
  /** Agents taken off the team (stage keys or added agents' ids): they can be attached again. */
  detached: string[];
  /**
   * What each agent waits for before it starts (agent keys). Unset means the step just before
   * it; an empty list means it starts right away, side by side with the others.
   */
  needs: Record<string, string[]>;
  /** The OpenAI account ("openai:<id>") each bot makes images with. Unset: chosen for it (backend image_tool.choose). */
  imageAccounts?: Record<string, string>;
  /** The OpenAI image model each bot uses, always through OpenAI's API. Unset: the newest open to its account. */
  imageModels?: Record<string, string>;
  /** Skills from the owner's library (ids) each bot doesn't use. Unset: it uses every one that's on. */
  libraryOff?: Record<string, string[]>;
  /** The sites each bot may open with its browser ("Use a browser"); unset or empty: any site. */
  browserSites?: Record<string, string[]>;
  /** The commands each bot may run ("Run checks"): tests, type check, lint, build. None: it runs nothing. */
  checks?: Record<string, string[]>;
  /** Older teams: the MCP servers each bot kept itself. Moved to connectors (the server does it). */
  mcp: Record<string, McpServer[]>;
  /** The connectors (ids, set up on the Connections page) attached to each bot. */
  connectors?: Record<string, string[]>;
  /** Where each connector (by id) sits on the team map, once the owner moved it. Unset: placed beside the team. */
  servicePos?: Record<string, { x: number; y: number }>;
  /** The skills installed on each bot. */
  skills: Record<string, Skill[]>;
  /** Built-in skills the owner turned off, per bot (BUILT_IN_SKILLS ids). */
  skillsOff?: Record<string, string[]>;
  /** The team as the owner laid it out: which bots are on it, where, and who hands work to whom. */
  canvas: Canvas | null;
  /** Whether a bot's finished work waits for the owner's approval (the default) or is approved by the lead. */
  approval: Record<string, Approval>;
  /** How the lead runs the team: follow the wiring, decide itself, or both. */
  leadMode?: "sequence" | "lead" | "both";
}

export type Approval = "ask" | "auto";

/** The lead's own node on the canvas. */
export const LEAD = "lead";

export interface Canvas {
  /** Where each bot (and the lead) sits. A bot is on the team when it has a place here. */
  nodes: Record<string, { x: number; y: number }>;
  /** Work handed on: from the lead or a bot, to the bot that starts once it's done. */
  edges: { from: string; to: string }[];
}

export const emptyCanvas = (): Canvas => ({ nodes: { [LEAD]: { x: 0, y: 0 } }, edges: [] });

/** Stackee's usual team: the five built-in bots, one after another. Only when the owner asks for it. */
export function usualTeam(): Canvas {
  const keys = Object.keys(AGENTS);
  return {
    nodes: { [LEAD]: { x: 0, y: 0 }, ...Object.fromEntries(keys.map((k, i) => [k, { x: (i - 2) * 290, y: 260 }])) },
    edges: keys.map((k, i) => ({ from: i === 0 ? LEAD : keys[i - 1], to: k })),
  };
}

/** True when connecting `from` → `to` would make a loop (`to` already leads back to `from`). */
export function wouldLoop(edges: Canvas["edges"], from: string, to: string): boolean {
  if (from === to) return true;
  const seen = new Set<string>();
  const stack = [to];
  while (stack.length) {
    const at = stack.pop()!;
    if (at === from) return true;
    if (seen.has(at)) continue;
    seen.add(at);
    for (const e of edges) if (e.from === at) stack.push(e.to);
  }
  return false;
}

/**
 * The lead's plan from the canvas: a bot starts once every bot connected into it is done, so its
 * step is one more than the latest of them. A bot the lead can't reach isn't connected yet.
 */
export function planCanvas(keys: string[], edges: Canvas["edges"]): Record<string, { needs: string[]; wave: number; connected: boolean }> {
  const plan: Record<string, { needs: string[]; wave: number; connected: boolean }> = {};
  const into = (k: string) => edges.filter((e) => e.to === k).map((e) => e.from);
  const visit = (k: string, trail: string[]): number => {
    if (plan[k]) return plan[k].wave;
    if (trail.includes(k)) return 0;
    const from = into(k).filter((f) => f === LEAD || keys.includes(f));
    const waves = from.map((f) => (f === LEAD ? 0 : visit(f, [...trail, k])));
    const connected = from.some((f) => f === LEAD || plan[f]?.connected);
    plan[k] = { needs: from.filter((f) => f !== LEAD), wave: connected ? 1 + Math.max(0, ...waves) : 0, connected };
    return plan[k].wave;
  };
  keys.forEach((k) => visit(k, []));
  return plan;
}

export const emptyPrefs = (): Prefs => ({
  helpers: DEFAULT_HELPERS,
  models: {},
  turns: {},
  notes: {},
  tools: {},
  custom: [],
  detached: [],
  needs: {},
  mcp: {},
  skills: {},
  canvas: null,
  approval: {},
});

const storeKey = (id: string) => `gagesite:team-preview:${id}`;

export function loadPrefs(id: string): Prefs {
  try {
    const raw = window.localStorage.getItem(storeKey(id));
    if (raw) return { ...emptyPrefs(), ...(JSON.parse(raw) as Partial<Prefs>) };
  } catch {
    /* private window or blocked storage: start from the defaults */
  }
  return emptyPrefs();
}

export function savePrefs(id: string, prefs: Prefs) {
  try {
    window.localStorage.setItem(storeKey(id), JSON.stringify(prefs));
  } catch {
    /* not saved: the view still works for this visit */
  }
}

export type AgentState = "working" | "your_turn" | "done" | "waiting" | "skipped" | "new" | "idle";

export const STATE_LABEL: Record<AgentState, string> = {
  working: "Working",
  your_turn: "Your turn",
  done: "Done",
  waiting: "Waiting",
  skipped: "Skipped",
  new: "Not wired yet",
  idle: "Ready",
};

export interface AgentView {
  /** For an added agent, a stand-in stage (no page of its own). */
  stage: StageInfo;
  custom?: CustomAgent;
  look: AgentLook;
  state: AgentState;
  /** Short lines for the card's log, oldest first. */
  log: string[];
  /** The label on the agent's line, e.g. "+12 tasks" or "3 replies". */
  badge: string | null;
  /** The start of its last reply, shown as a speech bubble. */
  said?: string;
  /** The agents it waits for, all on the team and before it. */
  needs: string[];
  /** Its step: agents in the same step can work side by side. */
  wave: number;
  /** On the canvas with a path from the lead: the lead can hand it work. */
  connected?: boolean;
}

/**
 * The plan the lead follows: each agent starts when the agents it needs are done, so agents
 * that need nothing from each other share a step and can work side by side. An agent can only
 * wait for agents placed before it, so the plan never loops.
 */
export function planWaves(keys: string[], needs: Record<string, string[]>): { needs: string[]; wave: number }[] {
  const waveOf: Record<string, number> = {};
  return keys.map((key, i) => {
    const earlier = keys.slice(0, i);
    // Unset: wait for the whole step before it (every agent sharing the previous agent's step).
    const chosen = needs[key] ?? (i > 0 ? earlier.filter((k) => waveOf[k] === waveOf[earlier[i - 1]]) : []);
    const resolved = chosen.filter((k) => earlier.includes(k));
    const wave = 1 + Math.max(0, ...resolved.map((k) => waveOf[k] ?? 0));
    waveOf[key] = wave;
    return { needs: resolved, wave };
  });
}

/** "A", "A and B", "A, B and C" (`and`: the word in the owner's language). */
export function joinNames(names: string[], and = "and"): string {
  if (names.length < 2) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} ${and} ${names[names.length - 1]}`;
}

/**
 * The built-in bots' names inside text the server wrote (the lead's fixed lines, task notes), in the
 * owner's language: `t` gives each name's translation. An @tag keeps its name, so it still matches.
 */
export function localNames(text: string, t: (text: string) => string): string {
  if (!text) return text;
  let out = text;
  for (const name of [...Object.values(AGENTS).map((a) => a.name), "Stackee lead"]) {
    const local = t(name);
    if (local === name || !out.includes(name)) continue;
    // Whole names only (not inside a longer English word), and never right after "@".
    const parts = out.split(name);
    out = parts.reduce((done, next, i) => {
      if (i === 0) return next;
      const before = done.slice(-1);
      const after = next.slice(0, 1);
      const whole = before !== "@" && !/[A-Za-z0-9_]/.test(before) && !/[A-Za-z0-9_]/.test(after);
      return done + (whole ? local : name) + next;
    }, "");
    // "Scope analyst and UI designer" (the lead joins names in English): the joining word too.
    if (t("and") !== "and") out = out.split(`${local} and `).join(`${local} ${t("and")} `);
  }
  return out;
}

/** The first readable line of a chat message, without Markdown marks. */
export function firstLine(text: string, max = 46): string {
  const line =
    text
      .split("\n")
      .map((l) => l.replace(/[#>*_`|]/g, "").replace(/^\s*[-\d.]+\s+/, "").trim())
      .find((l) => l.length > 3) ?? "";
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

export function shortDate(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** Placeholder in a log line, replaced by the agent the stage runs after once the team is ordered. */
export const AFTER = "\u0000after";
