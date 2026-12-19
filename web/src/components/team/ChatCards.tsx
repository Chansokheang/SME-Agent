"use client";

import {
  ArrowSquareOut,
  CaretDown,
  CaretRight,
  ArrowsLeftRight,
  CalendarCheck,
  Check,
  CheckCircle,
  CircleNotch,
  Copy,
  DeviceMobile,
  Eye,
  GitMerge,
  GitPullRequest,
  Globe,
  Images,
  ListChecks,
  Monitor,
  Plug,
  Plus,
  UserPlus,
  Warning,
  XCircle,
} from "@phosphor-icons/react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { scheduleText } from "@/components/automations/AutomationsPanel";
import RepoConnect from "@/components/bots/RepoConnect";
import { CONNECTORS_CHANGED } from "@/components/connectors/AttachConnectors";
import { CATALOG, catalogFor } from "@/components/connectors/catalog";
import { ConnectorTile, SignInButton, stillNeeds, TokenRow } from "@/components/connectors/ConnectorsPanel";
import { needsSignIn, openSignInWindow, signInToService } from "@/components/connectors/signin";
import AccountRows, { ACCOUNTS_CHANGED } from "@/components/deploy/AccountRows";
import {
  api,
  type AutomationRepeat,
  type Connector,
  type DbConnection,
  type GitHubInfo,
  type LeadTask,
  type Message,
  messageSteps,
  type PullRequestView,
  OPENAI_COMPUTER,
  runsOn,
  type VercelInfo,
} from "@/lib/api";
import { ReplyImages } from "@/components/stage/ReplySteps";
import { useT, useTText } from "@/lib/i18n";
import { localNames, type AgentView } from "./agents";
import { ChangedFiles, Part } from "./DiffView";
import { OrbFace } from "./Orb";
import WorkPreview, { hasPreview } from "./WorkPreview";

/**
 * What the lead puts under its words, to act on right in the chat: no need to open the side panel.
 * The server checks each card against the team (lead.py, _cards); the chat reads the rest live.
 */
export type ChatCard =
  | { type: "plan"; tasks: number[] }
  | { type: "board" }
  | { type: "site"; url?: string }
  /** open: shown open, as when the lead approved the work (the work goes with the word). */
  | { type: "work"; bot: string; open?: boolean }
  | { type: "account"; bot: string }
  /** Stackee's before-and-after pictures of a change to the website (backend proof.py). */
  | { type: "proof"; id: string }
  /** A pull request Stackee opened; the owner merges it here (backend pull_requests.py). */
  | { type: "pull_request"; id: string }
  /** A bot the lead suggests adding: its catalogue id (backend bot_catalog), who it is, and why. */
  | { type: "add_bot"; bot: string; name: string; does: string; why?: string }
  | { type: "connect"; what: "accounts"; focus?: "github" | "vercel" | "database" }
  | { type: "connect"; what: "repo"; bot?: string | null }
  | { type: "connect"; what: "service"; service: string; bot?: string | null }
  /** A well-known service not added yet (its catalog brand): added and set up right in the chat. */
  | { type: "connect"; what: "new_service"; brand: string; bot?: string | null }
  | {
      type: "automation";
      bot: string;
      name: string;
      instruction: string;
      repeat: AutomationRepeat;
      at_time: string;
      days: number[];
      every_hours?: number;
      on_date?: string;
    };

export { ACCOUNTS_CHANGED };

const text = (v: unknown) => typeof v === "string" && v.length > 0;

/** A card this chat knows how to show, with everything it needs: anything else (an old or odd one) is left out. */
function wellFormed(c: unknown): c is ChatCard {
  if (!c || typeof c !== "object") return false;
  const card = c as Record<string, unknown>;
  switch (card.type) {
    case "plan":
      return Array.isArray(card.tasks) && card.tasks.every((t) => typeof t === "number");
    case "board":
      return true;
    case "site":
      return card.url === undefined || text(card.url);
    case "work":
    case "account":
      return text(card.bot);
    case "proof":
      return typeof card.id === "string" && /^[a-z0-9-]{4,40}$/.test(card.id);
    case "pull_request":
      return typeof card.id === "string" && /^\d{1,9}$/.test(card.id);
    case "add_bot":
      return text(card.bot) && text(card.name);
    case "connect":
      return (
        card.what === "accounts" ||
        card.what === "repo" ||
        (card.what === "service" && text(card.service)) ||
        (card.what === "new_service" && text(card.brand))
      );
    case "automation":
      return (
        text(card.bot) &&
        text(card.name) &&
        text(card.instruction) &&
        text(card.repeat) &&
        text(card.at_time) &&
        Array.isArray(card.days) &&
        card.days.every((d) => typeof d === "number")
      );
    default:
      return false;
  }
}

/** The cards of a lead message's step, the ones this chat knows how to show. */
export function readCards(raw: unknown): ChatCard[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cards = raw.filter(wellFormed);
  return cards.length ? cards.slice(0, 3) : undefined;
}

export interface CardContext {
  projectId: string;
  projectName: string;
  agents: AgentView[];
  tasks: LeadTask[];
  /** Slides a bot's work in over the chat. */
  openWork: (key: string) => void;
  /** Slides a bot's own chat in over the lead's. */
  openBot: (key: string) => void;
  /** Keys set for the whole project (Settings): a service needing one of them is ready. */
  setKeys?: Set<string>;
  /** Sends the owner's words to the lead, as if typed (a card that has the lead carry on). */
  send?: (text: string) => Promise<unknown>;
  /** Adds a bot the lead suggested to the team (TeamBoard): false when it can't be found. */
  addBot?: (id: string) => boolean;
  /** The services switched on for each bot (its Connectors). */
  attached?: Record<string, string[]>;
  /** Switches a service on for a bot, as its Connectors switch does. */
  attachService?: (bot: string, id: string) => void;
  /** Each bot's own chat: the images its newest work made show on its work card. */
  messages?: Record<string, Message[]>;
}

export default function ChatCards({ cards, ctx }: { cards: ChatCard[]; ctx: CardContext }) {
  return (
    <span className="mt-2.5 flex max-w-[600px] flex-col gap-2">
      {cards.map((card, i) => (
        <Card key={`${card.type}-${i}`} card={card} ctx={ctx} />
      ))}
    </span>
  );
}

function Card({ card, ctx }: { card: ChatCard; ctx: CardContext }) {
  switch (card.type) {
    case "plan":
      return <TasksCard title="The plan" tasks={card.tasks.map((id) => ctx.tasks.find((t) => t.id === id)).filter((t): t is LeadTask => !!t)} ctx={ctx} />;
    case "board": {
      const open = ctx.tasks.filter((t) => t.status !== "done" && t.status !== "failed");
      const finished = ctx.tasks.filter((t) => t.status === "done" || t.status === "failed").slice(-Math.max(2, 6 - open.length));
      return <TasksCard title="Task board" tasks={[...finished, ...open]} ctx={ctx} />;
    }
    case "site":
      return <SiteCard url={card.url} ctx={ctx} />;
    case "work":
      return <WorkCard bot={card.bot} ctx={ctx} startOpen={card.open === true} />;
    case "account":
      return <AccountCard bot={card.bot} ctx={ctx} />;
    case "proof":
      return <ProofCard id={card.id} ctx={ctx} />;
    case "pull_request":
      return <PullRequestCard id={Number(card.id)} ctx={ctx} />;
    case "connect":
      if (card.what === "accounts") return <AccountsCard ctx={ctx} />;
      if (card.what === "repo") return <RepoCard ctx={ctx} />;
      if (card.what === "new_service") return <NewServiceCard brand={card.brand} bot={card.bot ?? null} ctx={ctx} />;
      return <ServiceCard id={card.service} bot={card.bot ?? null} ctx={ctx} />;
    case "automation":
      return <AutomationCard card={card} ctx={ctx} />;
    case "add_bot":
      return <AddBotCard card={card} ctx={ctx} />;
  }
}

