"use client";

import { ArrowsClockwise, BookOpenText, CircleNotch, Lightbulb, Plus, Trash, UploadSimple } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { PageHeader } from "@/components/shell/AppShell";
import { readSkill } from "@/components/team/Skills";
import { btn } from "@/components/ui/kit";
import { Toggle } from "@/components/ui/motion";
import { api, type LibrarySkill, type PlaybookSuggestion, type SkillLibrary } from "@/lib/api";

const TEMPLATE = `---
name: brand-voice
description: Use when writing any text for a website, so it sounds like the business.
---

# Brand voice

- Warm and plain. Short sentences.
- Prices written like 12,000원.
`;

const area =
  "w-full resize-y rounded-md border border-line bg-surface px-2.5 py-2 font-mono text-[10.5px] leading-relaxed outline-none placeholder:text-faint focus:border-primary focus:ring-2 focus:ring-primary/15";

/** What's wrong with a SKILL.md, in words; null when it's fine. */
function problem(text: string, taken: (name: string) => boolean): string | null {
  const info = readSkill(text);
  if (info.error) return info.error;
  if (taken(info.name)) return `Your library already has a skill named ${info.name}.`;
  return null;
}

function when(iso: string | null): string {
  if (!iso) return "never";
  const d = new Date(iso.endsWith("Z") || iso.includes("+") ? iso : `${iso}Z`);
  return d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

/**
 * The owner's skill library: skills installed once that every bot in every project can use (a bot's
 * settings can turn one off), and playbooks Stackee suggests from what the bots keep doing, to read,
 * edit and save.
 */
export default function SkillLibraryPage() {
  const [data, setData] = useState<SkillLibrary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    api.getSkillLibrary().then(setData).catch((e) => setError((e as Error).message));
  }, []);

  async function act(id: string, work: () => Promise<SkillLibrary>) {
    setBusy(id);
    setError(null);
    try {
      setData(await work());
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(null);
    }
  }

  const taken = (skip?: string) => (name: string) => Boolean(data?.skills.some((s) => s.name === name && s.id !== skip));

  return (
    <>
      <div>
        <PageHeader
          title="Skills"
          description="Know-how you install once for every bot, in every team. Bots read a skill when their work matches what it's for. To keep one from a bot, turn it off in that bot's settings."
        />
        {error && <p className="mt-4 rounded-lg bg-danger-soft px-3 py-2 text-[11.5px] text-danger">{error}</p>}

        {!data ? (
          <div className="mt-6 space-y-3" aria-hidden>
            <div className="h-24 animate-pulse rounded-xl bg-surface-2" />
            <div className="h-40 animate-pulse rounded-xl bg-surface-2" />
          </div>
        ) : (
          <div className="mt-6 space-y-9">
            <Playbooks
              data={data}
              busy={busy}
              note={note}
              taken={taken()}
              onLook={async () => {
                setNote(null);
                setBusy("look");
                setError(null);
                try {
                  const found = await api.lookForPlaybooks();
                  setData(found);
                  setNote(found.note || (found.found ? `Found ${found.found} new playbook${found.found === 1 ? "" : "s"}.` : "Nothing new that repeats yet."));
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setBusy(null);
                }
              }}
              onWatch={(on) => act("watch", () => api.setPlaybookWatch(on))}
              onSave={(s, body) => act(s.id, () => api.savePlaybook(s.id, body))}
              onDismiss={(s) => act(s.id, () => api.dismissPlaybook(s.id))}
            />
            <Library
              skills={data.skills}
              busy={busy}
              taken={taken}
              onAdd={(body) => act("add", () => api.addLibrarySkill(body))}
              onChange={(s, change) => act(s.id, () => api.changeLibrarySkill(s.id, change))}
              onRemove={(s) => act(s.id, () => api.removeLibrarySkill(s.id))}
            />
          </div>
        )}
      </div>
    </>
  );
}

function Heading({ title, description, actions }: { title: string; description: string; actions?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-[13px] font-semibold">{title}</h2>
        <p className="mt-0.5 max-w-[640px] text-[11.5px] text-muted-foreground">{description}</p>
      </div>
      {actions}
    </div>
  );
}

