"use client";

import { Check, MagnifyingGlass } from "@phosphor-icons/react";
import Link from "next/link";
import { type RefObject, useEffect, useRef, useState } from "react";
import { Logo } from "@/components/ui/brands";
import { useT } from "@/lib/i18n";

export type Provider = "claude" | "openai";
export interface MenuModel {
  id: string;
  name: string;
  note: string;
}

/**
 * The model panel every message box opens from its model pill (the Chief's, the lead's and each bot's): providers
 * (Claude, ChatGPT) on the left, that provider's models (searchable), and, where it can be set, how hard it thinks.
 * It sits above the pill and fits between the pill's right edge and the chat's left edge.
 */
export default function ModelMenu({
  anchor,
  provider,
  model,
  claude,
  openai,
  onModel,
  efforts,
  effort,
  onEffort,
  footer,
  who,
}: {
  /** The pill's box: the panel opens above it, right-aligned. */
  anchor: RefObject<HTMLElement | null>;
  /** The provider in use, and its model ("" on ChatGPT: whatever Codex picks). */
  provider: Provider;
  model: string;
  claude: MenuModel[];
  /** ChatGPT's side: null while it loads; not signed in shows the way to sign in. */
  openai: { signedIn: boolean; models: MenuModel[] } | null;
  onModel: (provider: Provider, id: string) => void;
  /** How hard it thinks (the Chief only): the third column. */
  efforts?: { id: string; name: string }[];
  effort?: string;
  onEffort?: (id: string) => void;
  /** The line at the foot of the panel. */
  footer: string;
  /** Whose model it is, over the reasoning column. */
  who?: string;
}) {
  const t = useT();
  const [tab, setTab] = useState<Provider>(provider);
  const [query, setQuery] = useState("");
  const [room, setRoom] = useState(660);
  const search = useRef<HTMLInputElement>(null);

  // Once, as it opens: its width, and the search box focused.
  const reasoning = Boolean(efforts);
  useEffect(() => {
    const pill = anchor.current?.getBoundingClientRect();
    const frame = anchor.current?.closest("main, section")?.getBoundingClientRect();
    const widest = reasoning ? 660 : 480;
    if (pill) setRoom(Math.max(260, Math.min(widest, pill.right - (frame?.left ?? 0) - 12, window.innerWidth - 24)));
    search.current?.focus();
  }, [anchor, reasoning]);

  const list = tab === "claude" ? claude : openai?.models ?? [];
  const q = query.trim().toLowerCase();
  const shown = list.filter((m) => `${m.name} ${m.note}`.toLowerCase().includes(q));
  const threeCols = efforts ? room >= 600 : room >= 420;
  const twoCols = efforts && room >= 420 && !threeCols;
  const grid = efforts
    ? threeCols
      ? "grid-cols-[150px_minmax(0,1fr)_180px]"
      : twoCols
        ? "grid-cols-[minmax(0,1fr)_160px]"
        : "grid-cols-1"
    : threeCols
      ? "grid-cols-[150px_minmax(0,1fr)]"
      : "grid-cols-1";

  return (
    <div
      role="dialog"
      aria-label={t("Model and reasoning")}
      className="absolute bottom-full right-0 z-30 mb-2 max-h-[min(560px,calc(100dvh-96px))] overflow-y-auto overscroll-contain rounded-2xl border border-line bg-surface text-left shadow-[0_18px_48px_-18px_rgba(14,27,44,0.35)]"
      style={{ animation: "rise-in 160ms ease-out", width: room }}
    >
      {/* Columns when there's room; else providers as a row on top, then the models (and reasoning). */}
      <div className={`grid ${grid}`}>
        {/* the providers */}
        <div className={`bg-surface-2/50 p-2 ${threeCols ? "border-r border-line" : "col-span-full flex gap-1 border-b border-line"}`}>
          {(
            [
              ["claude", "Claude"],
              ["openai", "ChatGPT"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setQuery("");
              }}
              aria-pressed={tab === id}
              className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium transition ${threeCols ? "w-full" : "w-auto"} ${
                tab === id ? "bg-surface text-ink shadow-xs ring-1 ring-line" : "text-muted-foreground hover:bg-surface hover:text-ink"
              }`}
            >
              <Logo brand={id} size={18} />
              <span className="flex-1">{label}</span>
              {provider === id && <span className="size-1.5 rounded-full bg-emerald-500" aria-label={t("In use")} />}
            </button>
          ))}
        </div>

        {/* that provider's models */}
        <div className={`p-2 ${efforts && (threeCols || twoCols) ? "border-r border-line" : efforts ? "border-b border-line" : ""}`}>
          <label className="mb-1 flex items-center gap-2 rounded-lg px-2.5 py-2 text-muted-foreground">
            <MagnifyingGlass size={15} />
            <input
              ref={search}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("Search models...")}
              className="w-full bg-transparent text-[13px] text-ink outline-none placeholder:text-faint"
            />
          </label>
          {tab === "openai" && openai && !openai.signedIn ? (
            <div className="px-2.5 py-3 text-[12.5px] leading-relaxed text-muted-foreground">
              <p>{t("ChatGPT isn't signed in on Stackee yet.")}</p>
              <Link href="/settings" className="mt-2 inline-flex font-medium text-ink underline underline-offset-2">
                {t("Sign in under Settings, AI accounts")}
              </Link>
            </div>
          ) : tab === "openai" && !openai ? (
            <p className="px-2.5 py-3 text-[12px] text-muted-foreground">{t("Loading...")}</p>
          ) : (
            <ul className="max-h-[300px] space-y-0.5 overflow-y-auto">
              {shown.map((m) => {
                const on = tab === provider && m.id === model;
                return (
                  <li key={m.id || "default"}>
                    <button
                      type="button"
                      onClick={() => onModel(tab, m.id)}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-surface-2 ${on ? "bg-surface-2" : ""}`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium text-ink">{m.name}</span>
                        {m.note && <span className="block truncate text-[11.5px] text-muted-foreground">{m.note}</span>}
                      </span>
                      {on && <Check size={15} weight="bold" className="shrink-0 text-ink" />}
                    </button>
                  </li>
                );
              })}
              {!shown.length && <li className="px-2.5 py-3 text-[12px] text-muted-foreground">{t("No model matches.")}</li>}
            </ul>
          )}
        </div>

        {/* how hard it thinks */}
        {efforts && (
          <div className="p-2">
            <p className="flex items-center justify-between gap-2 px-2.5 pb-1.5 pt-2 text-[12px] text-muted-foreground">
              <span>{t("Reasoning")}</span>
              {who && <span className="truncate">{who}</span>}
            </p>
            <ul className="space-y-0.5">
              {efforts.map((e) => {
                const on = e.id === effort;
                return (
                  <li key={e.id}>
                    <button
                      type="button"
                      onClick={() => onEffort?.(e.id)}
                      className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] text-ink transition hover:bg-surface-2 ${on ? "bg-surface-2" : ""}`}
                    >
                      <span className="flex-1">{t(e.name)}</span>
                      {e.id === "medium" && !on && <span className="text-[11px] text-faint">{t("Default")}</span>}
                      {on && <Check size={15} weight="bold" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
      <p className="border-t border-line px-4 py-2 text-[11.5px] text-muted-foreground">{footer}</p>
    </div>
  );
}
