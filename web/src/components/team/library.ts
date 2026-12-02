import { type AgentView, type CustomAgent, type McpServer, type Model, type Prefs, STAGE_ICON } from "./agents";

/* The agent library: agents saved from any project, to add to other projects. Kept in this browser
 * for now, like the rest of the team preview. */

export interface SavedAgent {
  id: string;
  name: string;
  does: string;
  color: string;
  icon: string;
  model?: Model;
  turns?: number;
  notes?: string;
  helpers?: string[];
  tools?: Record<string, boolean>;
  mcp?: McpServer[];
  /** The project it was saved from. */
  from?: string;
  savedAt: string;
}

const KEY = "gagesite:agent-library";
const TEAM_PREFIX = "gagesite:team-preview:";
export const LIBRARY_EVENT = "gagesite:library-changed";

export function loadLibrary(): SavedAgent[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as SavedAgent[]) : [];
  } catch {
    return [];
  }
}

function store(list: SavedAgent[]) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* not saved: storage blocked */
  }
  window.dispatchEvent(new Event(LIBRARY_EVENT));
}

/** Saves an agent with its settings from a project's team; returns the saved copy. */
export function saveToLibrary(agent: AgentView, prefs: Prefs, projectName: string): SavedAgent {
  const key = agent.stage.key;
  const saved: SavedAgent = {
    id: `lib-${Date.now().toString(36)}`,
    name: agent.look.name,
    does: agent.look.does,
    color: agent.look.color,
    icon: agent.custom?.icon ?? STAGE_ICON[key] ?? "sparkle",
    model: prefs.models[key],
    turns: prefs.turns[key],
    notes: prefs.notes[key],
    helpers: prefs.helpers[key],
    tools: prefs.tools[key],
    mcp: prefs.mcp[key],
    from: projectName,
    savedAt: new Date().toISOString(),
  };
  store([saved, ...loadLibrary().filter((a) => !(a.name === saved.name && a.from === saved.from))]);
  return saved;
}

export function addToLibrary(agent: Omit<SavedAgent, "id" | "savedAt">): SavedAgent {
  const saved = { ...agent, id: `lib-${Date.now().toString(36)}`, savedAt: new Date().toISOString() };
  store([saved, ...loadLibrary()]);
  return saved;
}

/** Changes a saved bot in place. */
export function updateInLibrary(id: string, change: Partial<SavedAgent>) {
  store(loadLibrary().map((a) => (a.id === id ? { ...a, ...change } : a)));
}

export function removeFromLibrary(id: string) {
  store(loadLibrary().filter((a) => a.id !== id));
}

/** A saved agent as a new member of a project's team, with its settings. */
export function fromLibrary(saved: SavedAgent, after: string): { agent: Omit<CustomAgent, "id">; settings: Partial<SavedAgent> } {
  return {
    agent: { name: saved.name, does: saved.does, color: saved.color, icon: saved.icon, after, libraryId: saved.id },
    settings: { model: saved.model, turns: saved.turns, notes: saved.notes, helpers: saved.helpers, tools: saved.tools, mcp: saved.mcp },
  };
}

/** How many projects (in this browser) use each saved agent. */
export function libraryUsage(): Record<string, number> {
  const counts: Record<string, number> = {};
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key?.startsWith(TEAM_PREFIX)) continue;
      const prefs = JSON.parse(window.localStorage.getItem(key) ?? "{}") as Partial<Prefs>;
      const used = new Set((prefs.custom ?? []).map((c) => c.libraryId).filter(Boolean) as string[]);
      for (const id of used) counts[id] = (counts[id] ?? 0) + 1;
    }
  } catch {
    /* storage blocked */
  }
  return counts;
}
