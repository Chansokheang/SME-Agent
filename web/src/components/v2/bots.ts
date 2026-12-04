"use client";

import { useEffect, useState } from "react";
import { api, type ProjectBot } from "@/lib/api";
import type { SavedAgent } from "@/components/team/library";

/** A bot that can run on its own: one saved to Bots, or one made in a project. */
export interface SoloSource {
  id: string;
  name: string;
  does: string;
  color: string;
  icon: string;
  notes?: string;
  tools?: Record<string, boolean>;
  skills?: { name: string; description: string; body: string; enabled: boolean }[];
  /** The project it was made in, when it isn't a saved bot. */
  project?: string;
}

let cache: ProjectBot[] | null = null;
let loading: Promise<ProjectBot[]> | null = null;

function projectBots(): Promise<ProjectBot[]> {
  if (!loading)
    loading = api
      .listProjectBots()
      .then((list) => (cache = list))
      .catch((e) => {
        loading = null;
        throw e;
      });
  return loading;
}

const fromSaved = (s: SavedAgent): SoloSource => ({
  id: s.id,
  name: s.name,
  does: s.does,
  color: s.color,
  icon: s.icon,
  notes: s.notes,
  tools: s.tools,
  skills: s.skills?.map((k) => ({ name: k.name, description: k.description, body: k.body, enabled: k.enabled })),
});

/** Saved bots first, then each bot made in a project (latest project first), one per name. */
function merge(library: SavedAgent[], made: ProjectBot[]): SoloSource[] {
  const seen = new Set<string>();
  const out: SoloSource[] = [];
  for (const b of [...library.map(fromSaved), ...made]) {
    const name = b.name.trim().toLowerCase();
    if (seen.has(name)) continue;
    seen.add(name);
    out.push(b);
  }
  return out;
}

/** Every bot that can run on its own, for the Bots list. */
export function useSoloBots(library: SavedAgent[]): SoloSource[] {
  const [made, setMade] = useState<ProjectBot[]>(cache ?? []);
  useEffect(() => {
    let live = true;
    projectBots()
      .then((list) => live && setMade(list))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return merge(library, made);
}

/** One bot by id: a saved one, else one made in a project. */
export async function findSoloBot(id: string, library: SavedAgent[]): Promise<SoloSource | null> {
  const saved = library.find((b) => b.id === id);
  if (saved) return fromSaved(saved);
  return (await projectBots()).find((b) => b.id === id) ?? null;
}
