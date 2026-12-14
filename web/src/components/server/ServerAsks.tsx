"use client";

import { CaretDown, CheckCircle, CircleNotch, HardDrives, ShieldWarning, XCircle } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";
import { api, type ServerCommand } from "@/lib/api";
import { useT } from "@/lib/i18n";

const RISK: Record<ServerCommand["risk"], { label: string; tone: string }> = {
  read: { label: "Only looks", tone: "bg-[#eaf4ee] text-[#16714a]" },
  change: { label: "Changes something", tone: "bg-[#fff4e5] text-[#9a5a0c]" },
  sudo: { label: "Uses sudo: full control", tone: "bg-[#fdecec] text-[#b42318]" },
};

const STATUS: Record<ServerCommand["status"], string> = {
  asking: "Waiting for your OK",
  running: "Running",
  done: "Done",
  failed: "Failed",
  denied: "You said no",
  expired: "No answer in time: it didn't run",
  refused: "Stackee never runs this",
  stopped: "Stopped",
};

/**
 * Commands a Server bot waits to run on the owner's server, each with Allow and Deny (backend server_bot.py).
 * With `project_id` and `bot`: that bot's (its chat), with its recent commands under them. Without: every
 * bot's waiting ones (the Chief's chat), nothing when none wait.
 */
export default function ServerAsks({ project_id, bot, history = false }: { project_id?: string; bot?: string; history?: boolean }) {
  const t = useT();
  const [rows, setRows] = useState<ServerCommand[]>([]);
  const [busy, setBusy] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const load = useCallback(async () => {
    try {
      setRows(await api.serverCommands(history ? { project_id, bot, limit: 12 } : { status: "asking", project_id, bot }));
    } catch {
      // the next look tries again
    }
  }, [project_id, bot, history]);
  useEffect(() => {
    load();
    const timer = window.setInterval(() => document.visibilityState === "visible" && load(), 2500);
    return () => window.clearInterval(timer);
  }, [load]);

  const answer = async (row: ServerCommand, allow: boolean) => {
    setBusy(row.id);
    try {
      const fresh = await api.answerServerCommand(row.id, allow);
      setRows((list) => list.map((r) => (r.id === fresh.id ? fresh : r)));
    } finally {
      setBusy(null);
      load();
    }
  };

  const waiting = history ? [] : rows.filter((r) => r.status === "asking");
  const past = history ? rows.filter((r) => r.status !== "asking") : [];
  if (!waiting.length && !past.length) return null;

  return (
    <div className="space-y-2">
      {waiting.map((row) => (
        <div key={row.id} className="overflow-hidden rounded-xl border border-[#f1c48b] bg-surface shadow-[0_10px_28px_-24px_rgba(14,27,44,0.5)]">
          <div className="flex items-center gap-2 bg-[#fff4e5] px-3.5 py-2">
            <HardDrives size={16} weight="fill" className="shrink-0 text-[#b4690e]" />
            <p className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-ink">
              {t("Asks to run on {server}", { server: row.server || t("your server") })}
            </p>
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-medium ${RISK[row.risk].tone}`}>
              {t(RISK[row.risk].label)}
            </span>
          </div>
          <div className="space-y-2 px-3.5 py-2.5">
            <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-[#0f1720] px-3 py-2 font-mono text-[12px] leading-relaxed text-[#e6edf3]">
              {row.command}
            </pre>
            {row.why && <p className="text-[12.5px] leading-relaxed text-ink">{row.why}</p>}
            {row.risk === "sudo" && (
              <p className="flex items-start gap-1.5 text-[11.5px] leading-relaxed text-muted-foreground">
                <ShieldWarning size={14} className="mt-0.5 shrink-0 text-[#b42318]" />
                {t("This runs with full control of the server. Allow it only if you understand what it does.")}
              </p>
            )}
            <div className="flex items-center gap-2 pt-0.5">
              <button
                type="button"
                disabled={busy === row.id}
                onClick={() => answer(row, true)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-ink px-3 text-[12px] font-medium text-white transition hover:opacity-90 disabled:opacity-60"
              >
                {busy === row.id ? <CircleNotch size={13} className="animate-spin" /> : <CheckCircle size={14} weight="bold" />}
                {t("Allow")}
              </button>
              <button
                type="button"
                disabled={busy === row.id}
                onClick={() => answer(row, false)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-3 text-[12px] font-medium text-ink transition hover:bg-surface-2 disabled:opacity-60"
              >
                <XCircle size={14} weight="bold" />
                {t("Deny")}
              </button>
              <span className="ml-auto text-[11px] text-faint">{t("It waits up to 15 minutes")}</span>
            </div>
          </div>
        </div>
      ))}

      {past.length > 0 && (
        <div className="rounded-xl border border-line bg-surface">
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-[12px] font-medium text-muted-foreground transition hover:text-ink"
          >
            <HardDrives size={15} />
            {t("Commands on your server ({n})", { n: past.length })}
            <CaretDown size={13} className={`ml-auto transition ${open ? "rotate-180" : ""}`} />
          </button>
          {open && (
            <ul className="divide-y divide-line border-t border-line">
              {past.map((row) => (
                <li key={row.id} className="px-3.5 py-2">
                  <div className="flex items-center gap-2">
                    <code className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-ink">{row.command}</code>
                    <span
                      className={`shrink-0 text-[11px] font-medium ${
                        row.status === "done" ? "text-[#16714a]" : row.status === "running" ? "text-[#2a7ab8]" : "text-[#b42318]"
                      }`}
                    >
                      {t(STATUS[row.status])}
                    </span>
                  </div>
                  {row.output && (
                    <details className="mt-1">
                      <summary className="cursor-pointer text-[11px] text-faint">{t("Output")}</summary>
                      <pre className="mt-1 max-h-56 overflow-auto whitespace-pre-wrap break-all rounded-md bg-surface-2 px-2.5 py-1.5 font-mono text-[11px] leading-relaxed text-ink">
                        {row.output}
                      </pre>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
