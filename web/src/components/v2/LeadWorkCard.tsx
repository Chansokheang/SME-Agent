"use client";

import { ArrowRight, ArrowSquareOut, CaretRight, CheckCircle, Circle, CircleNotch, HandPointing, Paperclip, WarningCircle } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AGENT_COLORS } from "@/components/team/agents";
import { LeadOrb, OrbFace, leadColor } from "@/components/team/Orb";
import { Bubble } from "@/components/team/WorkCard";
import { api, previewAddress, type LeadWork } from "@/lib/api";
import { useT, useTText } from "@/lib/i18n";
import { usePreviewAccess } from "@/lib/usePreviewAccess";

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

/** Where a team's needs show in the Chief's chat: a box over the message box (ChiefChat), always in sight. */
export const NEEDS_SLOT = "chief-needs";
/** Opens the Chief's file picker (ChiefChat listens): a team asking for a file gets it from the box below. */
export const ATTACH_EVENT = "chief:attach";
/** A request for a file from the owner (share, send, upload or attach one), not one that only mentions a file
 *  ("add the suppliers from this spreadsheet?"), in English or Korean. */
const WANTS_FILE = new RegExp(
  "\\b(share|send|upload|attach|provide|give me|drop)\\b[^.?!]{0,60}\\b(file|spreadsheet|csv|excel|xlsx|photo|picture|receipt|invoice|document)s?\\b" +
    "|(파일|엑셀|스프레드시트|사진|영수증|계산서|문서)[^.?!]{0,30}(첨부|보내|공유|올려|업로드)",
  "i",
);

/** A bot's finished work waiting for the owner, one line in the "needs you" bubble under the card, approved
 *  right there (the same as approving it in the team chat, where the changes show). */
