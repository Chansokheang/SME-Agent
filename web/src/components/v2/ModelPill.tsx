"use client";

import { Asterisk, CaretDown, Check, OpenAiLogo } from "@phosphor-icons/react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type ClaudeAccounts, OPENAI_COMPUTER, type OpenAIAccounts, type OpenAIModel } from "@/lib/api";

type Engine = "claude" | "openai";

const CLAUDE: { id: string; name: string; note: string }[] = [
  { id: "opus", name: "Claude Opus", note: "Most careful, for planning and code" },
  { id: "sonnet", name: "Claude Sonnet", note: "Fast and capable" },
  { id: "haiku", name: "Claude Haiku", note: "Quickest, for small jobs" },
];

/** "max" -> "Claude Max": the plan this computer's Claude login is on. */
function planName(plan: string | null): string {
  if (!plan) return "Claude subscription";
  return `Claude ${plan.charAt(0).toUpperCase()}${plan.slice(1)}`;
}

/** The account a bot runs on, as two short lines: the plan or kind, and whose it is. */
function describe(account: string, claude: ClaudeAccounts | null, openai: OpenAIAccounts | null): { plan: string; who: string } {
  if (account === OPENAI_COMPUTER) return { plan: "ChatGPT (Codex)", who: "This computer's Codex login" };
  if (account.startsWith("openai:")) {
    const a = openai?.accounts.find((x) => `openai:${x.id}` === account);
    return a ? { plan: a.kind === "chatgpt" ? "ChatGPT plan" : "OpenAI API key", who: a.name } : { plan: "OpenAI", who: "" };
  }
  // "" is the default: the active Claude account, else this computer's own login.
  const id = account === "computer" ? null : account || claude?.active_id || null;
  const a = id ? claude?.accounts.find((x) => x.id === id) : undefined;
  if (a) return { plan: a.kind === "token" ? "Claude subscription" : "Claude API key", who: a.name };
  if (!claude) return { plan: "", who: "" };
  return claude.computer.logged_in
    ? { plan: planName(claude.computer.plan), who: claude.computer.email ?? "This computer's login" }
    : { plan: "No Claude account", who: "Sign in under Settings" };
}

/**
 * Details' model row for the lead or the open bot: the account it runs on (its subscription) and a
 * dark pill that picks the model. The menu lists Claude's and OpenAI's models together; picking one
 * from the other provider moves the bot to that provider's account (OpenAI: the first one signed in).
 */
