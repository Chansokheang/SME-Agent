import { type CustomAgent, emptyCanvas, LEAD, type Prefs, wouldLoop } from "./agents";

/** The per-bot settings a team template carries, copied for each bot it adds. */
const PER_BOT = ["notes", "tools", "approval", "models", "turns", "skills", "checks", "browserSites", "imageModels"] as const;

/**
 * One bot of a template's team: the template's view cut down to that bot, its settings and the lines
 * into it, ready for mergeTeam.
 */
export function oneBot(view: Partial<Prefs>, id: string): Partial<Prefs> {
  return {
    ...view,
    custom: (view.custom ?? []).filter((c) => c?.id === id),
    canvas: {
      nodes: { [id]: view.canvas?.nodes?.[id] ?? { x: 0, y: 0 } },
      edges: (view.canvas?.edges ?? []).filter((e) => e.to === id),
    },
  };
}

/**
 * A template's team (GET /api/templates/<id>/view) added to the team as it is: its bots that aren't
 * here yet, with their settings and skills, placed to the right of the bots already on the map and
 * wired as in the template. Bots already on the team keep their own settings.
 */
export function mergeTeam(p: Prefs, view: Partial<Prefs>): { next: Prefs; added: string[] } {
  const have = new Set(p.custom.map((c) => c.id));
  const incoming = (view.custom ?? []).filter((c): c is CustomAgent => Boolean(c && typeof c.id === "string"));
  const fresh = incoming.filter((c) => !have.has(c.id));
  const ids = new Set(incoming.map((c) => c.id));

  const next: Prefs = { ...p, custom: [...p.custom, ...fresh], detached: p.detached.filter((d) => !ids.has(d)) };
  for (const field of PER_BOT) {
    const from = (view[field] ?? {}) as Record<string, unknown>;
    const to = { ...((p[field] ?? {}) as Record<string, unknown>) };
    for (const c of fresh) if (from[c.id] !== undefined) to[c.id] = from[c.id];
    (next as unknown as Record<string, unknown>)[field] = to;
  }

  // Place the template's bots that aren't on the map, to the right of the ones that are.
  const canvas = p.canvas ?? emptyCanvas();
  const theirs = Object.entries(view.canvas?.nodes ?? {}).filter(([k]) => k !== LEAD && ids.has(k));
  const missing = theirs.filter(([k]) => !canvas.nodes[k]);
  const ours = Object.entries(canvas.nodes).filter(([k]) => k !== LEAD);
  const right = ours.length ? Math.max(...ours.map(([, at]) => at.x)) + 290 : 0;
  const left = missing.length ? Math.min(...missing.map(([, at]) => at.x)) : 0;
  const shift = ours.length ? right - left : 0;
  const nodes = { ...canvas.nodes };
  for (const [k, at] of missing) nodes[k] = { x: at.x + shift, y: at.y };
  const placed = new Set(missing.map(([k]) => k));
  const edges = [...canvas.edges];
  for (const e of view.canvas?.edges ?? []) {
    if (!placed.has(e.to) || !(e.from === LEAD || nodes[e.from])) continue;
    if (edges.some((x) => x.from === e.from && x.to === e.to) || wouldLoop(edges, e.from, e.to)) continue;
    edges.push({ from: e.from, to: e.to });
  }
  next.canvas = { nodes, edges };
  return { next, added: [...fresh.map((c) => c.name), ...incoming.filter((c) => have.has(c.id) && placed.has(c.id)).map((c) => c.name)] };
}
