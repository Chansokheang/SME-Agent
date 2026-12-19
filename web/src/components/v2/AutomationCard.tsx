"use client";

import { CheckCircle, CircleNotch, Clock, Globe, Plugs, WarningCircle } from "@phosphor-icons/react";
import Link from "next/link";
import { useState } from "react";
import type { AutomationCard as Automation } from "@/lib/api";
import { useT, useTText } from "@/lib/i18n";

/**
 * An automation the Chief offers (backend chief_automations.py): which bot, how often, the services it
 * uses and what it does each time. "Set it up" makes it; "Set up and run once now" also starts a first run,
 * as a test. A service that isn't ready keeps it waiting, with what to do.
 */
export default function AutomationCard({ card, onPress }: { card: Automation; onPress: (go: boolean, now?: boolean) => Promise<void> }) {
  const t = useT();
  const tText = useTText();
  const [busy, setBusy] = useState<"go" | "now" | "no" | null>(null);
  const press = async (go: boolean, now = false) => {
    setBusy(!go ? "no" : now ? "now" : "go");
    await onPress(go, now);
    setBusy(null);
  };
  const waiting = card.status === "waiting";
  return (
    <div className="rounded-xl border border-line bg-surface px-3.5 py-3 shadow-[0_10px_28px_-24px_rgba(14,27,44,0.5)]">
      <div className="flex items-start gap-2.5">
        <span
          className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg text-white"
          style={{ background: card.color || "#0f766e" }}
          aria-hidden
        >
          <Clock size={15} weight="fill" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-semibold text-ink">{card.name}</p>
          <p className="mt-0.5 text-[12px] text-muted-foreground">
            {card.bot === "new" ? t("{name} (a new bot) runs it {when}", { name: card.bot_name, when: tText(card.when) }) : t("{name} runs it {when}", { name: card.bot_name, when: tText(card.when) })}
          </p>
        </div>
      </div>

      {(card.services.length > 0 || card.web) && (
        <ul className="mt-2.5 flex flex-wrap gap-1.5">
          {card.web && (
            <li className="inline-flex h-6 items-center gap-1 rounded-full border border-line px-2 text-[11.5px] text-ink">
              <Globe size={12} />
              {t("Reads websites")}
            </li>
          )}
          {card.services.map((s) => (
            <li
              key={s.id}
              className={`inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[11.5px] ${
                s.state === "ready" ? "border-line text-ink" : "border-danger/40 text-danger"
              }`}
              title={s.state === "ready" ? undefined : tText(s.state)}
            >
              <Plugs size={12} />
              {s.name}
              {s.state !== "ready" && <span className="text-[11px]">· {tText(s.state)}</span>}
            </li>
          ))}
        </ul>
      )}

      <details className="group mt-2.5">
        <summary className="cursor-pointer list-none text-[12px] font-medium text-ink underline-offset-2 hover:underline">
          {t("What it does each time")}
        </summary>
        <p className="mt-1.5 whitespace-pre-wrap border-l-2 border-line pl-2.5 text-[12px] leading-relaxed text-muted-foreground">{card.instruction}</p>
      </details>

      {card.problem && waiting && (
        <p className="mt-2.5 flex items-start gap-1.5 rounded-lg bg-danger-soft px-2.5 py-2 text-[12px] leading-relaxed text-danger">
          <WarningCircle size={14} className="mt-0.5 shrink-0" />
          <span>
            {tText(card.problem)}{" "}
            <Link href="/settings/connectors" className="font-medium underline underline-offset-2">
              {t("Open Connections")}
            </Link>
          </span>
        </p>
      )}

      {waiting && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => press(true, true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-ink px-3 text-[12px] font-semibold text-white transition hover:bg-ink/85 active:scale-[0.97] disabled:opacity-60"
          >
            {busy === "now" && <CircleNotch size={13} className="animate-spin" />}
            {t("Set up and test it now")}
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => press(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-3 text-[12px] font-medium text-ink transition hover:bg-surface-2 disabled:opacity-60"
          >
            {busy === "go" && <CircleNotch size={13} className="animate-spin" />}
            {t("Set it up")}
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => press(false)}
            className="inline-flex h-8 items-center rounded-lg px-3 text-[12px] text-muted-foreground transition hover:bg-surface-2 disabled:opacity-60"
          >
            {t("Not now")}
          </button>
        </div>
      )}

      {card.status === "done" && (
        <p className="mt-2.5 flex items-start gap-1.5 text-[12px] leading-relaxed text-ink">
          <CheckCircle size={14} weight="fill" className="mt-0.5 shrink-0 text-[#0f766e]" />
          <span>
            {tText(card.result ?? "")}{" "}
            {/* A full load: the start page reads its section from the address when it opens. */}
            <button type="button" onClick={() => window.location.assign("/?view=routines")} className="font-medium underline underline-offset-2">
              {t("Open Routines")}
            </button>
          </span>
        </p>
      )}
      {card.status === "failed" && <p className="mt-2.5 text-[12px] text-danger">{tText(card.result ?? "")}</p>}
      {card.status === "dismissed" && <p className="mt-2.5 text-[12px] text-muted-foreground">{t("Not set up.")}</p>}
    </div>
  );
}
