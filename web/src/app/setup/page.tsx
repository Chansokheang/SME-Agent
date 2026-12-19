"use client";

import {
  ArrowLeft,
  ArrowRight,
  ArrowSquareOut,
  Check,
  CircleNotch,
  Code,
  Copy,
  Lightbulb,
  OpenAiLogo,
  PlugsConnected,
  Sparkle,
} from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import Logo from "@/components/Logo";
import { LanguagePicker } from "@/components/LanguageSwitch";
import { ConnectCatalog } from "@/components/connectors/ConnectorsPanel";
import { CHIEF_DRAFT } from "@/components/v2/ChiefChat";
import { CATALOG, type CatalogItem } from "@/components/connectors/catalog";
import { type Brand, BrandTile, Logo as BrandLogo } from "@/components/ui/brands";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import ClaudeSignIn from "@/components/settings/ClaudeSignIn";
import { btn } from "@/components/ui/kit";
import { api, type ClaudeAccounts, type Connector, type GitHubAccount, type OpenAIAccounts, type OpenAILogin } from "@/lib/api";
import { gsap, MOTION_OK, useGSAP } from "@/lib/gsap";
import { useT } from "@/lib/i18n";

/** The services this page offers, from the Connections page's own list. */
const item = (brand: string) => CATALOG.find((c) => c.brand === brand) as CatalogItem;

/** The plan name as the CLI gives it ("max", "pro"), as people write it. */
const planName = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

/** A service is ready when its tokens are set, and it's signed in if it signs in. */
function ready(list: Connector[] | null, brand: string): boolean {
  // The catalog's keys, not the row's: a service added before its keys were known lists none of them.
  const need = CATALOG.find((c) => c.brand === brand)?.keys;
  return !!list?.some(
    (c) => c.brand === brand && (need?.length ? need : c.keys).every((k) => c.set.includes(k)) && (!c.signin || c.signed_in),
  );
}

type StepKey = "ai" | "github" | "tools" | "goal";
/** The steps in order. Before them, a short welcome; after the last, the Chief's chat. */
const STEPS: StepKey[] = ["ai", "github", "tools", "goal"];
/** The services most owners start with; the rest of the catalog is one click away. */
const SUGGESTED = ["email", "notion", "slack", "vercel"];
/** Ideas for the first project, as the owner might say them. */
const IDEAS = [
  "A website for my business",
  "A team that fixes bugs in my GitHub code",
  "Answer customer emails every morning",
  "A weekly report of my sales",
];

/**
 * Setup, once, after signing in and before the Chief's chat: a welcome, then the AI accounts bots run on
 * (this computer's Claude or Codex login, or a new one), GitHub, the services bots can use, and what to make
 * first. Every step can be skipped and changed later in Settings. On a wide screen a dark panel on the right
 * shows the team so far, filling in as each step is done; a card there opens its step again. What the owner
 * wants to make first waits in the Chief's message box, so the first screen after setup isn't empty.
 */
