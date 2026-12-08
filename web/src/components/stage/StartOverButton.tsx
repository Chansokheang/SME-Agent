"use client";

import { ArrowCounterClockwise } from "@phosphor-icons/react";
import { useState } from "react";
import ConfirmDialog from "@/components/stage/ConfirmDialog";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";

/**
 * "Start over" for any stage: clears what the stage made and its conversation, so the next message
 * starts fresh (an approved stage is reopened first). Sits at the top right of the stage's chat.
 */
export default function StartOverButton({
  projectId,
  stageKey,
  stageName,
  approved,
  cleared,
  kept,
  disabled,
  onDone,
}: {
  projectId: string;
  stageKey: string;
  /** As it reads mid-sentence, e.g. "UI design" or "the feature analysis", for the dialog's title. */
  stageName: string;
  approved: boolean;
  /** What is cleared and what stays, in plain words. */
  cleared: string;
  kept: string;
  disabled?: boolean;
  /** Reload the stage after clearing. */
  onDone: () => void | Promise<void>;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      {open && (
        <ConfirmDialog
          title={t("Start {name} over?", { name: stageName })}
          description={
            <>
              {t("Stackee starts this step again from the beginning, without the current version.")}
              {approved && ` ${t("The step is approved, so it is reopened first and later steps wait for it again.")}`}{" "}
              {t("This can't be undone.")}
            </>
          }
          rows={[
            [t("Cleared"), cleared],
            [t("Kept"), kept],
          ]}
          confirmLabel={t("Start over")}
          busyLabel={t("Clearing...")}
          danger
          onConfirm={async () => {
            await api.resetStage(projectId, stageKey);
            await onDone();
          }}
          onClose={() => setOpen(false)}
        />
      )}
      <StartOverTrigger onClick={() => setOpen(true)} disabled={disabled} />
    </>
  );
}

/**
 * The "Start over" control in a stage's chat header, styled like the panels' header controls (quiet,
 * 32px, soft hover). Hover physics from gpt-taste: the arrow turns back, a "rewind" cue.
 */
export function StartOverTrigger({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={t("Clear this step and start it again")}
      className="group inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-muted-foreground transition-colors duration-200 hover:bg-surface-2 hover:text-ink active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40"
    >
      <ArrowCounterClockwise
        size={14}
        weight="bold"
        className="transition-transform duration-700 ease-out group-hover:-rotate-[360deg] motion-reduce:transition-none motion-reduce:group-hover:rotate-0"
      />
      {t("Start over")}
    </button>
  );
}
