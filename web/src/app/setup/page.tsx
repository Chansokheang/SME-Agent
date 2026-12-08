"use client";

import { ArrowLeft, ArrowRight, ArrowSquareOut, ChatCircleDots, Check, CircleNotch, Code, Copy, Minus, OpenAiLogo, Sparkle } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import Logo from "@/components/Logo";
import { ConnectCatalog } from "@/components/connectors/ConnectorsPanel";
import { CATALOG, type CatalogItem } from "@/components/connectors/catalog";
import ClaudeLogo from "@/components/team/ClaudeLogo";
import { type Brand, BrandTile } from "@/components/ui/brands";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { btn } from "@/components/ui/kit";
import { api, type ClaudeAccounts, type Connector, type GitHubAccount, type OpenAIAccounts, type OpenAILogin } from "@/lib/api";
import { useT } from "@/lib/i18n";

/** The services this page offers, from the Connectors page's own list. */
const item = (brand: string) => CATALOG.find((c) => c.brand === brand) as CatalogItem;
const CHANNELS = ["slack", "telegram", "kakao"] as const;

/** How to get each channel's way in, said before the connect window opens. */
const CHANNEL_HELP: Record<string, string> = {
  slack: "Sign in to your Slack workspace. Bots can then post and read in the channels you allow.",
  telegram: "In Telegram, message @BotFather, send /newbot and copy the token it gives. Then open your new bot and press Start once, so it can message you.",
  kakao: "Sign in with your Kakao account. Bots can then send KakaoTalk messages to you.",
};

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

type StepKey = "ai" | "github" | "channels";
// "channels" is left out for now: chat apps come back as a step once teams can receive messages from them
// (webhooks), not only send. Add it here again to show it; its screen and summary row are kept below.
const STEPS: StepKey[] = ["ai", "github"];

/**
 * Setup, once, after signing in and before the Chief's chat, one step per screen: the AI accounts bots run on
 * (this computer's Claude or Codex login, or a new one), GitHub, and the channels bots can message the owner
 * on. Each step can be skipped for now, and all of it can be changed later in Settings. A short summary
 * closes it.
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
  // An index into STEPS; STEPS.length: the summary.
  const [at, setAt] = useState(0);
  const [leaving, setLeaving] = useState(false);

  const load = useCallback(() => {
    api.getClaudeAccounts().then(setClaude).catch(() => undefined);
    api.getOpenAIAccounts().then(setOpenai).catch(() => undefined);
    if (STEPS.includes("channels")) api.getServices().then((r) => setServices(r.connectors)).catch(() => setServices([]));
    api.getGitHubAccount().then(setGithub).catch(() => setGithub({ connected: false }));
  }, []);
  useEffect(load, [load]);

  const finish = async () => {
    setLeaving(true);
    await api.setSetup(true).catch(() => undefined);
    router.replace("/");
  };

  const aiReady = !!(claude?.computer.logged_in || claude?.accounts.length || openai?.computer.logged_in || openai?.accounts.length);
  // Saved in setup itself: an account only a project holds isn't one bots can use.
  const githubReady = !!github?.connected && !github.from_project;
  const channelsReady = CHANNELS.filter((b) => ready(services, b));
  const done: Record<StepKey, boolean> = { ai: aiReady, github: githubReady, channels: channelsReady.length > 0 };

  const key = STEPS[at] as StepKey | undefined;
  const next = () => setAt((n) => Math.min(n + 1, STEPS.length));
  const skipStep = () => {
    if (key) setSkipped((s) => ({ ...s, [key]: true }));
    next();
  };

  const meta: Record<StepKey, { icon: React.ReactNode; title: string; hint: string }> = {
    ai: {
      icon: <Sparkle size={20} weight="fill" />,
      title: t("Choose the AI your bots run on"),
      hint: t("Bots need a Claude or ChatGPT plan. Stackee uses the one signed in on this computer."),
    },
    github: {
      icon: <Code size={20} weight="bold" />,
      title: t("Connect GitHub"),
      hint: t("Bots save code and read issues in your GitHub account. Each project picks its own repository later."),
    },
    channels: {
      icon: <ChatCircleDots size={20} weight="fill" />,
      title: t("Where should bots reach you?"),
      hint: t("Bots and the Chief can send you messages here. Connect any you use, or none."),
    },
  };

  return (
    <main className="flex min-h-[100dvh] flex-col bg-canvas">
      <header className="flex items-center justify-between px-5 py-4 sm:px-8">
        <span className="flex items-center gap-2.5">
          <Logo size={28} />
          <span className="text-[14px] font-semibold tracking-tight text-ink">Stackee</span>
        </span>
        {key && (
          <button type="button" onClick={finish} disabled={leaving} className="text-[12.5px] font-medium text-muted-foreground transition hover:text-ink">
            {t("Skip setup")}
          </button>
        )}
      </header>

      {/* Same top on every step, so the heading doesn't jump as the steps change height. */}
      <div className="flex flex-1 justify-center px-5 pb-16 pt-6 sm:pt-[12vh]">
        <div className="w-full max-w-[480px]">
          {key ? (
            <>
              <Progress at={at} done={done} skipped={skipped} />
              <section key={key} className="mt-8 [animation:rise-in_220ms_ease-out]">
                <span className="grid size-11 place-items-center rounded-2xl bg-ink text-white">{meta[key].icon}</span>
                <h1 className="mt-5 text-[22px] font-semibold leading-tight sm:text-[26px] tracking-tight text-ink">{meta[key].title}</h1>
                <p className="mt-2 text-[14px] leading-relaxed text-muted-foreground">{meta[key].hint}</p>

                <div className="mt-6 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
                  {key === "ai" && (
                    <>
                      <ClaudeRow data={claude} onChange={setClaude} />
                      <CodexRow data={openai} onChange={setOpenai} />
                    </>
                  )}
                  {key === "github" && <GitHubRow account={github} onChange={setGithub} />}
                  {key === "channels" &&
                    CHANNELS.map((b) => <ServiceRow key={b} brand={b} line={t(CHANNEL_HELP[b])} list={services} onConnect={setConnecting} />)}
                </div>
              </section>

              <footer className="mt-8 flex items-center gap-3">
                {at > 0 && (
                  <button type="button" onClick={() => setAt((n) => n - 1)} className={`${btn.ghost} -ml-3`}>
                    <ArrowLeft size={14} weight="bold" /> {t("Back")}
                  </button>
                )}
                <span className="flex-1" />
                {!done[key] && (
                  <button type="button" onClick={skipStep} className={btn.ghost}>
                    {t("Skip for now")}
                  </button>
                )}
                <button type="button" onClick={next} disabled={!done[key]} className={btn.primary}>
                  {t("Continue")} <ArrowRight size={14} weight="bold" />
                </button>
              </footer>
            </>
          ) : (
            <Summary
              rows={(
                [
                  { step: "ai", label: t("AI for your bots"), done: aiReady, skipped: !!skipped.ai },
                  { step: "github", label: "GitHub", done: githubReady, skipped: !!skipped.github },
                  {
                    step: "channels",
                    label: t("Channels"),
                    done: channelsReady.length > 0,
                    skipped: !!skipped.channels,
                    detail: channelsReady.length ? channelsReady.map((b) => item(b).name).join(", ") : undefined,
                  },
                ] as const
              ).filter((r) => STEPS.includes(r.step))}
              onEdit={(i) => setAt(i)}
              onFinish={finish}
              leaving={leaving}
            />
          )}
        </div>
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