/* ---------- a bot the lead suggests adding ---------- */

function AddBotCard({ card, ctx }: { card: Extract<ChatCard, { type: "add_bot" }>; ctx: CardContext }) {
  // On the team means the lead can hand it work: wired from the lead (a chat may also list bots that aren't).
  const key = card.bot.startsWith("bot:") ? card.bot.slice(4) : null;
  const there = ctx.agents.some(
    (a) => a.connected && (a.stage.key === key || a.look.name.trim().toLowerCase() === card.name.trim().toLowerCase()),
  );
  const t = useT();
  const [added, setAdded] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [told, setTold] = useState(false);
  const on = added || there;
  const add = () => {
    if (!ctx.addBot) return;
    if (ctx.addBot(card.bot)) {
      setAdded(true);
      setProblem(null);
    } else setProblem(t("That bot isn't here any more. Add one from Add bots instead."));
  };
  return (
    <Shell
      icon={<UserPlus size={14} />}
      title={t("Add a bot to the team")}
      aside={on ? <span className="text-[11px] font-medium text-[#16714a]">{t("On the team")}</span> : undefined}
    >
      <span className="block text-[12.5px] font-semibold text-ink">{card.name}</span>
      {card.does && <span className="mt-0.5 block leading-snug text-muted-foreground">{card.does}</span>}
      {card.why && <span className="mt-1.5 block leading-snug text-ink">{card.why}</span>}
      {problem && <span className="mt-1.5 block text-danger">{problem}</span>}
      <span className="mt-2.5 flex flex-wrap items-center gap-2">
        {!on && ctx.addBot && (
          <button type="button" onClick={add} className={primary}>
            <Plus size={13} weight="bold" /> {t("Add to the team")}
          </button>
        )}
        {!on && !ctx.addBot && <span className="text-muted-foreground">{t("Add it from Add bots, on the team map.")}</span>}
        {added && ctx.send && !told && (
          <button
            type="button"
            onClick={() => {
              setTold(true);
              ctx.send?.(`I added ${card.name} to the team. Go ahead.`);
            }}
            className={secondary}
          >
            {t("Tell the lead to go ahead")}
          </button>
        )}
      </span>
    </Shell>
  );
}

/* ---------- the shell every card shares ---------- */

function Shell({
  icon,
  title,
  aside,
  bare = false,
  parts = false,
  children,
}: {
  icon: React.ReactNode;
  title: React.ReactNode;
  aside?: React.ReactNode;
  /** Only the body: somewhere that has its own heading (the map's service panel). */
  bare?: boolean;
  /** The body is made of Parts (Summary, Preview, Your decision), each with its own padding. */
  parts?: boolean;
  children: React.ReactNode;
}) {
  if (bare) return <span className="block">{children}</span>;
  return (
    <span className="block overflow-hidden rounded-xl border border-line bg-surface text-[12px] shadow-[0_10px_28px_-24px_rgba(14,27,44,0.5)]">
      <span className="flex items-center gap-2 border-b border-line bg-surface-2/50 px-3.5 py-2">
        <span className="grid size-5 shrink-0 place-items-center text-muted-foreground">{icon}</span>
        <span className="min-w-0 flex-1 truncate text-[11.5px] font-semibold text-ink">{title}</span>
        {aside}
      </span>
      <span className={parts ? "block" : "block px-3.5 py-3"}>{children}</span>
    </span>
  );
}

const primary =
  "inline-flex h-8 shrink-0 items-center whitespace-nowrap gap-1.5 rounded-lg bg-ink px-3 text-xs font-semibold text-white transition hover:bg-ink/85 active:scale-[0.97] disabled:opacity-60";
const secondary =
  "inline-flex h-8 shrink-0 items-center whitespace-nowrap gap-1.5 rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink transition hover:bg-surface-2 active:scale-[0.97]";

/* ---------- tasks: the plan, or the board ---------- */

const STATUS: Record<LeadTask["status"], { label: string; tone: string }> = {
  todo: { label: "To do", tone: "bg-surface-2 text-muted-foreground" },
  doing: { label: "Working", tone: "bg-[#e8f0fd] text-[#1d4ed8]" },
  waiting: { label: "Needs you", tone: "bg-[#fdf3e4] text-[#94570f]" },
  done: { label: "Done", tone: "bg-[#e6f5ee] text-[#16714a]" },
  failed: { label: "Stopped", tone: "bg-danger-soft text-danger" },
};