function ReviewLine({
  project,
  review,
  showBot = false,
  onDone,
}: {
  project: string;
  review: { bot: string; bot_name: string; title: string; done?: string };
  /** Name the bot (the box's top line names it when there's only one). */
  showBot?: boolean;
  onDone: () => void;
}) {
  const t = useT();
  const tText = useTText();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  // The Build team's work is the website: a link to it running on this computer, so the owner can look before
  // approving without leaving the Chief's chat.
  const access = usePreviewAccess();
  const [site, setSite] = useState<string | null>(null);
  useEffect(() => {
    if (review.bot !== "04-build") return;
    let live = true;
    // Looked at again now and then: the owner (or a bot) may start or stop it while the box is up.
    const look = () =>
      api.getPreview(project).then(
        (p) => live && setSite(p.status === "running" && p.url ? p.url.replace(/\/$/, "") : null),
        () => undefined,
      );
    look();
    const timer = window.setInterval(look, 15000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [project, review.bot]);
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
    <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
      {/* What it actually did (its latest report), so the owner knows what they're approving. */}
      <p className="min-w-0 flex-1">
        {review.done || review.title}
        {showBot && <span className="block text-[12px] text-muted-foreground">{t("From {bot}", { bot: tText(review.bot_name) })}</span>}
        {site && (
          <a
            href={previewAddress(site, "/", access)}
            target="_blank"
            rel="noreferrer"
            className="mt-1 flex w-fit items-center gap-1 text-[12.5px] font-medium text-ink underline underline-offset-2 hover:text-ink/70"
          >
            <ArrowSquareOut size={12} weight="bold" /> {t("Open the website")}
          </a>
        )}
      </p>
      <button
        type="button"
        onClick={approve}
        disabled={busy}
        className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md bg-ink px-2.5 text-[12px] font-semibold text-white transition hover:bg-ink/85 disabled:opacity-60"
      >
        {busy ? <CircleNotch size={12} className="animate-spin" /> : <CheckCircle size={12} weight="fill" />}
        {t("Approve")}
      </button>
      {problem && <p className="w-full text-[11.5px] text-[#b42318]">{problem}</p>}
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
  showsNeeds = true,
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
  /** Whether this card shows what the team needs now: only the newest card following the team does. */
  showsNeeds?: boolean;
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

  // What the owner has to act on never sits inside the card: the team's questions and its finished work to
  // approve show in one "needs you" bubble under it, answered in the Chief's own box or approved right there.
  const needs = showsNeeds && state === "waiting";
  const asked = needs ? (work?.questions ?? []) : [];
  const reviews = needs ? (work?.reviews ?? []) : [];
  const wantsFile = asked.some((q) => WANTS_FILE.test(q.text));
  const askers = [...new Set(asked.map((q) => q.bot_name))];
  const people = [...new Set([...askers, ...reviews.map((r) => r.bot_name)])];
  const needsHead = reviews.length && !asked.length ? t("Ready for your OK") : t("Needs your answer");
  const needsFoot = wantsFile
    ? t("Attach the file below, then press Send. I'll pass it to the team.")
    : !reviews.length
      ? t("Type your answer to me below and I'll pass it to the team.")
      : asked.length
        ? t("Type your answers, or \"approve\", to me below and I'll pass them on.")
        : t("Press Approve, or type \"approve\" to me below.");
  // Over the Chief's message box when the chat has that place (ChiefChat), else right under the card.
  const slot = typeof document === "undefined" ? null : document.getElementById(NEEDS_SLOT);
  return (
    <>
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
                      tone="mine"
                      avatar={chiefFace(24)}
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
                      tone="mine"
                      avatar={<span className="grid size-6 place-items-center rounded-full bg-ink text-[10px] font-semibold text-white">{t("You").slice(0, 1)}</span>}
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
                      avatar={<OrbFace color={tint} state="idle" size={24} />}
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
                    tone="lead"
                    avatar={leadFace(24)}
                    label={line.kind === "done" ? t("The lead's answer") : lead}
                    talk={{ at: 0, text: said, full }}
                    more={line.kind === "to_bot" ? t("Full task") : line.kind === "done" ? t("Full answer") : t("Full message")}
                    to={to}
                  />
                );
              })}
              {state === "working" && (
                <div className="flex items-end gap-2">
                  {leadFace(24, true)}
                  <p
                    className="flex min-w-0 items-center gap-1.5 rounded-[20px] rounded-bl-[6px] bg-surface-2 px-3.5 py-2 text-[13px] text-muted-foreground"
                  >
                    <CircleNotch size={11} className="shrink-0 animate-spin" />
                    <span className="min-w-0 truncate">
                      {work?.working?.length === 1
                        ? t("{bot} is working", { bot: tText(work.working[0]) })
                        : work?.working?.length
                          ? t("The team is working")
                          : work?.status === "thinking"
                            ? t("The lead is planning")
                            : tasks.length
                              ? t("The team is working")
                              : t("The lead is reading it")}
                    </span>
                  </p>
                </div>
              )}
            </div>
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
    {needs && (() => {
      const box = (
        <div
          className={`chat-words rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-ink ${slot ? "" : "mt-2"}`}
          // Over the box it appears in place (rising would flash its scroll bar there).
          style={slot ? undefined : { animation: "rise-in 260ms ease-out" }}
        >
          {/* Which team, and which of its bots: the owner may have several teams at work. */}
          <p className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
            <span className="size-2 shrink-0 rounded-full" style={{ background: color }} />
            <span className="truncate">{people.length === 1 ? `${projectName} · ${tText(people[0])}` : projectName}</span>
          </p>
          {asked.length || reviews.length ? (
            <>
              <p className="font-semibold">{needsHead}</p>
              {asked.length === 1 ? (
                <p>
                  {tText(asked[0].text)}
                  {asked[0].options.length > 0 && <span className="text-muted-foreground"> ({asked[0].options.map((o) => tText(o)).join(" / ")})</span>}
                </p>
              ) : asked.length > 1 ? (
                <ol>
                  {asked.map((q, n) => (
                    <li key={`${q.bot}-${n}`}>
                      {people.length > 1 && <span className="font-medium">{tText(q.bot_name)}: </span>}
                      {tText(q.text)}
                      {q.options.length > 0 && <span className="text-muted-foreground"> ({q.options.map((o) => tText(o)).join(" / ")})</span>}
                    </li>
                  ))}
                </ol>
              ) : null}
              {wantsFile && slot && (
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new Event(ATTACH_EVENT))}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-ink px-3 text-[12.5px] font-semibold text-white transition hover:bg-ink/85"
                >
                  <Paperclip size={14} weight="bold" />
                  {t("Attach file")}
                </button>
              )}
              {reviews.length > 0 && (
                <div className="space-y-1.5">
                  {reviews.map((r) => (
                    <ReviewLine key={r.bot} project={project} review={r} showBot={people.length > 1} onDone={reload} />
                  ))}
                  <Link href={`/${project}`} className="inline-block text-[12px] font-medium text-ink underline underline-offset-2 hover:text-ink/70">
                    {t("See the changes in the team chat")}
                  </Link>
                </div>
              )}
              {asked.length > 0 && !reviews.length && (
                <Link href={`/${project}`} className="inline-block text-[12px] font-medium text-ink underline underline-offset-2 hover:text-ink/70">
                  {t("See the details in the team chat")}
                </Link>
              )}
              <p className="text-[12px] text-muted-foreground">{needsFoot}</p>
            </>
          ) : (
            <>
              <p>{t("{team} is waiting for you in the team chat.", { team: projectName })}</p>
              <Link href={`/${project}`} className="inline-block text-[12px] font-medium text-ink underline underline-offset-2 hover:text-ink/70">
                {t("Open the team chat")}
              </Link>
            </>
          )}
        </div>
      );
      return slot ? createPortal(box, slot) : box;
    })()}
    </>
  );
}
