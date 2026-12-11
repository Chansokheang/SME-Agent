"use client";

import { ArrowCounterClockwise, CheckCircle, CircleNotch, Warning } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { api, type SandboxStatus } from "@/lib/api";
import { useT, useTText } from "@/lib/i18n";

/**
 * Under a bot's "Use a computer" switch: whether its computer (backend sandbox.py) can start here, a Set up
 * button when only the image is missing, and Reset, which wipes the project's computer (its installed
 * packages; never the project's files).
 */
/** `commands`: the bot's list of checks follows (a bot of your own), so this heads it. */
export default function ComputerStatus({ projectId, commands = false }: { projectId: string; commands?: boolean }) {
  const t = useT();
  const tText = useTText();
  const [status, setStatus] = useState<SandboxStatus | null>(null);
  const [busy, setBusy] = useState<"setup" | "reset" | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () =>
      api
        .sandboxStatus()
        .then((next) => {
          if (!live) return;
          setStatus(next);
          if (next.build.state === "building") timer = setTimeout(load, 4000);
        })
        .catch(() => live && setStatus(null));
    load();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [busy]);

  if (!status) return null;
  const building = status.build.state === "building";
  const needsImage = !!status.problem && /isn't set up yet/.test(status.problem);

  const setUp = async () => {
    setBusy("setup");
    setNote(null);
    try {
      await api.setUpSandbox();
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  const reset = async () => {
    setBusy("reset");
    setNote(null);
    try {
      await api.resetComputer(projectId);
      setNote(t("Wiped. Its next command starts on a fresh computer."));
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="ml-11 basis-full space-y-1.5 text-xs">
      {building ? (
        <p className="flex items-center gap-1.5 text-muted-foreground">
          <CircleNotch size={13} className="animate-spin" /> {t("Setting up the computer (a one-time download)...")}
        </p>
      ) : status.problem ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="flex min-w-0 flex-1 items-start gap-1.5 text-amber-800">
            <Warning size={13} weight="fill" className="mt-px shrink-0" /> {tText(status.problem)}
          </p>
          {needsImage && (
            <button
              type="button"
              onClick={setUp}
              disabled={busy !== null}
              className="inline-flex h-7 items-center gap-1.5 rounded-md bg-ink px-2.5 text-[11px] font-semibold text-white transition hover:bg-ink/85 disabled:opacity-60"
            >
              {busy === "setup" && <CircleNotch size={12} className="animate-spin" />}
              {t("Set up the computer")}
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <p className="flex min-w-0 flex-1 items-start gap-1.5 text-muted-foreground">
            <CheckCircle size={13} weight="fill" className="mt-px shrink-0 text-[#16714a]" />
            {t("Ready. Its commands run in a Linux box that sees only this project's folder, never your computer.")}
          </p>
          <button
            type="button"
            onClick={reset}
            disabled={busy !== null}
            title={t("Wipes its installed packages. The project's files stay.")}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 text-[11px] font-medium text-ink transition hover:bg-surface-2 disabled:opacity-60"
          >
            {busy === "reset" ? <CircleNotch size={12} className="animate-spin" /> : <ArrowCounterClockwise size={12} />}
            {t("Reset computer")}
          </button>
        </div>
      )}
      {status.build.state === "failed" && status.build.error && (
        <p className="break-words font-mono text-[10.5px] text-danger">{status.build.error}</p>
      )}
      {note && <p className="text-muted-foreground">{tText(note)}</p>}
      {commands && <p className="pt-1 text-[11px] font-medium text-muted-foreground">{t("Checks it runs before it reports")}</p>}
    </div>
  );
}
