"use client";

import { api, type LeadInfo, type Message, type ProjectDetail } from "./api";

/**
 * The teams opened (or about to be) in this tab: what their chat showed last. Opening one again draws
 * it at once from here, without the page's loader, and the board refreshes it in the background.
 */
export interface TeamSnap {
  detail: ProjectDetail;
  lead: LeadInfo | null;
  messages?: Record<string, Message[]>;
}

const snaps = new Map<string, TeamSnap>();
const loading = new Map<string, Promise<void>>();

export const teamSnap = (id: string): TeamSnap | undefined => snaps.get(id);

/** Keeps the newest of a team's data (once its detail is known). */
export function keepTeam(id: string, part: Partial<TeamSnap>) {
  const was = snaps.get(id);
  const detail = part.detail ?? was?.detail;
  if (!detail) return;
  snaps.set(id, { lead: null, ...was, ...part, detail });
}

/**
 * Starts loading a team the owner is about to open (pointing at it, pressing it): the team and its
 * lead's chat together, so the chat opens whole, in one go.
 */
export function prefetchTeam(id: string) {
  if (snaps.has(id) || loading.has(id)) return;
  const fetched = Promise.all([api.getProject(id), api.getLead(id).catch(() => null)])
    .then(([detail, lead]) => {
      if (!snaps.has(id)) snaps.set(id, { detail, lead });
    })
    .catch(() => undefined);
  // A request can hang (Stackee's server restarting mid-answer, say): never wait on it for long, or the
  // board, which waits on this load before each refresh, would stop updating for good.
  const job = Promise.race([fetched, new Promise<void>((done) => setTimeout(done, PREFETCH_WAIT))]).finally(() => {
    if (loading.get(id) === job) loading.delete(id);
  });
  loading.set(id, job);
}

/** The longest a team's refresh waits on its early load before asking for itself. */
const PREFETCH_WAIT = 5000;

/** The team's load already under way (from prefetchTeam), to wait on instead of asking twice. */
export const teamLoading = (id: string): Promise<void> | undefined => loading.get(id);
