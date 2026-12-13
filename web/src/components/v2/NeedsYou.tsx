"use client";

import { ArrowUp, CheckCircle, CircleNotch, SealCheck } from "@phosphor-icons/react";
import { useState } from "react";
import { api, type OwnerAsk } from "@/lib/api";
import { useT } from "@/lib/i18n";
import type { AgentView } from "@/components/team/agents";
import { OrbFace } from "@/components/team/Orb";

/**
 * "Needs you": every bot waiting on the owner, in the order the team works (the first step first), with
 * its actual questions and the common answers to tap, or its finished work to approve. Answers go to the
 * bot through the team chat ("@Scope analyst ..."), so the chat keeps the whole conversation.
 */
export default function NeedsYou({
  projectId,
  waiting,
  asks,
  approvable,
  onApprove,
  openBot,
}: {
  projectId: string;
  /** The bots whose turn it is. */
  waiting: AgentView[];
  asks: OwnerAsk[];
  approvable: Record<string, boolean>;
  onApprove: (key: string) => void;
  openBot: (key: string) => void;
}) {
  // The team's order (the server's), then the step, for bots it has nothing on.
  const place = (a: AgentView) => {
    const n = asks.findIndex((x) => x.bot === a.stage.key);
    return n === -1 ? 1000 + a.wave : n;
  };
  const rows = [...waiting].sort((a, b) => place(a) - place(b));
  return (
    <div className="space-y-2.5">
      {rows.map((a, n) => (
        <BotAsk
          // A new question (or a new task) starts its answers afresh.
          key={`${a.stage.key}-${asks.find((x) => x.bot === a.stage.key)?.questions.map((q) => q.text).join("|") ?? ""}`}
          projectId={projectId}
          agent={a}
          ask={asks.find((x) => x.bot === a.stage.key)}
          first={n === 0 && rows.length > 1}
          approvable={!!approvable[a.stage.key]}
          onApprove={() => onApprove(a.stage.key)}
          onOpen={() => openBot(a.stage.key)}
        />
      ))}
    </div>
  );
}