/** "Step 2 of 3" and one bar per step: green once done, dark for this one, grey for one skipped. */
function Progress({ at, done, skipped }: { at: number; done: Record<StepKey, boolean>; skipped: Partial<Record<StepKey, boolean>> }) {
  const t = useT();
  return (
    <div>
      <p className="text-[12px] font-medium text-muted-foreground">{t("Step {n} of {total}", { n: at + 1, total: STEPS.length })}</p>
      <div className="mt-2 grid gap-1.5" style={{ gridTemplateColumns: `repeat(${STEPS.length}, minmax(0, 1fr))` }} aria-hidden>
        {STEPS.map((s, i) => (
          <span
            key={s}
            className={`h-1 rounded-full transition-colors duration-300 ${
              done[s] ? "bg-emerald-500" : i === at ? "bg-ink" : i < at && skipped[s] ? "bg-line-strong" : "bg-line"
            }`}
          />
        ))}
      </div>
    </div>
  );
}

/** The last screen: what's set up, what was skipped (each can be reopened), and the way to the Chief. */
function Summary({ rows, onEdit, onFinish, leaving }: {
  rows: { label: string; done: boolean; skipped: boolean; detail?: string }[];
  onEdit: (step: number) => void;
  onFinish: () => void;
  leaving: boolean;
}) {
  const t = useT();
  return (
    <section className="[animation:rise-in_220ms_ease-out]">
      <span className="grid size-11 place-items-center rounded-2xl bg-emerald-600 text-white">
        <Check size={22} weight="bold" />
      </span>
      <h1 className="mt-5 text-[22px] font-semibold leading-tight sm:text-[26px] tracking-tight text-ink">{t("You're all set")}</h1>
      <p className="mt-2 text-[14px] leading-relaxed text-muted-foreground">
        {t("Next, tell the Chief what you'd like to build. Anything you skipped can be set up later in Settings.")}
      </p>
      <ul className="mt-6 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
        {rows.map((r, i) => (
          <li key={r.label} className="flex items-center gap-3 px-5 py-3.5">
            <span
              className={`grid size-6 shrink-0 place-items-center rounded-full ${r.done ? "bg-emerald-600 text-white" : "bg-surface-2 text-faint"}`}
            >
              {r.done ? <Check size={13} weight="bold" /> : <Minus size={13} weight="bold" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13.5px] font-medium text-ink">{r.label}</span>
              <span className="block truncate text-[12px] text-muted-foreground">
                {r.done ? (r.detail ?? t("Connected")) : r.skipped ? t("Skipped for now") : t("Not set up")}
              </span>
            </span>
            {!r.done && (
              <button type="button" onClick={() => onEdit(i)} className={btn.line}>
                {t("Set up")}
              </button>
            )}
          </li>
        ))}
      </ul>
      <button type="button" onClick={onFinish} disabled={leaving} className={`${btn.primary} mt-8 w-full`}>
        {leaving && <CircleNotch size={14} className="animate-spin" />}
        {t("Go to the Chief")} <ArrowRight size={14} weight="bold" />
      </button>
    </section>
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

function ServiceRow({ brand, line, list, onConnect }: { brand: string; line: string; list: Connector[] | null; onConnect: (item: CatalogItem) => void }) {
  const t = useT();
  const it = item(brand);
  const on = ready(list, brand);
  return (
    <Row
      tile={<BrandTile brand={brand as Brand} size={34} />}
      name={it.name}
      line={line}
      action={
        on ? (
          <Connected text="Connected" />
        ) : (
          <button type="button" onClick={() => onConnect(it)} disabled={!list} className={btn.line}>
            {t("Connect")}
          </button>
        )
      }
    />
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
            <ClaudeLogo size={19} color="#c15f3c" />
          </EngineTile>
        }
        name="Claude"
        line={
          !data
            ? t("Checking this computer...")
            : signedIn || (accounts ? t("Accounts added: {n}", { n: accounts }) : t("Not signed in on this computer."))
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
      {open && (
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
