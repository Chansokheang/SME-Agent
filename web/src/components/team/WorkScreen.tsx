"use client";

import { ArrowsOut, CaretLeft, CaretRight, Code, FilePdf, Files, ImageSquare, LockSimple, PencilSimple, Terminal, X } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, type WorkView } from "@/lib/api";
import { useT } from "@/lib/i18n";

/** One step of a bot's work as the live view shows it: what it did, and what came back. */
export interface WorkStep {
  id: string;
  name: string;
  summary: string;
  view: WorkView;
  output?: string;
  failed?: boolean;
}

type Shown = Exclude<WorkView, { kind: "browser" }>;

const MAX_LINES = 400;

/**
 * A bot's screen while it works, in the chat's work card: the command it runs and what it prints,
 * the file it writes or edits (as changed lines), the image or PDF it opens. It follows the newest
 * step; the arrows step back through earlier ones (on a phone, only the newest). Its browser has its
 * own live view, so browser steps aren't repeated here.
 */
export default function WorkScreen({ runId, steps, name }: { runId: string; steps: WorkStep[]; name: string }) {
  const t = useT();
  const shown = steps.filter((s): s is WorkStep & { view: Shown } => s.view.kind !== "browser");
  const [pick, setPick] = useState<string | null>(null); // a step looked back at; null follows the newest
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (!full) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && setFull(false);
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [full]);
  if (!shown.length) return null;
  const picked = pick ? shown.findIndex((s) => s.id === pick) : -1;
  const index = picked >= 0 ? picked : shown.length - 1;
  const step = shown[index];
  const following = picked < 0;
  const go = (to: number) => setPick(to >= shown.length - 1 ? null : shown[Math.max(0, to)].id);

  const bar = (big: boolean) => (
    <div className={`flex items-center gap-2 border-b px-2.5 py-1.5 ${step.view.kind === "terminal" ? "border-white/10 bg-[#16181b] text-[#d6d9de]" : "border-line bg-surface text-ink"}`}>
      <Icon view={step.view} />
      <p className="min-w-0 flex-1 truncate text-[11px]">
        <span className="font-medium">{label(step.view, t)}</span>
        {where(step.view) && <span className={`font-mono text-[10.5px] ${step.view.kind === "terminal" ? "text-[#8b929b]" : "text-muted-foreground"}`}> {where(step.view)}</span>}
      </p>
      {!following && (
        <button type="button" onClick={() => setPick(null)} className="shrink-0 rounded-full bg-blue-500/15 px-2 py-px text-[10px] font-medium text-blue-500 transition hover:bg-blue-500/25">
          {t("Back to now")}
        </button>
      )}
      {shown.length > 1 && (
        <span className={`flex shrink-0 items-center ${big ? "" : "max-sm:hidden"}`}>
          <NavButton label={t("Earlier step")} disabled={index === 0} onClick={() => go(index - 1)}>
            <CaretLeft size={11} weight="bold" />
          </NavButton>
          <span className="w-12 text-center text-[10px] tabular-nums opacity-70">
            {t("{n} of {total}", { n: index + 1, total: shown.length })}
          </span>
          <NavButton label={t("Later step")} disabled={following} onClick={() => go(index + 1)}>
            <CaretRight size={11} weight="bold" />
          </NavButton>
        </span>
      )}
      {big ? (
        <NavButton label={t("Close")} onClick={() => setFull(false)}>
          <X size={13} weight="bold" />
        </NavButton>
      ) : (
        <NavButton label={t("Open {name}'s screen bigger", { name: t(name) })} onClick={() => setFull(true)}>
          <ArrowsOut size={12} weight="bold" />
        </NavButton>
      )}
    </div>
  );

  return (
    <div className="mt-2.5 overflow-hidden rounded-xl border border-line">
      {bar(false)}
      <Body key={step.id} runId={runId} step={step} live={following} big={false} />
      {full &&
        createPortal(
          <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-3 sm:p-6" onClick={(e) => {
            // Drawn over the page, but still inside the card in React: a click stops here, or it would
            // reach the card and open the bot's chat.
            e.stopPropagation();
            if (e.target === e.currentTarget) setFull(false);
          }}>
            <div role="dialog" aria-label={t("{name}'s screen", { name: t(name) })} className="w-full max-w-4xl overflow-hidden rounded-2xl border border-line bg-surface shadow-xl">
              {bar(true)}
              <Body key={step.id} runId={runId} step={step} live={following} big />
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

function NavButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-6 shrink-0 place-items-center rounded-md opacity-70 transition hover:bg-black/5 hover:opacity-100 disabled:pointer-events-none disabled:opacity-25"
    >
      {children}
    </button>
  );
}

function Icon({ view }: { view: Shown }) {
  const cls = "shrink-0 opacity-80";
  if (view.kind === "terminal") return <Terminal size={13} weight="bold" className={cls} />;
  if (view.kind === "files") return <Files size={13} className={cls} />;
  if (view.kind === "file") return view.media === "pdf" ? <FilePdf size={13} className={cls} /> : <ImageSquare size={13} className={cls} />;
  return view.op === "read" ? <Code size={13} className={cls} /> : <PencilSimple size={13} className={cls} />;
}

