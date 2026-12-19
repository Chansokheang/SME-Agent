"use client";

import { ArrowRight, ArrowSquareOut, CaretDown, CaretRight, CheckCircle, CircleNotch, Globe, Receipt, WarningCircle } from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import { clock, sentAt } from "@/components/chat/messaging";
import { LeadOrb, leadColor } from "@/components/team/Orb";
import { BuildPreview } from "@/components/team/WorkPreview";
import { api, type ErpRequest, type TeamUpdateCard as Update, type TeamUpdateItem } from "@/lib/api";
import { useT, useTText } from "@/lib/i18n";
import { ErpAnswer } from "./NeedsYouAction";

/**
 * What a team got done, in the Chief's chat (owner_inbox.progress), shaped like a result: one line saying what
 * got done, then the things it made, each with its state now (an ERP entry approved or waiting, the website
 * online, a bot that stopped) and where to open it. How it was done (the bots' tasks, the lead's notes) is one
 * fold at the bottom. The card wears the project's colour and the lead's face, as in the sidebar.
 */
export default function TeamUpdateCard({ card, site = false }: { card: Update; site?: boolean }) {
  const t = useT();
  const color = leadColor(card.project);
  const erpItems = card.items.filter((x) => x.kind === "erp");
  const failed = card.items.filter((x) => x.kind === "failed");
  const live = card.items.filter((x) => x.kind === "live");
  const answers = card.items.filter((x) => x.kind === "answer");
  const tasks = card.items.filter((x) => x.kind === "done");
  const entries = useEntries(card.project, erpItems);
  // Only work that got done, nothing made or said: one small line, its tasks a tap away.
  if (!erpItems.length && !failed.length && !live.length && !answers.length) return <WorkChip card={card} />;

  // With ERP entries, the entries are the result (their state is live); the lead's words, written before the
  // owner answered, go with the steps. Otherwise the lead's newest answer is the result.
  const answer = erpItems.length ? null : answers[answers.length - 1];
  const notes = erpItems.length ? answers : answers.slice(0, -1);
  const steps = [...notes, ...tasks].sort((a, b) => sentAt(a.at) - sentAt(b.at));
  const newest = card.items.reduce((a, b) => (sentAt(b.at) > sentAt(a.at) ? b : a));
  const [headline, rest] = answer ? split(answer.text) : ["", ""];
  const title = erpItems.length
    ? erpTitle(erpItems, entries, t)
    : live.length
      ? t("Your website is online")
      : answer
        ? headline
        : t("{name} stopped", { name: failed[0].bot_name });

  return (
    <div className="max-w-[560px] overflow-hidden rounded-xl border border-line bg-surface shadow-[0_10px_28px_-24px_rgba(14,27,44,0.5)]">
      <Link href={`/${card.project}`} className="group flex items-start gap-2.5 px-3.5 pb-2.5 pt-3 transition hover:bg-surface-2/60">
        <span className="mt-px shrink-0">
          <LeadOrb projectId={card.project} size={22} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13.5px] font-semibold leading-snug text-ink">{title}</span>
          <span className="mt-0.5 block truncate text-[11.5px] leading-snug text-muted-foreground">
            <span style={{ color }} className="font-medium">
              {card.project_name}
            </span>
            {" · "}
            {clock(sentAt(newest.at))}
          </span>
        </span>
        <ArrowRight size={13} className="mt-1 shrink-0 text-faint transition group-hover:translate-x-0.5 group-hover:text-ink" />
      </Link>

      <ul className="divide-y divide-line border-t border-line">
        {failed.map((item) => (
          <Stopped key={item.id} item={item} />
        ))}
        {erpItems.map((item) => (
          <Entry key={item.id} item={item} entry={entries.rows.get(item.request_id ?? -1)} onAnswered={entries.reload} />
        ))}
        {live.map((item) => (
          <li key={item.id}>
            <a href={item.text} target="_blank" rel="noreferrer" className="group flex items-center gap-2.5 px-3.5 py-2 transition hover:bg-surface-2">
              <Globe size={15} weight="fill" className="shrink-0 text-[#16714a]" />
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium" style={{ color }}>
                {item.text}
              </span>
              <ArrowSquareOut size={12} className="shrink-0 text-faint transition group-hover:text-ink" />
            </a>
          </li>
        ))}
        {answer && <Answer item={answer} rest={rest} project={card.project} site={site} />}
      </ul>

      {steps.length > 0 && <Steps items={steps} />}
    </div>
  );
}

/** The first sentence (the headline) and the rest. */
function split(text: string): [string, string] {
  const m = text.match(/^(.{12,220}?[.!?])\s+([\s\S]*)$/);
  return m ? [m[1], m[2].trim()] : [text, ""];
}

