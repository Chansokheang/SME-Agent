"use client";

import { useEffect, useState } from "react";
import { api, type OwnerAsk } from "@/lib/api";

/**
 * What the lead waits on the owner for, for one bot (lead.py asks): the one place every screen reads a
 * team's open questions from, so the chat, the details panel and the bot's work page say the same thing.
 * Off (null) outside a team, where the page's own file is all there is.
 */
export function useLeadAsk(projectId: string | undefined, bot: string | undefined, on: boolean): OwnerAsk | null | undefined {
  const [asks, setAsks] = useState<OwnerAsk[] | null>(null);
  useEffect(() => {
    if (!on || !projectId) return;
    let live = true;
    const load = () =>
      api
        .getLead(projectId)
        .then((info) => live && setAsks(info.asks ?? []))
        .catch(() => undefined);
    load();
    const timer = window.setInterval(load, 8000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [projectId, on]);
  if (!on) return undefined;
  if (!asks) return undefined; // not loaded yet
  return asks.find((a) => a.bot === bot) ?? null;
}
