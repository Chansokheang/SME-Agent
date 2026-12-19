"use client";

import { ArrowSquareOut, CalendarBlank, CircleNotch, Clock, Lightning, PencilSimple, Play, Plus, Trash } from "@phosphor-icons/react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/shell/AppShell";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Badge, btn, RowMenu, type Tone } from "@/components/ui/kit";
import { Toggle } from "@/components/ui/motion";
import {
  api,
  type Automation,
  type AutomationDetails,
  type AutomationRepeat,
  type AutomationRun,
  type Automations,
  type AutomationTarget,
  type AutomationTrigger,
  type Connector,
} from "@/lib/api";
import { tr, useT, useTText } from "@/lib/i18n";

type T = (text: string, vars?: Record<string, string | number>) => string;

const input =
  "h-9 w-full rounded-md border border-line bg-surface px-2.5 text-[11.5px] outline-none transition placeholder:text-faint focus:border-primary focus:ring-2 focus:ring-primary/15";
const label = "mb-1 block text-[10.5px] font-medium text-muted-foreground";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const REPEATS: { value: AutomationRepeat; label: string }[] = [
  { value: "daily", label: "Every day" },
  { value: "weekdays", label: "Weekdays" },
  { value: "weekly", label: "On certain days" },
  { value: "hours", label: "Every few hours" },
  { value: "monthly", label: "Every month" },
  { value: "once", label: "Once" },
  { value: "when", label: "When something happens" },
];
const SOURCES: { value: AutomationTrigger["source"]; label: string; host?: string }[] = [
  { value: "gmail", label: "A new email in Gmail", host: "gmailmcp.googleapis.com" },
  { value: "calendar", label: "A Google Calendar event", host: "calendarmcp.googleapis.com" },
  { value: "telegram", label: "A message to your Telegram bot" },
];
const EVERY_HOURS = [1, 2, 3, 4, 6, 8, 12];

/** Ideas for a first automation: picking one fills the form. */
const IDEAS: { name: string; instruction: string; repeat: AutomationRepeat; at_time: string; days?: number[] }[] = [
  {
    name: "Morning website check",
    instruction: "Open the live website, check the main pages load and the forms work, and report anything broken.",
    repeat: "weekdays",
    at_time: "08:30",
  },
  {
    name: "Weekly summary",
    instruction: "Summarise what changed in the team's work this week and list what is still open, most important first.",
    repeat: "weekly",
    at_time: "17:00",
    days: [4],
  },
  {
    name: "Competitor prices",
    instruction: "Look up our main competitors' prices and tell me what changed since the last check.",
    repeat: "daily",
    at_time: "09:00",
  },
];

const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

