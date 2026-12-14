"use client";

import { ArrowRight, CheckCircle, Globe, HandPointing, HardDrives, Heartbeat, HourglassMedium, PauseCircle, Question, SealCheck, Sun, WarningCircle, WifiSlash } from "@phosphor-icons/react";
import Link from "next/link";
import type { BriefCard as Brief, BriefItem } from "@/lib/api";
import { useT, useTText } from "@/lib/i18n";

const WAITING = new Set(["question", "review", "lead", "browser", "server"]);

/**
 * What reached the owner without them asking (owner_inbox.py): "Needs you now" (a question that held a
 * team up, a bot waiting in its browser) or the daily brief (waiting on you, what broke, what finished).
 * Each line opens its project.
 */
export default function BriefCard({ card }: { card: Brief }) {
  if (card.mode === "checkin") return <CheckinCard card={card} />;
  return <InboxCard card={card} />;
}

/** The Chief's check-in (checkin.py): its words on the owner's checklist, then what it found, one line each. */
function CheckinCard({ card }: { card: Brief }) {
  const t = useT();
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-[0_10px_28px_-24px_rgba(14,27,44,0.5)]">
      <div className="flex items-center gap-2 bg-surface-2 px-3.5 py-2.5">
        <Heartbeat size={16} weight="fill" className="text-[#2a7ab8]" />
        <p className="text-[12.5px] font-semibold text-ink">{t("Check-in")}</p>
        {card.items.length > 0 && (
          <p className="ml-auto text-[11.5px] text-muted-foreground">
            {card.items.length === 1 ? t("1 thing to look at") : t("{n} things to look at", { n: card.items.length })}
          </p>
        )}
      </div>
      {card.text && <p className="px-3.5 py-2.5 text-[13px] leading-relaxed text-ink">{card.text}</p>}
      {card.quiet && (
        <p className="px-3.5 py-3 text-[12.5px] text-muted-foreground">
          {t("All quiet: no team is stuck, no bot is running long, and every website answers.")}
        </p>
      )}
      {card.items.length > 0 && (
        <ul className={card.text ? "border-t border-line" : ""}>
          {card.items.map((item) => (
            <Row key={item.id} item={item} />
          ))}
        </ul>
      )}
      {!!card.more && <p className="border-t border-line px-3.5 py-2 text-[11.5px] text-muted-foreground">{t("And {n} more", { n: card.more })}</p>}
    </div>
  );
}

