"use client";

import { useState } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n";

/**
 * An in-app confirmation (instead of the browser's own pop-up), built on shadcn's AlertDialog.
 * `onConfirm` may be async: the dialog shows progress, keeps itself open on an error, and closes on success.
 */
export default function ConfirmDialog({
  title,
  description,
  rows,
  confirmLabel,
  busyLabel,
  danger = false,
  onConfirm,
  onClose,
}: {
  title: string;
  description: React.ReactNode;
  /** Optional label/value summary, e.g. [["Cleared", "..."], ["Kept", "..."]]. */
  rows?: [string, React.ReactNode][];
  confirmLabel: string;
  busyLabel?: string;
  danger?: boolean;
  onConfirm: () => Promise<void> | void;
  onClose: () => void;
}) {
  const t = useT();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setWorking(true);
    setError(null);
    try {
      await onConfirm();
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setWorking(false);
    }
  }

  return (
    <AlertDialog open onOpenChange={(open) => !open && !working && onClose()}>
      <AlertDialogContent className="sm:max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="leading-relaxed">{description}</div>
          </AlertDialogDescription>
        </AlertDialogHeader>

        {rows && rows.length > 0 && (
          <dl className="divide-y rounded-lg border text-sm">
            {rows.map(([label, value]) => (
              <div key={label} className="grid grid-cols-[6.5rem_1fr] gap-3 px-3 py-2.5">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="leading-relaxed">{value}</dd>
              </div>
            ))}
          </dl>
        )}
        {error && (
          <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}

        <AlertDialogFooter>
          {/* Cancel takes the focus first: the safe choice. */}
          <AlertDialogCancel disabled={working}>{t("Cancel")}</AlertDialogCancel>
          <Button
            variant={danger ? "destructive" : "default"}
            onClick={confirm}
            disabled={working}
            // Delete buttons are solid red across the app.
            className={danger ? "bg-danger text-white hover:bg-danger/90 focus-visible:ring-danger/30" : undefined}
          >
            {working && <span className="size-3.5 animate-spin rounded-full border-2 border-current/30 border-t-current" aria-hidden />}
            {working ? (busyLabel ?? t("Working...")) : confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
