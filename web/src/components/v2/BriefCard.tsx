"use client";

import { ArrowRight, Calculator, CheckCircle, Globe, HandPointing, HardDrives, Heartbeat, HourglassMedium, PaperPlaneRight, PauseCircle, Question, SealCheck, Sun, WarningCircle, WifiSlash } from "@phosphor-icons/react";
import Link from "next/link";
import type { BriefCard as Brief, BriefItem } from "@/lib/api";
import { useT, useTText } from "@/lib/i18n";
import NeedsYouAction from "./NeedsYouAction";

const WAITING = new Set(["question", "review", "lead", "browser", "server", "erp", "send"]);

/**
 * What reached the owner without them asking (owner_inbox.py): "Needs you now" (a question that held a
 * team up, a bot waiting in its browser) or the daily brief (waiting on you, what broke, what finished).
 * Each line opens its project.
 */
/** What the chat knows now, for the items that wait on the owner: what still waits (null until known), the
 *  projects whose team card shows their questions and reviews, and whether this card is the newest with an item. */
export interface BriefView {
  waiting: Set<string> | null;
  covered: Set<string>;
  mine: (id: string) => boolean;
}

export default function BriefCard({ card, view }: { card: Brief; view?: BriefView }) {
  if (card.mode === "checkin") return <CheckinCard card={card} />;
  return <InboxCard card={card} view={view} />;
}

/** Whether the card has anything to show (else it draws nothing, and the chat leaves its message out). */
export function briefShows(card: Brief, view?: BriefView): boolean {
  if (card.mode === "checkin") return true;
  const state = (i: BriefItem) => (WAITING.has(i.kind) ? waitState(i, view) : "act");
  const waiting = card.items.filter((i) => WAITING.has(i.kind) && state(i) !== "hidden");
  const failed = card.items.filter((i) => i.kind === "failed").length;
  const done = card.items.filter((i) => i.kind === "done" || i.kind === "live").length;
  if (card.items.length > 0 && waiting.length === 0 && failed === 0 && done === 0) return false;
  // Settled only once the waiting list has loaded: until then a "Needs you now" card stays.
  const settled = card.mode === "now" && view?.waiting != null && waiting.length > 0 && waiting.every((i) => state(i) !== "act");
  return !(settled && failed === 0 && done === 0);
}

/** An item waiting on the owner, as this card shows it: with what to do about it, folded to one faded line
 *  (it doesn't wait any more), or left out (the team's card or a newer one shows it). */
