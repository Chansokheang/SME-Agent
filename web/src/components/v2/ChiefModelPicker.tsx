"use client";

import { useEffect, useRef, useState } from "react";
import { Logo } from "@/components/ui/brands";
import { api, type ChiefEffort, type ChiefModel, type OpenAIAccounts, type OpenAIModel } from "@/lib/api";
import { useT } from "@/lib/i18n";
import ModelMenu, { type Provider } from "./ModelMenu";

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
 * The Chief's model and reasoning, picked from its chat box: a pill with the provider's own logo that opens the
 * model panel every message box shares (ModelMenu), here with how hard it thinks. Saved at once for its next
 * answer. ChatGPT runs on the ChatGPT sign-in (Settings, AI accounts).
 */
export default function ChiefModelPicker({ compact = false }: { compact?: boolean }) {
  const t = useT();
  const [model, setModel] = useState<ChiefModel>("sonnet");
  const [effort, setEffort] = useState<ChiefEffort>("medium");
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [openai, setOpenai] = useState<{ accounts: OpenAIAccounts | null; models: OpenAIModel[] } | null>(null);
  const box = useRef<HTMLDivElement>(null);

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

  // Closes on a click outside or Escape.
  useEffect(() => {
    if (!open) return;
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
  const nameOf = (id: ChiefModel) =>
    providerOf(id) === "claude"
      ? (CLAUDE.find((m) => m.id === id)?.name.replace("Claude ", "") ?? "Sonnet")
      : id === OPENAI
        ? "ChatGPT"
        : (openai?.models.find((m) => `${OPENAI}${m.id}` === id)?.name ?? id.slice(OPENAI.length));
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
        <ModelMenu
          anchor={box}
          provider={provider}
          model={provider === "claude" ? model : model.slice(OPENAI.length)}
          claude={CLAUDE.map((m) => ({ ...m, note: t(m.note) }))}
          openai={
            openai && {
              signedIn,
              models: [
                { id: "", name: t("Codex default"), note: t("Whatever Codex picks") },
                ...openai.models.map((m) => ({ id: m.id, name: m.name || m.id, note: m.note ? t(m.note) : "" })),
              ],
            }
          }
          onModel={(to, id) => save({ model: (to === "claude" ? id : `${OPENAI}${id}`) as ChiefModel })}
          efforts={efforts}
          effort={effortNow}
          onEffort={(id) => save({ effort: id as ChiefEffort })}
          who={nameOf(model)}
          footer={
            problem ??
            (provider === "openai"
              ? t("Runs on your ChatGPT sign-in. Used from its next answer.")
              : t("Used from its next answer. Bigger models and more reasoning take longer and use more of your plan."))
          }
        />
      )}
    </div>
  );
}
