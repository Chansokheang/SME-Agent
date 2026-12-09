"use client";

import { CaretDown, CaretRight, CircleNotch, FolderSimple } from "@phosphor-icons/react";
import { useEffect, useMemo, useState } from "react";
import type { DiffFile } from "@/lib/api";
import { useT } from "@/lib/i18n";

export type { DiffFile };

/** A labelled part of a work card: Summary, Preview, Your decision. Every card uses the same three. */
export function Part({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <span className="block border-t border-line px-3.5 py-3 first:border-t-0">
      <span className="mb-1.5 block text-[10.5px] font-semibold uppercase tracking-[0.06em] text-faint">{label}</span>
      {children}
    </span>
  );
}

/** "+3 −0" in GitHub's colors, with its five little squares. */
function Counts({ add, del }: { add: number; del: number }) {
  const total = add + del;
  const green = total ? Math.round((add / total) * 5) : 0;
  const red = total ? Math.min(5 - green, Math.round((del / total) * 5)) : 0;
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[11px]">
      <span className="text-[#1a7f37]">+{add}</span>
      <span className="text-[#cf222e]">−{del}</span>
      <span className="flex gap-px" aria-hidden>
        {Array.from({ length: 5 }, (_, i) => (
          <span key={i} className={`size-[7px] rounded-[1px] ${i < green ? "bg-[#1a7f37]" : i < green + red ? "bg-[#cf222e]" : "bg-line"}`} />
        ))}
      </span>
    </span>
  );
}

type Row = { kind: "hunk" | "ctx" | "add" | "del"; text: string; old?: number; now?: number };

function rows(patch: string): Row[] {
  const out: Row[] = [];
  let old = 0;
  let now = 0;
  for (const line of patch.split("\n")) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(line);
    if (hunk) {
      old = Number(hunk[1]);
      now = Number(hunk[2]);
      out.push({ kind: "hunk", text: line });
    } else if (line.startsWith("+")) out.push({ kind: "add", text: line.slice(1), now: now++ });
    else if (line.startsWith("-")) out.push({ kind: "del", text: line.slice(1), old: old++ });
    else if (line.startsWith("\\")) continue; // "\ No newline at end of file"
    else if (line || out.length) out.push({ kind: "ctx", text: line.slice(1), old: old++, now: now++ });
  }
  while (out.length && out[out.length - 1].kind === "ctx" && !out[out.length - 1].text) out.pop();
  return out;
}

const TONE: Record<Row["kind"], string> = {
  hunk: "bg-[#ddf4ff]/70 text-muted-foreground",
  ctx: "",
  add: "bg-[#e6ffec]",
  del: "bg-[#ffebe9]",
};
const NUM: Record<Row["kind"], string> = {
  hunk: "bg-[#ddf4ff]",
  ctx: "text-faint",
  add: "bg-[#ccffd8] text-[#1a7f37]/70",
  del: "bg-[#ffd7d5] text-[#cf222e]/70",
};