function waitState(item: BriefItem, view?: BriefView): "act" | "over" | "hidden" {
  if (!view) return "over";
  if (!view.mine(item.id)) return "hidden"; // a newer card shows it
  if (view.waiting && !view.waiting.has(item.id)) return "over";
  // The Chief's chat shows every waiting server command and message to send in its own box over the message
  // box (ServerAsks, SendAsks).
  if (item.kind === "server" || item.kind === "send") return "hidden";
  // The team's card shows its questions and reviews, not its bots' browsers or ERP drafts: those stay here.
  if (item.kind !== "browser" && item.kind !== "erp" && view.covered.has(item.project)) return "hidden";
  return view.waiting ? "act" : "over";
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

function InboxCard({ card, view }: { card: Brief; view?: BriefView }) {
  const t = useT();
  const state = (i: BriefItem) => (WAITING.has(i.kind) ? waitState(i, view) : "act");
  const waiting = card.items.filter((i) => WAITING.has(i.kind) && state(i) !== "hidden");
  const failed = card.items.filter((i) => i.kind === "failed");
  const done = card.items.filter((i) => i.kind === "done" || i.kind === "live");
  const now = card.mode === "now";
  // Everything it held is shown elsewhere (the team's card, a newer card): nothing to show here.
  if (card.items.length > 0 && waiting.length === 0 && failed.length === 0 && done.length === 0) return null;
  const open = waiting.filter((i) => state(i) === "act");
  const settled = now && view?.waiting != null && waiting.length > 0 && open.length === 0;
  // "Needs you now" with everything answered: nothing left to say (the team's card shows how it ended).
  if (settled && failed.length === 0 && done.length === 0) return null;
  const groups: [string, BriefItem[]][] = [
    ["Waiting on you", waiting],
    ["Stopped", failed],
    ["Finished", done],
  ];
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-[0_10px_28px_-24px_rgba(14,27,44,0.5)]">
      <div className={`flex items-center gap-2 px-3.5 py-2.5 ${now && !settled ? "bg-[#fff4e5]" : "bg-surface-2"}`}>
        {settled ? (
          <CheckCircle size={16} weight="fill" className="text-faint" />
        ) : now ? (
          <HandPointing size={16} weight="fill" className="text-[#b4690e]" />
        ) : (
          <Sun size={16} weight="fill" className="text-[#b4690e]" />
        )}
        <p className={`text-[12.5px] font-semibold ${settled ? "text-muted-foreground" : "text-ink"}`}>
          {settled ? t("Nothing waits on you here any more") : now ? t("Needs you now") : t("Your daily brief")}
        </p>
        {!now && card.items.length > 0 && (
          <p className="ml-auto text-[11.5px] text-muted-foreground">
            {[
              open.length && t("{n} waiting", { n: open.length }),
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
                  <Row key={item.id} item={item} state={WAITING.has(item.kind) ? state(item) : undefined} />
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
  erp: <Calculator size={15} weight="fill" className="text-[#b4690e]" />,
  send: <PaperPlaneRight size={15} weight="fill" className="text-[#b4690e]" />,
  failed: <WarningCircle size={15} weight="fill" className="text-danger" />,
  done: <CheckCircle size={15} weight="fill" className="text-[#16714a]" />,
  live: <Globe size={15} weight="fill" className="text-[#16714a]" />,
  stalled: <PauseCircle size={15} weight="fill" className="text-[#b4690e]" />,
  slow: <HourglassMedium size={15} weight="fill" className="text-[#b4690e]" />,
  down: <WifiSlash size={15} weight="fill" className="text-danger" />,
};

function Row({ item, state }: { item: BriefItem; state?: "act" | "over" | "hidden" }) {
  const t = useT();
  const act = state === "act";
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
            : item.kind === "send"
            ? t("has a message for you to approve")
            : item.kind === "erp"
            ? t("asks you to approve an ERP entry")
            : item.kind === "done"
            ? t("finished {n}", { n: item.count ?? 1 })
            : item.kind === "live"
              ? t("Your website is online")
              : item.kind === "failed"
                ? t("stopped")
                : "";
  const words = (
    <>
      <span className="block text-[12px] text-muted-foreground">
        <span className="font-semibold text-ink">{item.project_name}</span>
        {item.bot_name ? ` · ${tText(item.bot_name)}` : ""}
        {what ? ` ${what}` : ""}
      </span>
      {item.text && (
        <span className={`mt-0.5 block text-[12.5px] leading-relaxed text-ink ${act ? "" : "line-clamp-3"}`}>
          {item.kind === "lead" ? tText(item.text) : item.text}
        </span>
      )}
      {item.kind === "failed" && item.note && (
        <span className="mt-0.5 line-clamp-2 block text-[11.5px] leading-relaxed text-muted-foreground">{item.note}</span>
      )}
      {!!item.more && <span className="mt-0.5 block text-[11.5px] text-muted-foreground">{t("and {n} more questions", { n: item.more })}</span>}
    </>
  );
  // It waited on the owner and doesn't any more (answered, handed back, or the bot stopped waiting): one faded line.
  if (state === "over")
    return (
      <li className="flex items-center gap-2.5 px-3.5 py-2 text-[12px] text-muted-foreground">
        <CheckCircle size={15} weight="fill" className="shrink-0 text-faint" />
        <span className="min-w-0 flex-1 truncate">
          <span className="font-medium">{item.project_name}</span>
          {item.bot_name ? ` · ${tText(item.bot_name)}` : ""}
          {what ? ` ${what}` : ""}
        </span>
        <span className="shrink-0 text-[11px] text-faint">{t("No longer waiting")}</span>
      </li>
    );
  // Waiting on the owner: what to do about it is right here (answer, approve, the bot's browser), and the
  // team opens from a small link instead of the whole row.
  if (act)
    return (
      <li className="flex items-start gap-2.5 px-3.5 py-2.5">
        <span className="mt-0.5 shrink-0">{ICON[item.kind]}</span>
        <div className="min-w-0 flex-1">
          <NeedsYouAction item={item}>{words}</NeedsYouAction>
        </div>
        <Link
          href={`/${item.project}`}
          className="mt-0.5 inline-flex shrink-0 items-center gap-1 text-[11.5px] font-medium text-muted-foreground transition hover:text-ink"
        >
          {t("Open team")} <ArrowRight size={12} />
        </Link>
      </li>
    );
  return (
    <li>
      <Link href={`/${item.project}`} className="group flex items-start gap-2.5 px-3.5 py-2 transition hover:bg-surface-2">
        <span className="mt-0.5 shrink-0">{ICON[item.kind]}</span>
        <span className="min-w-0 flex-1">{words}</span>
        <ArrowRight size={14} className="mt-1 shrink-0 text-faint transition group-hover:translate-x-0.5 group-hover:text-ink" />
      </Link>
    </li>
  );
}
