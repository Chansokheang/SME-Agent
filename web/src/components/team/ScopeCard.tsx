"use client";

import {
  ArrowsOut,
  Bell,
  CalendarBlank,
  CalendarCheck,
  CaretDown,
  ChartBar,
  ChatCircle,
  CheckCircle,
  CreditCard,
  Envelope,
  ForkKnife,
  Gear,
  Globe,
  Images,
  ListChecks,
  LockSimple,
  MagnifyingGlass,
  MapPin,
  Phone,
  PlugsConnected,
  ShoppingCart,
  Star,
  UserCircle,
  XCircle,
  type Icon,
} from "@phosphor-icons/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, type Scope } from "@/lib/api";

/** An icon for a feature from the words in its name (first match wins). */
const ICONS: [RegExp, Icon][] = [
  [/cancel|refund/i, XCircle],
  [/remind|notif|alert/i, Bell],
  [/email|mail|newsletter/i, Envelope],
  [/calendar|schedule|availab|opening hours|closed day/i, CalendarBlank],
  [/book|reserv|appointment/i, CalendarCheck],
  [/pay|checkout|deposit|invoice|price/i, CreditCard],
  [/order|cart|shop|product|store/i, ShoppingCart],
  [/menu|food|dish|drink/i, ForkKnife],
  [/photo|gallery|image|picture/i, Images],
  [/review|rating|testimonial/i, Star],
  [/map|location|direction|address/i, MapPin],
  [/call|phone|contact/i, Phone],
  [/chat|message|enquir|inquir|ask/i, ChatCircle],
  [/search|filter|find/i, MagnifyingGlass],
  [/login|log in|account|sign|member|profile/i, UserCircle],
  [/report|stat|dashboard|analytic/i, ChartBar],
  [/staff|admin|manage|list|track/i, ListChecks],
  [/setting|rule|hour/i, Gear],
  [/privacy|secur|permission/i, LockSimple],
  [/language|translat|seo/i, Globe],
];

function iconFor(name: string): Icon {
  return ICONS.find(([re]) => re.test(name))?.[1] ?? CheckCircle;
}

/**
 * The plan in brief, under the lead's message about the Scope analyst's work: what the site will do
 * (the features in the plan, the must-haves first) and what it works with. Read from the plan as it
 * is now, so it follows each new draft.
 */
export default function ScopeCard({ projectId, onOpen }: { projectId: string; onOpen?: () => void }) {
  const [scope, setScope] = useState<Scope | null>(null);
  const [later, setLater] = useState(false);
  const card = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    api
      .getScope(projectId)
      .then((a) => live && setScope(a.data))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [projectId]);

  // The card arrives after the chat scrolled to its end: keep the end in view if you were there.
  useLayoutEffect(() => {
    let box = card.current?.parentElement ?? null;
    while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
    const added = card.current?.offsetHeight ?? 0;
    if (box && box.scrollHeight - box.scrollTop - box.clientHeight < added + 160) box.scrollTop = box.scrollHeight;
  }, [scope]);

  if (!scope || scope.features.length === 0) return null;
  const now = scope.features.filter((f) => f.priority === "must");
  const rest = scope.features.filter((f) => f.priority !== "must");
  const first = now.length ? now : rest;
  const more = now.length ? rest : [];
  const title = scope.business.name || scope.site_type || "Your website";
  const row = (f: Scope["features"][number]) => {
    const Mark = iconFor(f.name);
    return (
      <li key={f.id || f.name} className="flex items-center gap-3 px-3.5 py-2" title={f.description || undefined}>
        <Mark size={18} className="shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate text-[12.5px] text-ink">{f.name}</span>
      </li>
    );
  };

  return (
    <div ref={card} className="mt-3 max-w-[420px] overflow-hidden rounded-xl border border-line bg-surface text-left shadow-[0_6px_20px_-14px_rgba(15,23,42,0.35)]">
      <span className="flex items-center gap-2.5 border-b border-line px-3.5 py-2.5">
        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-[#ec7a2f] text-[10px] font-bold uppercase text-white">
          {title.slice(0, 1)}
        </span>
        <span className="min-w-0 truncate text-[12.5px] font-semibold capitalize text-ink">{title}</span>
        <span className="shrink-0 text-[11.5px] text-muted-foreground">{scope.status === "ready" ? "plan" : "draft plan"}</span>
        {onOpen && (
          <button
            type="button"
            onClick={onOpen}
            className="ml-auto inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-[11.5px] font-medium text-muted-foreground transition hover:bg-surface-2 hover:text-ink"
          >
            <ArrowsOut size={12} weight="bold" /> Full plan
          </button>
        )}
      </span>
      <ul className="py-1">{first.map(row)}</ul>
      {more.length > 0 && (
        <>
          <button
            type="button"
            onClick={() => setLater(!later)}
            aria-expanded={later}
            className="flex w-full items-center gap-1.5 border-t border-line px-3.5 py-2 text-[11.5px] font-medium text-muted-foreground transition hover:text-ink"
          >
            <CaretDown size={12} weight="bold" className={`transition-transform ${later ? "rotate-180" : ""}`} />
            {later ? "Hide" : `${more.length} more for later`}
          </button>
          {later && <ul className="pb-1 opacity-80">{more.map(row)}</ul>}
        </>
      )}
      {scope.integrations.length > 0 && (
        <span className="flex flex-wrap items-center gap-1.5 border-t border-line px-3.5 py-2.5">
          <PlugsConnected size={15} className="mr-0.5 text-muted-foreground" />
          {scope.integrations.map((i) => (
            <span key={i} className="max-w-full truncate rounded-full bg-surface-2 px-2.5 py-0.5 text-[11px] text-ink" title={i}>
              {i.replace(/\s*\(.*\)\s*$/, "")}
            </span>
          ))}
        </span>
      )}
    </div>
  );
}