export default function ModelPicker({
  projectId,
  bot,
  name,
  claude,
  openai,
  fallback,
  onModel,
}: {
  projectId: string;
  /** The bot's key, or "lead". */
  bot: string;
  name: string;
  /** The picked models ("" none): Claude's alias and OpenAI's model id. */
  claude: string;
  openai: string;
  /** The Claude model it runs on when none is picked. */
  fallback: string;
  onModel: (engine: Engine, id: string) => void;
}) {
  const [accounts, setAccounts] = useState<{ claude: ClaudeAccounts | null; openai: OpenAIAccounts | null; mine: string } | null>(null);
  const [models, setModels] = useState<OpenAIModel[] | null>(null);
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const [c, o, b] = await Promise.all([
      api.getClaudeAccounts().catch(() => null),
      api.getOpenAIAccounts().catch(() => null),
      api.getBotAccounts(projectId).catch(() => ({ accounts: {} as Record<string, string> })),
    ]);
    const mine = b.accounts[bot] ?? "";
    // An account removed since: the bot is back on the default.
    const known =
      !mine ||
      mine === "computer" ||
      mine === OPENAI_COMPUTER ||
      Boolean(c?.accounts.some((a) => a.id === mine)) ||
      Boolean(o?.accounts.some((a) => `openai:${a.id}` === mine));
    setAccounts({ claude: c, openai: o, mine: known ? mine : "" });
  }, [projectId, bot]);

  useEffect(() => {
    let live = true;
    load().catch(() => live && setAccounts({ claude: null, openai: null, mine: "" }));
    api
      .getOpenAIModels()
      .then((r) => live && setModels(r.models))
      .catch(() => live && setModels([]));
    return () => {
      live = false;
    };
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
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

  const mine = accounts?.mine ?? "";
  const engine: Engine = mine.startsWith("openai:") ? "openai" : "claude";
  // Where an OpenAI model runs: the bot's OpenAI account, else the first one that's signed in.
  const o = accounts?.openai;
  const openaiAccount =
    engine === "openai"
      ? mine
      : o?.computer.logged_in
        ? OPENAI_COMPUTER
        : (() => {
            const a = o?.accounts.find((x) => x.kind === "chatgpt" && x.logged_in) ?? o?.accounts.find((x) => x.kind === "api_key");
            return a ? `openai:${a.id}` : null;
          })();
  const account = describe(mine, accounts?.claude ?? null, o ?? null);
  const claudeNow = engine === "claude" ? claude || fallback : "";
  const openaiNow = engine === "openai" ? openai : null;
  const openaiList = [{ id: "", name: "Codex default", note: "Whatever Codex picks" }, ...(models ?? []).map((m) => ({ id: m.id, name: m.name || m.id, note: m.note }))];
  const shown = engine === "claude" ? (CLAUDE.find((m) => m.id === claudeNow)?.name ?? "Claude") : (openaiList.find((m) => m.id === openaiNow)?.name ?? openaiNow ?? "Codex default");
  const Mark = engine === "claude" ? Asterisk : OpenAiLogo;

  const choose = async (to: Engine, id: string) => {
    setOpen(false);
    setProblem(null);
    if (to !== engine) {
      try {
        await api.setBotAccount(projectId, bot, to === "openai" ? openaiAccount : null);
        window.postMessage({ type: "gagesite:stage-changed" }, window.location.origin);
        await load();
      } catch (e) {
        setProblem(e instanceof Error ? e.message : "Couldn't switch the account");
        return;
      }
    }
    onModel(to, id);
  };

  const item = (to: Engine, m: { id: string; name: string; note: string }, on: boolean) => (
    <button
      key={`${to}-${m.id || "default"}`}
      type="button"
      role="menuitemradio"
      aria-checked={on}
      onClick={() => choose(to, m.id)}
      className={`flex w-full items-start gap-2.5 rounded-lg px-3 py-1.5 text-left transition ${on ? "bg-surface-2" : "hover:bg-surface-2"}`}
    >
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-medium text-ink">{m.name}</span>
        {m.note && <span className="block truncate text-[12.5px] text-muted-foreground">{m.note}</span>}
      </span>
      {on && <Check size={14} weight="bold" className="mt-1 shrink-0 text-ink" />}
    </button>
  );
  const heading = (text: string, sub: string) => (
    <p className="flex items-baseline justify-between gap-2 px-3 pb-1 pt-2 text-[12px] font-semibold uppercase tracking-wide text-faint">
      {text}
      <span className="truncate text-[11.5px] font-normal normal-case tracking-normal">{sub}</span>
    </p>
  );

  return (
    // Model: who it is beside the model button, then the account it runs on, across the full width.
    <section>
      <p className="text-[14px] font-medium text-faint">Model</p>
      <div className="mt-1 flex items-center justify-between gap-3">
        <p className="min-w-0 truncate text-[15px] text-ink">{name}</p>
        <div ref={box} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setOpen(!open)}
            aria-haspopup="menu"
            aria-expanded={open}
            aria-label={`${name}: ${shown}. Change the model`}
            className="inline-flex h-9 items-center gap-2 rounded-full bg-ink pl-3 pr-2.5 text-[14px] font-medium text-white shadow-sm transition hover:bg-ink/85 active:scale-[0.98]"
          >
            <Mark size={16} weight="bold" className={engine === "claude" ? "text-[#e8845c]" : "text-white"} />
            <span className="max-w-[160px] truncate">{shown}</span>
            <CaretDown size={12} weight="bold" className={`text-white/70 transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
          {open && (
            <div
              role="menu"
              aria-label={`${name}'s model`}
              className="absolute right-0 top-[calc(100%+6px)] z-30 max-h-[min(460px,70vh)] w-[280px] overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-[0_16px_40px_-16px_rgba(15,23,42,0.35)] [animation:rise-in_140ms_ease-out]"
            >
              {heading("Claude", engine === "claude" ? account.plan : describe("", accounts?.claude ?? null, null).plan)}
              {CLAUDE.map((m) => item("claude", m, m.id === claudeNow))}
              <div className="my-1 border-t border-line" />
              {heading("OpenAI", openaiAccount ? describe(openaiAccount, null, o ?? null).plan : "")}
              {openaiAccount ? (
                <>
                  {models === null && <p className="px-3 py-1.5 text-[13px] text-muted-foreground">Loading models…</p>}
                  {openaiList.map((m) => item("openai", m, m.id === openaiNow))}
                </>
              ) : (
                <p className="px-3 pb-2 text-[13px] leading-snug text-muted-foreground">
                  No OpenAI account yet.{" "}
                  <Link href="/settings" className="font-medium text-ink underline underline-offset-2">
                    Add one in Settings
                  </Link>{" "}
                  to use these models.
                </p>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="mt-1 min-w-0">
        {accounts && (
          <AccountSwitch
            claude={accounts.claude}
            openai={accounts.openai}
            mine={mine}
            name={name}
            current={account}
            onPick={async (id) => {
              setProblem(null);
              try {
                await api.setBotAccount(projectId, bot, id);
                window.postMessage({ type: "gagesite:stage-changed" }, window.location.origin);
                await load();
              } catch (e) {
                setProblem(e instanceof Error ? e.message : "Couldn't switch the account");
              }
            }}
          />
        )}
        {problem && <p className="mt-0.5 text-[13px] text-danger">{problem}</p>}
      </div>
    </section>
  );
}

/**
 * The account line under the bot's name, as a button: every account signed in with Stackee (this
 * computer's Claude and Codex logins, and the Claude and OpenAI accounts added in Settings), to run
 * this bot on another one. The default account follows Settings.
 */
function AccountSwitch({
  claude,
  openai,
  mine,
  name,
  current,
  onPick,
}: {
  claude: ClaudeAccounts | null;
  openai: OpenAIAccounts | null;
  mine: string;
  name: string;
  current: { plan: string; who: string };
  onPick: (id: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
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

  // The default ("" for the bot): the active Claude account, else this computer's login.
  const fallback = claude?.active_id ?? "computer";
  const now = mine || fallback;
  type Row = { id: string; plan: string; who: string; off?: string };
  const claudeRows: Row[] = [
    ...(claude?.computer.logged_in ? [{ id: "computer", plan: planName(claude.computer.plan), who: claude.computer.email ?? "This computer's login" }] : []),
    ...(claude?.accounts ?? []).map((a) => ({ id: a.id, plan: a.kind === "token" ? "Claude subscription" : "Claude API key", who: a.name })),
  ];
  const openaiRows: Row[] = [
    ...(openai?.computer.logged_in ? [{ id: OPENAI_COMPUTER, plan: "ChatGPT (Codex)", who: "This computer's Codex login" }] : []),
    ...(openai?.accounts ?? []).map((a) => ({
      id: `openai:${a.id}`,
      plan: a.kind === "chatgpt" ? "ChatGPT plan" : "OpenAI API key",
      who: a.name,
      off: a.kind === "chatgpt" && a.logged_in === false ? "Signed out" : undefined,
    })),
  ];

  const row = (r: Row) => {
    const on = r.id === now;
    return (
      <button
        key={r.id}
        type="button"
        role="menuitemradio"
        aria-checked={on}
        disabled={Boolean(r.off)}
        onClick={() => {
          setOpen(false);
          // Back on the default account: the bot follows Settings again.
          onPick(r.id === fallback ? null : r.id);
        }}
        className={`flex w-full items-start gap-2.5 rounded-lg px-3 py-1.5 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${on ? "bg-surface-2" : "hover:bg-surface-2"}`}
      >
        <span className="min-w-0 flex-1">
          <span className="block break-all text-[14px] font-medium text-ink">{r.who}</span>
          <span className="block truncate text-[12.5px] text-muted-foreground">
            {r.off ?? r.plan}
            {r.id === fallback && " · default"}
          </span>
        </span>
        {on && <Check size={14} weight="bold" className="mt-1 shrink-0 text-ink" />}
      </button>
    );
  };
  const heading = (text: string) => <p className="px-3 pb-1 pt-2 text-[12px] font-semibold uppercase tracking-wide text-faint">{text}</p>;

  return (
    <div ref={box} className="relative mt-0.5">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${name} runs on ${current.who || current.plan}. Switch the account`}
        className="group inline-flex max-w-full items-center gap-1 text-left text-[13px] text-muted-foreground transition-colors hover:text-ink"
      >
        {/* The plan and the whole account; a long address wraps after the dot, never mid-word. */}
        <span className="min-w-0">
          <span className="whitespace-nowrap">{current.plan}</span>
          {current.who && <span className="text-faint group-hover:text-muted-foreground"> · <span className="break-words">{current.who}</span></span>}
        </span>
        <CaretDown size={11} weight="bold" className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div
          role="menu"
          aria-label={`${name}'s account`}
          className="absolute left-0 top-[calc(100%+4px)] z-30 max-h-[min(420px,65vh)] w-[300px] overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-[0_16px_40px_-16px_rgba(15,23,42,0.35)] [animation:rise-in_140ms_ease-out]"
        >
          {heading("Claude")}
          {claudeRows.length ? claudeRows.map(row) : <p className="px-3 pb-1.5 text-[13px] text-muted-foreground">None signed in.</p>}
          {openaiRows.length > 0 && (
            <>
              <div className="my-1 border-t border-line" />
              {heading("OpenAI")}
              {openaiRows.map(row)}
            </>
          )}
          <div className="my-1 border-t border-line" />
          <Link href="/settings" className="block rounded-lg px-3 py-2 text-[13.5px] font-medium text-ink transition hover:bg-surface-2">
            Add another account in Settings
          </Link>
        </div>
      )}
    </div>
  );
}
