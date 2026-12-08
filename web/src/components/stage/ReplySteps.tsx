"use client";

import {
  CaretRight,
  FileText,
  Globe,
  ListChecks,
  MagnifyingGlass,
  PencilSimple,
  TerminalWindow,
  UsersThree,
  Wrench,
} from "@phosphor-icons/react";
import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { api, type ReplyStep } from "@/lib/api";
import { tr, useT, useTText } from "@/lib/i18n";

type T = (text: string, vars?: Record<string, string | number>) => string;

/**
 * Splits an AI reply the way Claude shows one: the work (notes it wrote along the way and the tools
 * it used) folds away, and only the final answer, the words after its last tool, stays open.
 */
export function splitReply(steps: ReplyStep[], live = false) {
  const label = steps.find((s) => s.t === "label")?.text ?? null;
  const body = steps.filter((s) => s.t !== "label" && !(s.t === "text" && !s.text.trim()));
  let lastTool = -1;
  body.forEach((s, i) => {
    if (s.t === "tool") lastTool = i;
  });
  let work = body.slice(0, lastTool + 1);
  let answer = body.slice(lastTool + 1);
  // Finished without words after its last tool: its last note is the answer.
  if (!live && !answer.length) {
    const lastText = work.map((s) => s.t).lastIndexOf("text");
    if (lastText >= 0) {
      answer = [work[lastText]];
      work = work.filter((_, i) => i !== lastText);
    }
  }
  const text = answer.map((s) => (s.t === "text" ? s.text.trim() : "")).join("\n\n");
  return { label, work, answer: text };
}

type ToolStep = Extract<ReplyStep, { t: "tool" }>;
/** One described step: a note it wrote ("Now the board component.") and the tools it used after it. */
type Row = { note: string | null; tools: ToolStep[] };

function groupRows(steps: ReplyStep[]): Row[] {
  const rows: Row[] = [];
  for (const step of steps) {
    if (step.t === "text") rows.push({ note: step.text.trim(), tools: [] });
    else if (step.t === "tool") {
      if (!rows.length) rows.push({ note: null, tools: [] });
      rows[rows.length - 1].tools.push(step);
    }
  }
  return rows;
}

const KIND: Record<string, "read" | "edit" | "run" | "search" | "web"> = {
  Read: "read",
  Write: "edit",
  Edit: "edit",
  MultiEdit: "edit",
  NotebookEdit: "edit",
  Bash: "run",
  PowerShell: "run",
  Glob: "search",
  Grep: "search",
  WebSearch: "web",
  WebFetch: "web",
};

/** "Read 14 files, edited 6 files, ran 5 commands": what a set of tool calls did, in plain words. */
function summarise(tools: ToolStep[], tt: T) {
  const n: Record<string, number> = {};
  for (const t of tools) n[KIND[t.name] ?? "other"] = (n[KIND[t.name] ?? "other"] ?? 0) + 1;
  const s = (k: number, one: string, many: string) => (k === 1 ? tt(one) : tt(many, { n: k }));
  const parts = [
    n.read && s(n.read, "read 1 file", "read {n} files"),
    n.edit && s(n.edit, "edited 1 file", "edited {n} files"),
    n.run && s(n.run, "ran 1 command", "ran {n} commands"),
    n.search && s(n.search, "searched once", "searched {n} times"),
    n.web && s(n.web, "looked at 1 web page", "looked at {n} web pages"),
    n.other && s(n.other, "1 other step", "{n} other steps"),
  ].filter(Boolean) as string[];
  const text = parts.join(", ");
  return text ? text[0].toUpperCase() + text.slice(1) : "";
}

