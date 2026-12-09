import { api } from "@/lib/api";
import { type AgentView, CUSTOM_TOOLS, type CustomAgent, type Prefs, type Skill, STAGE_ICON, TOOLS } from "./agents";

/* The agent library: agents saved from any project, to add to other projects. Kept in this browser
 * for now, like the rest of the team preview.
 *
 * A saved bot is who it is (name, job, look), its instructions, tools and skills. Nothing tied to one
 * project goes with it: not its connections, approval mode, model, helpers or MCP servers (those
 * name the project's own keys). Each project sets those for its copy. */

export interface SavedAgent {
  id: string;
  name: string;
  does: string;
  color: string;
  icon: string;
  character?: string;
  /** Its instructions, added to every run in any project it joins. */
  notes?: string;
  /** Which of CUSTOM_TOOLS it may use (id -> on). */
  tools?: Record<string, boolean>;
  /** Its skills (a SKILL.md each), copied into every project it joins. */
  skills?: Skill[];
  /** The project it was saved from. */
  from?: string;
  savedAt: string;
}

/** Only what a saved bot keeps (older saved copies also carried project settings: dropped). */
function trim(a: SavedAgent): SavedAgent {
  const tools = a.tools
    ? Object.fromEntries(Object.entries(a.tools).filter(([id]) => CUSTOM_TOOLS.some((t) => t.id === id)))
    : undefined;
  return {
    id: a.id,
    name: a.name,
    does: a.does,
    color: a.color,
    icon: a.icon,
    character: a.character,
    notes: a.notes?.trim() ? a.notes : undefined,
    tools: tools && Object.keys(tools).length ? tools : undefined,
    skills: a.skills?.length ? a.skills : undefined,
    from: a.from,
    savedAt: a.savedAt,
  };
}

const KEY = "gagesite:agent-library";
const TEAM_PREFIX = "gagesite:team-preview:";
export const LIBRARY_EVENT = "gagesite:library-changed";

export function loadLibrary(): SavedAgent[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as SavedAgent[]).map(trim) : [];
  } catch {
    return [];
  }
}

function store(list: SavedAgent[]) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(list.map(trim)));
  } catch {
    /* not saved: storage blocked */
  }
  window.dispatchEvent(new Event(LIBRARY_EVENT));
  syncLibrary(list);
}

/** Tells the server who the saved bots are (name, job, images), for the lead to suggest one: nothing else goes. */
export function syncLibrary(list: SavedAgent[] = loadLibrary()) {
  api
    .saveLibraryBots(list.map((s) => ({ id: s.id, name: s.name, does: s.does, images: Boolean(s.tools?.images) })))
    .catch(() => undefined);
}

/** The tools a bot uses now, as a saved bot's tools: each of CUSTOM_TOOLS, on or off. */
function toolsNow(key: string, prefs: Prefs): Record<string, boolean> {
  const own = TOOLS[key] ?? CUSTOM_TOOLS;
  const changed = prefs.tools[key] ?? {};
  return Object.fromEntries(
    CUSTOM_TOOLS.map((t) => {
      const mine = own.find((o) => o.id === t.id);
      const fallback = t.id === "checks" && !TOOLS[key] ? Boolean(changed.code ?? false) : (mine?.on ?? false);
      return [t.id, t.required || Boolean(changed[t.id] ?? fallback)];
    }),
  );
}

/** Saves a bot from a project's team: its name and look, instructions, tools and skills only. */
export function saveToLibrary(agent: AgentView, prefs: Prefs, projectName: string): SavedAgent {
  const key = agent.stage.key;
  const saved: SavedAgent = trim({
    id: `lib-${Date.now().toString(36)}`,
    name: agent.look.name,
    does: agent.look.does,
    color: agent.look.color,
    icon: agent.custom?.icon ?? STAGE_ICON[key] ?? "sparkle",
    character: agent.custom?.character,
    notes: prefs.notes[key],
    tools: toolsNow(key, prefs),
    skills: prefs.skills?.[key],
    from: projectName,
    savedAt: new Date().toISOString(),
  });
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

/** A saved agent as a new member of a project's team, with its instructions, tools and skills. */
export function fromLibrary(
  saved: SavedAgent,
  after: string,
): { agent: Omit<CustomAgent, "id">; settings: Pick<SavedAgent, "notes" | "tools" | "skills"> } {
  return {
    agent: { name: saved.name, does: saved.does, color: saved.color, icon: saved.icon, character: saved.character, after, libraryId: saved.id },
    // The project gets its own copy of each skill (new ids), so editing one never touches the other.
    settings: {
      notes: saved.notes,
      tools: saved.tools,
      skills: saved.skills?.map((s, i) => ({ ...s, id: `skill-${Date.now().toString(36)}${i}` })),
    },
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