function InboxCard({ card }: { card: Brief }) {
  const t = useT();
  const waiting = card.items.filter((i) => WAITING.has(i.kind));
  const failed = card.items.filter((i) => i.kind === "failed");
  const done = card.items.filter((i) => i.kind === "done" || i.kind === "live");
  const now = card.mode === "now";
  const groups: [string, BriefItem[]][] = [
    ["Waiting on you", waiting],
    ["Stopped", failed],
    ["Finished", done],
  ];
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-[0_10px_28px_-24px_rgba(14,27,44,0.5)]">
      <div className={`flex items-center gap-2 px-3.5 py-2.5 ${now ? "bg-[#fff4e5]" : "bg-surface-2"}`}>
        {now ? <HandPointing size={16} weight="fill" className="text-[#b4690e]" /> : <Sun size={16} weight="fill" className="text-[#b4690e]" />}
        <p className="text-[12.5px] font-semibold text-ink">{now ? t("Needs you now") : t("Your daily brief")}</p>
        {!now && card.items.length > 0 && (
          <p className="ml-auto text-[11.5px] text-muted-foreground">
            {[
              waiting.length && t("{n} waiting", { n: waiting.length }),
              failed.length && t("{n} stopped", { n: failed.length }),
              done.length && t("{n} finished", { n: done.length }),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        )}
      </div>
      {card.items.length === 0 ? (
        <p className="px-3.5 py-3 text-[12.5px] text-muted-foreground">{t("Nothing is waiting on you, and nothing new happened.")}</p>
      ) : (
        groups.map(([title, items]) =>
          items.length ? (
            <div key={title} className="border-t border-line first:border-t-0">
              {!now && <p className="px-3.5 pb-0.5 pt-2.5 text-[11px] font-medium text-faint">{t(title)}</p>}
              <ul>
                {items.map((item) => (
                  <Row key={item.id} item={item} />
                ))}
              </ul>
            </div>
          ) : null,
        )
      )}
      {!!card.more && <p className="border-t border-line px-3.5 py-2 text-[11.5px] text-muted-foreground">{t("And {n} more", { n: card.more })}</p>}
    </div>
  );
}

const ICON: Record<BriefItem["kind"], React.ReactNode> = {
  question: <Question size={15} weight="fill" className="text-[#b4690e]" />,
  review: <SealCheck size={15} weight="fill" className="text-[#b4690e]" />,
  lead: <Question size={15} weight="fill" className="text-[#b4690e]" />,
  browser: <HandPointing size={15} weight="fill" className="text-[#b4690e]" />,
  server: <HardDrives size={15} weight="fill" className="text-[#b4690e]" />,
  failed: <WarningCircle size={15} weight="fill" className="text-danger" />,
  done: <CheckCircle size={15} weight="fill" className="text-[#16714a]" />,
  live: <Globe size={15} weight="fill" className="text-[#16714a]" />,
  stalled: <PauseCircle size={15} weight="fill" className="text-[#b4690e]" />,
  slow: <HourglassMedium size={15} weight="fill" className="text-[#b4690e]" />,
  down: <WifiSlash size={15} weight="fill" className="text-danger" />,
};

function Row({ item }: { item: BriefItem }) {
  const t = useT();
  const tText = useTText();
  const reminded = item.id.startsWith("remind:");
  const m = item.minutes ?? 0;
  const took = m < 90 ? t("{n} min", { n: m }) : m < 48 * 60 ? t("{n} h", { n: Math.floor(m / 60) }) : t("{n} days", { n: Math.floor(m / 1440) });
  const what = reminded
    ? t("still waits on you, after {since}", { since: took })
    : item.kind === "stalled"
      ? item.paused
        ? t("paused its work: tell the lead to carry on")
        : t("hasn't moved for {since}", { since: took })
      : item.kind === "slow"
        ? t("has been working for {since}", { since: took })
        : item.kind === "down"
          ? t("website stopped answering")
          : item.kind === "question"
      ? t("asks you")
      : item.kind === "review"
        ? t("has work ready for your review")
        : item.kind === "browser"
          ? item.ask === "approve"
            ? t("waits for your OK in its browser")
            : t("handed you its browser")
          : item.kind === "server"
            ? t("asks to run a command on your server")
            : item.kind === "done"
            ? t("finished {n}", { n: item.count ?? 1 })
            : item.kind === "live"
              ? t("Your website is online")
              : item.kind === "failed"
                ? t("stopped")
                : "";
  return (
    <li>
      <Link href={`/${item.project}`} className="group flex items-start gap-2.5 px-3.5 py-2 transition hover:bg-surface-2">
        <span className="mt-0.5 shrink-0">{ICON[item.kind]}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-[12px] text-muted-foreground">
            <span className="font-semibold text-ink">{item.project_name}</span>
            {item.bot_name ? ` · ${tText(item.bot_name)}` : ""}
            {what ? ` ${what}` : ""}
          </span>
          {item.text && (
            <span className="mt-0.5 line-clamp-3 block text-[12.5px] leading-relaxed text-ink">
              {item.kind === "lead" ? tText(item.text) : item.text}
            </span>
          )}
          {item.kind === "failed" && item.note && (
            <span className="mt-0.5 line-clamp-2 block text-[11.5px] leading-relaxed text-muted-foreground">{item.note}</span>
          )}
          {!!item.more && <span className="mt-0.5 block text-[11.5px] text-muted-foreground">{t("and {n} more questions", { n: item.more })}</span>}
        </span>
        <ArrowRight size={14} className="mt-1 shrink-0 text-faint transition group-hover:translate-x-0.5 group-hover:text-ink" />
      </Link>
    </li>
  );
}