export default function SetupPage() {
  const t = useT();
  const router = useRouter();
  const [claude, setClaude] = useState<ClaudeAccounts | null>(null);
  const [openai, setOpenai] = useState<OpenAIAccounts | null>(null);
  const [services, setServices] = useState<Connector[] | null>(null);
  const [github, setGithub] = useState<GitHubAccount | null>(null);
  const [connecting, setConnecting] = useState<CatalogItem | null>(null);
  const [skipped, setSkipped] = useState<Partial<Record<StepKey, boolean>>>({});
  const [goal, setGoal] = useState("");
  // -1: the welcome; else an index into STEPS.
  const [at, setAt] = useState(-1);
  const [leaving, setLeaving] = useState(false);
  const stage = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    api.getClaudeAccounts().then(setClaude).catch(() => undefined);
    api.getOpenAIAccounts().then(setOpenai).catch(() => undefined);
    api.getServices().then((r) => setServices(r.connectors)).catch(() => setServices([]));
    api.getGitHubAccount().then(setGithub).catch(() => setGithub({ connected: false }));
  }, []);
  useEffect(load, [load]);

  // Each screen's parts rise in one after another; with reduced motion they're simply there.
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        gsap.from("[data-rise]", { y: 16, opacity: 0, duration: 0.55, ease: "power3.out", stagger: 0.06 });
      });
      return () => mm.revert();
    },
    { scope: stage, dependencies: [at] },
  );

  const finish = async () => {
    setLeaving(true);
    if (goal.trim()) sessionStorage.setItem(CHIEF_DRAFT, goal.trim());
    await api.setSetup(true).catch(() => undefined);
    router.replace("/");
  };

  const claudeOn = !!(claude?.computer.logged_in || claude?.accounts.length);
  const codexOn = !!(openai?.computer.logged_in || openai?.accounts.length);
  // Saved in setup itself: an account only a project holds isn't one bots can use.
  const githubReady = !!github?.connected && !github.from_project;
  const tools = CATALOG.filter((c, i) => CATALOG.findIndex((o) => o.brand === c.brand) === i && ready(services, c.brand));
  const done: Record<StepKey, boolean> = { ai: claudeOn || codexOn, github: githubReady, tools: tools.length > 0, goal: !!goal.trim() };

  const key = at >= 0 ? STEPS[at] : undefined;
  const last = at === STEPS.length - 1;
  const next = () => (last ? finish() : setAt((n) => n + 1));
  const skipStep = () => {
    if (key) setSkipped((s) => ({ ...s, [key]: true }));
    next();
  };

  const meta: Record<StepKey, { icon: React.ReactNode; label: string; title: string; hint: string }> = {
    ai: {
      icon: <Sparkle size={18} weight="fill" />,
      label: t("AI"),
      title: t("Choose the AI your bots run on"),
      hint: claude?.hosted
        ? t("Bots need a Claude or ChatGPT plan. Sign in with your own: Stackee runs on it, never on anyone else's.")
        : t("Bots need a Claude or ChatGPT plan. Stackee uses the one signed in on this computer."),
    },
    github: {
      icon: <Code size={18} weight="bold" />,
      label: "GitHub",
      title: t("Connect GitHub"),
      hint: t("Bots save code and read issues in your GitHub account. Each project picks its own repository later."),
    },
    tools: {
      icon: <PlugsConnected size={18} weight="bold" />,
      label: t("Tools"),
      title: t("Pick the tools your bots can use"),
      hint: t("Connect the services you already work with. Bots ask before they send or change anything."),
    },
    goal: {
      icon: <Lightbulb size={18} weight="fill" />,
      label: t("First project"),
      title: t("What would you like to make first?"),
      hint: t("Say it in your own words. The Chief reads it, asks what it needs, and sets up a team for it."),
    },
  };

  const aiDetail = [
    claudeOn && (claude?.computer.plan ? `Claude ${planName(claude.computer.plan)}` : "Claude"),
    codexOn && "ChatGPT",
  ]
    .filter(Boolean)
    .join(" + ");
  const cards: { step: StepKey; detail: string }[] = [
    { step: "ai", detail: aiDetail },
    { step: "github", detail: github?.login ? `@${github.login}` : "" },
    { step: "tools", detail: tools.map((c) => c.name).join(", ") },
    { step: "goal", detail: goal.trim() },
  ];

  return (
    <main className="flex min-h-[100dvh] w-full max-w-full flex-col overflow-x-clip bg-canvas">
      <header className="flex h-16 shrink-0 items-center gap-4 px-5 sm:px-8">
        <span className="flex items-center gap-2.5">
          <Logo size={28} />
          <span className="text-[14px] font-semibold tracking-tight text-ink">Stackee</span>
        </span>
        <span className="flex-1" />
        <button type="button" onClick={finish} disabled={leaving} className="text-[12.5px] font-medium text-muted-foreground transition hover:text-ink">
          {last ? t("Finish later") : t("Skip setup")}
        </button>
      </header>

      <div className="grid flex-1 lg:grid-cols-[minmax(0,1fr)_minmax(380px,0.8fr)]">
        <div ref={stage} className="flex justify-center px-5 pb-16 pt-4 sm:px-10 sm:pt-[8vh]">
          <div className="w-full max-w-[560px]">
            {key ? (
              <>
                <Steps at={at} labels={STEPS.map((s) => meta[s].label)} done={STEPS.map((s) => done[s])} onOpen={setAt} />
                <section key={key} className="mt-10">
                  <span data-rise className="grid size-11 place-items-center rounded-2xl bg-ink text-white">
                    {meta[key].icon}
                  </span>
                  <h1 data-rise className="mt-5 text-[clamp(1.6rem,2.6vw,2.25rem)] font-semibold leading-[1.12] tracking-[-0.02em] text-ink">
                    {meta[key].title}
                  </h1>
                  <p data-rise className="mt-3 max-w-[480px] text-[14.5px] leading-relaxed text-muted-foreground">
                    {meta[key].hint}
                  </p>

                  <div data-rise className="mt-7">
                    {key === "ai" && (
                      <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
                        <ClaudeRow data={claude} onChange={setClaude} />
                        <CodexRow data={openai} onChange={setOpenai} />
                      </div>
                    )}
                    {key === "github" && (
                      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
                        <GitHubRow account={github} onChange={setGithub} />
                      </div>
                    )}
                    {key === "tools" && <ToolPicker list={services} onConnect={setConnecting} />}
                    {key === "goal" && <GoalPicker value={goal} onChange={setGoal} />}
                  </div>
                </section>

                <footer data-rise className="mt-9 flex items-center gap-2">
                  <button type="button" onClick={() => setAt((n) => n - 1)} className={`${btn.ghost} -ml-3`}>
                    <ArrowLeft size={14} weight="bold" /> {t("Back")}
                  </button>
                  <span className="flex-1" />
                  {!done[key] && !last && (
                    <button type="button" onClick={skipStep} className={btn.ghost}>
                      {t("Skip for now")}
                    </button>
                  )}
                  <button type="button" onClick={next} disabled={(!done[key] && !last) || leaving} className={btn.primary}>
                    {leaving && <CircleNotch size={14} className="animate-spin" />}
                    {last ? t("Start with the Chief") : t("Continue")} <ArrowRight size={14} weight="bold" />
                  </button>
                </footer>
              </>
            ) : (
              <Welcome labels={STEPS.map((s) => ({ icon: meta[s].icon, label: meta[s].label, line: meta[s].title }))} onStart={() => setAt(0)} />
            )}
          </div>
        </div>

        <TeamPanel
          cards={cards.map((c, i) => ({
            ...c,
            icon: meta[c.step].icon,
            label: meta[c.step].label,
            state: done[c.step] ? "done" : at === i ? "now" : skipped[c.step] ? "skipped" : "later",
          }))}
          onOpen={(i) => setAt(i)}
        />
      </div>

      {connecting && (
        <Dialog open onOpenChange={(o) => !o && setConnecting(null)}>
          <DialogContent className="max-h-[min(720px,calc(100vh-2rem))] gap-0 overflow-y-auto p-0 sm:max-w-[520px]">
            <ConnectCatalog
              item={connecting}
              onDone={(list) => {
                setServices(list);
                setConnecting(null);
              }}
            />
          </DialogContent>
        </Dialog>
      )}
    </main>
  );
}

