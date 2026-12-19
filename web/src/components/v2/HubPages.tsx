"use client";

import {
  ArrowSquareOut,
  Bell,
  CheckCircle,
  Clock,
  File,
  FileDoc,
  FilePdf,
  FileText,
  ImageSquare,
  MagnifyingGlass,
  PaperPlaneRight,
  Robot,
  Warning,
  XCircle,
} from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import AutomationsPanel from "@/components/automations/AutomationsPanel";
import ConnectorsPanel from "@/components/connectors/ConnectorsPanel";
import { PageHeader } from "@/components/shell/AppShell";
import { chatTime, preview, useSoloChats } from "@/components/shell/ChatList";
import { customLook } from "@/components/team/agents";
import { leadColor, OrbFace } from "@/components/team/Orb";
import { api, type ActivityItem, type HubFile, type LeadChatSummary, type SendRequest } from "@/lib/api";
import { useT, useTText } from "@/lib/i18n";
import { ChiefAvatar } from "./ChiefChat";
import { showSend } from "./SendAsks";

/** The pages the sidebar opens beside the Chief and the teams, in the middle of the screen. */

/** A team as a folder in its own colour; an amber dot says it needs the owner. That it's working shows beside the
 *  name instead (TeamWorking): over the folder it collided with the outline and read as a broken circle. */