function FileDiff({ file, open, onToggle }: { file: DiffFile; open: boolean; onToggle: () => void }) {
  const t = useT();
  const lines = useMemo(() => (open && file.patch ? rows(file.patch) : []), [open, file.patch]);
  const slash = file.name.lastIndexOf("/");
  return (
    <span className="block border-t border-line first:border-t-0">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center gap-2 bg-surface-2/60 px-2.5 py-1.5 text-left transition hover:bg-surface-2"
      >
        {open ? <CaretDown size={11} weight="bold" className="shrink-0 text-muted-foreground" /> : <CaretRight size={11} weight="bold" className="shrink-0 text-muted-foreground" />}
        <span className="min-w-0 flex-1 truncate font-mono text-[11.5px]" title={file.name}>
          {slash > 0 && <span className="text-muted-foreground">{file.name.slice(0, slash + 1)}</span>}
          <span className="font-semibold text-ink">{file.name.slice(slash + 1)}</span>
        </span>
        {file.status !== "modified" && (
          <span className="shrink-0 rounded border border-line px-1 text-[10px] text-muted-foreground">
            {t(file.status === "added" ? "New" : file.status === "removed" ? "Deleted" : file.status === "renamed" ? "Renamed" : file.status)}
          </span>
        )}
        <Counts add={file.additions} del={file.deletions} />
      </button>
      {open && (
        <span className="block max-h-[360px] overflow-auto bg-surface">
          {lines.length ? (
            <table className="w-full border-collapse font-mono text-[11.5px] leading-[1.55]">
              <tbody>
                {lines.map((r, i) => (
                  <tr key={i} className={TONE[r.kind]}>
                    {r.kind === "hunk" ? (
                      <td colSpan={3} className="whitespace-pre px-2.5 py-0.5 text-[11px]">
                        {r.text}
                      </td>
                    ) : (
                      <>
                        <td className={`w-9 select-none px-1.5 text-right align-top ${NUM[r.kind]}`}>{r.old ?? ""}</td>
                        <td className={`w-9 select-none px-1.5 text-right align-top ${NUM[r.kind]}`}>{r.now ?? ""}</td>
                        <td className="whitespace-pre-wrap break-all px-2 text-ink">
                          <span className="select-none text-muted-foreground">{r.kind === "add" ? "+" : r.kind === "del" ? "−" : " "}</span>
                          {r.text}
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <span className="block px-3 py-2 text-[11.5px] text-muted-foreground">
              {file.too_long ? t("Too long to show here. Open it on GitHub.") : t("No text changes to show (a picture or other file).")}
            </span>
          )}
        </span>
      )}
    </span>
  );
}

/**
 * The changes, as GitHub shows a pull request's "Files changed": each file with its +/− and, opened, its
 * lines in green and red with their numbers. More than five files are grouped by folder, like a tree.
 */
export function DiffView({ files }: { files: DiffFile[] }) {
  const [open, setOpen] = useState<Set<string>>(() => new Set(files.length <= 3 ? files.map((f) => f.name) : []));
  const toggle = (name: string) =>
    setOpen((was) => {
      const next = new Set(was);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  const groups = useMemo(() => {
    const sorted = [...files].sort((a, b) => a.name.localeCompare(b.name));
    if (files.length <= 5) return [{ folder: "", files: sorted }];
    const by = new Map<string, DiffFile[]>();
    for (const f of sorted) {
      const folder = f.name.includes("/") ? f.name.slice(0, f.name.lastIndexOf("/")) : "";
      by.set(folder, [...(by.get(folder) ?? []), f]);
    }
    return [...by.entries()].map(([folder, list]) => ({ folder, files: list }));
  }, [files]);
  return (
    <span className="block overflow-hidden rounded-lg border border-line">
      {groups.map((g) => (
        <span key={g.folder || "."} className="block border-t border-line first:border-t-0">
          {g.folder && (
            <span className="flex items-center gap-1.5 bg-surface px-2.5 py-1 font-mono text-[11px] text-muted-foreground">
              <FolderSimple size={12} aria-hidden /> {g.folder}/
            </span>
          )}
          {g.files.map((f) => (
            <FileDiff key={f.name} file={f} open={open.has(f.name)} onToggle={() => toggle(f.name)} />
          ))}
        </span>
      ))}
    </span>
  );
}

/** "N files changed +a −d": a tap shows the changes (loaded the first time, by `load`). */
export function ChangedFiles({
  files,
  load,
  startOpen = false,
}: {
  /** What's known already (names and counts); `load` gives them with their lines. */
  files: DiffFile[];
  load: () => Promise<DiffFile[]>;
  startOpen?: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(startOpen);
  const [full, setFull] = useState<DiffFile[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const key = files.map((f) => `${f.name}:${f.additions}:${f.deletions}`).join("|");
  useEffect(() => setFull(null), [key]);
  useEffect(() => {
    if (!open || full) return;
    let live = true;
    load()
      .then((got) => live && setFull(got))
      .catch((e) => live && setProblem(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [open, full, load]);
  const add = files.reduce((n, f) => n + f.additions, 0);
  const del = files.reduce((n, f) => n + f.deletions, 0);
  return (
    <span className="block">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="inline-flex items-center gap-2 text-[11.5px] font-medium text-ink underline-offset-2 hover:underline"
      >
        {open ? <CaretDown size={11} weight="bold" /> : <CaretRight size={11} weight="bold" />}
        {files.length === 1 ? t("1 file changed") : t("{n} files changed", { n: files.length })}
        <Counts add={add} del={del} />
      </button>
      {open && (
        <span className="mt-2 block">
          {full ? (
            <DiffView files={full} />
          ) : problem ? (
            <span className="block text-[11.5px] text-danger">{problem}</span>
          ) : (
            <span className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
              <CircleNotch size={12} className="animate-spin" /> {t("Loading the changes")}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
