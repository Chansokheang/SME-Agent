"use client";

import { ArrowCounterClockwise, SealCheck } from "@phosphor-icons/react";
import { useParams, useSearchParams } from "next/navigation";
import { useLeadAsk } from "@/components/team/useLeadAsks";
import { useT } from "@/lib/i18n";

/** Pinned to the bottom of a stage's output panel: where the step stands, and the one action that moves it on. */
export default function ApprovalBar({
  approved,
  approvedAt,
  ready,
  openCount,
  running,
  busy,
  approveLabel,
  approvedLabel,
  readyHint,
  draftHint,
  onApprove,
  onReopen,
  message,
}: {
  approved: boolean;
  approvedAt: string | null;
  ready: boolean;
  openCount: number;
  running: boolean;
  busy: boolean;
  approveLabel: string;
  approvedLabel: string;
  readyHint: string;
  draftHint: string;
  onApprove: () => void;
  onReopen: () => void;
  /** Replaces the default status text (a stage that knows exactly what is still required). */
  message?: React.ReactNode;
}) {
  const t = useT();
  // Inside the team view the Stackee lead asks for approval, so the step only says where it stands.
  const embedded = useSearchParams().get("embed") === "1";
  // In a team, what's still open is what the lead waits on the owner for (the same list as the chat
  // and the details panel), not the count in the bot's own file, which lags behind the lead.
  const { id, stage } = useParams<{ id?: string; stage?: string }>();
  const ask = useLeadAsk(id, stage, embedded);
  const asked = ask?.questions.length ?? 0;
  const open = embedded ? asked : openCount;
  if (approved) {
    return (
      <div className="flex items-center justify-between gap-3 border-t border-line bg-accent px-6 py-4">
        <div className="flex items-center gap-2.5">
          <SealCheck size={22} weight="fill" className="text-primary" />
          <div>
            <p className="text-sm font-semibold text-accent-foreground">{approvedLabel}</p>
            {approvedAt && (
              <p className="text-xs text-accent-foreground/75">
                {new Date(approvedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
              </p>
            )}
          </div>
        </div>
        <button
          onClick={onReopen}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-xl bg-surface px-3.5 py-2 text-sm font-medium text-accent-foreground transition hover:bg-white active:scale-[0.98] disabled:opacity-40"
        >
          <ArrowCounterClockwise size={15} weight="bold" />
          {t("Reopen")}
        </button>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between gap-4 border-t border-line bg-surface px-6 py-4">
      <p className="text-sm text-muted-foreground">
        {embedded && asked > 0 ? (
          <>
            <span className="font-semibold text-ink">
              {asked === 1 ? t("Waits for your answer.") : t("Waits for your answer to {n} questions.", { n: asked })}
            </span>{" "}
            {t("Answer in the team chat or under Needs you.")}
          </>
        ) : embedded && ready ? (
          <>
            <span className="font-semibold text-ink">{t("Ready.")}</span> {t("It reported to the Stackee lead, who asks for your approval.")}
          </>
        ) : message ? (
          message
        ) : ready ? (
          <>
            <span className="font-semibold text-ink">{t("Ready for your review.")}</span> {readyHint}
          </>
        ) : open > 0 ? (
          open === 1 ? t("1 question left before this is ready.") : t("{n} questions left before this is ready.", { n: open })
        ) : (
          draftHint
        )}
      </p>
      {embedded ? null : (
      <button
        onClick={onApprove}
        disabled={busy || running || !ready}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-primary/90 active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-line-strong"
      >
        <SealCheck size={16} weight="bold" />
        {approveLabel}
      </button>
      )}
    </div>
  );
}
