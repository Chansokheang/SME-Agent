"use client";

import { Check, MagnifyingGlass } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Logo } from "@/components/ui/brands";
import { api, type ChiefEffort, type ChiefModel, type OpenAIAccounts, type OpenAIModel } from "@/lib/api";
import { useT } from "@/lib/i18n";

type Provider = "claude" | "openai";
const OPENAI = "openai:";

/** Claude's models (its aliases: always the newest of each). */
const CLAUDE: { id: ChiefModel; name: string; note: string }[] = [
  { id: "fable", name: "Claude Fable", note: "Most capable, for the hardest jobs" },
  { id: "opus", name: "Claude Opus", note: "Careful, for planning and code" },
  { id: "sonnet", name: "Claude Sonnet", note: "Fast and capable" },
  { id: "haiku", name: "Claude Haiku", note: "Quickest, for small questions" },
];

/** How hard it thinks before it answers. ChatGPT (Codex) has no Max: its top is Extra High. */
const EFFORTS: { id: ChiefEffort; name: string; claudeOnly?: boolean }[] = [
  { id: "low", name: "Low" },
  { id: "medium", name: "Medium" },
  { id: "high", name: "High" },
  { id: "xhigh", name: "Extra High" },
  { id: "max", name: "Max", claudeOnly: true },
];

const providerOf = (model: ChiefModel): Provider => (model.startsWith(OPENAI) ? "openai" : "claude");

/**
 * The Chief's model and reasoning, picked from its chat box: a pill with the provider's own logo that opens a
 * panel: providers (Claude, ChatGPT) on the left, that provider's models (searchable), and how hard it thinks.
 * Saved at once for its next answer. ChatGPT runs on the ChatGPT sign-in (Settings, AI accounts).
 */