export function TeamFolder({ id, needsYou = false, size = 18 }: { id: string; needsYou?: boolean; size?: number }) {
  const color = leadColor(id);
  return (
    <span className="relative grid shrink-0 place-items-center" style={{ width: size + 4, height: size + 4 }}>
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
        <path d="M3 7.2c0-1.2 1-2.2 2.2-2.2h3.9c.6 0 1.1.2 1.5.6l1.3 1.3c.4.4.9.6 1.5.6h5.4c1.2 0 2.2 1 2.2 2.2v8.1c0 1.2-1 2.2-2.2 2.2H5.2C4 20 3 19 3 17.8V7.2Z" fill={color} fillOpacity={0.18} stroke={color} strokeWidth={1.6} strokeLinejoin="round" />
        <path d="M3 10h18" stroke={color} strokeWidth={1.6} />
      </svg>
      {needsYou && <span className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-amber-500 ring-2 ring-sidebar" />}
    </span>
  );
}

/** A team at work, at the end of its row: a faint ring with one turning arc. */
export function TeamWorking() {
  const t = useT();
  return (
    <span
      role="status"
      aria-label={t("Working")}
      title={t("Working")}
      className="size-3 shrink-0 animate-spin rounded-full border-[1.5px] border-[#2266d4]/20 border-t-[#2266d4] motion-reduce:animate-none"
    />
  );
}

function Page({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[860px] px-6 py-7 max-md:px-4 max-md:py-5">{children}</div>
    </div>
  );
}

function Empty({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <div className="mt-6 flex flex-col items-center gap-2 rounded-2xl border border-dashed border-line-strong px-6 py-12 text-center text-[13px] text-muted-foreground">
      <span className="text-faint">{icon}</span>
      {text}
    </div>
  );
}

/** Messages bots want to send, waiting for the owner's OK (every team's and the Chief's), and ones that didn't go. */
export function useWaitingSends(): SendRequest[] {
  const [rows, setRows] = useState<SendRequest[]>([]);
  useEffect(() => {
    const load = () =>
      api
        .listSends({})
        .then((all) => setRows(all.filter((r) => ["asking", "failed", "unsure"].includes(r.status))))
        .catch(() => undefined);
    load();
    const timer = window.setInterval(() => document.visibilityState === "visible" && load(), 4000);
    return () => window.clearInterval(timer);
  }, []);
  return rows;
}

export const sendTo = (r: SendRequest) => r.fields.find((f) => f.label === "To")?.text || r.service;
export const sendLine = (t: ReturnType<typeof useT>, r: SendRequest) =>
  r.status === "asking" ? t("Read it and say if it may go out") : t("It didn't go out: see why");

/** Every team waiting on the owner (a question, an approval), with what it asks, and the owner's own bots that
 *  wait for them: the sidebar's count has both. */
export function WaitingPage({ teams, onChief }: { teams: LeadChatSummary[] | null; onChief: () => void }) {
  const t = useT();
  const tText = useTText();
  const waiting = (teams ?? []).filter((c) => c.needs_you);
  const solo = useSoloChats();
  const bots = (solo ?? []).filter((b) => b.needs_you);
  const sends = useWaitingSends();
  return (
    <Page>
      <PageHeader title={t("Waiting for you")} description={t("Teams and bots with a question or something to approve.")} />
      {teams === null || solo === null ? (
        <div className="mt-6 space-y-2" aria-hidden>
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-[68px] animate-pulse rounded-xl bg-surface-2" />
          ))}
        </div>
      ) : waiting.length + bots.length + sends.length === 0 ? (
        <Empty icon={<Bell size={26} />} text={t("Nothing is waiting for you.")} />
      ) : (
        <ul className="mt-6 space-y-2">
          {sends.map((r) => (
            <li key={`send-${r.id}`}>
              <button
                type="button"
                onClick={() => {
                  showSend(r.id);
                  onChief();
                }}
                className="flex w-full items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-left transition hover:border-line-strong hover:bg-surface-2/50"
              >
                <span className="grid size-[26px] shrink-0 place-items-center text-[#b4690e]">
                  <PaperPlaneRight size={20} weight="fill" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-semibold text-ink">
                    {t("Message to {who}", { who: sendTo(r) })}
                  </span>
                  <span className="block truncate text-[12.5px] text-amber-700">
                    {sendLine(t, r)} · {[r.project, tText(r.bot_name)].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="shrink-0 text-[11px] text-faint">{chatTime(r.asked_at)}</span>
              </button>
            </li>
          ))}
          {bots.map((b) => {
            const look = customLook({ id: b.bot_id, name: b.name, does: b.does, color: b.color, icon: b.icon, character: b.character ?? undefined, after: "" });
            return (
              <li key={b.bot_id}>
                <Link
                  href={`/v2/bot/${encodeURIComponent(b.bot_id)}`}
                  className="flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 transition hover:border-line-strong hover:bg-surface-2/50"
                >
                  <span className="grid size-[26px] shrink-0 place-items-center">
                    <OrbFace color={look.color} character={look.character} state="your_turn" size={24} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-semibold text-ink">{b.name}</span>
                    <span className="block truncate text-[12.5px] text-amber-700">
                      {b.last?.text ? t("Needs you: {text}", { text: tText(b.last.text) }) : t("Waiting for your reply")}
                    </span>
                  </span>
                  <span className="shrink-0 text-[11px] text-faint">{chatTime(b.last?.at ?? b.created_at)}</span>
                </Link>
              </li>
            );
          })}
          {waiting.map((c) => (
            <li key={c.id}>
              <Link
                href={`/${c.id}`}
                className="flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 transition hover:border-line-strong hover:bg-surface-2/50"
              >
                <TeamFolder id={c.id} needsYou size={22} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-semibold text-ink">{c.name}</span>
                  <span className="block truncate text-[12.5px] text-amber-700">{preview(c)}</span>
                </span>
                <span className="shrink-0 text-[11px] text-faint">{chatTime(c.last?.at ?? c.created_at)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}

/** Jobs on a schedule: the automations (the Chief sets them up too, like a price watch). */
export function RoutinesPage() {
  return (
    <Page>
      <AutomationsPanel title="Routines" />
    </Page>
  );
}

/** The services the bots and the Chief use. */
export function ConnectionsPage() {
  return (
    <Page>
      <ConnectorsPanel />
    </Page>
  );
}

const KIND: Record<ActivityItem["kind"], { icon: React.ReactNode; label: string }> = {
  task_done: { icon: <CheckCircle size={18} weight="fill" className="text-emerald-600" />, label: "Done" },
  task_failed: { icon: <XCircle size={18} weight="fill" className="text-danger" />, label: "Didn't work" },
  routine: { icon: <Clock size={18} weight="bold" className="text-[#2266d4]" />, label: "Routine ran" },
  routine_failed: { icon: <Warning size={18} weight="fill" className="text-amber-600" />, label: "Routine didn't run" },
  run_failed: { icon: <Warning size={18} weight="fill" className="text-danger" />, label: "A bot stopped with an error" },
  made_file: { icon: <FileText size={18} weight="fill" className="text-[#2266d4]" />, label: "Made a file" },
  update: { icon: <Bell size={18} weight="fill" className="text-[#2266d4]" />, label: "Update" },
};

/** Activity's two halves: the teams' projects, and the assistant (the Chief and the owner's own bots). */
const SIDES = [
  { id: "team", label: "Teams" },
  { id: "assistant", label: "Assistant" },
] as const;

/** Sent when Activity is opened: its count in the sidebar starts again from here. */
export const ACTIVITY_SEEN = "stackee:activity-seen";

/** Activity items newer than the last time it was opened (for the sidebar's count). */
export function useActivityCount(): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const load = () =>
      api
        .getActivity()
        .then((a) => {
          const seen = window.localStorage.getItem(ACTIVITY_SEEN) ?? "";
          setCount(a.items.filter((i) => i.at > seen && i.kind !== "task_done").length);
        })
        .catch(() => undefined);
    load();
    const timer = window.setInterval(() => document.visibilityState === "visible" && load(), 30000);
    window.addEventListener(ACTIVITY_SEEN, load);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(ACTIVITY_SEEN, load);
    };
  }, []);
  return count;
}

/** What happened lately, in two tabs: the teams' projects (tasks, failed runs), and the assistant (what the
 * Chief made and sent, and the owner's own bots: the routines it set up for them). */
export function ActivityPage() {
  const t = useT();
  const tText = useTText();
  const [all, setItems] = useState<ActivityItem[] | null>(null);
  const [side, setSide] = useState<ActivityItem["side"]>("team");
  const items = all && all.filter((i) => i.side === side);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    api
      .getActivity()
      .then((a) => {
        setItems(a.items);
        window.localStorage.setItem(ACTIVITY_SEEN, new Date().toISOString());
        window.dispatchEvent(new Event(ACTIVITY_SEEN));
      })
      .catch((e) => setProblem(e instanceof Error ? e.message : t("Couldn't load it")));
  }, [t]);
  // Grouped by day, latest first.
  const days: { day: string; list: ActivityItem[] }[] = [];
  for (const i of items ?? []) {
    const day = new Date(i.at).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
    const last = days[days.length - 1];
    if (last?.day === day) last.list.push(i);
    else days.push({ day, list: [i] });
  }
  return (
    <Page>
      <PageHeader title={t("Activity")} description={t("What your teams and your assistant did in the last two weeks.")} />
      <div role="tablist" aria-label={t("Activity")} className="mt-5 inline-flex rounded-lg bg-surface-2 p-0.5">
        {SIDES.map((s) => {
          const count = (all ?? []).filter((i) => i.side === s.id).length;
          const on = side === s.id;
          return (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setSide(s.id)}
              className={`flex h-8 items-center gap-1.5 rounded-md px-3 text-[12.5px] font-medium transition ${on ? "bg-surface text-ink shadow-sm" : "text-muted-foreground hover:text-ink"}`}
            >
              {t(s.label)}
              {all && <span className={`tabular-nums text-[11px] ${on ? "text-muted-foreground" : "text-faint"}`}>{count}</span>}
            </button>
          );
        })}
      </div>
      {problem && <p className="mt-4 rounded-lg bg-danger-soft px-3 py-2 text-[12px] text-danger">{problem}</p>}
      {items === null && !problem ? (
        <div className="mt-6 space-y-2" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded-lg bg-surface-2" />
          ))}
        </div>
      ) : items && items.length === 0 ? (
        <Empty
          icon={<Clock size={26} />}
          text={side === "team" ? t("Your teams did nothing in the last two weeks.") : t("Your assistant did nothing in the last two weeks.")}
        />
      ) : (
        <div className="mt-6 space-y-6">
          {days.map(({ day, list }) => (
            <section key={day}>
              <h2 className="mb-1.5 px-1 text-[11.5px] font-medium text-faint">{day}</h2>
              <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
                {list.map((i, n) => (
                  <li key={`${i.at}-${n}`}>
                    <Link href={activityHref(i)} className="flex items-start gap-3 px-4 py-3 transition hover:bg-surface-2/60">
                      <span className="mt-0.5 shrink-0">{KIND[i.kind].icon}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] text-ink">
                          <span className="font-medium">{i.kind === "run_failed" ? t(KIND[i.kind].label) : tText(i.title)}</span>
                        </span>
                        <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11.5px] text-muted-foreground">
                          {!i.project_id ? (
                            <ChiefAvatar size={14} crown={false} />
                          ) : i.side === "assistant" ? (
                            <Robot size={12} weight="bold" className="shrink-0" />
                          ) : (
                            <TeamFolder id={i.project_id} size={12} />
                          )}
                          <span className="truncate">{i.project_id ? i.project : t("Chief")}</span>
                          {i.kind !== "run_failed" && <span className="shrink-0 text-faint">· {t(KIND[i.kind].label)}</span>}
                        </span>
                        {i.detail && i.kind !== "task_done" && <span className="mt-1 block line-clamp-2 text-[12px] text-muted-foreground">{tText(i.detail)}</span>}
                      </span>
                      <span className="shrink-0 text-[11px] tabular-nums text-faint">
                        {new Date(i.at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </Page>
  );
}

/** Where an Activity row opens: the team, the owner's own bot (its page, not its hidden workspace), or the Chief. */
export const activityHref = (i: Pick<ActivityItem, "project_id" | "bot_id">) =>
  i.bot_id ? `/v2/bot/${encodeURIComponent(i.bot_id)}` : i.project_id ? `/${i.project_id}` : "/?chief";

const fileIcon = (f: HubFile) =>
  f.kind === "image" ? <ImageSquare size={20} /> : f.kind === "pdf" ? <FilePdf size={20} /> : f.kind === "word" ? <FileDoc size={20} /> : f.kind === "text" ? <FileText size={20} /> : <File size={20} />;

const sizeText = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/** Everything attached or made, in one place: the Chief's files and each team's chat files. */
export function FilesPage() {
  const t = useT();
  const [files, setFiles] = useState<HubFile[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [from, setFrom] = useState<string>("all");
  useEffect(() => {
    api
      .getFiles()
      .then((f) => setFiles(f.files))
      .catch((e) => setProblem(e instanceof Error ? e.message : t("Couldn't load it")));
  }, [t]);
  // Every place a file is in, the teams the Chief passed one to included.
  const sources = [
    ...new Map(
      (files ?? []).flatMap((f) => [[f.project_id ?? "chief", f.project] as const, ...(f.also ?? []).map((a) => [a.project_id, a.project] as const)]),
    ).entries(),
  ];
  const q = query.trim().toLowerCase();
  const inPlace = (f: HubFile) => from === "all" || (f.project_id ?? "chief") === from || Boolean(f.also?.some((a) => a.project_id === from));
  const shown = (files ?? []).filter((f) => inPlace(f) && (!q || f.name.toLowerCase().includes(q)));
  const urlOf = (f: HubFile) => (f.source === "chief" ? api.chiefFileUrl(f.file) : api.chatFileUrl(f.project_id ?? "", f.file));
  return (
    <Page>
      <PageHeader title={t("Files")} description={t("Everything you attached and everything the Chief and your teams made.")} />
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <label className="flex h-9 min-w-[220px] flex-1 items-center gap-2 rounded-lg border border-line bg-surface px-3 text-muted-foreground focus-within:border-line-strong">
          <MagnifyingGlass size={15} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("Search files")} className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-faint" />
        </label>
        <select
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          aria-label={t("From")}
          className="h-9 rounded-lg border border-line bg-surface px-2.5 text-[13px] text-ink outline-none"
        >
          <option value="all">{t("All places")}</option>
          {sources.map(([id, name]) => (
            <option key={id} value={id}>
              {id === "chief" ? t("Chief") : name}
            </option>
          ))}
        </select>
      </div>
      {problem && <p className="mt-4 rounded-lg bg-danger-soft px-3 py-2 text-[12px] text-danger">{problem}</p>}
      {files === null && !problem ? (
        <div className="mt-4 space-y-2" aria-hidden>
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded-lg bg-surface-2" />
          ))}
        </div>
      ) : shown.length === 0 ? (
        <Empty icon={<File size={26} />} text={files?.length ? t("No files match.") : t("No files yet. Files you attach and documents the Chief makes show here.")} />
      ) : (
        <ul className="mt-4 divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {shown.map((f) => (
            <li key={`${f.project_id}-${f.file}`}>
              <a href={urlOf(f)} target="_blank" rel="noreferrer" className="group flex items-center gap-3 px-4 py-2.5 transition hover:bg-surface-2/60">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-muted-foreground">{fileIcon(f)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-ink">{f.name}</span>
                  <span className="flex min-w-0 items-center gap-1.5 text-[11.5px] text-muted-foreground">
                    {f.bot_id ? <Robot size={12} weight="bold" className="shrink-0" /> : f.project_id ? <TeamFolder id={f.project_id} size={12} /> : null}
                    <span className="truncate">
                      {f.source === "chief" ? t("Chief") : f.project}
                      {f.also?.length ? ` · ${t("also in {names}", { names: f.also.map((a) => a.project).join(", ") })}` : ""}
                    </span>
                    <span className="shrink-0 text-faint">· {sizeText(f.size)}</span>
                  </span>
                </span>
                <span className="shrink-0 text-[11px] text-faint">{chatTime(f.at)}</span>
                <ArrowSquareOut size={15} className="shrink-0 text-faint opacity-0 transition group-hover:opacity-100" />
              </a>
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}