function BotAsk({
  projectId,
  agent,
  ask,
  first,
  approvable,
  onApprove,
  onOpen,
}: {
  projectId: string;
  agent: AgentView;
  ask?: OwnerAsk;
  first: boolean;
  approvable: boolean;
  onApprove: () => void;
  onOpen: () => void;
}) {
  const t = useT();
  const questions = ask?.questions ?? [];
  const [answers, setAnswers] = useState<string[]>(() => questions.map(() => ""));
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = agent.look.name;
  const review = approvable || (ask?.review ?? false);
  const given = answers.filter((x) => x.trim()).length;
  const set = (i: number, value: string) => setAnswers((list) => list.map((x, j) => (j === i ? value : x)));

  const send = async () => {
    const lines = questions.flatMap((q, i) => (answers[i]?.trim() ? [{ q, a: answers[i].trim() }] : []));
    if (!lines.length || sending) return;
    // One question: the answer alone. Several: each answer under its question, numbered as asked.
    const body =
      questions.length === 1
        ? lines[0].a
        : lines.map(({ q, a }) => `${questions.indexOf(q) + 1}. ${q.text} ${a}`).join("\n");
    setSending(true);
    setError(null);
    try {
      await api.tellLead(projectId, `@${name} ${body}`);
      setSent(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("Couldn't send it"));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="rounded-xl border border-line bg-surface p-3">
      <div className="flex items-center gap-2.5">
        <OrbFace color={agent.look.color} character={agent.look.character} icon={agent.look.icon} state={agent.state} size={30} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13.5px] font-semibold leading-tight text-ink">{name}</span>
          <span className="block truncate text-[11.5px] text-muted-foreground">
            {review
              ? t("Finished. Ready for your OK")
              : questions.length
                ? questions.length === 1
                  ? t("Answer this")
                  : t("Answer these {n}", { n: questions.length })
                : t("Waiting for your reply")}
          </span>
        </span>
        {first && <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-medium text-amber-800">{t("First")}</span>}
      </div>

      {review ? (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {approvable && (
            <button
              type="button"
              onClick={onApprove}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-ink px-3 text-[12px] font-semibold text-white transition hover:bg-ink/85 active:scale-[0.97]"
            >
              <SealCheck size={14} weight="bold" /> {t("Approve")}
            </button>
          )}
          <button
            type="button"
            onClick={onOpen}
            className="inline-flex h-8 items-center rounded-lg border border-line px-3 text-[12px] font-medium text-ink transition hover:bg-surface-2"
          >
            {t("Look first")}
          </button>
        </div>
      ) : sent ? (
        <p className="mt-2.5 flex items-center gap-1.5 text-[12px] text-ink">
          <CheckCircle size={15} weight="fill" className="shrink-0 text-[#16714a]" /> {t("Sent to {name}. It goes on with your answers.", { name })}
        </p>
      ) : questions.length ? (
        <>
          <ol className="mt-3 space-y-3">
            {questions.map((q, i) => (
              <li key={i} className="flex gap-2">
                <span className="mt-px grid size-[18px] shrink-0 place-items-center rounded-full bg-surface-2 text-[10.5px] font-semibold text-muted-foreground">
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] leading-snug text-ink">{q.text}</p>
                  {q.more && <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-snug text-muted-foreground" title={q.more}>{q.more}</p>}
                  {q.options.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5" role="radiogroup" aria-label={q.text}>
                      {q.options.map((o) => {
                        const on = answers[i] === o;
                        return (
                          <button
                            key={o}
                            type="button"
                            role="radio"
                            aria-checked={on}
                            onClick={() => set(i, on ? "" : o)}
                            className={`min-h-7 rounded-full border px-2.5 py-1 text-left text-[12px] leading-tight transition ${
                              on ? "border-ink bg-ink text-white" : "border-line bg-surface text-ink hover:bg-surface-2"
                            }`}
                          >
                            {o}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <input
                    value={q.options.includes(answers[i]) ? "" : answers[i]}
                    onChange={(e) => set(i, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        send();
                      }
                    }}
                    placeholder={q.options.length ? t("Or write your own") : t("Your answer")}
                    aria-label={t("Your answer: {question}", { question: q.text })}
                    className="mt-1.5 h-8 w-full rounded-lg border border-line bg-surface px-2.5 text-[12.5px] text-ink outline-none transition placeholder:text-faint focus:border-line-strong"
                  />
                </div>
              </li>
            ))}
          </ol>
          {ask && ask.settled.length > 0 && (
            <p className="mt-2.5 text-[11.5px] leading-snug text-muted-foreground">
              <span className="font-medium text-ink/80">{t("The lead settled:")} </span>
              {ask.settled.join("; ")}
            </p>
          )}
          {error && <p className="mt-2 text-[12px] text-danger">{error}</p>}
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={!given || sending}
              onClick={send}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-ink px-3 text-[12px] font-semibold text-white transition hover:bg-ink/85 active:scale-[0.97] disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-faint"
            >
              {sending ? <CircleNotch size={13} className="animate-spin" /> : <ArrowUp size={13} weight="bold" />}
              {given && given < questions.length ? t("Send {n} of {total}", { n: given, total: questions.length }) : t("Send answers")}
            </button>
            <button
              type="button"
              onClick={onOpen}
              className="inline-flex h-8 items-center rounded-lg border border-line px-3 text-[12px] font-medium text-ink transition hover:bg-surface-2"
            >
              {t("Open chat")}
            </button>
          </div>
        </>
      ) : (
        <div className="mt-2">
          {/* No numbered questions to answer here: what it said, so the owner knows what it waits on. */}
          {agent.said && (
            <p className="mb-2 line-clamp-3 border-l-2 border-line pl-2.5 text-[12px] leading-relaxed text-muted-foreground">{agent.said}</p>
          )}
          <button
            type="button"
            onClick={onOpen}
            className="inline-flex h-8 items-center rounded-lg border border-line px-3 text-[12px] font-medium text-ink transition hover:bg-surface-2"
          >
            {t("Reply")}
          </button>
        </div>
      )}
    </div>
  );
}
