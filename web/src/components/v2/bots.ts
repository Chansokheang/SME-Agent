"use client";

import { useEffect, useState } from "react";
import { api, type ProjectBot } from "@/lib/api";
import type { SavedAgent } from "@/components/team/library";
import { tr } from "@/lib/i18n";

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

/** One request per bot, however often it's asked (React runs effects twice in development). */
const opening = new Map<string, Promise<{ project_id: string; bot: string }>>();

/**
 * A bot's own workspace (made the first time it runs on its own), for its page and for the Chief when it
 * passes the bot a task: a saved bot or one made in a project, else a bot that already has a workspace.
 */
export function openSolo(id: string, library: SavedAgent[]): Promise<{ project_id: string; bot: string }> {
  if (!opening.has(id))
    opening.set(
      id,
      findSoloBot(id, library)
        .then(async (bot) => {
          if (!bot) {
            // Taken out of the library or its project, but its own workspace is still here: use that.
            const chat = (await api.soloChats()).find((c) => c.bot_id === id);
            if (chat) return { project_id: chat.project_id, bot: id };
            throw new Error(tr("That bot isn't in your Bots or projects any more."));
          }
          return api.openSoloBot({
            bot_id: bot.id,
            name: bot.name,
            does: bot.does,
            color: bot.color,
            icon: bot.icon,
            notes: bot.notes,
            tools: bot.tools,
            skills: bot.skills,
          });
        })
        .catch((e) => {
          opening.delete(id);
          throw e;
        }),
    );
  return opening.get(id)!;
}