/** "Weekdays at 09:00", "Every 6 hours from 09:00", ... */
export function scheduleText(a: Pick<AutomationDetails, "repeat" | "at_time" | "days" | "every_hours" | "month_day" | "on_date">, t: T = tr): string {
  switch (a.repeat) {
    case "when":
      return t("When something happens");
    case "hours":
      return a.every_hours === 1 ? t("Every hour at :{minute}", { minute: a.at_time.slice(3) }) : t("Every {n} hours from {time}", { n: a.every_hours, time: a.at_time });
    case "weekdays":
      return t("Weekdays at {time}", { time: a.at_time });
    case "weekly":
      return t("Every {days} at {time}", { days: a.days.map((d) => t(DAYS[d])).join(", "), time: a.at_time });
    case "monthly":
      return t("Monthly on day {day} at {time}", { day: a.month_day, time: a.at_time });
    case "once":
      return t("Once, {date} at {time}", {
        date: a.on_date ? new Date(`${a.on_date}T00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : t("no date"),
        time: a.at_time,
      });
    default:
      return t("Every day at {time}", { time: a.at_time });
  }
}

function when(iso: string | null, t: T): string {
  if (!iso) return "";
  const d = new Date(iso);
  const today = new Date();
  const tomorrow = new Date(today.getTime() + 86_400_000);
  const time = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false });
  if (d.toDateString() === today.toDateString()) return t("today {time}", { time });
  if (d.toDateString() === tomorrow.toDateString()) return t("tomorrow {time}", { time });
  return `${d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}, ${time}`;
}

const RUN_TONE: Record<AutomationRun["status"], Tone> = { sent: "green", skipped: "amber", missed: "gray", failed: "red" };
const RUN_LABEL: Record<AutomationRun["status"], string> = { sent: "Ran", skipped: "Skipped", missed: "Missed", failed: "Failed" };
type Outcome = NonNullable<AutomationRun["result"]>["state"];
const OUTCOME_TONE: Record<Outcome, Tone> = { working: "blue", waiting: "amber", done: "green", failed: "red", stopped: "gray" };
const OUTCOME_LABEL: Record<Outcome, string> = { working: "Working", waiting: "Waits for you", done: "Done", failed: "Failed", stopped: "Stopped" };

/** One run in plain words: its badge (how it ended, when known) and what to say after the time. */
function runView(run: AutomationRun): { tone: Tone; label: string; note: string } {
  if (run.status === "sent" && run.result) {
    return { tone: OUTCOME_TONE[run.result.state], label: OUTCOME_LABEL[run.result.state], note: run.result.note };
  }
  return { tone: RUN_TONE[run.status], label: RUN_LABEL[run.status], note: run.status === "sent" ? "" : run.note };
}

/** A run on one line: badge, when, and the note (why it was skipped or failed). */
function RunLine({ run }: { run: AutomationRun }) {
  const t = useT();
  const tText = useTText();
  const v = runView(run);
  return (
    <span className="flex min-w-0 items-center gap-1.5" title={v.note ? tText(v.note) : undefined}>
      <Badge tone={v.tone}>{t(v.label)}</Badge>
      <span className="truncate">
        {when(run.at, t)}
        {v.note && `: ${tText(v.note)}`}
      </span>
    </span>
  );
}

/** Loads every automation (or one project's), and keeps them fresh as runs happen. */
export function useAutomations(projectId?: string) {
  const [data, setData] = useState<Automations | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(
    () =>
      api
        .getAutomations(projectId)
        .then((d) => {
          setData(d);
          setError(null);
        })
        .catch((e) => setError((e as Error).message)),
    [projectId],
  );
  useEffect(() => {
    load();
    const t = window.setInterval(load, 30_000);
    return () => window.clearInterval(t);
  }, [load]);
  return { data, setData, error, setError, reload: load };
}

type Editing = { id?: string; draft: AutomationDetails } | null;

function blank(targets: AutomationTarget[], fixed?: { projectId: string; bot: string }): AutomationDetails {
  const first = targets[0];
  return {
    project_id: fixed?.projectId ?? first?.project_id ?? "",
    bot: fixed?.bot ?? first?.bots[0]?.key ?? "",
    name: "",
    instruction: "",
    repeat: "daily",
    at_time: "09:00",
    days: [0],
    every_hours: 4,
    month_day: 1,
    on_date: "",
    tz: zone(),
    enabled: true,
  };
}

const detailsOf = (a: Automation): AutomationDetails => ({
  project_id: a.project_id,
  bot: a.bot,
  name: a.name,
  instruction: a.instruction,
  repeat: a.repeat,
  at_time: a.at_time,
  days: a.days.length ? a.days : [0],
  every_hours: a.every_hours,
  month_day: a.month_day,
  on_date: a.on_date,
  tz: a.tz,
  enabled: a.enabled,
  trigger: a.trigger ?? null,
});

/**
 * Automations: bots that work on a schedule. Each one gives a bot an instruction at set times; it
 * reaches the bot through its project's lead chat, so the bot works as it does for the owner, and its
 * reply is in that chat.
 */
export default function AutomationsPanel({ title = "Routines" }: { title?: string } = {}) {
  const t = useT();
  const tText = useTText();
  const { data, setData, error, setError } = useAutomations();
  const [editing, setEditing] = useState<Editing>(null);
  const targets = data?.targets ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t(title)}
        description={t("Put bots on a schedule. At each time the bot gets its instruction in the team's chat, and its reply waits for you there.")}
        actions={
          data && targets.length > 0 ? (
            <button type="button" className={btn.primary} onClick={() => setEditing({ draft: blank(targets) })}>
              <Plus size={14} /> {t("New routine")}
            </button>
          ) : undefined
        }
      />
      {error && <p className="text-sm text-danger">{tText(error)}</p>}
      {!data ? (
        <div className="space-y-2" aria-hidden>
          {[0, 1].map((i) => (
            <div key={i} className="h-[92px] animate-pulse rounded-xl bg-surface-2" />
          ))}
        </div>
      ) : !targets.length && !data.automations.length ? (
        <div className="rounded-xl border border-dashed border-line-strong px-5 py-8 text-center">
          <p className="text-sm font-medium">{t("No bots to schedule yet")}</p>
          <p className="mx-auto mt-1 max-w-md text-[11.5px] text-muted-foreground">{t("Make a team and wire a bot to the lead on its canvas. Then any of its bots can work on a schedule.")}</p>
          <Link href="/" className={`${btn.secondary} mt-4`}>
            {t("Go to teams")}
          </Link>
        </div>
      ) : !data.automations.length ? (
        <Ideas onPick={(idea) => setEditing({ draft: { ...blank(targets), ...idea, name: t(idea.name), instruction: t(idea.instruction), days: idea.days ?? [0] } })} />
      ) : (
        <AutomationList
          list={data.automations}
          onChange={setData}
          onError={setError}
          onEdit={(a) => setEditing({ id: a.id, draft: detailsOf(a) })}
        />
      )}
      {editing && (
        <Dialog open onOpenChange={(o) => !o && setEditing(null)}>
          <DialogContent className="max-h-[min(760px,calc(100vh-2rem))] gap-0 overflow-y-auto p-0 sm:max-w-[540px]">
            <Editor
              editing={editing}
              targets={targets}
              onDone={(next) => {
                setData(next);
                setEditing(null);
              }}
            />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function Ideas({ onPick }: { onPick: (idea: (typeof IDEAS)[number]) => void }) {
  const t = useT();
  return (
    <div className="rounded-xl border border-line px-5 py-5">
      <p className="text-sm font-medium">{t("No routines yet")}</p>
      <p className="mt-0.5 text-[11.5px] text-muted-foreground">{t("Start from an idea, press New routine, or ask the Chief in your own words.")}</p>
      <ul className="mt-4 grid gap-2 md:grid-cols-3">
        {IDEAS.map((idea) => (
          <li key={idea.name}>
            <button
              type="button"
              onClick={() => onPick(idea)}
              className="row-hover flex h-full w-full flex-col items-start gap-1 rounded-lg border border-line px-3 py-3 text-left transition active:scale-[0.99]"
            >
              <span className="text-[11.5px] font-medium">{t(idea.name)}</span>
              <span className="text-xs text-muted-foreground">{scheduleText({ every_hours: 1, month_day: 1, on_date: "", days: [], ...idea }, t)}</span>
              <span className="line-clamp-2 text-xs text-faint">{t(idea.instruction)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The automations as cards: switch, schedule, bot, next and last run, and actions. */
export function AutomationList({
  list,
  onChange,
  onError,
  onEdit,
  showBot = true,
}: {
  list: Automation[];
  onChange: (next: Automations) => void;
  onError: (message: string | null) => void;
  onEdit: (a: Automation) => void;
  showBot?: boolean;
}) {
  const t = useT();
  const tText = useTText();
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ id: string; text: string } | null>(null);

  const act = async (id: string, work: () => Promise<Automations & { note?: string }>) => {
    setBusy(id);
    onError(null);
    try {
      const next = await work();
      onChange(next);
      if (next.note) setNotice({ id, text: next.note });
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <ul className="space-y-2">
      {list.map((a) => {
        const last = a.history[0];
        return (
          <li key={a.id} className="rounded-xl border border-line bg-surface px-4 py-3.5">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-[9px] bg-surface-2 text-muted-foreground">
                {a.repeat === "when" ? <Lightning size={17} /> : a.repeat === "once" ? <CalendarBlank size={17} /> : <Clock size={17} />}
              </span>
              <div className="min-w-0 flex-1">
                <p className={`truncate text-sm font-medium ${a.enabled ? "" : "text-muted-foreground"}`}>{a.name}</p>
                <p className="text-xs text-muted-foreground">
                  {a.repeat === "when" && a.trigger_text ? a.trigger_text : scheduleText(a, t)}
                  {showBot && (
                    <>
                      {" · "}
                      <span className="text-ink">{a.bot_name ?? t("A removed bot")}</span>
                      {a.project && !a.solo && <> {t("in {project}", { project: a.project })}</>}
                    </>
                  )}
                </p>
                <p className="mt-1 line-clamp-2 text-xs text-faint">{a.instruction}</p>
                {a.trigger_problem && <p className="mt-1 text-xs text-danger">{tText(a.trigger_problem)}</p>}
              </div>
              <Toggle
                on={a.enabled}
                label={a.enabled ? t("Pause {name}", { name: a.name }) : t("Turn on {name}", { name: a.name })}
                disabled={busy === a.id}
                onClick={() => act(a.id, () => api.changeAutomation(a.id, { ...detailsOf(a), enabled: !a.enabled }))}
              />
              <RowMenu
                label={t("More for {name}", { name: a.name })}
                items={[
                  { label: t("Edit"), icon: PencilSimple, onClick: () => onEdit(a) },
                  {
                    label: t("Delete"),
                    icon: Trash,
                    danger: true,
                    onClick: () =>
                      window.confirm(t("Delete the routine \"{name}\"? It stops running; what it already did stays in its chat.", { name: a.name })) &&
                      act(a.id, () => api.removeAutomation(a.id)),
                  },
                ]}
              />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line pt-2.5 text-xs text-muted-foreground">
              <span>
                {a.enabled && a.next_at ? (
                  <>
                    {t("Next:")} <span className="text-ink">{when(a.next_at, t)}</span>
                  </>
                ) : a.enabled && a.repeat === "when" ? (
                  t("Watching for it")
                ) : a.enabled ? (
                  t("Nothing planned")
                ) : a.repeat === "once" && last?.status === "sent" ? (
                  t("Ran once, finished")
                ) : a.repeat === "once" && last ? (
                  t("Its time has passed")
                ) : (
                  t("Paused")
                )}
              </span>
              {last ? <RunLine run={last} /> : <span>{t("Not run yet")}</span>}
              <span className="ml-auto flex items-center gap-1">
                <Link href={`/${a.project_id}`} className={`${btn.ghost} h-7 px-2 text-xs`}>
                  {t("Open chat")} <ArrowSquareOut size={12} />
                </Link>
                <button type="button" disabled={busy === a.id} className={`${btn.line} h-7`} onClick={() => act(a.id, () => api.runAutomation(a.id))}>
                  {busy === a.id ? <CircleNotch size={12} className="animate-spin" /> : <Play size={12} weight="fill" />}
                  {t("Run now")}
                </button>
              </span>
            </div>
            {notice?.id === a.id && <p className="mt-2 text-xs text-muted-foreground">{tText(notice.text)}.</p>}
            {a.history.length > 1 && (
              <details className="mt-2 text-xs text-muted-foreground">
                <summary className="w-fit cursor-pointer select-none hover:text-ink">{t("Past runs ({n})", { n: a.history.length })}</summary>
                <ul className="mt-1.5 space-y-1 border-l-2 border-line pl-2.5">
                  {a.history.map((run) => (
                    <li key={run.at}>
                      <RunLine run={run} />
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function problem(d: AutomationDetails): string | null {
  if (!d.bot) return "Pick a bot";
  if (!d.name.trim()) return "Give it a name";
  if (!d.instruction.trim()) return "Say what the bot should do";
  if (d.repeat === "weekly" && !d.days.length) return "Pick at least one day";
  if (d.repeat === "once" && !d.on_date) return "Pick the date";
  if (d.repeat === "when") {
    const w = d.trigger;
    if (!w) return "Pick what starts it";
    if (w.source !== "telegram" && !w.connectors?.length) return w.source === "gmail" ? "Pick the Gmail account to watch" : "Pick the Google Calendar to watch";
    if (w.source === "gmail" && !w.match.trim()) return "Say which emails start it";
  }
  return null;
}

/** What starts a "when" automation: the source, the accounts it watches (signed-in Google services) and
 * which items count. */
function TriggerFields({ value, onChange }: { value: AutomationTrigger; onChange: (next: AutomationTrigger) => void }) {
  const t = useT();
  const [services, setServices] = useState<Connector[] | null>(null);
  useEffect(() => {
    api
      .getServices()
      .then((s) => setServices(s.connectors))
      .catch(() => setServices([]));
  }, []);
  const source = SOURCES.find((s) => s.value === value.source) ?? SOURCES[0];
  const accounts = (services ?? []).filter((c) => source.host && c.url.includes(source.host));
  const picked = value.connectors ?? [];
  const set = (change: Partial<AutomationTrigger>) => onChange({ ...value, ...change });
  return (
    <div className="space-y-3 rounded-lg border border-line bg-surface-2/40 p-3">
      <div>
        <label className={label} htmlFor="auto-source">
          {t("Starts it")}
        </label>
        <select
          id="auto-source"
          className={input}
          value={value.source}
          onChange={(e) => onChange({ source: e.target.value as AutomationTrigger["source"], connectors: [], match: "", event: "new", minutes: 10 })}
        >
          {SOURCES.map((s) => (
            <option key={s.value} value={s.value}>
              {t(s.label)}
            </option>
          ))}
        </select>
      </div>
      {source.host && (
        <div>
          <span className={label}>{value.source === "gmail" ? t("Gmail accounts to watch") : t("Calendars to watch")}</span>
          {services === null ? (
            <div className="h-8 animate-pulse rounded-md bg-surface-2" aria-hidden />
          ) : accounts.length === 0 ? (
            <p className="text-[11px] text-muted-foreground">
              {t("None connected yet.")}{" "}
              <Link href="/settings/connectors" className="font-medium text-primary hover:underline">
                {t("Connect one")}
              </Link>
            </p>
          ) : (
            <div className="space-y-1">
              {accounts.map((c) => (
                <label key={c.id} className="flex items-center gap-2 text-[11.5px]">
                  <input
                    type="checkbox"
                    checked={picked.includes(c.id)}
                    onChange={(e) => set({ connectors: e.target.checked ? [...picked, c.id] : picked.filter((i) => i !== c.id) })}
                  />
                  <span className="truncate">{c.account || c.name}</span>
                  {!c.signed_in && <span className="text-[10.5px] text-amber-700">{t("not signed in")}</span>}
                </label>
              ))}
            </div>
          )}
        </div>
      )}
      {value.source === "calendar" && (
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={label} htmlFor="auto-event">
              {t("When")}
            </label>
            <select id="auto-event" className={input} value={value.event ?? "new"} onChange={(e) => set({ event: e.target.value as "new" | "before" })}>
              <option value="new">{t("A new event or invitation")}</option>
              <option value="before">{t("Before each event")}</option>
            </select>
          </div>
          {value.event === "before" && (
            <div>
              <label className={label} htmlFor="auto-minutes">
                {t("Minutes before")}
              </label>
              <input
                id="auto-minutes"
                type="number"
                min={1}
                max={1440}
                className={input}
                value={value.minutes ?? 10}
                onChange={(e) => set({ minutes: Math.max(1, Math.min(1440, Number(e.target.value) || 10)) })}
              />
            </div>
          )}
        </div>
      )}
      <div>
        <label className={label} htmlFor="auto-match">
          {value.source === "gmail" ? t("Which emails") : value.source === "calendar" ? t("Words in the title (optional)") : t("Words in the message (optional)")}
        </label>
        <input
          id="auto-match"
          className={input}
          maxLength={300}
          value={value.match}
          placeholder={value.source === "gmail" ? "from:anthropic.com subject:receipt" : value.source === "calendar" ? t("Meeting") : t("order, price")}
          onChange={(e) => set({ match: e.target.value })}
        />
        <p className="mt-1 text-[10px] text-faint">
          {value.source === "gmail"
            ? t("Written as you would search in Gmail.")
            : value.source === "telegram"
              ? t("Messages other people send your bot. They're never answered by it on their own.")
              : t("Empty: every event.")}
        </p>
      </div>
    </div>
  );
}

/** Add or change one automation. `fixed` keeps it on one bot (from that bot's settings). */
export function Editor({
  editing,
  targets,
  fixed,
  onDone,
}: {
  editing: NonNullable<Editing>;
  targets: AutomationTarget[];
  fixed?: boolean;
  onDone: (next: Automations) => void;
}) {
  const t = useT();
  const tText = useTText();
  const [d, setD] = useState<AutomationDetails>(editing.draft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (change: Partial<AutomationDetails>) => setD((x) => ({ ...x, ...change }));
  const missing = problem(d);
  const botName = targets.find((target) => target.project_id === d.project_id)?.bots.find((b) => b.key === d.bot)?.name;

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      onDone(editing.id ? await api.changeAutomation(editing.id, d) : await api.addAutomation(d));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <form
      className="p-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (!missing && !busy) save();
      }}
    >
      <DialogTitle>{editing.id ? t("Edit routine") : t("New routine")}</DialogTitle>
      <DialogDescription className="mt-0.5 text-[11.5px]">
        {fixed && botName ? t("{name} gets this instruction at each time.", { name: botName }) : t("A bot gets this instruction at each time, in its team's chat.")}
      </DialogDescription>
      <div className="mt-5 space-y-4">
        <div>
          <label className={label} htmlFor="auto-name">
            {t("Name")}
          </label>
          <input id="auto-name" className={input} value={d.name} maxLength={80} placeholder={t("Morning website check")} onChange={(e) => set({ name: e.target.value })} />
        </div>
        {!fixed && (
          <div>
            <label className={label} htmlFor="auto-bot">
              {t("Bot")}
            </label>
            <select
              id="auto-bot"
              className={input}
              value={`${d.project_id}|${d.bot}`}
              onChange={(e) => {
                const [project_id, bot] = e.target.value.split("|");
                set({ project_id, bot });
              }}
            >
              {!d.bot && <option value="|">{t("Pick a bot")}</option>}
              {targets.map((target) => (
                <optgroup key={target.project_id} label={target.solo ? t("{project} (on its own)", { project: target.project }) : target.project}>
                  {target.bots.map((b) => (
                    <option key={b.key} value={`${target.project_id}|${b.key}`}>
                      {b.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
        )}
        <div>
          <label className={label} htmlFor="auto-instruction">
            {t("Instruction")}
          </label>
          <textarea
            id="auto-instruction"
            rows={4}
            maxLength={4000}
            value={d.instruction}
            placeholder={t("Check the live website and report anything broken.")}
            onChange={(e) => set({ instruction: e.target.value })}
            className="w-full resize-y rounded-md border border-line bg-surface px-2.5 py-2 text-[11.5px] leading-relaxed outline-none placeholder:text-faint focus:border-primary focus:ring-2 focus:ring-primary/15"
          />
          <p className="mt-1 text-[10px] text-faint">{t("Written as you would to the bot in chat. It uses its own connectors, skills and switches.")}</p>
        </div>
        <div className={`grid gap-3 ${d.repeat === "when" ? "grid-cols-1" : "grid-cols-2"}`}>
          <div>
            <label className={label} htmlFor="auto-repeat">
              {t("How often")}
            </label>
            <select
              id="auto-repeat"
              className={input}
              value={d.repeat}
              onChange={(e) => {
                const repeat = e.target.value as AutomationRepeat;
                set({ repeat, trigger: repeat === "when" ? (d.trigger ?? { source: "gmail", connectors: [], match: "" }) : d.trigger });
              }}
            >
              {REPEATS.map((r) => (
                <option key={r.value} value={r.value}>
                  {t(r.label)}
                </option>
              ))}
            </select>
          </div>
          {d.repeat !== "when" && (
            <div>
              <label className={label} htmlFor="auto-time">
                {d.repeat === "hours" ? t("Starting at") : t("Time")}
              </label>
              <input id="auto-time" type="time" className={input} value={d.at_time} onChange={(e) => e.target.value && set({ at_time: e.target.value })} />
            </div>
          )}
        </div>
        {d.repeat === "when" && d.trigger && <TriggerFields value={d.trigger} onChange={(trigger) => set({ trigger })} />}
        {d.repeat === "hours" && (
          <div>
            <label className={label} htmlFor="auto-every">
              {t("Every")}
            </label>
            <select id="auto-every" className={input} value={d.every_hours} onChange={(e) => set({ every_hours: Number(e.target.value) })}>
              {EVERY_HOURS.map((h) => (
                <option key={h} value={h}>
                  {h === 1 ? t("hour") : t("{n} hours", { n: h })}
                </option>
              ))}
            </select>
          </div>
        )}
        {d.repeat === "weekly" && (
          <div>
            <span className={label}>{t("Days")}</span>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("Days")}>
              {DAYS.map((name, i) => {
                const on = d.days.includes(i);
                return (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={on}
                    onClick={() => set({ days: on ? d.days.filter((x) => x !== i) : [...d.days, i].sort() })}
                    className={`h-8 w-11 rounded-full border text-[10.5px] font-medium transition active:scale-[0.96] ${
                      on ? "border-ink bg-ink text-white" : "border-line text-muted-foreground hover:bg-surface-2 hover:text-ink"
                    }`}
                  >
                    {t(name)}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {d.repeat === "monthly" && (
          <div>
            <label className={label} htmlFor="auto-day">
              {t("Day of the month")}
            </label>
            <select id="auto-day" className={input} value={d.month_day} onChange={(e) => set({ month_day: Number(e.target.value) })}>
              {Array.from({ length: 28 }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
        )}
        {d.repeat === "once" && (
          <div>
            <label className={label} htmlFor="auto-date">
              {t("Date")}
            </label>
            <input id="auto-date" type="date" className={input} value={d.on_date} onChange={(e) => set({ on_date: e.target.value })} />
          </div>
        )}
        <p className="text-[10px] text-faint">
          {d.repeat === "when"
            ? t("Gmail and Calendar are checked every minute; a Telegram message starts it at once. Stackee must be running. Only what arrives after you save it counts, and if the bot is busy it runs as soon as it's free.")
            : t("{schedule}, {zone} time. Stackee must be running then (up to an hour late is fine); a time missed for longer is skipped. If the bot is still busy with earlier work, that time is skipped too (a one-time routine tries again for up to an hour).", {
            schedule: scheduleText(d, t),
            zone: d.tz.replace(/_/g, " "),
          })}
        </p>
      </div>
      {error && <p className="mt-3 text-xs text-danger">{tText(error)}</p>}
      <div className="mt-6 flex items-center justify-end gap-2">
        {missing && <span className="mr-auto text-xs text-faint">{t(missing)}</span>}
        <button type="submit" disabled={Boolean(missing) || busy} className={btn.primary}>
          {busy && <CircleNotch size={13} className="animate-spin" />}
          {editing.id ? t("Save") : t("Create routine")}
        </button>
      </div>
    </form>
  );
}

/**
 * One bot's automations, for its settings: what it does on a schedule, with a button to add one for it.
 * The full list (every bot) is under Settings, Automations.
 */
export function BotAutomations({ projectId, bot }: { projectId: string; bot: string }) {
  const t = useT();
  const tText = useTText();
  const { data, setData: setAll, error, setError } = useAutomations(projectId);
  const [editing, setEditing] = useState<Editing>(null);
  // Changes answer with every project's automations: keep this project's.
  const setData = (next: Automations) => setAll({ ...next, automations: next.automations.filter((a) => a.project_id === projectId) });
  if (!data) return <div className="h-16 animate-pulse rounded-lg bg-surface-2" aria-hidden />;
  const mine = data.automations.filter((a) => a.bot === bot);
  const known = data.targets.some((target) => target.project_id === projectId && target.bots.some((b) => b.key === bot));
  return (
    <div className="space-y-2">
      {error && <p className="text-xs text-danger">{tText(error)}</p>}
      {mine.length > 0 ? (
        <AutomationList list={mine} showBot={false} onChange={setData} onError={setError} onEdit={(a) => setEditing({ id: a.id, draft: detailsOf(a) })} />
      ) : (
        <p className="text-[11.5px] text-muted-foreground">
          {known ? t("This bot works only when asked. Give it work on a schedule, like a check every morning.") : t("Wire this bot to the lead to put it on a schedule.")}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {known && (
          <button type="button" className={btn.line} onClick={() => setEditing({ draft: blank(data.targets, { projectId, bot }) })}>
            <Plus size={13} /> {t("Add routine")}
          </button>
        )}
        {/* A full load: the start page reads its section from the address when it opens. */}
        <button
          type="button"
          onClick={() => window.location.assign("/?view=routines")}
          className="inline-flex items-center gap-1 text-xs font-medium text-accent-foreground hover:underline"
        >
          {t("All routines")}
        </button>
      </div>
      {editing && (
        <Dialog open onOpenChange={(o) => !o && setEditing(null)}>
          <DialogContent className="max-h-[min(760px,calc(100vh-2rem))] gap-0 overflow-y-auto p-0 sm:max-w-[540px]">
            <Editor
              editing={editing}
              targets={data.targets}
              fixed
              onDone={(next) => {
                setData(next);
                setEditing(null);
              }}
            />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