/** The first screen: what setup is for, the four steps it takes, the language, and the way in. */
function Welcome({ labels, onStart }: { labels: { icon: React.ReactNode; label: string; line: string }[]; onStart: () => void }) {
  const t = useT();
  return (
    <section>
      <h1 data-rise className="text-[clamp(1.9rem,3.2vw,2.75rem)] font-semibold leading-[1.08] tracking-[-0.025em] text-ink">
        {t("Set up your AI team")}
      </h1>
      <p data-rise className="mt-4 max-w-[460px] text-[15px] leading-relaxed text-muted-foreground">
        {t("Four short steps, about 3 minutes. Skip any of them: everything can be changed later in Settings.")}
      </p>
      <ol data-rise className="mt-8 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
        {labels.map((s) => (
          <li key={s.label} className="flex items-center gap-3.5 px-5 py-3.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-surface-2 text-ink">{s.icon}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13.5px] font-medium text-ink">{s.label}</span>
              <span className="block truncate text-[12px] text-muted-foreground">{s.line}</span>
            </span>
          </li>
        ))}
      </ol>
      <div data-rise className="mt-6 flex items-center gap-3">
        <span className="text-[12.5px] font-medium text-muted-foreground">{t("Language")}</span>
        <div className="w-44">
          <LanguagePicker />
        </div>
      </div>
      <button data-rise type="button" onClick={onStart} className={`${btn.primary} mt-9 h-11 px-6 text-[14px]`}>
        {t("Start setup")} <ArrowRight size={15} weight="bold" />
      </button>
    </section>
  );
}

