"use client";

import { Brain, CircleNotch, PencilSimple, Trash } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";
import { api, type MemoryKind, type MemoryNote } from "@/lib/api";
import { useT, useTText } from "@/lib/i18n";
import { Popup } from "./Harnesses";

const KINDS: { kind: MemoryKind; title: string; one: string }[] = [
  { kind: "decision", title: "Decisions", one: "Decision" },
  { kind: "fact", title: "Business facts", one: "Fact" },
  { kind: "preference", title: "Your preferences", one: "Preference" },
];

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/**
 * The project's shared memory in Details: a row with how many notes it holds, opening the notes.
 * The lead writes them as the team works (decisions, the owner's business facts, their preferences);
 * every bot can read them. Here the owner fixes, removes or adds a note.
 */
export default function ProjectMemory({ projectId }: { projectId: string }) {
  const t = useT();
  const [notes, setNotes] = useState<MemoryNote[] | null>(null);
  const [open, setOpen] = useState(false);

  const load = useCallback(
    () =>
      api
        .getMemory(projectId)
        .then((r) => setNotes(r.notes))
        .catch(() => undefined),
    [projectId],
  );
  useEffect(() => {
    load();
    const timer = window.setInterval(load, 30_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const count = notes?.length ?? 0;
  return (
    <>
      <button
        type="button"
        onClick={() => {
          load();
          setOpen(true);
        }}
        className="flex w-full items-center gap-3 rounded-lg border border-line px-3 py-2.5 text-left transition hover:bg-surface-2"
      >
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-ink">
          <Brain size={19} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className="text-[14px] font-medium text-ink">{t("Team memory")}</span>
            {count > 0 && <span className="text-[12px] tabular-nums text-muted-foreground">{count}</span>}
          </span>
          <span className="block truncate text-[12px] text-muted-foreground">
            {count > 0 ? t("What the team has settled, shared by every bot") : t("Nothing settled yet")}
          </span>
        </span>
      </button>
      {open && <MemoryDialog projectId={projectId} notes={notes} setNotes={setNotes} onClose={() => setOpen(false)} />}
    </>
  );
}

function MemoryDialog({
  projectId,
  notes,
  setNotes,
  onClose,
}: {
  projectId: string;
  notes: MemoryNote[] | null;
  setNotes: (fn: (list: MemoryNote[] | null) => MemoryNote[] | null) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [problem, setProblem] = useState<string | null>(null);
  const [kind, setKind] = useState<MemoryKind>("fact");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async (work: () => Promise<void>) => {
    setProblem(null);
    try {
      await work();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : t("That didn't work. Try again."));
    }
  };
  const add = () =>
    run(async () => {
      if (!draft.trim() || busy) return;
      setBusy(true);
      try {
        const note = await api.addMemory(projectId, { kind, text: draft });
        setNotes((list) => [...(list ?? []), note]);
        setDraft("");
      } finally {
        setBusy(false);
      }
    });

  return (
    <Popup
      title={t("Team memory")}
      subtitle={t("What this team has settled so far. The lead keeps it as the work goes on, and every bot reads it when its task needs it.")}
      onClose={onClose}
      footer={
        <form
          className="flex w-full flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <div role="radiogroup" aria-label={t("Kind of note")} className="flex shrink-0 rounded-full bg-surface-2 p-0.5">
            {KINDS.map((k) => (
              <button
                key={k.kind}
                type="button"
                role="radio"
                aria-checked={kind === k.kind}
                onClick={() => setKind(k.kind)}
                className={`h-8 rounded-full px-3 text-[11.5px] font-medium transition ${kind === k.kind ? "bg-surface text-ink shadow-xs" : "text-muted-foreground hover:text-ink"}`}
              >
                {t(k.one)}
              </button>
            ))}
          </div>
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={300}
            placeholder={t("Add a note, e.g. Closed on Mondays")}
            aria-label={t("New note")}
            className="h-10 min-w-[200px] flex-1 rounded-full border border-line bg-surface px-4 text-[12.5px] text-ink outline-none placeholder:text-faint focus:border-ink/40"
          />
          <button
            type="submit"
            disabled={!draft.trim() || busy}
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-ink px-5 text-[12.5px] font-medium text-white transition hover:bg-ink/85 disabled:opacity-40"
          >
            {busy && <CircleNotch size={14} className="animate-spin" />}
            {t("Add")}
          </button>
          {problem && <p className="w-full text-[11.5px] text-danger">{problem}</p>}
        </form>
      }
    >
      {notes === null ? (
        <div className="space-y-2" aria-label={t("Loading")}>
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-10 animate-pulse rounded-lg bg-surface-2" />
          ))}
        </div>
      ) : notes.length === 0 ? (
        <p className="py-10 text-center text-[13px] text-muted-foreground">
          {t("Nothing yet. As the team works, the lead notes your choices, facts about your business and your preferences here.")}
        </p>
      ) : (
        <div className="space-y-6">
          {KINDS.map((k) => {
            const list = notes.filter((n) => n.kind === k.kind);
            if (!list.length) return null;
            return (
              <section key={k.kind}>
                <h3 className="mb-1 text-[11.5px] font-semibold uppercase tracking-wide text-faint">{t(k.title)}</h3>
                <ul className="divide-y divide-line">
                  {list.map((n) => (
                    <NoteRow
                      key={n.id}
                      note={n}
                      onSave={(text) =>
                        run(async () => {
                          const saved = await api.editMemory(projectId, n.id, { text });
                          setNotes((all) => (all ?? []).map((x) => (x.id === n.id ? saved : x)));
                        })
                      }
                      onRemove={() =>
                        run(async () => {
                          await api.removeMemory(projectId, n.id);
                          setNotes((all) => (all ?? []).filter((x) => x.id !== n.id));
                        })
                      }
                    />
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </Popup>
  );
}

function NoteRow({ note, onSave, onRemove }: { note: MemoryNote; onSave: (text: string) => Promise<void>; onRemove: () => void }) {
  const t = useT();
  const tText = useTText();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(note.text);

  if (editing)
    return (
      <li className="py-2.5">
        <form
          className="flex items-start gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (text.trim() && text.trim() !== note.text) await onSave(text);
            setEditing(false);
          }}
        >
          <textarea
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                setText(note.text);
                setEditing(false);
              }
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            maxLength={300}
            rows={2}
            aria-label={t("Note")}
            className="min-w-0 flex-1 resize-none rounded-lg border border-line bg-surface px-3 py-2 text-[13px] leading-snug text-ink outline-none focus:border-ink/40"
          />
          <button type="submit" className="h-9 rounded-full bg-ink px-4 text-[12px] font-medium text-white transition hover:bg-ink/85">
            {t("Save")}
          </button>
        </form>
      </li>
    );

  return (
    <li className="group flex items-start gap-3 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="text-[13px] leading-snug text-ink">{note.text}</p>
        <p className="mt-0.5 text-[11.5px] text-faint">
          {note.source ? tText(note.source) : t("Lead")} · {day(note.updated_at)}
        </p>
      </div>
      <div className="flex shrink-0 gap-0.5 opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100 max-md:opacity-100">
        <button
          type="button"
          onClick={() => setEditing(true)}
          aria-label={t("Edit note")}
          title={t("Edit")}
          className="grid size-8 cursor-pointer place-items-center rounded-full text-muted-foreground transition hover:bg-surface-2 hover:text-ink"
        >
          <PencilSimple size={16} />
        </button>
        <button
          type="button"
          onClick={onRemove}
          aria-label={t("Remove note")}
          title={t("Remove")}
          className="grid size-8 cursor-pointer place-items-center rounded-full text-muted-foreground transition hover:bg-danger-soft hover:text-danger"
        >
          <Trash size={16} />
        </button>
      </div>
    </li>
  );
}
