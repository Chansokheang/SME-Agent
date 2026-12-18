"use client";

import { ArrowRight, ArrowSquareOut, CaretDown, CheckCircle, GoogleChromeLogo, ListChecks } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, type ConnectChromeCard as ChromeCard, type ResultCard as Result } from "@/lib/api";
import { useT, useTText } from "@/lib/i18n";

const SHOWN = 6;
const GONE = /sold out|full|no seats|unavailable|매진|마감|없음/i;

/**
 * Live options the Chief found, as a card the owner scans (the way an assistant app shows search results):
 * what and when on top, the count under it, one row per option (best first), a line that holds for all of
 * them, and where it came from. The Chief's words under it only say which one and why.
 */
export default function ResultCard({ card }: { card: Result }) {
  const t = useT();
  const tText = useTText();
  const [all, setAll] = useState(false);
  const rows = all ? card.rows : card.rows.slice(0, SHOWN);
  const more = card.rows.length - SHOWN;
  return (
    <div className="max-w-[560px] overflow-hidden rounded-xl border border-line bg-surface shadow-[0_10px_28px_-24px_rgba(14,27,44,0.5)]">
      <div className="flex items-start gap-2.5 px-3.5 pb-2.5 pt-3">
        <ListChecks size={18} className="mt-px shrink-0 text-primary" />
        <div className="min-w-0">
          <p className="text-[13.5px] font-semibold leading-snug text-ink">{tText(card.title) || t("What I found")}</p>
          {card.subtitle && <p className="mt-0.5 text-[11.5px] leading-snug text-muted-foreground">{tText(card.subtitle)}</p>}
        </div>
      </div>
      <ul className="divide-y divide-line border-t border-line">
        {rows.map((row, i) => {
          const gone = GONE.test(row.note);
          const body = (
            <>
              <span className={`min-w-0 text-[13px] leading-snug tabular-nums ${gone ? "text-muted-foreground" : "text-ink"}`}>{row.text}</span>
              {row.note && (
                <span className={`text-[12px] leading-snug sm:text-right ${gone ? "text-faint" : "text-muted-foreground"}`}>{row.note}</span>
              )}
            </>
          );
          return (
            <li key={i}>
              {row.url ? (
                <a
                  href={row.url}
                  target="_blank"
                  rel="noreferrer"
                  className="group grid grid-cols-[1fr_14px] items-center gap-x-2 px-3.5 py-2 transition hover:bg-surface-2"
                >
                  <span className="flex min-w-0 flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">{body}</span>
                  <ArrowSquareOut size={12} className="text-faint transition group-hover:text-ink" />
                </a>
              ) : (
                <div className="flex min-w-0 flex-col gap-0.5 px-3.5 py-2 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">{body}</div>
              )}
            </li>
          );
        })}
        {more > 0 && (
          <li>
            <button
              type="button"
              onClick={() => setAll((v) => !v)}
              aria-expanded={all}
              className="flex w-full items-center gap-1 px-3.5 py-2 text-[12px] font-medium text-muted-foreground transition hover:bg-surface-2 hover:text-ink"
            >
              <CaretDown size={11} weight="bold" className={`transition ${all ? "rotate-180" : ""}`} />
              {all ? t("Show less") : more === 1 ? t("Show 1 more") : t("Show {n} more", { n: more })}
            </button>
          </li>
        )}
      </ul>
      {card.note && (
        <p className="border-t border-line bg-surface-2/60 px-3.5 py-2 text-[12px] leading-relaxed text-muted-foreground">{tText(card.note)}</p>
      )}
      {card.sources.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-line px-3.5 py-2">
          <span className="text-[11px] text-faint">{t("From")}</span>
          {card.sources.map((s) => (
            <a
              key={s.url}
              href={s.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-6 items-center gap-1 rounded-full border border-line bg-surface px-2.5 text-[11.5px] font-medium text-ink transition hover:bg-surface-2"
            >
              {s.label}
              <ArrowSquareOut size={10} className="text-muted-foreground" />
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Every site turned the Chief's own browser away and the owner's Chrome (signed in as them, on their screen)
 * isn't connected: one tap to set it up, and once it's connected, one tap to ask again there.
 */
export function ConnectChromeCard({
  card,
  onRetry,
  retried,
  stale,
}: {
  card: ChromeCard;
  onRetry: () => void;
  /** The owner already asked again (the same words, after this card). */
  retried: boolean;
  /** The chat moved on: the card only links to the setup, without watching for the connection. */
  stale: boolean;
}) {
  const t = useT();
  const [connected, setConnected] = useState<boolean | null>(null);
  useEffect(() => {
    if (retried || stale) return;
    let live = true;
    const check = () =>
      api
        .ownerChrome()
        .then((s) => live && setConnected(s.connected))
        .catch(() => undefined);
    check();
    const timer = window.setInterval(check, 4000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [retried, stale]);
  if (!card.ask) return null;
  return (
    <div className="max-w-[560px] rounded-xl border border-line bg-surface px-3.5 py-3">
      <p className="flex items-center gap-2 text-[13px] font-semibold text-ink">
        <GoogleChromeLogo size={17} className="shrink-0" />
        {connected ? t("Your Chrome is connected") : t("Try it in your own Chrome")}
      </p>
      <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">
        {connected
          ? t("I can search those sites there now, the way you would.")
          : t("These sites turn my browser away. In your Chrome they usually work. It's a one-time setup.")}
      </p>
      <div className="mt-2.5">
        {retried ? (
          <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-muted-foreground">
            <CheckCircle size={14} weight="fill" className="text-[#16714a]" />
            {t("Asked again")}
          </span>
        ) : connected ? (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[12px] font-semibold text-white transition hover:bg-ink/85 active:scale-[0.98]"
          >
            {t("Try again in my Chrome")}
            <ArrowRight size={12} />
          </button>
        ) : (
          <Link
            href="/settings/chrome"
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[12px] font-semibold text-white transition hover:bg-ink/85 active:scale-[0.98]"
          >
            {t("Set up Your Chrome")}
            <ArrowRight size={12} />
          </Link>
        )}
      </div>
    </div>
  );
}