function Playbooks({
  data,
  busy,
  note,
  taken,
  onLook,
  onWatch,
  onSave,
  onDismiss,
}: {
  data: SkillLibrary;
  busy: string | null;
  note: string | null;
  taken: (name: string) => boolean;
  onLook: () => void;
  onWatch: (on: boolean) => void;
  onSave: (s: PlaybookSuggestion, body: string) => Promise<boolean>;
  onDismiss: (s: PlaybookSuggestion) => void;
}) {
  const looking = busy === "look" || data.watch.checking;
  return (
    <section>
      <Heading
        title="Suggested playbooks"
        description="Stackee looks at what your bots did in recent runs and drafts the procedures they keep repeating as skills. Nothing is used until you read it and save it."
        actions={
          <button type="button" onClick={onLook} disabled={looking} className={btn.secondary}>
            {looking ? <CircleNotch size={14} className="animate-spin" /> : <ArrowsClockwise size={14} />} Look now
          </button>
        }
      />
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg border border-line px-3 py-2.5">
        <Toggle on={data.watch.on} label="Watch my runs for playbooks" onClick={() => onWatch(!data.watch.on)} />
        <span className="min-w-0 flex-1 text-[11.5px]">
          Watch my runs
          <span className="block text-xs text-muted-foreground">
            About once a day, after at least 8 new runs. Each look is one short call on your default Claude account.
          </span>
        </span>
        <span className="text-xs text-faint">Last looked: {when(data.watch.last_checked)}</span>
      </div>
      {data.watch.error && <p className="mt-2 text-xs text-amber-700">The last look didn&apos;t work: {data.watch.error}</p>}
      {note && <p className="mt-2 text-xs text-muted-foreground">{note}</p>}

      {data.suggestions.length === 0 ? (
        <p className="mt-3 text-[11.5px] text-muted-foreground">No suggestions right now.</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {data.suggestions.map((s) => (
            <Suggestion key={s.id} s={s} busy={busy === s.id} taken={taken} onSave={onSave} onDismiss={onDismiss} />
          ))}
        </ul>
      )}
    </section>
  );
}

function Suggestion({
  s,
  busy,
  taken,
  onSave,
  onDismiss,
}: {
  s: PlaybookSuggestion;
  busy: boolean;
  taken: (name: string) => boolean;
  onSave: (s: PlaybookSuggestion, body: string) => Promise<boolean>;
  onDismiss: (s: PlaybookSuggestion) => void;
}) {
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState(s.body);
  const wrong = problem(body, taken);
  return (
    <li className="anim-in rounded-xl border border-amber-200 bg-amber-50/50 px-4 py-3">
      <div className="flex items-start gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-amber-100 text-amber-800">
          <Lightbulb size={15} weight="fill" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-mono text-[11.5px] font-medium">{readSkill(body).name || s.name}</p>
          <p className="text-[11.5px] text-muted-foreground">{readSkill(body).description || s.description}</p>
          {s.why && <p className="mt-1 text-xs text-amber-900">Seen: {s.why}</p>}
        </div>
      </div>
      {open && (
        <div className="mt-3">
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={12} spellCheck={false} aria-label={`${s.name} SKILL.md`} className={area} />
          {wrong && <p className="mt-1 text-xs text-danger">{wrong}</p>}
        </div>
      )}
      <div className="mt-3 flex flex-wrap justify-end gap-1.5">
        <button type="button" onClick={() => setOpen((v) => !v)} className={btn.ghost}>
          {open ? "Hide" : "Read and edit"}
        </button>
        <button type="button" disabled={busy} onClick={() => onDismiss(s)} className={btn.ghost}>
          Dismiss
        </button>
        <button
          type="button"
          disabled={busy || Boolean(wrong)}
          onClick={() => onSave(s, body)}
          title={wrong ?? undefined}
          className={btn.primary}
        >
          {busy ? <CircleNotch size={14} className="animate-spin" /> : <Plus size={13} weight="bold" />} Save to library
        </button>
      </div>
    </li>
  );
}

