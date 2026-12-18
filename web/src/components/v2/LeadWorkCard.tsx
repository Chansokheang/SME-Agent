"use client";

import { ArrowRight, CaretRight, CheckCircle, Circle, CircleNotch, HandPointing, WarningCircle } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AGENT_COLORS } from "@/components/team/agents";
import { LeadOrb, OrbFace, leadColor } from "@/components/team/Orb";
import { Bubble } from "@/components/team/WorkCard";
import { api, type LeadWork } from "@/lib/api";
import { useT, useTText } from "@/lib/i18n";

const POLL_MS = 4000;

/** A bot's colour in this card: the same bot always gets the same one. */
function botTint(key: string): string {
  let n = 0;
  for (const c of key) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return AGENT_COLORS[n % AGENT_COLORS.length];
}

/** The first sentence or two, plain ("Full report" has the rest). */
function gist(text: string, limit = 220): string {
  const plain = text
    .replace(/```[\s\S]*?```/g, " ")
    .split(/\n+/)
    .filter((l) => !/^\s*#+\s/.test(l) && !/^\s*\*\*[^*]+\*\*:?\s*$/.test(l))
    .map((l) => l.replace(/^\s*(#+|[-*]|\d+\.)\s*/, "").replace(/[*_`>]/g, "").trim())
    .filter(Boolean)
    .join(" ");
  if (plain.length <= limit) return plain;
  const cut = plain.slice(0, limit);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
  return end > 60 ? cut.slice(0, end + 1) : `${cut.replace(/\s+\S*$/, "")}…`;
}

/** A bot's finished work waiting for the owner, approved right here (the same as approving it in the team
 *  chat, where the changes show). */
function ReviewRow({
  project,
  review,
  onDone,
}: {
  project: string;
  review: { bot: string; bot_name: string; title: string };
  onDone: () => void;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const approve = async () => {
    setBusy(true);
    setProblem("");
    try {
      await api.approve(project, review.bot);
      onDone();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : t("Couldn't approve it. Try again in the team chat."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg bg-[#fff7ed] px-3 py-2">
      <p className="min-w-0 flex-1 text-[12.5px] text-ink">
        {t("{bot} is done and waits for your review:", { bot: review.bot_name })}{" "}
        <span className="font-semibold">{review.title}</span>
      </p>
      <button
        type="button"
        onClick={approve}
        disabled={busy}
        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-ink px-3 text-[12px] font-semibold text-white transition hover:bg-ink/85 disabled:opacity-60"
      >
        {busy ? <CircleNotch size={13} className="animate-spin" /> : <CheckCircle size={13} weight="fill" />}
        {t("Approve")}
      </button>
      {problem && <p className="w-full text-[11.5px] text-[#b42318]">{problem}</p>}
    </div>
  );
}

/** A bot's question only the owner can answer: its answers to tap, or the owner's own words. Sent to the
 *  team's lead, the same as answering in the team chat. */
function QuestionRow({
  project,
  question,
  onDone,
}: {
  project: string;
  question: { bot: string; bot_name: string; text: string; options: string[] };
  onDone: () => void;
}) {
  const t = useT();
  const [busy, setBusy] = useState<string | null>(null);
  const [own, setOwn] = useState("");
  const [problem, setProblem] = useState("");
  const send = async (text: string) => {
    if (!text.trim()) return;
    setBusy(text.trim());
    setProblem("");
    try {
      await api.tellLead(project, text.trim());
      setOwn("");
      onDone();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : t("Couldn't send it. Try again in the team chat."));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-[#fff7ed] px-3 py-2.5">
      <p className="text-[12.5px] text-ink">
        <span className="font-semibold">{t("{bot} asks:", { bot: question.bot_name })}</span> {question.text}
      </p>
      {question.options.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {question.options.map((o, n) => (
            <button
              key={o}
              type="button"
              onClick={() => send(o)}
              disabled={busy !== null}
              className={
                n === 0
                  ? "inline-flex h-8 items-center gap-1.5 rounded-lg bg-ink px-3 text-[12px] font-semibold text-white transition hover:bg-ink/85 disabled:opacity-60"
                  : "inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-white px-3 text-[12px] font-medium text-ink transition hover:bg-[#f4f4f4] disabled:opacity-60"
              }
            >
              {busy === o && <CircleNotch size={12} className="animate-spin" />}
              {o}
            </button>
          ))}
        </div>
      )}
      <form
        className="flex items-center gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          send(own);
        }}
      >
        <input
          value={own}
          onChange={(e) => setOwn(e.target.value)}
          placeholder={t("Or write your answer")}
          disabled={busy !== null}
          className="h-8 min-w-0 flex-1 rounded-lg border border-border bg-white px-2.5 text-[12.5px] text-ink outline-none placeholder:text-faint focus:border-ink/40"
        />
        <button
          type="submit"
          disabled={busy !== null || !own.trim()}
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-border bg-white px-2.5 text-[12px] font-medium text-ink transition hover:bg-[#f4f4f4] disabled:opacity-50"
        >
          {busy !== null && busy === own.trim() ? <CircleNotch size={12} className="animate-spin" /> : <ArrowRight size={12} />}
          {t("Send")}
        </button>
      </form>
      {problem && <p className="text-[11.5px] text-[#b42318]">{problem}</p>}
    </div>
  );
}

/**
 * A request the Chief passed to a team's lead, followed in the Chief's chat: the Chief's message, the lead's
 * plan, its tasks to the bots and their reports, its answer, and each task's progress. The owner mostly stays
 * in the Chief's chat, so the work shows here as it happens. The card wears the project's colour and the
 * lead's face, as in the sidebar, so with several teams at work each card says which one it is.
 */
export default function LeadWorkCard({
  messageId,
  index,
  project,
  projectName,
  message,
  chiefName,
  chiefFace,
  onAsks,
}: {
  messageId: number;
  index: number;
  project: string;
  projectName: string;
  message: string;
  chiefName: string;
  chiefFace: (size: number) => React.ReactNode;
  /** Says whether this card shows the team's questions and reviews to answer, so the chat doesn't repeat them. */
  onAsks?: (shows: boolean) => void;
}) {
  const t = useT();
  const tText = useTText();
  const color = leadColor(project);
  const [work, setWork] = useState<LeadWork | null>(null);
  const [open, setOpen] = useState<boolean | null>(null);
  const reload = async () => {
    try {
      const got = await api.chiefLeadWork(messageId, index);
      if ("project" in got) setWork(got as LeadWork);
    } catch {
      // the next beat of the poll picks it up
    }
  };

  const finished = work?.finished ?? false;
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const got = await api.chiefLeadWork(messageId, index);
        if (stop) return;
        if ("project" in got) setWork(got as LeadWork);
        if ("finished" in got && got.finished) return; // done: nothing more comes
      } catch {
        // the server is restarting: try again on the next beat
      }
      if (!stop) timer = setTimeout(load, POLL_MS);
    };
    load();
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [messageId, index]);

  const lines = work?.lines ?? [{ id: 0, who: "chief" as const, kind: "request", text: message, at: "" }];
  const tasks = work?.tasks ?? [];
  const done = tasks.filter((x) => x.status === "done").length;
  const waiting = work?.waiting ?? false;
  const state: "working" | "waiting" | "done" = waiting ? "waiting" : finished ? "done" : "working";
  const showsAsks = state === "waiting" && Boolean(work?.questions?.length || work?.reviews?.length);
  useEffect(() => onAsks?.(showsAsks), [showsAsks, onAsks]);
  // Finished, the exchange folds (the team's results card says what came of it); it opens on demand.
  const showThread = open ?? state !== "done";
  const lead = t("{name} lead", { name: projectName });

  const thread = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    thread.current?.scrollTo({ top: thread.current.scrollHeight });
  }, [lines.length, showThread]);

  const leadFace = (size: number, live = false) => <LeadOrb projectId={project} state={live ? "working" : "idle"} size={size} />;
  const chip = {
    working: { label: t("Working"), tone: "bg-blue-50 text-blue-700", icon: <CircleNotch size={10} className="animate-spin" /> },
    waiting: { label: t("Needs you"), tone: "bg-amber-50 text-amber-800", icon: <HandPointing size={10} weight="fill" /> },
    done: { label: t("Done"), tone: "bg-emerald-50 text-emerald-700", icon: <CheckCircle size={10} weight="fill" /> },
  }[state];

  return (
    <div
      className="overflow-hidden rounded-xl border border-line bg-surface shadow-[0_10px_28px_-24px_rgba(14,27,44,0.5)]"
      style={{ borderLeft: `3px solid ${color}`, animation: "rise-in 260ms ease-out" }}
    >
      {/* Which team, and where it stands; it opens the team's chat. */}
      <Link
        href={`/${project}`}
        className="group flex items-center gap-2.5 px-3.5 py-2.5 transition"
        style={{ background: `${color}0f` }}
      >
        <span className="flex shrink-0 items-center">
          {chiefFace(24)}
          <span className="-ml-2 rounded-full ring-2 ring-surface">{leadFace(26, state === "working")}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-semibold leading-tight" style={{ color }}>
            {projectName}
          </span>
          <span className="block truncate text-[11px] leading-tight text-muted-foreground">
            {tasks.length
              ? t("Sent to the lead · {done} of {n} tasks done", { done, n: tasks.length })
              : t("Sent to the lead")}
          </span>
        </span>
        <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${chip.tone}`}>
          {chip.icon}
          <span className="max-sm:sr-only">{chip.label}</span>
        </span>
        <ArrowRight size={12} className="shrink-0 text-faint transition group-hover:translate-x-0.5 group-hover:text-ink" />
      </Link>

      {/* Each task the lead made of it, and where it stands. */}
      {tasks.length > 0 && (
        <ul className="space-y-1 border-t border-line px-3.5 py-2.5">
          {tasks.slice(0, 8).map((task) => (
            <li key={task.id} className="grid grid-cols-[14px_1fr] items-start gap-x-2 text-[12px] leading-snug">
              <span className="pt-[2px]">
                {task.status === "done" ? (
                  <CheckCircle size={14} weight="fill" className="text-[#16714a]" />
                ) : task.status === "failed" ? (
                  <WarningCircle size={14} weight="fill" className="text-danger" />
                ) : task.status === "doing" ? (
                  <CircleNotch size={14} className="animate-spin" style={{ color }} />
                ) : task.status === "waiting" ? (
                  <HandPointing size={14} weight="fill" className="text-amber-700" />
                ) : (
                  <Circle size={14} className="text-faint" />
                )}
              </span>
              <span className="min-w-0">
                <span className="font-medium text-ink">{tText(task.bot_name)}</span>
                <span className="text-muted-foreground"> · {task.title}</span>
              </span>
            </li>
          ))}
          {tasks.length > 8 && <li className="pl-[22px] text-[11.5px] text-faint">{t("{n} more", { n: tasks.length - 8 })}</li>}
        </ul>
      )}

      <div className="border-t border-line px-3.5 py-2.5">
        {!showThread && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="inline-flex items-center gap-1 text-[11.5px] font-medium text-muted-foreground transition hover:text-ink"
          >
            <CaretRight size={11} weight="bold" />
            {t("Show the conversation ({n} messages)", { n: lines.length })}
          </button>
        )}
        {showThread && (
          <>
            <div ref={thread} className="max-h-[420px] space-y-2.5 overflow-y-auto overscroll-contain rounded-xl border border-line bg-white p-3">
              {lines.map((line, n) => {
                if (line.who === "chief") {
                  const text = gist(line.text, 160);
                  return (
                    <Bubble
                      key={line.id || n}
                      side="right"
                      tint="#ff6a3d"
                      avatar={chiefFace(18)}
                      label={t("{from} to {to}", { from: chiefName, to: lead })}
                      talk={{ at: 0, text, full: text !== line.text.trim() ? line.text : undefined }}
                      more={t("Full message")}
                    />
                  );
                }
                if (line.who === "owner") {
                  const text = gist(line.text, 160);
                  return (
                    <Bubble
                      key={line.id}
                      side="right"
                      avatar={<span className="grid size-[18px] place-items-center rounded-full bg-ink text-[9px] font-semibold text-white">{t("You").slice(0, 1)}</span>}
                      label={t("You to {to}", { to: lead })}
                      talk={{ at: 0, text, full: text !== line.text.trim() ? line.text : undefined }}
                      more={t("Full message")}
                    />
                  );
                }
                const said = line.brief || gist(line.text);
                const full = said !== line.text.trim() ? line.text : undefined;
                if (line.who === "bot") {
                  const name = tText(line.bot_name || "");
                  const tint = botTint(line.bot || name);
                  return (
                    <Bubble
                      key={line.id}
                      side="left"
                      tint={tint}
                      avatar={<OrbFace color={tint} state="idle" size={18} />}
                      label={t("{from} to {to}", { from: name, to: lead })}
                      talk={{ at: 0, text: said, full }}
                      more={t("Full report")}
                    />
                  );
                }
                const to =
                  line.kind === "to_bot" && line.bot_name
                    ? { name: tText(line.bot_name), color: botTint(line.bot || line.bot_name) }
                    : undefined;
                return (
                  <Bubble
                    key={line.id}
                    side="left"
                    tint={color}
                    avatar={leadFace(18)}
                    label={line.kind === "done" ? t("The lead's answer") : lead}
                    talk={{ at: 0, text: said, full }}
                    more={line.kind === "to_bot" ? t("Full task") : line.kind === "done" ? t("Full answer") : t("Full message")}
                    to={to}
                  />
                );
              })}
              {state === "working" && (
                <div className="flex items-end gap-2">
                  {leadFace(18, true)}
                  <p
                    className="flex min-w-0 items-center gap-1.5 rounded-[18px] rounded-bl-[6px] px-3.5 py-2 text-[12px] text-muted-foreground"
                    style={{ background: `${color}1c` }}
                  >
                    <CircleNotch size={11} className="shrink-0 animate-spin" />
                    <span className="min-w-0 truncate">
                      {work?.status === "thinking" ? t("The lead is planning") : tasks.length ? t("The team is working") : t("The lead is reading it")}
                    </span>
                  </p>
                </div>
              )}
            </div>
            {state === "waiting" && (work?.questions?.length ?? 0) > 0 && (
              <div className="mt-2 flex flex-col gap-1.5">
                {work!.questions!.map((q, n) => (
                  <QuestionRow key={`${q.bot}-${n}`} project={project} question={q} onDone={reload} />
                ))}
              </div>
            )}
            {state === "waiting" && (work?.reviews?.length ?? 0) > 0 && (
              <div className="mt-2 flex flex-col gap-1.5">
                {work!.reviews!.map((r) => (
                  <ReviewRow key={r.bot} project={project} review={r} onDone={reload} />
                ))}
              </div>
            )}
            {state === "waiting" && (
              <Link
                href={`/${project}`}
                className={
                  (work?.reviews?.length || work?.questions?.length
                    ? "mt-1.5 inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-[12px] font-medium text-ink transition hover:bg-[#f4f4f4]"
                    : "mt-2 inline-flex h-8 items-center gap-1.5 rounded-lg bg-ink px-3 text-[12px] font-semibold text-white transition hover:bg-ink/85")
                }
              >
                <HandPointing size={13} weight={work?.reviews?.length || work?.questions?.length ? "regular" : "fill"} />
                {work?.reviews?.length
                  ? t("See the changes in the team chat")
                  : work?.questions?.length
                    ? t("Open the team chat")
                    : t("Answer in the team chat")}
              </Link>
            )}
            {state === "done" && open && (
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="mt-2 text-[11.5px] font-medium text-muted-foreground transition hover:text-ink"
              >
                {t("Show less")}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
