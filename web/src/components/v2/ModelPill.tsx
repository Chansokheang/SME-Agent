"use client";

import { CaretDown, Check, OpenAiLogo } from "@phosphor-icons/react";
import { Logo } from "@/components/ui/brands";
import { loadPrefs, type Prefs, savePrefs } from "@/components/team/agents";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type ClaudeAccounts, OPENAI_COMPUTER, type OpenAIAccounts, type OpenAIModel } from "@/lib/api";
import { useT } from "@/lib/i18n";
import ModelMenu from "./ModelMenu";

type Engine = "claude" | "openai";
type T = ReturnType<typeof useT>;

const CLAUDE: { id: string; name: string; note: string }[] = [
  { id: "opus", name: "Claude Opus", note: "Most careful, for planning and code" },
  { id: "sonnet", name: "Claude Sonnet", note: "Fast and capable" },
  { id: "haiku", name: "Claude Haiku", note: "Quickest, for small jobs" },
];

/** "max" -> "Claude Max": the plan this computer's Claude login is on. */
function planName(plan: string | null, t: T): string {
  if (!plan) return t("Claude subscription");
  return `Claude ${plan.charAt(0).toUpperCase()}${plan.slice(1)}`;
}

/** The account a bot runs on, as two short lines: the plan or kind, and whose it is. */
function describe(account: string, claude: ClaudeAccounts | null, openai: OpenAIAccounts | null, t: T): { plan: string; who: string } {
  if (account === OPENAI_COMPUTER) return { plan: "ChatGPT (Codex)", who: t("This computer's Codex login") };
  if (account.startsWith("openai:")) {
    const a = openai?.accounts.find((x) => `openai:${x.id}` === account);
    return a ? { plan: a.kind === "chatgpt" ? t("ChatGPT plan") : t("OpenAI API key"), who: a.name } : { plan: "OpenAI", who: "" };
  }
  // "" is the default: the active Claude account, else this computer's own login.
  const id = account === "computer" ? null : account || claude?.active_id || null;
  const a = id ? claude?.accounts.find((x) => x.id === id) : undefined;
  if (a) return { plan: a.kind === "token" ? t("Claude subscription") : t("Claude API key"), who: a.name };
  if (!claude) return { plan: "", who: "" };
  return claude.computer.logged_in
    ? { plan: planName(claude.computer.plan, t), who: claude.computer.email ?? t("This computer's login") }
    : { plan: t("No Claude account"), who: t("Sign in under Settings") };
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
  compact = false,
}: {
  /** In a message box: the button only (the account it runs on stays in the team's Settings). */
  compact?: boolean;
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
  const t = useT();
  const [accounts, setAccounts] = useState<{
    claude: ClaudeAccounts | null;
    openai: OpenAIAccounts | null;
    /** The bot's own account ("" none: it follows the lead; for the lead, the default in Settings). */
    own: string;
    /** The lead's own account ("" the default). */
    lead: string;
    /** Every bot's own account, to find the ones left behind when the lead switches. */
    all: Record<string, string>;
    limited: Record<string, string>;
  } | null>(null);
  const [models, setModels] = useState<OpenAIModel[] | null>(null);
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // After the lead switched: the bots still set to the account it left, to move them too.
  const [left, setLeft] = useState<{ keys: string[]; who: string } | null>(null);
  const [moving, setMoving] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const [c, o, b] = await Promise.all([
      api.getClaudeAccounts().catch(() => null),
      api.getOpenAIAccounts().catch(() => null),
      api.getBotAccounts(projectId).catch(() => ({ accounts: {} as Record<string, string>, limited: {} })),
    ]);
    // An account removed since: back on the default.
    const known = (id: string) =>
      !id ||
      id === "computer" ||
      id === OPENAI_COMPUTER ||
      Boolean(c?.accounts.some((a) => a.id === id)) ||
      Boolean(o?.accounts.some((a) => `openai:${a.id}` === id));
    const own = b.accounts[bot] ?? "";
    const lead = b.accounts.lead ?? "";
    setAccounts({
      claude: c,
      openai: o,
      own: known(own) ? own : "",
      lead: known(lead) ? lead : "",
      all: b.accounts,
      limited: b.limited ?? {},
    });
  }, [projectId, bot]);

  useEffect(() => {
    let live = true;
    load().catch(() => live && setAccounts({ claude: null, openai: null, own: "", lead: "", all: {}, limited: {} }));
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

  const isLead = bot === "lead";
  // The account it runs on: its own, else the lead's (bots follow the lead), "" the default in Settings.
  const mine = accounts ? accounts.own || (isLead ? "" : accounts.lead) : "";
  const defaultId = accounts?.claude?.active_id ?? "computer";
  const engine: Engine = mine.startsWith("openai:") ? "openai" : "claude";
  const leadEngine: Engine = (accounts?.lead ?? "").startsWith("openai:") ? "openai" : "claude";
  const atLimit = accounts?.limited[mine || defaultId];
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
  const account = describe(mine, accounts?.claude ?? null, o ?? null, t);
  const claudeNow = engine === "claude" ? claude || fallback : "";
  const openaiNow = engine === "openai" ? openai : null;
  const openaiList = [{ id: "", name: t("Codex default"), note: t("Whatever Codex picks") }, ...(models ?? []).map((m) => ({ id: m.id, name: m.name || m.id, note: m.note }))];
  const shown = engine === "claude" ? (CLAUDE.find((m) => m.id === claudeNow)?.name ?? "Claude") : (openaiList.find((m) => m.id === openaiNow)?.name ?? openaiNow ?? t("Codex default"));
  // The sentence around the Settings link, in the owner's language: the link goes where {link} is.
  const noOpenAI = t("No OpenAI account yet. {link} to use these models.").split("{link}");

  const choose = async (to: Engine, id: string) => {
    setOpen(false);
    setProblem(null);
    if (to !== engine) {
      // The lead: OpenAI's account, or back on the default. A bot: back to following the lead when
      // the lead is on that provider, else that provider's account of its own.
      const target = isLead ? (to === "openai" ? openaiAccount : null) : to === leadEngine ? null : to === "openai" ? openaiAccount : defaultId;
      try {
        await api.setBotAccount(projectId, bot, target);
        window.postMessage({ type: "gagesite:stage-changed" }, window.location.origin);
        await load();
      } catch (e) {
        setProblem(e instanceof Error ? e.message : t("Couldn't switch the account"));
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
        <span className="block text-[12px] font-medium text-ink">{m.name}</span>
        {m.note && <span className="block truncate text-[11px] text-muted-foreground">{t(m.note)}</span>}
      </span>
      {on && <Check size={14} weight="bold" className="mt-1 shrink-0 text-ink" />}
    </button>
  );
  const heading = (text: string, sub: string) => (
    <p className="flex items-baseline justify-between gap-2 px-3 pb-1 pt-2 text-[10.5px] font-semibold uppercase tracking-wide text-faint">
      {text}
      <span className="truncate text-[10px] font-normal normal-case tracking-normal">{sub}</span>
    </p>
  );

  const menu = (where: string) => (
      <div
        role="menu"
        aria-label={t("{name}'s model", { name })}
        className={`absolute ${where} z-30 max-h-[min(460px,70vh)] w-[280px] overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-[0_16px_40px_-16px_rgba(15,23,42,0.35)] [animation:rise-in_140ms_ease-out]`}
      >
        {heading("Claude", engine === "claude" ? account.plan : describe("", accounts?.claude ?? null, null, t).plan)}
        {CLAUDE.map((m) => item("claude", m, m.id === claudeNow))}
        <div className="my-1 border-t border-line" />
        {heading("OpenAI", openaiAccount ? describe(openaiAccount, null, o ?? null, t).plan : "")}
        {openaiAccount ? (
          <>
            {models === null && <p className="px-3 py-1.5 text-[11.5px] text-muted-foreground">{t("Loading models…")}</p>}
            {openaiList.map((m) => item("openai", m, m.id === openaiNow))}
          </>
        ) : (
          <p className="px-3 pb-2 text-[11.5px] leading-snug text-muted-foreground">
            {noOpenAI[0]}
            <Link href="/settings" className="font-medium text-ink underline underline-offset-2">
              {t("Add one in Settings")}
            </Link>
            {noOpenAI[1]}
          </p>
        )}
      </div>
  );
  const Mark = () => (engine === "claude" ? <Logo brand="claude" size={16} /> : <Logo brand="openai" size={16} />);

  if (compact) {
    // In a message box, as the Chief's: the model's name beside its logo; the menu opens upward.
    return (
      <div ref={box} className="relative [grid-area:model]">
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={t("{name}: {model}. Change the model", { name, model: shown })}
          title={t("The model {name} works with", { name })}
          className={`inline-flex h-10 max-w-[180px] items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-medium text-ink transition hover:bg-surface-2 ${open ? "bg-surface-2" : ""}`}
        >
          <Mark />
          <span className="truncate whitespace-nowrap">{shown}</span>
        </button>
        {/* The same panel as the Chief's (ModelMenu), without reasoning: a bot's is set by Stackee. */}
        {open && (
          <ModelMenu
            anchor={box}
            provider={engine}
            model={engine === "claude" ? claudeNow : (openaiNow ?? "")}
            claude={CLAUDE.map((m) => ({ ...m, note: t(m.note) }))}
            openai={!openaiAccount ? { signedIn: false, models: [] } : models === null ? null : { signedIn: true, models: openaiList.map((m) => ({ ...m, note: m.note ? t(m.note) : "" })) }}
            onModel={(to, id) => choose(to, id)}
            footer={t("Used from its next task. Bigger models take longer and use more of your plan.")}
          />
        )}
        {problem && <p className="absolute bottom-[calc(100%+8px)] right-0 w-56 rounded-lg bg-danger-soft px-2.5 py-1.5 text-[11.5px] text-danger">{problem}</p>}
      </div>
    );
  }

  return (
    // Model: who it is beside the model button, then the account it runs on, across the full width.
    <section>
      <p className="text-[12px] font-medium text-faint">{t("Model")}</p>
      <div className="mt-1 flex items-center justify-between gap-3">
        <p className="min-w-0 truncate text-[13px] text-ink">{name}</p>
        <div ref={box} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setOpen(!open)}
            aria-haspopup="menu"
            aria-expanded={open}
            aria-label={t("{name}: {model}. Change the model", { name, model: shown })}
            className="inline-flex h-9 items-center gap-2 rounded-full bg-ink pl-3 pr-2.5 text-[12px] font-medium text-white shadow-sm transition hover:bg-ink/85 active:scale-[0.98]"
          >
            {engine === "claude" ? <Logo brand="claude" size={16} /> : <OpenAiLogo size={16} weight="bold" className="text-white" />}
            <span className="max-w-[160px] truncate">{shown}</span>
            <CaretDown size={12} weight="bold" className={`text-white/70 transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
          {open && menu("right-0 top-[calc(100%+6px)]")}
        </div>
      </div>
      <div className="mt-1 min-w-0">
        {accounts && (
          <AccountSwitch
            claude={accounts.claude}
            openai={accounts.openai}
            own={accounts.own}
            lead={isLead ? null : describe(accounts.lead, accounts.claude, o ?? null, t)}
            limited={accounts.limited}
            name={name}
            current={account}
            onPick={async (id) => {
              setProblem(null);
              setLeft(null);
              const before = mine || defaultId;
              try {
                await api.setBotAccount(projectId, bot, id);
                window.postMessage({ type: "gagesite:stage-changed" }, window.location.origin);
                await load();
              } catch (e) {
                setProblem(e instanceof Error ? e.message : t("Couldn't switch the account"));
                return;
              }
              // The lead moved: bots that follow it moved too, but bots set to the old account stay on it.
              if (isLead && (id || defaultId) !== before) {
                const keys = Object.entries(accounts.all)
                  .filter(([k, v]) => k !== "lead" && v === before)
                  .map(([k]) => k);
                if (keys.length) setLeft({ keys, who: describe(before, accounts.claude, o ?? null, t).who || t("the old account") });
              }
            }}
          />
        )}
        {atLimit !== undefined && (
          <p className="mt-0.5 text-[11.5px] text-[#94570f]">{atLimit ? t("Reached its usage limit, resets {when}.", { when: atLimit }) : t("Reached its usage limit.")}</p>
        )}
        {left && (
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-muted-foreground">
            <span>
              {left.keys.length === 1 ? t("1 bot still runs on {who}.", { who: left.who }) : t("{n} bots still run on {who}.", { n: left.keys.length, who: left.who })}
            </span>
            <button
              type="button"
              disabled={moving}
              onClick={async () => {
                setMoving(true);
                try {
                  // Back to following the lead, which is on the new account now.
                  for (const key of left.keys) await api.setBotAccount(projectId, key, null);
                  window.postMessage({ type: "gagesite:stage-changed" }, window.location.origin);
                  setLeft(null);
                  await load();
                } catch (e) {
                  setProblem(e instanceof Error ? e.message : t("Couldn't move them"));
                } finally {
                  setMoving(false);
                }
              }}
              className="font-medium text-ink underline underline-offset-2 hover:no-underline disabled:opacity-60"
            >
              {moving ? t("Moving…") : t("Move them too")}
            </button>
          </p>
        )}
        {problem && <p className="mt-0.5 text-[11.5px] text-danger">{problem}</p>}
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
  own,
  lead,
  limited,
  name,
  current,
  onPick,
}: {
  claude: ClaudeAccounts | null;
  openai: OpenAIAccounts | null;
  /** Its own account ("" none). */
  own: string;
  /** For a bot: the lead's account, which it follows when it has none of its own. Null for the lead. */
  lead: { plan: string; who: string } | null;
  /** Accounts at their usage limit: id -> when it resets. */
  limited: Record<string, string>;
  name: string;
  current: { plan: string; who: string };
  onPick: (id: string | null) => void;
}) {
  const t = useT();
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

  // The default ("" for the lead): the active Claude account, else this computer's login. A bot with
  // no account of its own follows the lead instead.
  const fallback = claude?.active_id ?? "computer";
  const now = lead ? own : own || fallback;
  type Row = { id: string; plan: string; who: string; off?: string };
  const claudeRows: Row[] = [
    ...(claude?.computer.logged_in ? [{ id: "computer", plan: planName(claude.computer.plan, t), who: claude.computer.email ?? t("This computer's login") }] : []),
    ...(claude?.accounts ?? []).map((a) => ({ id: a.id, plan: a.kind === "token" ? t("Claude subscription") : t("Claude API key"), who: a.name })),
  ];
  const openaiRows: Row[] = [
    ...(openai?.computer.logged_in ? [{ id: OPENAI_COMPUTER, plan: "ChatGPT (Codex)", who: t("This computer's Codex login") }] : []),
    ...(openai?.accounts ?? []).map((a) => ({
      id: `openai:${a.id}`,
      plan: a.kind === "chatgpt" ? t("ChatGPT plan") : t("OpenAI API key"),
      who: a.name,
      off: a.kind === "chatgpt" && a.logged_in === false ? t("Signed out") : undefined,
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
          // The lead back on the default account follows Settings again; a bot keeps the one it's given.
          onPick(!lead && r.id === fallback ? null : r.id);
        }}
        className={`flex w-full items-start gap-2.5 rounded-lg px-3 py-1.5 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${on ? "bg-surface-2" : "hover:bg-surface-2"}`}
      >
        <span className="min-w-0 flex-1">
          <span className="block break-all text-[12px] font-medium text-ink">{r.who}</span>
          <span className={`block truncate text-[11px] ${r.id in limited ? "text-[#94570f]" : "text-muted-foreground"}`}>
            {r.off ?? (r.id in limited ? (limited[r.id] ? t("At its limit · resets {when}", { when: limited[r.id] }) : t("At its limit")) : r.plan)}
            {!r.off && !(r.id in limited) && r.id === fallback && ` · ${t("default")}`}
          </span>
        </span>
        {on && <Check size={14} weight="bold" className="mt-1 shrink-0 text-ink" />}
      </button>
    );
  };
  const heading = (text: string) => <p className="px-3 pb-1 pt-2 text-[10.5px] font-semibold uppercase tracking-wide text-faint">{text}</p>;

  return (
    <div ref={box} className="relative mt-0.5">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("{name} runs on {account}. Switch the account", { name, account: current.who || current.plan })}
        className="group inline-flex max-w-full items-center gap-1 text-left text-[11.5px] text-muted-foreground transition-colors hover:text-ink"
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
          aria-label={t("{name}'s account", { name })}
          className="absolute left-0 top-[calc(100%+4px)] z-30 max-h-[min(420px,65vh)] w-[300px] overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-[0_16px_40px_-16px_rgba(15,23,42,0.35)] [animation:rise-in_140ms_ease-out]"
        >
          {lead && (
            <>
              <button
                type="button"
                role="menuitemradio"
                aria-checked={!own}
                onClick={() => {
                  setOpen(false);
                  onPick(null);
                }}
                className={`flex w-full items-start gap-2.5 rounded-lg px-3 py-1.5 text-left transition ${!own ? "bg-surface-2" : "hover:bg-surface-2"}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[12px] font-medium text-ink">{t("Same as the lead")}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {t("{account} · moves when the lead switches", { account: lead.who || lead.plan })}
                  </span>
                </span>
                {!own && <Check size={14} weight="bold" className="mt-1 shrink-0 text-ink" />}
              </button>
              <div className="my-1 border-t border-line" />
            </>
          )}
          {heading("Claude")}
          {claudeRows.length ? claudeRows.map(row) : <p className="px-3 pb-1.5 text-[11.5px] text-muted-foreground">{t("None signed in.")}</p>}
          {openaiRows.length > 0 && (
            <>
              <div className="my-1 border-t border-line" />
              {heading("OpenAI")}
              {openaiRows.map(row)}
            </>
          )}
          <div className="my-1 border-t border-line" />
          <Link href="/settings" className="block rounded-lg px-3 py-2 text-[11.5px] font-medium text-ink transition hover:bg-surface-2">
            {t("Add another account in Settings")}
          </Link>
        </div>
      )}
    </div>
  );
}

