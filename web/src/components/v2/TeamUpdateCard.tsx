"use client";

import { ArrowRight, CaretDown, CaretRight, ChatCircleText, CheckCircle, Globe, WarningCircle } from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import ReactMarkdown from "react-markdown";
import { clock, sentAt } from "@/components/chat/messaging";
import { LeadOrb, leadColor } from "@/components/team/Orb";
import { BuildPreview } from "@/components/team/WorkPreview";
import type { TeamUpdateCard as Update, TeamUpdateItem } from "@/lib/api";
import { useT, useTText } from "@/lib/i18n";

/**
 * A team's progress in the Chief's chat (owner_inbox.progress). The card wears its project's own colour and the
 * lead's face (the same as in the sidebar and the team chat), so with several projects running the owner sees
 * at a glance which team each result came from.
 *
 * What the owner gets leads: a bot that stopped, the lead's answer (with the website itself under the newest
 * one, `site`, the same card as in the team chat), the website going live. The bots' finished tasks are the
 * work behind it: one line each with the report on a tap, and all folded into one line under an answer.
 */
export default function TeamUpdateCard({ card, site = false }: { card: Update; site?: boolean }) {
  const t = useT();
  const color = leadColor(card.project);
  const failed = card.items.filter((x) => x.kind === "failed");
  const results = card.items.filter((x) => x.kind === "answer" || x.kind === "live");
  const done = card.items.filter((x) => x.kind === "done");
  // Nothing for the owner to read or answer, only work that got done: one small line, its tasks a tap away.
  if (!failed.length && !results.length) return <WorkChip card={card} color={color} />;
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
        {failed.map((item) => (
          <Row key={item.id} item={item} color={color} project={card.project} />
        ))}
        {results.map((item) => (
          <Row key={item.id} item={item} color={color} project={card.project} site={site && item.kind === "answer"} />
        ))}
        {results.length > 0 && done.length > 1 ? (
          <Work items={done} color={color} project={card.project} />
        ) : (
          done.map((item) => <Row key={item.id} item={item} color={color} project={card.project} brief />)
        )}
      </ul>
    </div>
  );
}

function ago(at: string, t: ReturnType<typeof useT>): string {
  const min = Math.round((Date.now() - sentAt(at)) / 60000);
  if (min < 1) return t("just now");
  if (min < 60) return t("{n}m ago", { n: min });
  const h = Math.round(min / 60);
  return h < 24 ? t("{n}h ago", { n: h }) : t("{n}d ago", { n: Math.round(h / 24) });
}

/**
 * A team's finished tasks as one small line, the way an app shows work it did in the background: the lead's
 * face, the newest task, who did it and when. A tap opens the tasks, each with its report.
 */
function WorkChip({ card, color }: { card: Update; color: string }) {
  const t = useT();
  const tText = useTText();
  const [open, setOpen] = useState(false);
  const items = [...card.items].sort((a, b) => sentAt(b.at) - sentAt(a.at));
  const newest = items[0];
  const more = items.length - 1;
  return (
    <div className="max-w-[440px]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title={card.project_name}
        className="flex w-full items-center gap-2.5 rounded-2xl bg-surface-2 px-3 py-2 text-left transition hover:bg-line/60"
      >
        <span className="shrink-0">
          <LeadOrb projectId={card.project} size={22} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium leading-snug text-ink">{newest.title}</span>
          <span className="block truncate text-[11px] leading-snug text-muted-foreground">
            {more === 1
              ? t("{name} · 1 more task finished", { name: card.project_name })
              : more > 1
              ? t("{name} · {n} more tasks finished", { name: card.project_name, n: more })
              : t("{name} finished", { name: tText(newest.bot_name) })}
            {" · "}
            {ago(newest.at, t)}
          </span>
        </span>
        <CaretRight size={12} weight="bold" className={`shrink-0 text-muted-foreground transition ${open ? "rotate-90" : ""}`} />
      </button>
      {open && (
        <ul className="mt-1.5 divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {items.map((item) => (
            <Row key={item.id} item={item} color={color} project={card.project} brief />
          ))}
          <li>
            <Link href={`/${card.project}`} className="flex items-center justify-end gap-1 px-3.5 py-2 text-[11.5px] font-medium text-muted-foreground transition hover:text-ink">
              {t("Open project")}
              <ArrowRight size={12} />
            </Link>
          </li>
        </ul>
      )}
    </div>
  );
}

/** The finished tasks behind an answer, folded into one line: how many, and their titles. */
function Work({ items, color, project }: { items: TeamUpdateItem[]; color: string; project: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="grid w-full grid-cols-[16px_1fr_auto] items-center gap-x-2.5 px-3.5 py-2.5 text-left transition hover:bg-surface-2"
      >
        <CheckCircle size={16} weight="fill" className="text-[#16714a]" />
        <span className="min-w-0">
          <span className="block text-[11.5px] font-medium text-muted-foreground">{t("{n} tasks finished", { n: items.length })}</span>
          {!open && <span className="block truncate text-[12.5px] text-ink/80">{items.map((x) => x.title).join(" · ")}</span>}
        </span>
        <CaretDown size={12} weight="bold" className={`text-muted-foreground transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <ul className="divide-y divide-line border-t border-line bg-surface-2/40">
          {items.map((item) => (
            <Row key={item.id} item={item} color={color} project={project} brief />
          ))}
        </ul>
      )}
    </li>
  );
}

function Row({
  item,
  color,
  project,
  site = false,
  brief = false,
}: {
  item: TeamUpdateItem;
  color: string;
  project: string;
  /** The website itself under the answer. */
  site?: boolean;
  /** A finished task: its title alone, the bot's report on a tap. */
  brief?: boolean;
}) {
  const t = useT();
  const tText = useTText();
  const router = useRouter();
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
  const report = item.kind === "live" ? item.full : item.full || item.text;
  const more = brief ? Boolean(report) : Boolean(item.full);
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
            !open && !brief && <p className="mt-0.5 text-[12.5px] leading-relaxed text-ink/80">{item.text}</p>
          ))}
        {open && report && (
          <div className="chief-words mt-1.5 max-h-[360px] overflow-y-auto rounded-lg border border-line bg-surface-2 px-3 py-2 text-[12.5px] leading-relaxed text-ink [&_h1]:mt-2 [&_h1]:font-semibold [&_h2]:mt-2 [&_h2]:font-semibold [&_h3]:mt-2 [&_h3]:font-semibold [&_li]:my-0.5 [&_ol]:my-1.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p+p]:mt-2 [&_strong]:font-semibold [&_ul]:my-1.5 [&_ul]:list-disc [&_ul]:pl-5">
            <ReactMarkdown>{report}</ReactMarkdown>
          </div>
        )}
        {site && <BuildPreview projectId={project} onOpen={() => router.push(`/${project}`)} />}
        {more && (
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