/** The ERP requests behind the card's entries, as they are now; again every few seconds while one waits. */
function useEntries(project: string, items: TeamUpdateItem[]) {
  const [rows, setRows] = useState<Map<number, ErpRequest>>(new Map());
  const want = items.length > 0;
  const reload = useCallback(() => {
    if (!want) return;
    api
      .listErpRequests({ project_id: project, limit: 100 })
      .then((list) => setRows(new Map(list.map((r) => [r.id, r]))))
      .catch(() => {});
  }, [project, want]);
  useEffect(() => reload(), [reload]);
  const waiting = [...rows.values()].some((r) => r.status === "asking" || r.status === "submitting");
  useEffect(() => {
    if (!want) return;
    const timer = window.setInterval(() => document.visibilityState === "visible" && reload(), waiting ? 5000 : 30000);
    return () => window.clearInterval(timer);
  }, [want, waiting, reload]);
  return { rows, reload };
}

const PARTY: Record<string, [string, string]> = {
  // doctype: [one, many]
  "Purchase Invoice": ["Bill from {party}", "{n} supplier bills"],
  "Sales Invoice": ["Invoice to {party}", "{n} sales invoices"],
  "Purchase Order": ["Order to {party}", "{n} purchase orders"],
  "Sales Order": ["Order from {party}", "{n} customer orders"],
  Quotation: ["Quote for {party}", "{n} quotes"],
  "Payment Entry": ["Payment with {party}", "{n} payments"],
  "Delivery Note": ["Delivery to {party}", "{n} deliveries"],
  "Purchase Receipt": ["Goods from {party}", "{n} goods received"],
};

function erpName(e: { doctype: string; party: string }, t: ReturnType<typeof useT>): string {
  const label = PARTY[e.doctype];
  return label && e.party ? t(label[0], { party: e.party }) : [t(e.doctype), e.party].filter(Boolean).join(" · ");
}

function erpTitle(items: TeamUpdateItem[], entries: ReturnType<typeof useEntries>, t: ReturnType<typeof useT>): string {
  const known = items.map((i) => entries.rows.get(i.request_id ?? -1)).filter(Boolean) as ErpRequest[];
  const doctypes = new Set(items.map((i) => i.title.split(" ").slice(0, -1).join(" ")));
  const waiting = known.filter((r) => r.status === "asking").length;
  const approved = known.length === items.length && known.every((r) => r.status === "done");
  if (items.length === 1 && known[0]) {
    const name = erpName(known[0], t);
    return approved ? t("{name}: entered and approved", { name }) : waiting ? t("{name}: ready for your OK", { name }) : name;
  }
  const one = [...doctypes][0];
  if (items.length === 1) return t("{what}: ready for your OK", { what: t(one || "ERP entry") });
  const what = doctypes.size === 1 && PARTY[one] ? t(PARTY[one][1], { n: items.length }) : t("{n} entries in your ERP", { n: items.length });
  return approved ? t("{what}: entered and approved", { what }) : waiting ? t("{what}: {n} ready for your OK", { what, n: waiting }) : what;
}

const STATE: Record<ErpRequest["status"], { label: string; tone: string }> = {
  asking: { label: "Waiting for your OK", tone: "bg-[#fff4e5] text-[#b4690e]" },
  submitting: { label: "Approving", tone: "bg-[#eaf3fb] text-[#2a7ab8]" },
  done: { label: "Approved", tone: "bg-[#e8f5ee] text-[#16714a]" },
  failed: { label: "Didn't go through", tone: "bg-[#fdecec] text-danger" },
  declined: { label: "Declined", tone: "bg-surface-2 text-muted-foreground" },
  gone: { label: "Not submitted", tone: "bg-surface-2 text-muted-foreground" },
};