/**
 * A bot's model button in its own chat page (opened inside the team screen): it reads and saves the
 * model where the team screen keeps it (this browser's team settings), and tells the team screen.
 */
export function StoredModelPicker({ projectId, bot, name }: { projectId: string; bot: string; name: string }) {
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  useEffect(() => {
    const read = () => setPrefs(loadPrefs(projectId));
    read();
    // The team screen (or another chat) changed it.
    window.addEventListener("storage", read);
    return () => window.removeEventListener("storage", read);
  }, [projectId]);
  if (!prefs) return null;
  return (
    <ModelPicker
      compact
      projectId={projectId}
      bot={bot}
      name={name}
      claude={prefs.models[bot] ?? ""}
      openai={prefs.openai?.[bot] ?? ""}
      fallback={bot === "lead" || prefs.custom.some((c) => c.id === bot) ? "sonnet" : "opus"}
      onModel={(engine, id) => {
        const p = loadPrefs(projectId);
        let next: Prefs;
        if (engine === "claude") next = { ...p, models: { ...p.models, [bot]: id as Prefs["models"][string] } };
        else {
          const openai = { ...(p.openai ?? {}) };
          if (id) openai[bot] = id;
          else delete openai[bot];
          next = { ...p, openai };
        }
        savePrefs(projectId, next);
        setPrefs(next);
        window.parent.postMessage({ type: "gagesite:prefs-changed", projectId }, window.location.origin);
      }}
    />
  );
}