/** Where the owner is: each step by name, done ones ticked; a step already seen opens again with a click. */
function Steps({ at, labels, done, onOpen }: { at: number; labels: string[]; done: boolean[]; onOpen: (i: number) => void }) {
  const t = useT();
  return (
    <nav aria-label={t("Setup steps")}>
      <ol className="flex items-center gap-1.5">
        {labels.map((label, i) => {
          const now = i === at;
          // Done: green. Passed without doing it (skipped): grey. This one: part filled.
          const fill = done[i] ? "bg-emerald-500" : i < at ? "bg-line-strong" : "bg-ink";
          return (
            <li key={label} className="flex min-w-0 flex-1 flex-col gap-2">
              <span className="relative h-1 overflow-hidden rounded-full bg-line">
                <span
                  className={`absolute inset-y-0 left-0 rounded-full transition-[width,background-color] duration-500 ease-out ${fill}`}
                  style={{ width: done[i] || i < at ? "100%" : now ? "45%" : "0%" }}
                />
              </span>
              <button
                type="button"
                onClick={() => onOpen(i)}
                aria-current={now ? "step" : undefined}
                className={`flex min-w-0 items-center gap-1 truncate text-left text-[11.5px] transition ${
                  now ? "font-semibold text-ink" : "font-medium text-muted-foreground hover:text-ink"
                }`}
              >
                {done[i] && <Check size={11} weight="bold" className="shrink-0 text-emerald-600" />}
                <span className="truncate">{label}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

type CardState = "done" | "now" | "skipped" | "later";

/**
 * The right side on a wide screen: the team being put together, one card per step. A card turns green with
 * what was set up (the plan, the GitHub name, the tools, the first project) as its step is done, with a small
 * lift so the change is seen. Hidden on narrow screens, where the step names at the top do the same job.
 */
function TeamPanel({ cards, onOpen }: { cards: { label: string; icon: React.ReactNode; detail: string; state: CardState }[]; onOpen: (i: number) => void }) {
  const t = useT();
  const panel = useRef<HTMLElement>(null);
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        gsap.from("[data-card]", { y: 28, opacity: 0, duration: 0.7, ease: "power3.out", stagger: 0.08, delay: 0.15 });
      });
      return () => mm.revert();
    },
    { scope: panel },
  );
  return (
    <aside
      ref={panel}
      aria-label={t("Your team so far")}
      className="relative m-3 ml-0 hidden self-start overflow-hidden rounded-[28px] bg-[#0e0f11] lg:sticky lg:top-3 lg:block lg:h-[calc(100dvh-4.75rem)]"
    >
      {/* Light that drifts slowly behind the cards. */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -left-24 top-[-10%] size-[520px] rounded-full bg-[radial-gradient(circle,rgba(255,138,92,0.22),transparent_62%)] blur-2xl [animation:setup-drift_18s_ease-in-out_infinite_alternate] motion-reduce:[animation:none]" />
        <div className="absolute -right-32 bottom-[-15%] size-[560px] rounded-full bg-[radial-gradient(circle,rgba(84,132,255,0.18),transparent_60%)] blur-2xl [animation:setup-drift_22s_ease-in-out_infinite_alternate-reverse] motion-reduce:[animation:none]" />
      </div>
      <div className="relative flex h-full flex-col justify-center px-10 py-12 xl:px-14">
        <p className="text-[12px] font-medium text-white/50">{t("Your team so far")}</p>
        <h2 className="mt-2 max-w-[420px] text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] text-white">
          {t("Everything your bots need, in one place.")}
        </h2>
        <ul className="mt-9 space-y-2.5">
          {cards.map((c, i) => (
            <TeamCard key={c.label} {...c} onOpen={() => onOpen(i)} />
          ))}
        </ul>
        <p className="mt-8 text-[12px] leading-relaxed text-white/45">{t("All of it can be changed later in Settings.")}</p>
      </div>
    </aside>
  );
}

function TeamCard({ label, icon, detail, state, onOpen }: { label: string; icon: React.ReactNode; detail: string; state: CardState; onOpen: () => void }) {
  const t = useT();
  const card = useRef<HTMLLIElement>(null);
  const was = useRef(state);
  // Just done: a small lift and a glow, once.
  useGSAP(
    () => {
      if (state === "done" && was.current !== "done") {
        const mm = gsap.matchMedia();
        mm.add(MOTION_OK, () => {
          gsap.fromTo(card.current, { scale: 0.97 }, { scale: 1, duration: 0.6, ease: "back.out(2)" });
        });
      }
      was.current = state;
    },
    { dependencies: [state] },
  );
  const line =
    state === "done" ? detail || t("Set up") : state === "now" ? t("Setting up now") : state === "skipped" ? t("Skipped for now") : t("Not set up yet");
  return (
    <li ref={card} data-card>
      <button
        type="button"
        onClick={onOpen}
        className={`group flex w-full items-center gap-3.5 rounded-2xl border px-4 py-3.5 text-left backdrop-blur-sm transition-[background-color,border-color,transform] duration-300 hover:-translate-y-0.5 ${
          state === "done"
            ? "border-emerald-400/25 bg-emerald-400/[0.08]"
            : state === "now"
              ? "border-white/25 bg-white/[0.09]"
              : "border-white/[0.08] bg-white/[0.04] hover:bg-white/[0.07]"
        }`}
      >
        <span
          className={`grid size-9 shrink-0 place-items-center rounded-xl transition-colors duration-300 ${
            state === "done" ? "bg-emerald-400 text-[#0e0f11]" : state === "now" ? "bg-white text-[#0e0f11]" : "bg-white/10 text-white/70"
          }`}
        >
          {state === "done" ? <Check size={16} weight="bold" /> : icon}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13.5px] font-medium text-white">{label}</span>
          <span className={`block truncate text-[12px] ${state === "done" ? "text-emerald-200/80" : "text-white/50"}`}>{line}</span>
        </span>
        <ArrowRight size={14} className="shrink-0 text-white/30 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:text-white/70" />
      </button>
    </li>
  );
}

/** The services bots can use: the four most owners start with, and the whole catalog behind "Show all". */
function ToolPicker({ list, onConnect }: { list: Connector[] | null; onConnect: (item: CatalogItem) => void }) {
  const t = useT();
  const [all, setAll] = useState(false);
  const rest = CATALOG.filter((c, i) => !SUGGESTED.includes(c.brand) && CATALOG.findIndex((o) => o.name === c.name) === i);
  const shown = [...SUGGESTED.map(item), ...(all ? rest : [])];
  return (
    <div>
      <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
        {shown.map((it) => (
          <ToolRow key={it.name} it={it} list={list} onConnect={onConnect} />
        ))}
      </div>
      <button type="button" onClick={() => setAll((v) => !v)} className="mt-3 text-[12.5px] font-medium text-muted-foreground underline-offset-2 transition hover:text-ink hover:underline">
        {all ? t("Show fewer") : t("Show all {n} services", { n: rest.length + SUGGESTED.length })}
      </button>
    </div>
  );
}

function ToolRow({ it, list, onConnect }: { it: CatalogItem; list: Connector[] | null; onConnect: (item: CatalogItem) => void }) {
  const t = useT();
  const on = ready(list, it.brand);
  return (
    <Row
      tile={<BrandTile brand={it.brand as Brand} size={34} />}
      name={it.name}
      line={t(it.does)}
      action={
        !list ? (
          <Pending />
        ) : on ? (
          <Connected text="Connected" />
        ) : (
          <button type="button" onClick={() => onConnect(it)} className={btn.line}>
            {t("Connect")}
          </button>
        )
      }
    />
  );
}

/** What to make first: the owner's own words, or one of the ideas to start from. */
function GoalPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const t = useT();
  return (
    <div>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={4}
        maxLength={2000}
        placeholder={t("For example: a booking page for my cafe, with a menu and opening hours")}
        aria-label={t("What would you like to make first?")}
        className="w-full resize-none rounded-2xl border border-line bg-surface px-4 py-3.5 text-[14px] leading-relaxed text-ink shadow-xs outline-none transition placeholder:text-faint focus:border-ink/40"
      />
      <p className="mt-4 text-[12px] font-medium text-muted-foreground">{t("Or start from an idea")}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {IDEAS.map((idea) => {
          const on = value.trim() === t(idea);
          return (
            <button
              key={idea}
              type="button"
              onClick={() => onChange(t(idea))}
              aria-pressed={on}
              className={`rounded-full border px-3.5 py-1.5 text-[12.5px] font-medium transition active:scale-[0.97] ${
                on ? "border-ink bg-ink text-white" : "border-line-strong bg-surface text-ink hover:bg-surface-2"
              }`}
            >
              {t(idea)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Row({ tile, name, line, action }: { tile: React.ReactNode; name: string; line: React.ReactNode; action: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 px-5 py-3">
      <span className="shrink-0">{tile}</span>
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] font-medium text-ink">{name}</p>
        <div className="text-[12px] leading-relaxed text-muted-foreground">{line}</div>
      </div>
      <div className="shrink-0">{action}</div>
    </div>
  );
}

const EngineTile = ({ bg, children }: { bg: string; children: React.ReactNode }) => (
  <span className="grid size-[34px] place-items-center rounded-[9px]" style={{ background: bg }}>
    {children}
  </span>
);

function Connected({ text }: { text: "Connected" | "Ready" }) {
  const t = useT();
  return (
    <span className="inline-flex items-center gap-1 text-[12px] font-medium text-emerald-700">
      <Check size={13} weight="bold" /> {t(text)}
    </span>
  );
}

/** Claude: this computer's Claude Code login, or a token from `claude setup-token`. */
function ClaudeRow({ data, onChange }: { data: ClaudeAccounts | null; onChange: (d: ClaudeAccounts) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const computer = data?.computer;
  const accounts = data?.accounts.length ?? 0;
  // Only shown after a click, so the server render never has to guess the computer.
  const mac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform || navigator.userAgent);
  const recheck = async () => {
    setChecking(true);
    try {
      onChange(await api.getClaudeAccounts());
    } catch {
      // the row keeps what it showed
    } finally {
      setChecking(false);
    }
  };
  const add = async () => {
    if (!token.trim()) return setError(t("Paste the token first."));
    setBusy(true);
    setError(null);
    try {
      onChange(await api.addClaudeAccount("My Claude account", token.trim()));
      setOpen(false);
      setToken("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const signedIn = computer?.logged_in
    ? [
        computer.email ? t("Signed in on this computer as {email}.", { email: computer.email }) : t("Signed in on this computer."),
        computer.plan ? t("{plan} plan", { plan: planName(computer.plan) }) : "",
      ]
        .filter(Boolean)
        .join(" ")
    : "";
  return (
    <div>
      <Row
        tile={
          <EngineTile bg="#f6ede6">
            <BrandLogo brand="claude" size={19} />
          </EngineTile>
        }
        name="Claude"
        line={
          !data
            ? t("Checking this computer...")
            : signedIn ||
              (accounts
                ? t("Accounts added: {n}", { n: accounts })
                : data.hosted
                  ? t("Sign in with your own Claude Pro or Max account.")
                  : t("Not signed in on this computer."))
        }
        action={
          !data ? (
            <Pending />
          ) : computer?.logged_in || accounts ? (
            <Connected text="Ready" />
          ) : (
            <button type="button" onClick={() => setOpen((v) => !v)} disabled={!data} className={btn.line}>
              {t("Sign in")}
            </button>
          )
        }
      />
      {open && data?.signin && (
        <div className="px-5 pb-4">
          <ClaudeSignIn
            onDone={(d) => {
              onChange(d);
              setOpen(false);
            }}
            onCancel={() => setOpen(false)}
          />
        </div>
      )}
      {open && !data?.signin && (
        <Guide
          steps={[
            <p key="terminal">
              {mac
                ? t("Open Terminal: press Cmd and Space, type Terminal, then press Return.")
                : t("Open PowerShell: press the Windows key, type PowerShell, then press Enter.")}
            </p>,
            ...(computer?.installed === false
              ? [
                  <Fragment key="install">
                    <p>{t("Install Claude Code. Paste this and press Enter:")}</p>
                    <Command text={mac ? "curl -fsSL https://claude.ai/install.sh | bash" : "irm https://claude.ai/install.ps1 | iex"} />
                  </Fragment>,
                ]
              : []),
            <Fragment key="run">
              <p>{t("Paste this and press Enter. A browser page opens: sign in to your Claude account and allow access.")}</p>
              <Command text="claude setup-token" />
            </Fragment>,
            <Fragment key="paste">
              <p>{t("The terminal then prints a long token starting with sk-ant-oat01-. Copy it and paste it here:")}</p>
              <PasteField
                value={token}
                onChange={(v) => {
                  setToken(v);
                  setError(null);
                }}
                placeholder="sk-ant-oat01-..."
                label={t("Claude token")}
                busy={busy}
                onSubmit={add}
                submit={t("Add")}
              />
              {error && <p className="text-[12px] text-danger">{error}</p>}
            </Fragment>,
          ]}
          foot={
            <p className="mt-2 text-[11px] leading-relaxed text-faint">
              {t("Kept encrypted on this computer. Already signed in to Claude Code another way?")}{" "}
              <button type="button" onClick={recheck} disabled={checking} className="font-medium text-muted-foreground underline underline-offset-2 hover:text-ink">
                {checking ? t("Checking...") : t("Check again")}
              </button>
            </p>
          }
        />
      )}
    </div>
  );
}

/** ChatGPT through the Codex CLI: this computer's login, or a sign-in with a one-time code. */
function CodexRow({ data, onChange }: { data: OpenAIAccounts | null; onChange: (d: OpenAIAccounts) => void }) {
  const t = useT();
  const [login, setLogin] = useState<OpenAILogin | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const poll = useRef<ReturnType<typeof setInterval> | null>(null);
  const stop = () => {
    if (poll.current) clearInterval(poll.current);
    poll.current = null;
  };
  useEffect(() => stop, []);

  const start = async () => {
    setError(null);
    try {
      const started = await api.startOpenAILogin("My ChatGPT account");
      setLogin(started);
      stop();
      poll.current = setInterval(async () => {
        try {
          const now = await api.getOpenAILogin(started.id);
          setLogin(now);
          if (now.status === "done") {
            stop();
            setLogin(null);
            onChange(await api.getOpenAIAccounts());
          } else if (now.status === "failed" || now.status === "cancelled") {
            stop();
            setLogin(null);
            setError(now.error ?? t("The sign-in ended. Start it again."));
          }
        } catch (e) {
          stop();
          setLogin(null);
          setError((e as Error).message);
        }
      }, 2000);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const cancel = async () => {
    stop();
    if (login) await api.cancelOpenAILogin(login.id).catch(() => null);
    setLogin(null);
  };

  const codex = data?.computer;
  const added = data?.accounts.length ?? 0;
  const on = !!(codex?.logged_in || added);
  return (
    <div>
      <Row
        tile={
          <EngineTile bg="#e9f6f1">
            <OpenAiLogo size={19} weight="fill" color="#0b6b55" />
          </EngineTile>
        }
        name="ChatGPT (Codex)"
        line={
          !data
            ? t("Checking this computer...")
            : codex?.logged_in
              ? t("Signed in on this computer.")
              : added
                ? t("Accounts added: {n}", { n: added })
                : codex?.installed
                  ? t("Not signed in on this computer.")
                  : t("Needs the Codex CLI: npm i -g @openai/codex")
        }
        action={
          !data ? (
            <Pending />
          ) : on ? (
            <Connected text="Ready" />
          ) : login ? (
            <button type="button" onClick={cancel} className={btn.line}>
              {t("Cancel")}
            </button>
          ) : (
            <button type="button" onClick={start} disabled={!data || !codex?.installed} className={btn.line}>
              {t("Sign in")}
            </button>
          )
        }
      />
      {login && (
        <div className="px-5 pb-4">
          {login.url && login.code ? (
            <div className="rounded-xl bg-surface-2 p-3.5 text-[12.5px] leading-relaxed">
              <p>{t("Open this page, sign in with ChatGPT, and enter the code below:")}</p>
              <a href={login.url} target="_blank" rel="noreferrer" className="mt-1 block break-all font-medium text-ink underline underline-offset-2">
                {login.url}
              </a>
              <div className="mt-2 flex items-center gap-2">
                <span className="rounded-md bg-surface px-2.5 py-1 font-mono text-[15px] font-semibold tracking-wider">{login.code}</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(login.code ?? "").then(() => setCopied(true));
                    window.setTimeout(() => setCopied(false), 1500);
                  }}
                  className="inline-flex items-center gap-1 text-[12px] text-muted-foreground hover:text-ink"
                >
                  {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? t("Copied") : t("Copy")}
                </button>
              </div>
              <p className="mt-2 inline-flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
                <CircleNotch size={12} className="animate-spin" /> {t("Waiting for you to finish signing in")}
              </p>
            </div>
          ) : (
            <p className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground">
              <Sparkle size={13} /> {t("Getting a sign-in code...")}
            </p>
          )}
        </div>
      )}
      {error && <p className="px-5 pb-3 text-[12px] text-danger">{error}</p>}
    </div>
  );
}

/** In a row's button spot while it's still being checked, so no button shows that may not apply. */
function Pending() {
  const t = useT();
  return <CircleNotch size={15} className="animate-spin text-faint" aria-label={t("Checking...")} />;
}

/** Numbered steps under a row, for the parts that happen outside Stackee. */
function Guide({ steps, foot }: { steps: React.ReactNode[]; foot?: React.ReactNode }) {
  return (
    <div className="px-5 pb-4">
      <ol className="space-y-3 rounded-xl bg-surface-2/60 p-4">
        {steps.map((step, i) => (
          <li key={i} className="flex gap-3">
            <span className="mt-px grid size-5 shrink-0 place-items-center rounded-full bg-surface text-[11px] font-semibold text-ink ring-1 ring-line">
              {i + 1}
            </span>
            <div className="min-w-0 flex-1 space-y-2 text-[12.5px] leading-relaxed text-muted-foreground">{step}</div>
          </li>
        ))}
      </ol>
      {foot}
    </div>
  );
}

/** A command to run, with a copy button. */
function Command({ text }: { text: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2 rounded-lg bg-ink px-3 py-2">
      <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-[12px] text-white">{text}</code>
      <button
        type="button"
        onClick={() => {
          navigator.clipboard?.writeText(text).then(() => setCopied(true));
          window.setTimeout(() => setCopied(false), 1500);
        }}
        className="inline-flex shrink-0 items-center gap-1 text-[11.5px] font-medium text-white/70 transition hover:text-white"
      >
        {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? t("Copied") : t("Copy")}
      </button>
    </div>
  );
}

/** A secret to paste, and the button that sends it. */
function PasteField({ value, onChange, placeholder, label, busy, onSubmit, submit }: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  label: string;
  busy: boolean;
  onSubmit: () => void;
  submit: string;
}) {
  const t = useT();
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <input
        type="password"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        aria-label={label}
        className="h-9 min-w-0 flex-1 rounded-md border border-line bg-surface px-3 font-mono text-[12px] text-ink outline-none focus:border-ink/40"
      />
      <button type="submit" disabled={busy || !value.trim()} className={btn.primary}>
        {busy && <CircleNotch size={14} className="animate-spin" />} {busy ? t("Checking") : submit}
      </button>
    </form>
  );
}

// GitHub's classic token page with the name and the permissions bots need already filled in.
const GITHUB_TOKEN_URL = "https://github.com/settings/tokens/new?description=Stackee&scopes=repo,read:org";

/** GitHub: a token made on GitHub's own page (filled in for the owner), checked with GitHub before it's kept. */
function GitHubRow({ account, onChange }: { account: GitHubAccount | null; onChange: (a: GitHubAccount) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saved = !!account?.connected && !account.from_project;
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      onChange(await api.saveGitHubAccount(token.trim()));
      setOpen(false);
      setToken("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <Row
        tile={<BrandTile brand="github" size={34} />}
        name="GitHub"
        line={
          !account
            ? t("Checking...")
            : saved
              ? t("Connected as @{login}.", { login: account.login ?? "" })
              : account.connected
                ? t("@{login} is connected in {project} only. Add it here so bots can use it too.", {
                    login: account.login ?? "",
                    project: account.from_project ?? "",
                  })
                : t("Issues, pull requests and code")
        }
        action={
          !account ? (
            <Pending />
          ) : saved ? (
            <Connected text="Connected" />
          ) : (
            <button type="button" onClick={() => setOpen((v) => !v)} disabled={!account} aria-expanded={open} className={btn.line}>
              {open ? t("Close") : t("Connect")}
            </button>
          )
        }
      />
      {open && (
        <Guide
          steps={[
            <Fragment key="open">
              <p>{t("Open GitHub's token page. Its name and permissions are already filled in.")}</p>
              <a href={GITHUB_TOKEN_URL} target="_blank" rel="noopener noreferrer" className={btn.line}>
                {t("Open GitHub")} <ArrowSquareOut size={12} />
              </a>
            </Fragment>,
            <p key="make">{t("Scroll to the bottom and press Generate token.")}</p>,
            <Fragment key="paste">
              <p>{t("Copy the token (it starts with ghp_) and paste it here:")}</p>
              <PasteField
                value={token}
                onChange={(v) => {
                  setToken(v);
                  setError(null);
                }}
                placeholder="ghp_..."
                label={t("GitHub token")}
                busy={busy}
                onSubmit={save}
                submit={t("Connect")}
              />
              {error && <p className="text-[12px] text-danger">{error}</p>}
            </Fragment>,
          ]}
          foot={<p className="mt-2 text-[11px] text-faint">{t("GitHub checks the token first. It's kept encrypted on this computer.")}</p>}
        />
      )}
    </div>
  );
}