function label(view: Shown, t: (text: string, vars?: Record<string, number>) => string): string {
  if (view.kind === "terminal") return t("Terminal");
  if (view.kind === "files") return view.paths.length + view.more === 1 ? t("Changed 1 file") : t("Changed {n} files", { n: view.paths.length + view.more });
  if (view.kind === "file") return t("Viewing");
  return view.op === "read" ? t("Reading") : view.op === "edit" ? t("Editing") : t("Writing");
}

function where(view: Shown): string {
  return view.kind === "code" || view.kind === "file" ? view.path : "";
}

function Body({ runId, step, live, big }: { runId: string; step: WorkStep & { view: Shown }; live: boolean; big: boolean }) {
  const t = useT();
  const { view } = step;
  const height = big ? "max-h-[72dvh]" : "max-h-[200px]";
  const end = useRef<HTMLDivElement>(null);
  // A command's output scrolls with it, like a terminal.
  useEffect(() => {
    if (view.kind === "terminal") end.current?.scrollIntoView({ block: "nearest" });
  }, [view.kind, step.output]);

  if (view.kind === "terminal") {
    return (
      <div className={`anim-in overflow-auto bg-[#101214] px-3 py-2 font-mono text-[10.5px] leading-[1.6] text-[#d6d9de] ${height}`}>
        <pre className="whitespace-pre-wrap break-words">
          <span className="select-none text-emerald-400">$ </span>
          {view.command}
        </pre>
        {step.output !== undefined ? (
          <pre className={`mt-1 whitespace-pre-wrap break-words ${step.failed ? "text-[#f3a3a3]" : "text-[#9aa1aa]"}`}>{step.output.trimEnd() || t("(no output)")}</pre>
        ) : live ? (
          <span className="mt-1 inline-block h-3 w-1.5 animate-pulse bg-[#d6d9de]/70 align-middle" aria-label={t("Running")} />
        ) : null}
        <div ref={end} />
      </div>
    );
  }

  if (view.kind === "files") {
    return (
      <ul className={`anim-in overflow-auto bg-surface-2 px-3 py-2 font-mono text-[10.5px] leading-[1.7] text-ink ${height}`}>
        {view.paths.map((p) => (
          <li key={p} className="truncate">
            <span className="select-none text-emerald-600">M </span>
            {p}
          </li>
        ))}
        {view.more > 0 && <li className="text-muted-foreground">{t("and {n} more", { n: view.more })}</li>}
      </ul>
    );
  }

  if (view.kind === "file") {
    const src = api.runFileUrl(runId, view.path);
    return view.media === "pdf" ? (
      <iframe src={src} title={view.path} className={`anim-in block w-full bg-surface-2 ${big ? "h-[72dvh]" : "h-[220px]"}`} />
    ) : (
      <div className={`anim-in grid place-items-center overflow-auto bg-[repeating-conic-gradient(#f1f1f1_0%_25%,#fafafa_0%_50%)] bg-[length:16px_16px] p-2 ${height}`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a file from the bot's own folder */}
        <img src={src} alt={view.path} className={`max-w-full object-contain shadow-xs ${big ? "max-h-[70dvh]" : "max-h-[184px]"}`} />
      </div>
    );
  }

  // code
  if (view.hidden) {
    return (
      <p className="anim-in flex items-center gap-1.5 bg-surface-2 px-3 py-3 text-[11px] text-muted-foreground">
        <LockSimple size={12} weight="bold" className="shrink-0" /> {t("Not shown here: this file may hold keys or passwords.")}
      </p>
    );
  }
  return (
    <div className={`anim-in overflow-auto bg-surface py-1.5 font-mono text-[10.5px] leading-[1.6] ${height}`}>
      {view.op === "edit" ? (
        (view.edits ?? []).map((e, i) => (
          <div key={i} className={i ? "mt-1.5 border-t border-dashed border-line pt-1.5" : ""}>
            <Lines text={e.old} mark="-" />
            <Lines text={e.new} mark="+" />
          </div>
        ))
      ) : view.op === "write" ? (
        <Lines text={view.text ?? ""} numbered />
      ) : step.output !== undefined ? (
        <Lines text={step.output} numbered />
      ) : (
        <p className="px-3 text-muted-foreground">{t("Opening…")}</p>
      )}
    </div>
  );
}

/** Code, line by line: numbered, or marked as taken out (-) or put in (+). */
function Lines({ text, mark, numbered = false }: { text: string; mark?: "-" | "+"; numbered?: boolean }) {
  const t = useT();
  if (!text && mark) return null;
  const lines = text.replace(/\n$/, "").split("\n");
  const cut = lines.length > MAX_LINES;
  const tone = mark === "-" ? "bg-red-50 text-red-900" : mark === "+" ? "bg-emerald-50 text-emerald-900" : "text-ink";
  return (
    <div className="min-w-max">
      {lines.slice(0, MAX_LINES).map((line, i) => (
        <div key={i} className={`flex ${tone}`}>
          <span className={`w-9 shrink-0 select-none pr-2 text-right ${mark === "-" ? "text-red-400" : mark === "+" ? "text-emerald-500" : "text-faint"}`}>
            {mark ?? (numbered ? i + 1 : "")}
          </span>
          <span className="whitespace-pre pr-3">{line || " "}</span>
        </div>
      ))}
      {cut && <p className="px-3 pt-1 text-faint">… {t("{n} more lines", { n: lines.length - MAX_LINES })}</p>}
    </div>
  );
}