function Library({
  skills,
  busy,
  taken,
  onAdd,
  onChange,
  onRemove,
}: {
  skills: LibrarySkill[];
  busy: string | null;
  taken: (skip?: string) => (name: string) => boolean;
  onAdd: (body: string) => Promise<boolean>;
  onChange: (s: LibrarySkill, change: { body?: string; enabled?: boolean }) => Promise<boolean>;
  onRemove: (s: LibrarySkill) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [edit, setEdit] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const addProblem = text.trim() ? problem(text, taken()) : null;
  const on = skills.filter((s) => s.enabled).length;

  return (
    <section>
      <Heading
        title="Your library"
        description={skills.length ? `${on} of ${skills.length} on for every bot.` : "Paste or upload a SKILL.md to give every bot the same know-how."}
      />
      {skills.length > 0 && (
        <ul className="mt-3 divide-y divide-line rounded-lg border border-line">
          {skills.map((s) => {
            const editing = open === s.id;
            const editProblem = editing ? problem(edit, taken(s.id)) : null;
            return (
              <li key={s.id} className="row-hover anim-in px-3 py-2.5">
                <div className="flex items-center gap-3">
                  <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${s.enabled ? "bg-accent text-accent-foreground" : "bg-surface-2 text-faint"}`}>
                    <BookOpenText size={15} weight={s.enabled ? "fill" : "regular"} />
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(editing ? null : s.id);
                      setEdit(s.body);
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <span className="flex items-center gap-1.5">
                      <span className={`truncate font-mono text-[11.5px] font-medium ${s.enabled ? "" : "text-muted-foreground"}`}>{s.name}</span>
                      {s.source === "playbook" && <span className="rounded bg-surface-2 px-1 text-[10px] font-medium text-muted-foreground">Playbook</span>}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">{s.description}</span>
                  </button>
                  <Toggle on={s.enabled} label={`Use ${s.name}`} onClick={() => onChange(s, { enabled: !s.enabled })} />
                  <button
                    type="button"
                    onClick={() => onRemove(s)}
                    disabled={busy === s.id}
                    aria-label={`Remove ${s.name}`}
                    className="grid size-7 shrink-0 place-items-center rounded-md text-faint hover:bg-danger-soft hover:text-danger"
                  >
                    <Trash size={13} />
                  </button>
                </div>
                {editing && (
                  <div className="mt-2.5 space-y-2">
                    <textarea value={edit} onChange={(e) => setEdit(e.target.value)} rows={12} spellCheck={false} aria-label={`${s.name} SKILL.md`} className={area} />
                    {editProblem && <p className="text-xs text-danger">{editProblem}</p>}
                    <div className="flex justify-end gap-1.5">
                      <button type="button" onClick={() => setOpen(null)} className={btn.ghost}>
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={busy === s.id || Boolean(editProblem) || edit === s.body}
                        onClick={async () => (await onChange(s, { body: edit })) && setOpen(null)}
                        className={btn.primary}
                      >
                        Save changes
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {adding ? (
        <div className="anim-in mt-3 space-y-2.5 rounded-lg border border-line p-3">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={10} spellCheck={false} aria-label="SKILL.md" placeholder={TEMPLATE} className={area} />
          {addProblem ? (
            <p className="text-xs text-danger">{addProblem}</p>
          ) : text.trim() ? (
            <p className="text-xs text-muted-foreground">
              <span className="font-mono">{readSkill(text).name}</span>: {readSkill(text).description}
            </p>
          ) : (
            <p className="text-[10px] text-faint">Paste a SKILL.md, or upload one. Its front matter needs a name and a description.</p>
          )}
          <div className="flex items-center justify-between gap-2">
            <button type="button" onClick={() => file.current?.click()} className={btn.ghost}>
              <UploadSimple size={13} /> Upload SKILL.md
            </button>
            <input
              ref={file}
              type="file"
              accept=".md,text/markdown,text/plain"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) setText(await f.text());
                e.target.value = "";
              }}
            />
            <span className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setAdding(false);
                  setText("");
                }}
                className={btn.ghost}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!text.trim() || Boolean(addProblem) || busy === "add"}
                onClick={async () => {
                  if (await onAdd(text)) {
                    setText("");
                    setAdding(false);
                  }
                }}
                className={btn.primary}
              >
                Add to library
              </button>
            </span>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className={`${btn.line} mt-3`}>
          <Plus size={13} weight="bold" /> Add skill
        </button>
      )}
    </section>
  );
}
