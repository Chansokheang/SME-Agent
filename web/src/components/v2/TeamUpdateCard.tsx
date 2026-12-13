"use client";

import { ArrowRight, CaretDown, ChatCircleText, CheckCircle, Globe, WarningCircle } from "@phosphor-icons/react";
import Link from "next/link";
import { useState } from "react";
import ReactMarkdown from "react-markdown";
import { clock, sentAt } from "@/components/chat/messaging";
import { LeadOrb, leadColor } from "@/components/team/Orb";
import type { TeamUpdateCard as Update, TeamUpdateItem } from "@/lib/api";
import { useT, useTText } from "@/lib/i18n";

/**
 * A team's progress in the Chief's chat (owner_inbox.progress): each task a bot finished or stopped on, in the
 * bot's own words, the lead's answer, the website going live. The card wears its project's own colour and the
 * lead's face (the same as in the sidebar and the team chat), so with several projects running the owner sees
 * at a glance which team each result came from.
 */
export default function TeamUpdateCard({ card }: { card: Update }) {
  const t = useT();
  const color = leadColor(card.project);
  return (
    <div
      className="overflow-hidden rounded-xl border border-line bg-surface shadow-[0_10px_28px_-24px_rgba(14,27,44,0.5)]"
      style={{ borderLeft: `3px solid ${color}` }}
    >
      <Link
        href={`/${card.project}`}
        className="group flex items-center gap-2.5 px-3.5 py-2.5 transition"
        style={{ background: `${color}0f` }}
      >
        <span className="shrink-0">
          <LeadOrb projectId={card.project} size={26} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-semibold leading-tight" style={{ color }}>
            {card.project_name}
          </span>
          <span className="block text-[11px] leading-tight text-muted-foreground">
            {card.items.length === 1 ? t("Team update") : t("Team update · {n} results", { n: card.items.length })}
          </span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 text-[11.5px] font-medium text-muted-foreground transition group-hover:text-ink">
          {t("Open project")}
          <ArrowRight size={12} className="transition group-hover:translate-x-0.5" />
        </span>
      </Link>
      <ul className="divide-y divide-line">
        {card.items.map((item) => (
          <Row key={item.id} item={item} color={color} />
        ))}
      </ul>
    </div>
  );
}

function Row({ item, color }: { item: TeamUpdateItem; color: string }) {
  const t = useT();
  const tText = useTText();
  const [open, setOpen] = useState(false);
  const icon =
    item.kind === "done" ? (
      <CheckCircle size={16} weight="fill" className="text-[#16714a]" />
    ) : item.kind === "failed" ? (
      <WarningCircle size={16} weight="fill" className="text-danger" />
    ) : item.kind === "live" ? (
      <Globe size={16} weight="fill" className="text-[#16714a]" />
    ) : (
      <ChatCircleText size={16} weight="fill" style={{ color }} />
    );
  const who =
    item.kind === "answer"
      ? t("The lead answered you")
      : item.kind === "live"
        ? t("Your website is online")
        : item.kind === "failed"
          ? t("{name} stopped", { name: tText(item.bot_name) })
          : t("{name} finished", { name: tText(item.bot_name) });
  return (
    <li className="grid grid-cols-[16px_1fr] gap-x-2.5 px-3.5 py-2.5">
      <span className="pt-px">{icon}</span>
      <div className="min-w-0">
        <p className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate text-[11.5px] font-medium text-muted-foreground">{who}</span>
          <span className="shrink-0 text-[11px] tabular-nums text-faint">{clock(sentAt(item.at))}</span>
        </p>
        {item.title && <p className="mt-0.5 text-[13px] font-semibold leading-snug text-ink">{item.title}</p>}
        {item.text &&
          (item.kind === "live" ? (
            <a href={item.text} target="_blank" rel="noreferrer" className="mt-0.5 block truncate text-[12.5px] font-medium underline-offset-2 hover:underline" style={{ color }}>
              {item.text}
            </a>
          ) : (
            !open && <p className="mt-0.5 text-[12.5px] leading-relaxed text-ink/80">{item.text}</p>
          ))}
        {open && item.full && (
          <div className="chief-words mt-1.5 max-h-[360px] overflow-y-auto rounded-lg border border-line bg-surface-2 px-3 py-2 text-[12.5px] leading-relaxed text-ink [&_h1]:mt-2 [&_h1]:font-semibold [&_h2]:mt-2 [&_h2]:font-semibold [&_h3]:mt-2 [&_h3]:font-semibold [&_li]:my-0.5 [&_ol]:my-1.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p+p]:mt-2 [&_strong]:font-semibold [&_ul]:my-1.5 [&_ul]:list-disc [&_ul]:pl-5">
            <ReactMarkdown>{item.full}</ReactMarkdown>
          </div>
        )}
        {item.full && (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="mt-1 inline-flex items-center gap-1 text-[11.5px] font-medium text-muted-foreground transition hover:text-ink"
            aria-expanded={open}
          >
            <CaretDown size={11} weight="bold" className={`transition ${open ? "rotate-180" : ""}`} />
            {open ? t("Show less") : item.kind === "answer" ? t("Full answer") : t("Full report")}
          </button>
        )}
      </div>
    </li>
  );
}