/** One entry in the team's ERP: what it is, the amount and the bill's details, its state now, and a link. */
function Entry({ item, entry, onAnswered }: { item: TeamUpdateItem; entry?: ErpRequest; onAnswered: () => void }) {
  const t = useT();
  const tText = useTText();
  if (!entry) {
    return (
      <li className="flex items-center gap-2.5 px-3.5 py-2">
        <Receipt size={15} className="shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{item.title}</span>
        <CircleNotch size={12} className="animate-spin text-faint" />
      </li>
    );
  }
  const bill = entry.summary.match(/\bbill ([^,:]+)/)?.[1];
  const due = entry.summary.match(/\bdue (\d{4}-\d{2}-\d{2})/)?.[1];
  const amount = entry.amount != null ? `${entry.amount.toLocaleString()} ${entry.currency}`.trim() : "";
  const state = STATE[entry.status];
  return (
    <li className="px-3.5 py-2.5">
      <div className="flex items-start gap-2.5">
        <Receipt size={15} className="mt-0.5 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate text-[13px] font-medium text-ink">{erpName(entry, t)}</span>
            <span className="shrink-0 text-[13px] font-semibold tabular-nums text-ink">{amount}</span>
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-muted-foreground">
            <span className={`rounded-full px-2 py-px text-[11px] font-medium ${state.tone}`}>{t(state.label)}</span>
            {bill && <span>{t("Bill {no}", { no: bill })}</span>}
            {due && <span>{t("Due {date}", { date: due })}</span>}
            {entry.status !== "asking" && entry.link && (
              <a href={entry.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium hover:text-ink">
                {t("Open in ERP")} <ArrowSquareOut size={11} />
              </a>
            )}
          </div>
          {(entry.status === "failed" || entry.status === "gone") && entry.result && (
            <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">{tText(entry.result)}</p>
          )}
          {entry.status === "asking" && <ErpAnswer id={entry.id} link={entry.link} onAnswered={onAnswered} />}
        </div>
      </div>
    </li>
  );
}

/** A bot that stopped: who, and why in its own words. */
function Stopped({ item }: { item: TeamUpdateItem }) {
  const t = useT();
  const tText = useTText();
  return (
    <li className="flex items-start gap-2.5 px-3.5 py-2.5">
      <WarningCircle size={15} weight="fill" className="mt-0.5 shrink-0 text-danger" />
      <div className="min-w-0">
        <p className="text-[13px] font-medium text-ink">{t("{name} stopped", { name: tText(item.bot_name) })}</p>
        {(item.text || item.title) && <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">{item.text || item.title}</p>}
      </div>
    </li>
  );
}

/** The lead's answer: the rest after its first sentence (which is the card's title), the whole on a tap, and
 *  the website under it when the team builds one. */
function Answer({ item, rest, project, site }: { item: TeamUpdateItem; rest: string; project: string; site: boolean }) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  if (!rest && !item.full && !site) return null;
  return (
    <li className="px-3.5 py-2.5">
      {open && item.full ? (
        <Markdown text={item.full} />
      ) : (
        rest && <p className="text-[12.5px] leading-relaxed text-ink/80">{rest}</p>
      )}
      {site && <BuildPreview projectId={project} onOpen={() => router.push(`/${project}`)} />}
      {item.full && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="mt-1 inline-flex items-center gap-1 text-[11.5px] font-medium text-muted-foreground transition hover:text-ink"
        >
          <CaretDown size={11} weight="bold" className={`transition ${open ? "rotate-180" : ""}`} />
          {open ? t("Show less") : t("Full answer")}
        </button>
      )}
    </li>
  );
}

/** How it was done: the bots' tasks and the lead's notes, folded into one line. */
function Steps({ items }: { items: TeamUpdateItem[] }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <div className="border-t border-line">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-1.5 px-3.5 py-2 text-left text-[11.5px] font-medium text-muted-foreground transition hover:bg-surface-2 hover:text-ink"
      >
        <CaretRight size={11} weight="bold" className={`transition ${open ? "rotate-90" : ""}`} />
        {items.length === 1 ? t("How it was done (1 step)") : t("How it was done ({n} steps)", { n: items.length })}
      </button>
      {open && (
        <ul className="divide-y divide-line border-t border-line bg-surface-2/40">
          {items.map((item) => (
            <Step key={item.id} item={item} />
          ))}
        </ul>
      )}
    </div>
  );
}

function Step({ item }: { item: TeamUpdateItem }) {
  const t = useT();
  const tText = useTText();
  const [open, setOpen] = useState(false);
  const report = item.full || item.text;
  // An answer's line is its summary; opening it shows the whole answer when there's more.
  const more = item.kind === "answer" ? (item.full && item.full !== item.text ? item.full : "") : report;
  const who = item.kind === "answer" ? t("The lead") : tText(item.bot_name);
  const line = item.kind === "answer" ? item.text : item.title;
  return (
    <li className="px-3.5 py-2">
      <button type="button" onClick={() => report && setOpen((v) => !v)} className="grid w-full grid-cols-[14px_1fr_auto] items-start gap-x-2 text-left">
        <CheckCircle size={13} weight="fill" className="mt-0.5 text-[#16714a]" />
        <span className="min-w-0">
          <span className="block text-[11px] font-medium text-muted-foreground">{who}</span>
          <span className={`block text-[12.5px] leading-snug text-ink/85 ${open ? "" : "line-clamp-2"}`}>{line}</span>
        </span>
        <span className="text-[11px] tabular-nums text-faint">{clock(sentAt(item.at))}</span>
      </button>
      {open && more && <Markdown text={more} />}
    </li>
  );
}

function Markdown({ text }: { text: string }) {
  return (
    <div className="chief-words mt-1.5 max-h-[360px] overflow-y-auto rounded-lg border border-line bg-surface-2 px-3 py-2 text-[12.5px] leading-relaxed text-ink [&_h1]:mt-2 [&_h1]:font-semibold [&_h2]:mt-2 [&_h2]:font-semibold [&_h3]:mt-2 [&_h3]:font-semibold [&_li]:my-0.5 [&_ol]:my-1.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p+p]:mt-2 [&_strong]:font-semibold [&_ul]:my-1.5 [&_ul]:list-disc [&_ul]:pl-5">
      <ReactMarkdown>{text}</ReactMarkdown>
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
function WorkChip({ card }: { card: Update }) {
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
            <Step key={item.id} item={item} />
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