function TasksCard({ title, tasks, ctx }: { title: string; tasks: LeadTask[]; ctx: CardContext }) {
  const t = useT();
  const tText = useTText();
  const done = tasks.filter((task) => task.status === "done").length;
  const byKey = Object.fromEntries(ctx.agents.map((a) => [a.stage.key, a]));
  return (
    <Shell
      icon={<ListChecks size={15} weight="bold" />}
      title={t(title)}
      aside={tasks.length > 0 && <span className="text-[10.5px] text-muted-foreground">{t("{done} of {total} done", { done, total: tasks.length })}</span>}
    >
      {tasks.length ? (
        <>
          <span className="mb-2.5 block h-1 overflow-hidden rounded-full bg-surface-2" aria-hidden>
            <span className="block h-full rounded-full bg-[#1c9b62] transition-[width] duration-500" style={{ width: `${(done / tasks.length) * 100}%` }} />
          </span>
          <span className="block space-y-1">
            {tasks.map((task) => {
              const bot = byKey[task.bot];
              const s = STATUS[task.status] ?? STATUS.todo;
              return (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => ctx.openBot(task.bot)}
                  title={bot ? t("Open {name}'s chat", { name: t(bot.look.name) }) : undefined}
                  className="-mx-1.5 flex w-[calc(100%+0.75rem)] items-center gap-2.5 rounded-lg px-1.5 py-1 text-left transition hover:bg-surface-2"
                >
                  <TaskMark status={task.status} />
                  <span className={`min-w-0 flex-1 truncate ${task.status === "done" ? "text-muted-foreground" : "text-ink"}`}>{localNames(tText(task.title), t)}</span>
                  {bot && (
                    <span className="hidden shrink-0 items-center gap-1 text-[10.5px] text-muted-foreground sm:flex">
                      <span className="size-1.5 rounded-full" style={{ background: bot.look.color }} />
                      {t(bot.look.name)}
                    </span>
                  )}
                  <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${s.tone}`}>{t(s.label)}</span>
                </button>
              );
            })}
          </span>
        </>
      ) : (
        <span className="block text-[11.5px] text-muted-foreground">{t("Nothing on the board yet.")}</span>
      )}
    </Shell>
  );
}

function TaskMark({ status }: { status: LeadTask["status"] }) {
  if (status === "done") return <CheckCircle size={16} weight="fill" className="shrink-0 text-[#1c9b62]" />;
  if (status === "failed") return <XCircle size={16} weight="fill" className="shrink-0 text-danger" />;
  if (status === "doing") return <CircleNotch size={15} weight="bold" className="shrink-0 animate-spin text-[#1d4ed8]" />;
  if (status === "waiting") return <Warning size={15} weight="fill" className="shrink-0 text-amber-500" />;
  return <span className="ml-px size-[14px] shrink-0 rounded-full border-[1.5px] border-line-strong" aria-hidden />;
}

/* ---------- the website ---------- */

function SiteCard({ url: given, ctx }: { url?: string; ctx: CardContext }) {
  const t = useT();
  const [url, setUrl] = useState<string | null | undefined>(given);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (given) return;
    api.getDeployQuick(ctx.projectId).then(
      (q) => setUrl(q.status === "live" ? q.url : null),
      () => setUrl(null),
    );
  }, [given, ctx.projectId]);
  const ship = ctx.agents.find((a) => a.stage.key === "05-deploy");
  if (url === undefined) return <Loading />;
  if (!url)
    return (
      <Shell icon={<Globe size={15} weight="bold" />} title={t("Your website")}>
        <span className="block text-[11.5px] text-muted-foreground">{t("It isn't online yet.")}</span>
        {ship && (
          <span className="mt-2.5 flex gap-2">
            <button type="button" onClick={() => ctx.openWork("05-deploy")} className={secondary}>
              <Eye size={13} weight="bold" /> {t("See {name}'s work", { name: t(ship.look.name) })}
            </button>
          </span>
        )}
      </Shell>
    );
  const host = url.replace(/^https?:\/\//, "").replace(/\/$/, "");
  return (
    <Shell icon={<Globe size={15} weight="bold" />} title={t("Your website")} aside={<span className="flex items-center gap-1 text-[10.5px] font-medium text-[#16714a]"><span className="size-1.5 rounded-full bg-[#1c9b62]" /> {t("Online")}</span>}>
      <span className="block truncate font-medium text-ink">{host}</span>
      <span className="mt-2.5 flex flex-wrap gap-2">
        <a href={url} target="_blank" rel="noreferrer" className={primary}>
          <ArrowSquareOut size={13} weight="bold" /> {t("Open the website")}
        </a>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard?.writeText(url).then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1600);
            });
          }}
          className={secondary}
        >
          {copied ? <Check size={13} weight="bold" /> : <Copy size={13} weight="bold" />} {copied ? t("Copied") : t("Copy the address")}
        </button>
      </span>
    </Shell>
  );
}

/* ---------- a bot's work ---------- */

/** A bot's work, seen right here: "See it" opens it under the card ("Full size" beside the chat). */
export function WorkCard({
  bot,
  ctx,
  startOpen = false,
  refresh,
  noStyles,
}: {
  bot: string;
  ctx: CardContext;
  /** Shown open (the newest message about the bot, or its work waiting for the owner). */
  startOpen?: boolean;
  refresh?: unknown;
  noStyles?: boolean;
}) {
  const agent = ctx.agents.find((a) => a.stage.key === bot);
  const t = useT();
  // The images its newest reply made (an image bot's work is the pictures): shown right here.
  const pictures = useMemo(() => {
    const replies = (ctx.messages?.[bot] ?? []).filter((m) => m.role === "assistant");
    for (let i = replies.length - 1; i >= 0; i--) {
      const steps = messageSteps(replies[i]);
      if (steps.some((s) => s.t === "images")) return steps;
    }
    return [];
  }, [ctx.messages, bot]);
  const preview = hasPreview(bot);
  const inline = preview || pictures.length > 0;
  // Open until the owner hides it (the pictures can arrive after the card does).
  const [toggled, setToggled] = useState<boolean | null>(null);
  const open = toggled ?? (startOpen || pictures.length > 0);
  const setOpen = (on: boolean) => setToggled(on);
  if (!agent) return null;
  // A bot made in Stackee has no work view of its own: "See it" would only open its chat again.
  const seeIt = inline || !agent.custom;
  return (
    <span className="block">
    {/* In a narrow chat the buttons go under the name rather than squeezing it. */}
    <span className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-line bg-surface px-3.5 py-2.5 shadow-[0_10px_28px_-24px_rgba(14,27,44,0.5)]">
      <span className="flex min-w-[170px] flex-1 items-center gap-3">
      <OrbFace color={agent.look.color} character={agent.look.character} icon={agent.look.icon} state="idle" size={30} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12px] font-semibold text-ink">{t("{name}'s work", { name: t(agent.look.name) })}</span>
        <span className="block truncate text-[11px] text-muted-foreground">{t(agent.look.does)}</span>
      </span>
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-2">
      {seeIt && (
        <button type="button" onClick={() => (inline ? setOpen(!open) : ctx.openWork(bot))} aria-expanded={inline ? open : undefined} className={primary}>
          <Eye size={13} weight="bold" /> {inline && open ? t("Hide it") : t("See it")}
        </button>
      )}
      <button type="button" onClick={() => ctx.openBot(bot)} className={seeIt ? `${secondary} max-sm:hidden` : primary}>
        {t("Its chat")}
      </button>
      </span>
    </span>
    {inline && open && preview && <WorkPreview projectId={ctx.projectId} stage={bot} refresh={refresh} onOpen={() => ctx.openWork(bot)} noStyles={noStyles} />}
    {open && !preview && pictures.length > 0 && (
      <span className="mt-2 block">
        <ReplyImages steps={pictures} projectId={ctx.projectId} />
      </span>
    )}
    </span>
  );
}

/* ---------- before and after ---------- */

type ProofSide = { file: string | null; problem: string | null; hash?: string };
type ProofView = {
  name: string;
  path: string;
  as: string;
  device: "phone" | "desktop";
  look_at: string;
  new?: boolean;
  before?: ProofSide;
  after?: ProofSide;
};
type ProofRecord = { id: string; change: string; views: ProofView[]; after_at?: number };

/**
 * The website before and after a change, view by view: Stackee took the "before" pictures itself before
 * the Build team started, so the owner can judge the change by looking, without reading code.
 */
function ProofCard({ id, ctx }: { id: string; ctx: CardContext }) {
  const t = useT();
  const tText = useTText();
  const [record, setRecord] = useState<ProofRecord | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    fetch(api.previewUrl(ctx.projectId, `docs/proof/${id}/proof.json`), { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((r: ProofRecord | null) => live && setRecord(r && Array.isArray(r.views) ? r : null))
      .catch(() => live && setRecord(null));
    return () => {
      live = false;
    };
  }, [ctx.projectId, id]);
  if (record === undefined) return <Loading />;
  const views = (record?.views ?? []).filter((v) => v.after?.file || v.before?.file);
  if (!record || !views.length) return null;
  const src = (file: string) => `${api.previewUrl(ctx.projectId, file)}?v=${record.after_at ?? 0}`;
  return (
    <Shell
      icon={<Images size={15} weight="bold" />}
      title={t("Before and after")}
      aside={<span className="text-[10.5px] text-muted-foreground">{views.length === 1 ? t("1 view") : t("{n} views", { n: views.length })}</span>}
    >
      {record.change && <span className="mb-3 block text-[12.5px] leading-snug text-ink">{tText(record.change)}</span>}
      <span className="block space-y-4">
        {views.map((view) => {
          const same = !!view.before?.hash && view.before.hash === view.after?.hash;
          const Device = view.device === "phone" ? DeviceMobile : Monitor;
          return (
            <span key={view.name} className="block">
              <span className="mb-1.5 flex items-baseline gap-2">
                <span className="min-w-0 flex-1 truncate font-medium text-ink">{tText(view.look_at) || view.path}</span>
                <span className="flex shrink-0 items-center gap-1 text-[10.5px] text-muted-foreground">
                  <Device size={12} weight="bold" aria-hidden />
                  {view.device === "phone" ? t("On a phone") : t("On a computer")}
                  {view.as && ` · ${t(view.as)}`}
                </span>
              </span>
              <span className="grid grid-cols-2 gap-2">
                <ProofShot label={t("Before")} side={view.before} empty={view.new ? t("New page") : t("No picture")} tall={view.device === "phone"} src={src} />
                <ProofShot label={t("After")} side={view.after} empty={t("No picture")} tall={view.device === "phone"} src={src} accent />
              </span>
              {same && <span className="mt-1 block text-[11px] text-muted-foreground">{t("No visible change here.")}</span>}
            </span>
          );
        })}
      </span>
    </Shell>
  );
}

function ProofShot({
  label,
  side,
  empty,
  tall,
  src,
  accent = false,
}: {
  label: string;
  side?: ProofSide;
  empty: string;
  tall: boolean;
  src: (file: string) => string;
  accent?: boolean;
}) {
  const t = useT();
  const height = tall ? "h-[260px]" : "h-[180px]";
  return (
    <span className="block min-w-0">
      <span className={`mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.06em] ${accent ? "text-[#16714a]" : "text-muted-foreground"}`}>{label}</span>
      {side?.file ? (
        <a
          href={src(side.file)}
          target="_blank"
          rel="noreferrer"
          title={side.problem ?? t("Open full size")}
          className={`group relative block overflow-hidden rounded-lg border border-line bg-surface-2 ${height}`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src(side.file)}
            alt={label}
            loading="lazy"
            className="size-full object-cover object-top transition-transform duration-500 ease-out group-hover:scale-[1.02]"
          />
          {side.problem && (
            <span className="absolute inset-x-0 bottom-0 bg-[#fdf3e4]/95 px-2 py-1 text-[10.5px] leading-snug text-[#94570f]">
              {t("Something didn't work here")}
            </span>
          )}
        </a>
      ) : (
        <span
          title={side?.problem ?? undefined}
          className={`grid place-items-center rounded-lg border border-dashed border-line-strong px-3 text-center text-[11px] text-muted-foreground ${height}`}
        >
          {empty}
        </span>
      )}
    </span>
  );
}

/* ---------- a pull request the owner merges here ---------- */

const PR_STATE: Record<PullRequestView["state"], { label: string; tone: string }> = {
  open: { label: "Awaiting merge", tone: "bg-[#e8f0fd] text-[#1d4ed8]" },
  merged: { label: "Merged", tone: "bg-[#efe9fb] text-[#6b3fc4]" },
  closed: { label: "Closed", tone: "bg-surface-2 text-muted-foreground" },
};

const SEVERITY: Record<string, string> = {
  blocker: "bg-danger-soft text-danger",
  major: "bg-[#fdf3e4] text-[#94570f]",
  minor: "bg-surface-2 text-muted-foreground",
};

/**
 * A pull request Stackee opened after the owner approved a bot's work: GitHub's checks, Stackee's code
 * review and any clash, then the owner's decision. Merge stays off until the checks pass, nothing
 * clashes and the review has read the latest commit; the owner can still merge past review findings.
 */
export function PullRequestCard({ id, ctx, older = false }: { id: number; ctx: CardContext; older?: boolean }) {
  const t = useT();
  // Folded to one line once it's done with (merged, closed) or newer work came after it; a tap opens it.
  const [unfolded, setUnfolded] = useState<boolean | null>(null);
  const tText = useTText();
  const [pr, setPr] = useState<PullRequestView | null | undefined>(undefined);
  const [busy, setBusy] = useState<"merge" | "close" | "changes" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [closing, setClosing] = useState(false);
  const [words, setWords] = useState("");
  const loadFiles = useCallback(() => api.pullRequestFiles(ctx.projectId, id), [ctx.projectId, id]);

  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () =>
      api
        .pullRequest(ctx.projectId, id)
        .then((next) => {
          if (!live) return;
          setPr(next);
          if (next.state === "open") {
            // Sooner while something is still being worked out (the review, the checks, GitHub's merge check).
            const moving = next.reviewing || next.checks.state === "pending" || next.mergeable === null || next.fixing;
            timer = setTimeout(load, moving ? 12_000 : 45_000);
          }
        })
        .catch(() => live && setPr((current) => (current === undefined ? null : current)));
    load();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [ctx.projectId, id]);

  if (pr === undefined) return <Loading />;
  if (pr === null) return null;

  const act = async (what: "merge" | "close" | "changes") => {
    setBusy(what);
    setProblem(null);
    try {
      const next =
        what === "merge"
          ? await api.mergePullRequest(ctx.projectId, id)
          : what === "close"
            ? await api.closePullRequest(ctx.projectId, id)
            : await api.askPullRequestChanges(ctx.projectId, id, words);
      setPr(next);
      setAsking(false);
      setClosing(false);
      setWords("");
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const review = pr.review && !pr.review.stale ? pr.review : null;
  // No review yet for the latest commit (Stackee is still reading GitHub), or the PR reviewer has it.
  const reviewing = pr.state === "open" && (pr.reviewing || !review);
  const noReviewer = review?.state === "none";
  const reviewerName = review?.name ? t(review.name) : t("PR reviewer");
  const findings = review?.state === "done" ? (review.findings ?? []) : [];
  const clash = pr.mergeable === false || pr.merge_state === "dirty";
  const canMerge = pr.state === "open" && pr.blockers.length === 0;
  const state = PR_STATE[pr.state];
  const failed = pr.checks.runs.filter((r) => r.state === "failing");
  const open = unfolded ?? !(older || pr.state !== "open");
  const icon = pr.state === "merged" ? <GitMerge size={15} weight="bold" /> : <GitPullRequest size={15} weight="bold" />;
  const heading = `${t("Pull request #{n}", { n: pr.number })} · ${tText(pr.title)}`;
  const pill = <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${state.tone}`}>{t(state.label)}</span>;

  if (!open)
    return (
      <button
        type="button"
        onClick={() => setUnfolded(true)}
        aria-expanded={false}
        className="flex w-full items-center gap-2 rounded-xl border border-line bg-surface px-3.5 py-2 text-left text-[12px] transition hover:bg-surface-2/60"
      >
        <span className="grid size-5 shrink-0 place-items-center text-muted-foreground">{icon}</span>
        <span className="min-w-0 flex-1 truncate text-[11.5px] font-semibold text-ink">{heading}</span>
        {pill}
        <CaretRight size={12} weight="bold" className="shrink-0 text-muted-foreground" aria-hidden />
      </button>
    );

  return (
    <Shell
      parts
      icon={icon}
      title={heading}
      aside={
        <>
          {pill}
          <button
            type="button"
            onClick={() => setUnfolded(false)}
            aria-label={t("Fold")}
            aria-expanded
            className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground transition hover:bg-surface-2 hover:text-ink"
          >
            <CaretDown size={12} weight="bold" aria-hidden />
          </button>
        </>
      }
    >
      <Part label={t("Summary")}>
      {pr.state === "open" && (
        <span className="block divide-y divide-line rounded-lg border border-line">
          <PrRow
            tone={pr.checks.state === "passing" ? "good" : pr.checks.state === "failing" ? "bad" : pr.checks.state === "pending" ? "busy" : "quiet"}
            label={t("GitHub checks")}
          >
            {pr.checks.state === "passing" && t("All passed")}
            {pr.checks.state === "pending" && t("Still running")}
            {pr.checks.state === "none" && t("This repository runs no checks")}
            {pr.checks.state === "failing" && (
              <>
                {t("Failed")}: {failed.map((r, i) => (
                  <span key={r.name}>
                    {i > 0 && ", "}
                    {r.url ? (
                      <a href={r.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                        {r.name}
                      </a>
                    ) : (
                      r.name
                    )}
                  </span>
                ))}
              </>
            )}
          </PrRow>
          <PrRow
            tone={reviewing ? "busy" : noReviewer || review?.state === "failed" ? "quiet" : review?.verdict === "concerns" ? "warn" : "good"}
            label={noReviewer ? t("Review") : reviewerName}
          >
            {reviewing
              ? review?.state === "reviewing"
                ? t("Reading the changes")
                : t("Waiting to start")
              : noReviewer
                ? (
                    <>
                      {t("No reviewer on this team")}
                      {ctx.addBot && (
                        <>
                          {" · "}
                          <button
                            type="button"
                            onClick={() => ctx.addBot!(`ready:pull-requests:${PR_REVIEWER}`)}
                            className="font-medium text-primary underline-offset-2 hover:underline"
                          >
                            {t("Add the PR reviewer")}
                          </button>
                        </>
                      )}
                    </>
                  )
              : review?.state === "failed"
                ? tText(review.summary ?? "")
                : review?.verdict === "concerns"
                  ? findings.length === 1
                    ? t("Found 1 problem")
                    : t("Found {n} problems", { n: findings.length })
                  : t("No problems found")}
          </PrRow>
          {clash && (
            <PrRow tone="bad" label={t("Conflicts")}>
              {t("Clashes with newer changes on {base}", { base: pr.base })}
            </PrRow>
          )}
        </span>
      )}

      {review?.state === "done" && review.summary && pr.state === "open" && (
        <span className="mt-2.5 block leading-snug text-ink">{review.summary}</span>
      )}
      {review?.state === "done" && review.checks && pr.state === "open" && (
        <span className="mt-1 block text-[11px] leading-snug text-muted-foreground">
          {t("Checks run")}: {review.checks}
        </span>
      )}
      {findings.length > 0 && pr.state === "open" && (
        <span className="mt-2 block space-y-2">
          {findings.map((f, i) => (
            <span key={i} className="block rounded-lg border border-line px-2.5 py-2">
              <span className="flex items-baseline gap-2">
                <span className={`shrink-0 rounded px-1.5 py-px text-[10px] font-semibold uppercase tracking-[0.04em] ${SEVERITY[f.severity] ?? SEVERITY.major}`}>
                  {t(f.severity === "blocker" ? "Blocker" : f.severity === "minor" ? "Minor" : "Major")}
                </span>
                {f.file && (
                  <span className="min-w-0 truncate font-mono text-[10.5px] text-muted-foreground" title={f.file}>
                    {f.file}
                    {f.line ? `:${f.line}` : ""}
                  </span>
                )}
              </span>
              <span className="mt-1 block leading-snug text-ink">{f.problem}</span>
              {f.fix && <span className="mt-0.5 block leading-snug text-muted-foreground">{f.fix}</span>}
            </span>
          ))}
        </span>
      )}

      {pr.fixing && pr.state === "open" && (
        <span className="mt-2.5 flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
          <CircleNotch size={12} className="animate-spin" aria-hidden /> {t("The bot is making the changes you asked for.")}
        </span>
      )}
      {pr.state === "merged" && (
        <span className="mt-2.5 flex items-center gap-1.5 text-[11.5px] text-[#6b3fc4]">
          <GitMerge size={13} weight="bold" aria-hidden />
          {t("Merged into {base}", { base: pr.base })}
          {pr.merged_sha && <span className="font-mono text-muted-foreground">{pr.merged_sha.slice(0, 7)}</span>}
        </span>
      )}
      {pr.state === "closed" && <span className="mt-2.5 block text-[11.5px] text-muted-foreground">{t("Closed without merging.")}</span>}
        <span className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
          <span className="font-mono">{pr.head}</span>
          <span aria-hidden>→</span>
          <span className="font-mono">{pr.base}</span>
          <span aria-hidden>·</span>
          <a href={pr.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-ink underline-offset-2 hover:underline">
            {t("Open on GitHub")} <ArrowSquareOut size={11} aria-hidden />
          </a>
        </span>
      </Part>
      {pr.files.length > 0 && (
        <Part label={t("Preview")}>
          <ChangedFiles files={pr.files} load={loadFiles} />
        </Part>
      )}
      {(pr.state === "open" || pr.error || problem) && (
        <Part label={t("Your decision")}>
      {pr.error && <span className="mt-2 block text-[11.5px] text-danger">{tText(pr.error)}</span>}
      {problem && <span className="mt-2 block text-[11.5px] text-danger">{tText(problem)}</span>}

      {pr.state === "open" && !asking && !closing && (
        <span className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => act("merge")}
            disabled={!canMerge || busy !== null}
            title={canMerge ? undefined : pr.blockers.map((b) => tText(b)).join(" ")}
            className={primary}
          >
            {busy === "merge" ? <CircleNotch size={13} className="animate-spin" /> : <GitMerge size={13} weight="bold" />}
            {findings.length > 0 ? t("Merge anyway") : t("Merge")}
          </button>
          <button type="button" onClick={() => setAsking(true)} disabled={busy !== null || pr.fixing} className={secondary}>
            {t("Ask for changes")}
          </button>
          <button
            type="button"
            onClick={() => setClosing(true)}
            disabled={busy !== null}
            className="h-8 px-1.5 text-xs text-muted-foreground underline-offset-2 hover:text-ink hover:underline"
          >
            {t("Close")}
          </button>
        </span>
      )}
      {pr.state === "open" && !canMerge && !asking && !closing && pr.blockers[0] && (
        <span className="mt-1.5 block text-[11px] leading-snug text-muted-foreground">{tText(pr.blockers[0])}</span>
      )}

      {asking && (
        <span className="mt-3 block">
          <textarea
            value={words}
            onChange={(e) => setWords(e.target.value)}
            rows={3}
            autoFocus
            placeholder={t("What should change? The bot fixes this pull request, and Stackee reviews it again.")}
            className="block w-full resize-y rounded-lg border border-line bg-surface px-2.5 py-2 text-[12px] text-ink outline-none focus:border-ink/40 focus-visible:ring-2 focus-visible:ring-ink/10"
          />
          <span className="mt-2 flex gap-2">
            <button type="button" onClick={() => act("changes")} disabled={!words.trim() || busy !== null} className={primary}>
              {busy === "changes" && <CircleNotch size={13} className="animate-spin" />}
              {t("Send to the bot")}
            </button>
            <button type="button" onClick={() => setAsking(false)} className={secondary}>
              {t("Cancel")}
            </button>
          </span>
        </span>
      )}
      {closing && (
        <span className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-ink">{t("Close it without merging? Its changes stay out of {base}.", { base: pr.base })}</span>
          <button type="button" onClick={() => act("close")} disabled={busy !== null} className={secondary}>
            {busy === "close" && <CircleNotch size={13} className="animate-spin" />}
            {t("Close it")}
          </button>
          <button type="button" onClick={() => setClosing(false)} className="h-8 px-1.5 text-xs text-muted-foreground hover:text-ink">
            {t("Keep it open")}
          </button>
        </span>
      )}
        </Part>
      )}
    </Shell>
  );
}

/** The ready-made PR reviewer (backend main._PR_REVIEWER, in the "Pull requests" team). */
const PR_REVIEWER = "agent-pr-reviewer";

function PrRow({ tone, label, children }: { tone: "good" | "bad" | "warn" | "busy" | "quiet"; label: string; children: React.ReactNode }) {
  const icon =
    tone === "good" ? (
      <CheckCircle size={14} weight="fill" className="text-[#16714a]" />
    ) : tone === "bad" ? (
      <XCircle size={14} weight="fill" className="text-danger" />
    ) : tone === "warn" ? (
      <Warning size={14} weight="fill" className="text-[#b7791f]" />
    ) : tone === "busy" ? (
      <CircleNotch size={14} className="animate-spin text-muted-foreground" />
    ) : (
      <span className="block size-2 rounded-full bg-line-strong" />
    );
  return (
    <span className="flex items-start gap-2.5 px-2.5 py-2">
      <span className="grid size-4 shrink-0 place-items-center pt-px" aria-hidden>
        {icon}
      </span>
      <span className="w-[104px] shrink-0 text-[11.5px] font-medium text-ink">{label}</span>
      <span className="min-w-0 flex-1 text-[11.5px] leading-snug text-muted-foreground">{children}</span>
    </span>
  );
}

/* ---------- the account a bot runs on ---------- */

type AccountRow = { id: string; who: string; plan: string };

/**
 * A bot (or the lead) stopped at its account's usage limit: the accounts that still have room, one tap
 * each. Moving it moves every bot of the project on the same account (the lead, when the bot follows
 * it), then the lead is told to start again.
 */
function AccountCard({ bot, ctx }: { bot: string; ctx: CardContext }) {
  const [state, setState] = useState<{ rows: AccountRow[]; now: string; limited: Record<string, string> } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const t = useT();
  const agent = ctx.agents.find((a) => a.stage.key === bot);
  const name = bot === "lead" ? "The lead" : (agent?.look.name ?? "This bot");

  useEffect(() => {
    let live = true;
    Promise.all([
      api.getClaudeAccounts().catch(() => null),
      api.getOpenAIAccounts().catch(() => null),
      api.getBotAccounts(ctx.projectId).catch(() => null),
    ]).then(([c, o, b]) => {
      if (!live) return;
      const rows: AccountRow[] = [
        ...(c?.computer.logged_in ? [{ id: "computer", who: c.computer.email ?? t("This computer's login"), plan: "Claude" }] : []),
        ...(c?.accounts ?? []).map((a) => ({ id: a.id, who: a.name, plan: a.kind === "token" ? t("Claude subscription") : t("Claude API key") })),
        ...(o?.computer.logged_in ? [{ id: OPENAI_COMPUTER, who: t("This computer's Codex login"), plan: "ChatGPT (Codex)" }] : []),
        ...(o?.accounts ?? [])
          .filter((a) => !(a.kind === "chatgpt" && a.logged_in === false))
          .map((a) => ({ id: `openai:${a.id}`, who: a.name, plan: a.kind === "chatgpt" ? t("ChatGPT plan") : t("OpenAI API key") })),
      ];
      setState({ rows, now: runsOn(b, bot) || (c?.active_id ?? "computer"), limited: b?.limited ?? {} });
    });
    return () => {
      live = false;
    };
  }, [ctx.projectId, bot, done, t]);

  const move = async (row: AccountRow) => {
    setBusy(row.id);
    setProblem(null);
    try {
      const r = await api.switchBotAccount(ctx.projectId, bot, row.id);
      window.postMessage({ type: "gagesite:stage-changed" }, window.location.origin);
      const others = r.moved.filter((k) => k !== bot && k !== "lead").length;
      const what = bot === "lead" ? "you" : others ? `${name} and ${others} other bot${others === 1 ? "" : "s"}` : name;
      const shown = others ? (others === 1 ? t("{name} and 1 other bot", { name: t(name) }) : t("{name} and {n} other bots", { name: t(name), n: others })) : t(name);
      setDone(bot === "lead" ? t("Moved you to {account}.", { account: row.who }) : t("Moved {what} to {account}.", { what: shown, account: row.who }));
      await ctx.send?.(`I moved ${what} to ${row.who}. Start again now.`);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : t("Couldn't switch the account"));
    } finally {
      setBusy(null);
    }
  };

  const current = state?.rows.find((r) => r.id === state.now);
  const others = (state?.rows ?? []).filter((r) => r.id !== state?.now);
  const room = others.filter((r) => !(r.id in (state?.limited ?? {})));
  const full = others.filter((r) => r.id in (state?.limited ?? {}));
  const when = state ? state.limited[state.now] : undefined;
  return (
    <Shell
      icon={<ArrowsLeftRight size={15} weight="bold" />}
      title={t("{name}'s account", { name: t(name) })}
      aside={
        current && (
          <span className={`max-w-[55%] truncate text-[10.5px] ${when !== undefined ? "text-[#94570f]" : "text-muted-foreground"}`}>
            {current.who}
            {when !== undefined ? (when ? t(" · at its limit until {when}", { when }) : t(" · at its limit")) : ""}
          </span>
        )
      }
    >
      {!state ? (
        <span className="flex items-center gap-2 text-muted-foreground">
          <CircleNotch size={13} className="animate-spin" /> {t("Loading accounts…")}
        </span>
      ) : done ? (
        <span className="flex items-center gap-2 text-ink">
          <CheckCircle size={15} weight="fill" className="text-[#16714a]" /> {done}
        </span>
      ) : (
        <span className="block">
          <span className="mb-2 block text-muted-foreground">
            {room.length
              ? t("Move it to an account with room. Bots on the same account move with it.")
              : t("No other account has room right now. Add one in Settings, or wait for the reset.")}
          </span>
          <span className="flex flex-col gap-1.5">
            {[...room, ...full].map((r) => {
              const out = r.id in state.limited;
              return (
                <span key={r.id} className="flex items-center gap-3 rounded-lg border border-line px-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] font-medium text-ink">{r.who}</span>
                    <span className={`block truncate text-[11px] ${out ? "text-[#94570f]" : "text-muted-foreground"}`}>
                      {out ? (state.limited[r.id] ? t("At its limit · resets {when}", { when: state.limited[r.id] }) : t("At its limit")) : r.plan}
                    </span>
                  </span>
                  <button type="button" disabled={busy !== null || out} onClick={() => move(r)} className={out ? secondary : primary}>
                    {busy === r.id ? <CircleNotch size={13} className="animate-spin" /> : null}
                    {t("Use it")}
                  </button>
                </span>
              );
            })}
          </span>
          <Link href="/settings" className="mt-2 inline-block text-[11.5px] font-medium text-ink underline underline-offset-2 hover:no-underline">
            {t("Add another account in Settings")}
          </Link>
          {problem && <span className="mt-1.5 block text-danger">{problem}</span>}
        </span>
      )}
    </Shell>
  );
}

/* ---------- connecting ---------- */

/** GitHub, the live database and Vercel: the accounts the website goes online with, connected right here. */
export function AccountsCard({ ctx, bare = false }: { ctx: CardContext; bare?: boolean }) {
  const t = useT();
  const [github, setGithub] = useState<GitHubInfo | null | undefined>(undefined);
  const [vercel, setVercel] = useState<VercelInfo | null>(null);
  const [database, setDatabase] = useState<DbConnection | null>(null);
  const [needsDatabase, setNeedsDatabase] = useState(false);
  useEffect(() => {
    const id = ctx.projectId;
    let live = true;
    const load = () =>
      Promise.all([
        api.getGitHub(id).catch(() => null),
        api.getVercel(id).catch(() => null),
        api.getConnection(id).catch(() => null),
        api.getDeploy(id).catch(() => null),
      ]).then(([g, v, d, deploy]) => {
        if (!live) return;
        setGithub(g);
        setVercel(v);
        setDatabase(d);
        setNeedsDatabase(!!deploy?.has_database);
      });
    load();
    window.addEventListener(ACCOUNTS_CHANGED, load);
    return () => {
      live = false;
      window.removeEventListener(ACCOUNTS_CHANGED, load);
    };
  }, [ctx.projectId]);
  if (github === undefined) return <Loading />;
  const all = !!github && !!vercel && (!needsDatabase || !!database);
  return (
    <Shell
      bare={bare}
      icon={<Plug size={15} weight="bold" />}
      title={t("Accounts for going online")}
      aside={all && <span className="flex items-center gap-1 text-[10.5px] font-medium text-[#16714a]"><Check size={12} weight="bold" /> {t("All connected")}</span>}
    >
      <AccountRows
        projectId={ctx.projectId}
        github={github}
        database={database}
        vercel={vercel}
        needsDatabase={needsDatabase}
        suggestedName={ctx.projectName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}
        locked={false}
        onGitHubChange={setGithub}
        onDatabaseChange={setDatabase}
        onVercelChange={setVercel}
      />
    </Shell>
  );
}

function RepoCard({ ctx }: { ctx: CardContext }) {
  const t = useT();
  return (
    <Shell icon={<Plug size={15} weight="bold" />} title={t("GitHub repository")}>
      <RepoConnect projectId={ctx.projectId} compact />
    </Shell>
  );
}

/** A service from the Connections page: its keys set right here (never typed into the chat). */
export function ServiceCard({ id, bot, ctx, bare = false }: { id: string; bot: string | null; ctx: CardContext; bare?: boolean }) {
  const t = useT();
  const [service, setService] = useState<Connector | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const load = () =>
      api.getServices().then(
        ({ connectors }) => setService(connectors.find((c) => c.id === id) ?? null),
        () => setService((was) => was ?? null),
      );
    load();
    window.addEventListener(CONNECTORS_CHANGED, load); // a sign-in finished
    return () => window.removeEventListener(CONNECTORS_CHANGED, load);
  }, [id]);
  if (service === undefined) return <Loading />;
  if (!service) return null;
  const lacking = stillNeeds(service, ctx.setKeys);
  const signIn = needsSignIn(service);
  const keysLacking = lacking.length - (signIn ? 1 : 0);
  const on = ctx.agents.find((a) => a.stage.key === bot);
  // The bot this card is for, when the service isn't switched on for it yet: one tap does what its Connectors switch does.
  const offForBot = !!on && !!ctx.attachService && !!ctx.attached && !(ctx.attached[on.stage.key] ?? []).includes(service.id);
  const save = async (values: Record<string, string | null>) => {
    setBusy(true);
    setError(null);
    try {
      const { connectors } = await api.setServiceValues(service.id, values);
      setService(connectors.find((c) => c.id === service.id) ?? service);
      window.dispatchEvent(new Event(CONNECTORS_CHANGED));
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return (
    <Shell
      bare={bare}
      icon={<ConnectorTile brand={service.brand ?? catalogFor(service)?.brand} transport={service.transport} size={18} />}
      title={service.name}
      aside={
        lacking.length ? (
          <span className="text-[10.5px] font-medium text-[#94570f]">
            {keysLacking ? (keysLacking === 1 ? t("Needs a key") : t("Needs {n} keys", { n: keysLacking })) : t("Needs a sign-in")}
          </span>
        ) : (
          <span className="flex items-center gap-1 text-[10.5px] font-medium text-[#16714a]"><Check size={12} weight="bold" /> {t("Ready")}</span>
        )
      }
    >
      <span className="block text-[11.5px] text-muted-foreground">
        {keysLacking
          ? keysLacking === 1
            ? on
              ? t("Paste its key here so {name} can use it. It's saved encrypted, never shown in the chat.", { name: t(on.look.name) })
              : t("Paste its key here. It's saved encrypted, never shown in the chat.")
            : on
              ? t("Paste its keys here so {name} can use it. They're saved encrypted, never shown in the chat.", { name: t(on.look.name) })
              : t("Paste its keys here. They're saved encrypted, never shown in the chat.")
          : signIn
            ? on
              ? t("Sign in to {service} on its own page so {name} can use it. Stackee never sees your password.", { service: service.name, name: t(on.look.name) })
              : t("Sign in to {service} on its own page. Stackee never sees your password.", { service: service.name })
            : on
              ? t("{service} is set up for {name}.", { service: service.name, name: t(on.look.name) })
              : t("{service} is set up.", { service: service.name })}
      </span>
      {signIn && (
        <span className="mt-2 flex">
          <SignInButton
            id={service.id}
            label={t("Sign in to {service}", { service: service.name })}
            onError={setError}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[11.5px] font-medium text-white transition hover:bg-ink/85 active:scale-[0.97] disabled:opacity-60"
          />
        </span>
      )}
      {service.keys.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {service.keys.map((k) => (
            <TokenRow key={k} name={k} set={service.set.includes(k)} busy={busy} onSave={(value) => save({ [k]: value })} onClear={() => void save({ [k]: null })} />
          ))}
        </ul>
      )}
      {offForBot && (
        <span className="mt-2.5 flex">
          <button
            type="button"
            onClick={() => ctx.attachService!(on!.stage.key, service.id)}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line-strong px-3.5 text-[11.5px] font-medium transition hover:bg-surface-2 active:scale-[0.97]"
          >
            <Plug size={13} weight="bold" /> {t("Let {name} use it", { name: t(on!.look.name) })}
          </button>
        </span>
      )}
      {error && <span role="alert" className="mt-1.5 block text-[11px] text-danger">{error}</span>}
      <span className="mt-2.5 flex">
        <Link href="/settings/connectors" className="text-[11px] font-medium text-muted-foreground underline-offset-2 hover:text-ink hover:underline">
          {t("All services")}
        </Link>
      </span>
    </Shell>
  );
}

/**
 * A well-known service the owner hasn't added yet: one tap adds it (and opens its sign-in when it has one),
 * switches it on for the bot that needs it, and the card turns into the service's own card for any keys.
 */
function NewServiceCard({ brand, bot, ctx }: { brand: string; bot: string | null; ctx: CardContext }) {
  const t = useT();
  const item = CATALOG.find((i) => i.brand === brand);
  const [have, setHave] = useState<Connector | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const load = () =>
      api.getServices().then(
        ({ connectors }) => setHave(connectors.find((c) => (c.brand ?? catalogFor(c)?.brand) === brand) ?? null),
        () => setHave((was) => was ?? null),
      );
    load();
    window.addEventListener(CONNECTORS_CHANGED, load);
    return () => window.removeEventListener(CONNECTORS_CHANGED, load);
  }, [brand]);
  if (!item) return null;
  if (have === undefined) return <Loading />;
  if (have) return <ServiceCard id={have.id} bot={bot} ctx={ctx} />;
  const on = ctx.agents.find((a) => a.stage.key === bot);
  const add = async () => {
    const win = item.signin ? openSignInWindow() : null; // opened on the click, or the browser blocks it
    setBusy(true);
    setError(null);
    try {
      const before = (await api.getServices()).connectors;
      const { connectors } = await api.addService({ name: item.name, brand: item.brand, transport: item.transport, url: item.url, command: item.command, keys: item.keys });
      const added = connectors.find((c) => !before.some((b) => b.id === c.id));
      if (added && on && ctx.attachService) ctx.attachService(on.stage.key, added.id);
      window.dispatchEvent(new Event(CONNECTORS_CHANGED));
      if (added && item.signin) await signInToService(added.id, win);
      else win?.close();
    } catch (e) {
      win?.close();
      setError(e instanceof Error ? e.message : t("Couldn't connect {service}", { service: item.name }));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Shell
      icon={<ConnectorTile brand={item.brand} transport={item.transport} size={18} />}
      title={item.name}
      aside={<span className="text-[10.5px] font-medium text-[#94570f]">{t("Not added yet")}</span>}
    >
      <span className="block text-[11.5px] text-muted-foreground">
        {t(item.does)}.{" "}
        {item.folder
          ? t("It needs a folder on this computer, so it's set up on the Connections page.")
          : on
            ? item.signin
              ? t("Add it here and sign in on {service}'s own page. {name} gets it switched on.", { service: item.name, name: t(on.look.name) })
              : t("Add it here, then its key goes in this card. {name} gets it switched on.", { name: t(on.look.name) })
            : item.signin
              ? t("Add it here and sign in on {service}'s own page.", { service: item.name })
              : t("Add it here, then its key goes in this card.")}
      </span>
      <span className="mt-2.5 flex items-center gap-3">
        {item.folder ? (
          <Link
            href="/settings/connectors"
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[11.5px] font-medium text-white transition hover:bg-ink/85"
          >
            {t("Open Connections")}
          </Link>
        ) : (
          <button
            type="button"
            onClick={add}
            disabled={busy}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[11.5px] font-medium text-white transition hover:bg-ink/85 active:scale-[0.97] disabled:opacity-60"
          >
            {busy ? <CircleNotch size={13} className="animate-spin" /> : <Plus size={13} weight="bold" />}
            {busy ? t("Adding...") : t("Add {service}", { service: item.name })}
          </button>
        )}
      </span>
      {error && <span role="alert" className="mt-1.5 block text-[11px] text-danger">{error}</span>}
    </Shell>
  );
}

/* ---------- a schedule ---------- */

function AutomationCard({ card, ctx }: { card: Extract<ChatCard, { type: "automation" }>; ctx: CardContext }) {
  const t = useT();
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const bot = ctx.agents.find((a) => a.stage.key === card.bot);
  // Already on the schedule (put there from this card before, or on the Automations page).
  useEffect(() => {
    api.getAutomations(ctx.projectId).then(
      ({ automations }) => {
        const made = automations.find((a) => a.name === card.name && a.bot === card.bot);
        if (made) {
          setNext(made.next_at);
          setState("saved");
        }
      },
      () => undefined,
    );
  }, [ctx.projectId, card.name, card.bot]);
  const details = {
    project_id: ctx.projectId,
    bot: card.bot,
    name: card.name,
    instruction: card.instruction,
    repeat: card.repeat,
    at_time: card.at_time,
    days: card.days,
    every_hours: card.every_hours ?? 1,
    month_day: 1,
    on_date: card.on_date ?? new Date().toISOString().slice(0, 10),
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    enabled: true,
  };
  const save = async () => {
    setState("saving");
    setError(null);
    try {
      const { automations } = await api.addAutomation(details);
      const made = automations.filter((a) => a.name === card.name && a.bot === card.bot).at(-1);
      setNext(made?.next_at ?? null);
      setState("saved");
    } catch (e) {
      setError((e as Error).message);
      setState("idle");
    }
  };
  return (
    <Shell icon={<CalendarCheck size={15} weight="bold" />} title={card.name} aside={<span className="text-[10.5px] text-muted-foreground">{scheduleText(details)}</span>}>
      <span className="block text-[11.5px] text-muted-foreground">
        {bot ? <span className="font-medium text-ink">{t(bot.look.name)}</span> : t("A bot")}: {card.instruction}
      </span>
      {error && <span role="alert" className="mt-1.5 block text-[11px] text-danger">{error}</span>}
      <span className="mt-2.5 flex flex-wrap items-center gap-2">
        {state === "saved" ? (
          <span className="flex items-center gap-1.5 text-[11.5px] font-medium text-[#16714a]">
            <CheckCircle size={15} weight="fill" /> {t("On schedule")}
            {next && <span className="font-normal text-muted-foreground">{t("· next {when}", { when: new Date(next).toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" }) })}</span>}
          </span>
        ) : (
          <button type="button" onClick={save} disabled={state === "saving"} className={primary}>
            {state === "saving" ? <CircleNotch size={13} className="animate-spin" /> : <CalendarCheck size={13} weight="bold" />} {t("Put it on a schedule")}
          </button>
        )}
        <Link href="/settings/automations" className={secondary}>
          {state === "saved" ? t("Change it") : t("Change it first")}
        </Link>
      </span>
    </Shell>
  );
}

function Loading() {
  const t = useT();
  return <span className="block h-[86px] animate-pulse rounded-xl border border-line bg-surface-2/60" aria-label={t("Loading")} />;
}