/** A note's first sentence, without markdown, as a step's title. */
function firstSentence(note: string) {
  const plain = note.replace(/[*_`#>]/g, "").replace(/\s+/g, " ").trim();
  const end = plain.search(/[.!?](\s|$)/);
  const sentence = end > 0 ? plain.slice(0, end + 1) : plain;
  return sentence.length > 140 ? `${sentence.slice(0, 137)}...` : sentence;
}

/**
 * The work behind a reply, folded the way Claude shows it: one line saying what was done
 * ("Read 14 files, edited 6 files, ran 5 commands"). Open, a short list of described steps,
 * each of which opens again to show the exact files and commands.
 */
export function StepsFold({ steps, live = false, status }: { steps: ReplyStep[]; live?: boolean; status?: string }) {
  const t = useT();
  const tText = useTText();
  const [open, setOpen] = useState(false);
  const tools = steps.filter((s): s is ToolStep => s.t === "tool");
  const rows = groupRows(steps);
  if (!steps.length && !live) return null;
  const done = summarise(tools, t);
  const title = live
    ? [status ? tText(status) : t("Working on it..."), done.toLowerCase()].filter(Boolean).join(" · ")
    : done || t("Worked it out");
  const current = live ? tools[tools.length - 1] : undefined;

  return (
    <div className="text-sm">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        disabled={!steps.length}
        aria-expanded={open}
        className="group flex max-w-full items-baseline gap-1.5 rounded-lg py-0.5 text-muted-foreground transition hover:text-ink disabled:hover:text-muted-foreground"
      >
        {live && (
          <span className="relative mr-0.5 flex size-2 shrink-0">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary opacity-60" />
            <span className="relative inline-flex size-2 rounded-full bg-primary" />
          </span>
        )}
        <span className="text-left">
          {title}
          {!!steps.length && (
            <CaretRight size={12} className={`ml-1 inline align-[-1px] transition-transform ${open ? "rotate-90" : ""}`} />
          )}
        </span>
      </button>
      {/* While working and folded: just the latest tool, so it's clear something is happening. */}
      {live && !open && current && (
        <p className="mt-0.5 truncate pl-3.5 text-xs text-faint">{describeTool(current.name, current.summary, t).text}</p>
      )}
      {open && (
        <ol className="mt-2 overflow-hidden rounded-xl border border-line bg-surface">
          {rows.map((row, i) => (
            <StepRow key={i} row={row} />
          ))}
        </ol>
      )}
    </div>
  );
}

/** One described step: its title; open it for the rest of the note and each file or command. */
function StepRow({ row }: { row: Row }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const title = row.note ? firstSentence(row.note) : summarise(row.tools, t);
  const more = !!row.tools.length || (!!row.note && firstSentence(row.note).length < row.note.replace(/\s+/g, " ").length - 2);
  return (
    <li className="border-b border-line last:border-b-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        disabled={!more}
        aria-expanded={open}
        className="flex w-full items-start gap-2 px-3 py-2.5 text-left text-[11.5px] text-ink transition hover:bg-surface-2/60 disabled:hover:bg-transparent"
      >
        <span className="min-w-0 flex-1 leading-snug">{title}</span>
        {more && <CaretRight size={12} className={`mt-1 shrink-0 text-faint transition-transform ${open ? "rotate-90" : ""}`} />}
      </button>
      {open && (
        <div className="space-y-1.5 px-3 pb-3">
          {row.note && row.note.replace(/\s+/g, " ").length > title.length + 2 && (
            <div className="prose-doc text-[11.5px] text-muted-foreground">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{row.note}</ReactMarkdown>
            </div>
          )}
          {row.tools.map((tool, i) => (
            <ToolLine key={i} name={tool.name} summary={tool.summary} />
          ))}
        </div>
      )}
    </li>
  );
}

function ToolLine({ name, summary }: { name: string; summary: string }) {
  const t = useT();
  const { Icon, text, detail } = describeTool(name, summary, t);
  return (
    <div className="flex items-center gap-2.5 text-[11.5px] text-muted-foreground" title={detail || undefined}>
      <Icon size={14} className="shrink-0 text-faint" />
      <span className="min-w-0 truncate">{text}</span>
    </div>
  );
}

/** A tool call in plain words: "Edited page.tsx", "Searched the web for ...". */
export function describeTool(name: string, summary: string, t: T = tr) {
  const target = summary.startsWith(name) ? summary.slice(name.length).trim() : summary;
  const short = target.length > 80 ? `${target.slice(0, 77)}...` : target;
  switch (name) {
    case "Read":
      return { Icon: FileText, text: t("Read {target}", { target: short }), detail: target };
    case "Write":
      return { Icon: PencilSimple, text: t("Wrote {target}", { target: short }), detail: target };
    case "Edit":
    case "MultiEdit":
    case "NotebookEdit":
      return { Icon: PencilSimple, text: t("Edited {target}", { target: short }), detail: target };
    case "Glob":
    case "Grep":
      return { Icon: MagnifyingGlass, text: short ? t("Searched the files for {target}", { target: short }) : t("Searched the files"), detail: target };
    case "WebSearch":
      return { Icon: Globe, text: t("Searched the web for \"{target}\"", { target: short }), detail: target };
    case "WebFetch": {
      let host = target;
      try {
        host = new URL(target).host;
      } catch {}
      return { Icon: Globe, text: t("Opened {target}", { target: host }), detail: target };
    }
    case "Bash":
    case "PowerShell":
      return { Icon: TerminalWindow, text: short ? t("Ran {target}", { target: short }) : t("Ran a command"), detail: target };
    case "TodoWrite":
      return { Icon: ListChecks, text: t("Updated its to-do list"), detail: "" };
    case "Task":
    case "Agent":
      return { Icon: UsersThree, text: t("Asked a helper"), detail: target };
    default:
      return { Icon: Wrench, text: summary || name, detail: target };
  }
}

/**
 * The images a reply's run saved in the bot's folder, as thumbnails under its answer (each opens full
 * size). The same picture saved twice in a conversation shows once, as its newest version.
 */
export function ReplyImages({
  steps,
  projectId,
  small = false,
  style,
}: {
  steps: ReplyStep[];
  projectId?: string;
  small?: boolean;
  /** For a reply that just came in: the pictures pop up a beat after its words. */
  style?: React.CSSProperties;
}) {
  const t = useT();
  if (!projectId) return null;
  const seen = new Map<string, { bot: string; file: string; version?: number }>();
  for (const s of steps) if (s.t === "images") for (const f of s.files) seen.set(`${s.bot}/${f.file}`, { bot: s.bot, ...f });
  const images = [...seen.values()];
  if (!images.length) return null;
  return (
    <div className="flex flex-wrap gap-2" style={style}>
      {images.map((img) => {
        const url = api.botImageUrl(projectId, img.bot, img.file, false, img.version);
        return (
          <a
            key={`${img.bot}/${img.file}`}
            href={url}
            target="_blank"
            rel="noreferrer"
            title={t("{file}: open full size", { file: img.file })}
            className="group block overflow-hidden rounded-xl border border-line bg-surface-2"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={url}
              alt={img.file}
              loading="lazy"
              className={`${small ? "size-28" : "size-44"} object-cover transition-transform duration-300 group-hover:scale-[1.03]`}
            />
          </a>
        );
      })}
    </div>
  );
}