export default function ChiefModelPicker({ compact = false }: { compact?: boolean }) {
  const t = useT();
  const [model, setModel] = useState<ChiefModel>("sonnet");
  const [effort, setEffort] = useState<ChiefEffort>("medium");
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Provider>("claude");
  const [query, setQuery] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [openai, setOpenai] = useState<{ accounts: OpenAIAccounts | null; models: OpenAIModel[] } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  // The panel's width: what fits between the pill's right edge and the chat's left edge (the chat clips it).
  const [room, setRoom] = useState(660);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api
      .getChiefSettings()
      .then((s) => {
        if (s.model) setModel(s.model);
        if (s.effort) setEffort(s.effort);
      })
      .catch(() => {});
  }, []);

  // ChatGPT's side: whether it's signed in, and its models (read when the panel first opens).
  useEffect(() => {
    if (!open || openai) return;
    Promise.all([api.getOpenAIAccounts().catch(() => null), api.getOpenAIModels().catch(() => ({ models: [] as OpenAIModel[] }))]).then(
      ([accounts, m]) => setOpenai({ accounts, models: m.models ?? [] }),
    );
  }, [open, openai]);

  // Opens on the provider in use; closes on a click outside or Escape.
  useEffect(() => {
    if (!open) return;
    setTab(providerOf(model));
    const pill = box.current?.getBoundingClientRect();
    const frame = box.current?.closest("main, section")?.getBoundingClientRect();
    if (pill) setRoom(Math.max(260, Math.min(660, pill.right - (frame?.left ?? 0) - 12, window.innerWidth - 24)));
    search.current?.focus();
    const away = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", key);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the tab follows the model only when it opens
  }, [open]);

  const save = async (change: { model?: ChiefModel; effort?: ChiefEffort }) => {
    const before = { model, effort };
    if (change.model) setModel(change.model);
    if (change.effort) setEffort(change.effort);
    setProblem(null);
    try {
      await api.saveChiefSettings(change);
    } catch (e) {
      setModel(before.model);
      setEffort(before.effort);
      setProblem(e instanceof Error ? e.message : t("Couldn't save it"));
    }
  };

  const signedIn = !!openai?.accounts && (openai.accounts.computer.logged_in || openai.accounts.accounts.length > 0);
  const openaiModels: { id: ChiefModel; name: string; note: string }[] = [
    { id: OPENAI, name: t("Codex default"), note: t("Whatever Codex picks") },
    ...(openai?.models ?? []).map((m) => ({ id: `${OPENAI}${m.id}` as ChiefModel, name: m.name || m.id, note: m.note ?? "" })),
  ];
  const nameOf = (id: ChiefModel) =>
    providerOf(id) === "claude"
      ? (CLAUDE.find((m) => m.id === id)?.name.replace("Claude ", "") ?? "Sonnet")
      : id === OPENAI
        ? "ChatGPT"
        : (openai?.models.find((m) => `${OPENAI}${m.id}` === id)?.name ?? id.slice(OPENAI.length));
  const list = tab === "claude" ? CLAUDE.map((m) => ({ ...m, note: t(m.note) })) : openaiModels;
  const q = query.trim().toLowerCase();
  const shown = list.filter((m) => `${m.name} ${m.note}`.toLowerCase().includes(q));
  const provider = providerOf(model);
  const efforts = EFFORTS.filter((e) => provider === "claude" || !e.claudeOnly);
  // ChatGPT's top is Extra High: Max shows as that there.
  const effortNow = provider === "openai" && effort === "max" ? "xhigh" : effort;
  const effortName = t(EFFORTS.find((e) => e.id === effortNow)?.name ?? "Medium");

  return (
    <div ref={box} className="relative [grid-area:model]">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={t("The model the Chief answers with")}
        className={`inline-flex h-10 max-w-[180px] items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-medium text-ink transition hover:bg-surface-2 ${open ? "bg-surface-2" : ""}`}
      >
        <Logo brand={provider} size={16} />
        <span className="truncate whitespace-nowrap">{compact ? nameOf(model) : `${nameOf(model)} ${effortName}`}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={t("Model and reasoning")}
          className="absolute bottom-full right-0 z-30 mb-2 overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_18px_48px_-18px_rgba(14,27,44,0.35)]"
          style={{ animation: "rise-in 160ms ease-out", width: room }}
        >
          {/* Three columns when there's room; else providers as a row on top, then models and reasoning. */}
          <div className={`grid ${room >= 600 ? "grid-cols-[150px_minmax(0,1fr)_180px]" : room >= 420 ? "grid-cols-[minmax(0,1fr)_160px]" : "grid-cols-1"}`}>
            {/* the providers */}
            <div className={`bg-surface-2/50 p-2 ${room >= 600 ? "border-r border-line" : "col-span-full flex gap-1 border-b border-line"}`}>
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
                  className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium transition ${room >= 600 ? "w-full" : "w-auto"} ${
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
            <div className={`p-2 ${room >= 420 ? "border-r border-line" : "border-b border-line"}`}>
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
              {tab === "openai" && openai && !signedIn ? (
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
                    const on = m.id === model;
                    return (
                      <li key={m.id}>
                        <button
                          type="button"
                          onClick={() => save({ model: m.id })}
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
            <div className="p-2">
              <p className="flex items-center justify-between gap-2 px-2.5 pb-1.5 pt-2 text-[12px] text-muted-foreground">
                <span>{t("Reasoning")}</span>
                <span className="truncate">{nameOf(model)}</span>
              </p>
              <ul className="space-y-0.5">
                {efforts.map((e) => {
                  const on = e.id === effortNow;
                  return (
                    <li key={e.id}>
                      <button
                        type="button"
                        onClick={() => save({ effort: e.id })}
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
          </div>
          <p className="border-t border-line px-4 py-2 text-[11.5px] text-muted-foreground">
            {problem ??
              (provider === "openai"
                ? t("Runs on your ChatGPT sign-in. Used from its next answer.")
                : t("Used from its next answer. Bigger models and more reasoning take longer and use more of your plan."))}
          </p>
        </div>
      )}
    </div>
  );
}
