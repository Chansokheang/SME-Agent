"use client";

import { ArrowRight, CheckCircle, Globe, HandPointing, Question, SealCheck, Sun, WarningCircle } from "@phosphor-icons/react";
import Link from "next/link";
import type { BriefCard as Brief, BriefItem } from "@/lib/api";
import { useT, useTText } from "@/lib/i18n";

const WAITING = new Set(["question", "review", "lead", "browser"]);

/**
 * What reached the owner without them asking (owner_inbox.py): "Needs you now" (a question that held a
 * team up, a bot waiting in its browser) or the daily brief (waiting on you, what broke, what finished).
 * Each line opens its project.
 */
export default function BriefCard({ card }: { card: Brief }) {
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
  failed: <WarningCircle size={15} weight="fill" className="text-danger" />,
  done: <CheckCircle size={15} weight="fill" className="text-[#16714a]" />,
  live: <Globe size={15} weight="fill" className="text-[#16714a]" />,
};

function Row({ item }: { item: BriefItem }) {
  const t = useT();
  const tText = useTText();
  const what =
    item.kind === "question"
      ? t("asks you")
      : item.kind === "review"
        ? t("has work ready for your review")
        : item.kind === "browser"
          ? item.ask === "approve"
            ? t("waits for your OK in its browser")
            : t("handed you its browser")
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
