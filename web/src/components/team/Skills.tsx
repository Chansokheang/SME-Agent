"use client";

import { BookOpenText, Plus, Sparkle, Trash, UploadSimple } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Toggle } from "@/components/ui/motion";
import { btn } from "@/components/ui/kit";
import { api, type LibrarySkill } from "@/lib/api";
import { useT } from "@/lib/i18n";
import type { BuiltInSkill, Skill } from "./agents";

/** The front matter of a SKILL.md: its name and when to use it. */
export function readSkill(text: string): { name: string; description: string; error?: string } {
  const match = text.match(/^﻿?---\s*\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return { name: "", description: "", error: "A SKILL.md starts with front matter: ---, then name: and description:, then ---." };
  const field = (key: string) => {
    const line = match[1].match(new RegExp(`^${key}:\\s*(.*)$`, "m"));
    return line ? line[1].trim().replace(/^["']|["']$/g, "") : "";
  };
  const name = field("name");
  const description = field("description");
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(name))
    return { name, description, error: "Its name must be lower-case letters, digits and dashes (e.g. brand-voice)." };
  if (!description) return { name, description, error: "Add a description: it tells the bot when to use the skill." };
  return { name, description };
}

const TEMPLATE = `---
name: brand-voice
description: Use when writing any text for the website, so it sounds like the business.
---

# Brand voice

- Warm and plain. Short sentences.
- Prices in won, written like 12,000원.
`;

/** The skills in the owner's library that are on (for every bot unless its settings turn one off). */
export function useLibrarySkills(): LibrarySkill[] {
  const [library, setLibrary] = useState<LibrarySkill[]>([]);
  useEffect(() => {
    let live = true;
    api
      .getSkillLibrary()
      .then((r) => live && setLibrary(r.skills.filter((s) => s.enabled)))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return library;
}

/**
 * The skills installed on a bot: Claude Code skills (a SKILL.md each) it can pick up when the
 * work calls for them. Added by pasting or uploading a SKILL.md.
 */
export default function Skills({
  value,
  onChange,
  builtIn = [],
  off = [],
  onOffChange,
  library = [],
  libraryOff,
  onLibraryOffChange,
}: {
  value: Skill[];
  onChange: (skills: Skill[]) => void;
  /** Skills Stackee gives this bot by default, and the ones the owner turned off. */
  builtIn?: BuiltInSkill[];
  off?: string[];
  onOffChange?: (off: string[]) => void;
  /** The owner's library (skills that are on), and the ones (ids) this bot doesn't use. */
  library?: LibrarySkill[];
  libraryOff?: string[];
  onLibraryOffChange?: (off: string[]) => void;
}) {
  const t = useT();
  const showLibrary = Boolean(onLibraryOffChange);
  const skipped = libraryOff ?? [];
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const info = text.trim() ? readSkill(text) : null;
  const taken = info && value.some((s) => s.name === info.name);

  const add = () => {
    if (!info || info.error || taken) return;
    onChange([...value, { id: `skill-${Date.now().toString(36)}`, name: info.name, description: info.description, body: text.trim() + "\n", enabled: true }]);
    setText("");
    setAdding(false);
  };

  const anyOff = builtIn.some((b) => off.includes(b.id));

  return (
    <div className="space-y-3">
      {builtIn.length > 0 && (
        <div>
          <div className="mb-1.5 flex h-5 items-center justify-between">
            <p className="text-xs font-medium text-muted-foreground">{t("Default skills")}</p>
            {anyOff && onOffChange && (
              <button type="button" onClick={() => onOffChange([])} className="anim-in text-xs font-medium text-accent-foreground hover:underline">
                {t("Use defaults")}
              </button>
            )}
          </div>
          <ul className="divide-y divide-line rounded-lg border border-line">
            {builtIn.map((b) => {
              const on = !off.includes(b.id);
              return (
                <li key={b.id} className="row-hover flex items-center gap-3 px-3 py-2.5">
                  <span className={`grid size-8 shrink-0 place-items-center rounded-lg transition-colors duration-200 ${on ? "bg-accent text-accent-foreground" : "bg-surface-2 text-faint"}`}>
                    <Sparkle size={15} weight={on ? "fill" : "regular"} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className={`truncate font-mono text-[11.5px] font-medium transition-colors duration-200 ${on ? "" : "text-muted-foreground"}`}>{b.name}</span>
                      <span className="rounded bg-surface-2 px-1 text-[10px] font-medium text-muted-foreground">{t("Default")}</span>
                    </span>
                    <span className="block truncate text-xs text-muted-foreground" title={t("{description} Source: {source}.", { description: t(b.description), source: b.source })}>
                      {t(b.description)}
                    </span>
                  </span>
                  <Toggle on={on} label={t("Use {name}", { name: b.name })} onClick={() => onOffChange?.(on ? [...off, b.id] : off.filter((x) => x !== b.id))} />
                  {/* Same width as a skill's remove button, so the switches line up. */}
                  <span className="size-7 shrink-0" aria-hidden />
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {showLibrary && library.length > 0 && (
        <div>
          <div className="mb-1.5 flex h-5 items-center justify-between">
            <p className="text-xs font-medium text-muted-foreground">{t("From your library")}</p>
            <Link href="/skills" className="text-xs font-medium text-accent-foreground hover:underline">
              {t("Edit library")}
            </Link>
          </div>
          <ul className="divide-y divide-line rounded-lg border border-line">
            {library.map((s) => {
              const on = !skipped.includes(s.id);
              return (
                <li key={s.id} className="row-hover flex items-center gap-3 px-3 py-2.5">
                  <span className={`grid size-8 shrink-0 place-items-center rounded-lg transition-colors duration-200 ${on ? "bg-accent text-accent-foreground" : "bg-surface-2 text-faint"}`}>
                    <BookOpenText size={15} weight={on ? "fill" : "regular"} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className={`truncate font-mono text-[11.5px] font-medium transition-colors duration-200 ${on ? "" : "text-muted-foreground"}`}>{s.name}</span>
                      <span className="rounded bg-surface-2 px-1 text-[10px] font-medium text-muted-foreground">{t("Library")}</span>
                    </span>
                    <span className="block truncate text-xs text-muted-foreground" title={s.description}>
                      {s.description}
                    </span>
                  </span>
                  <Toggle
                    on={on}
                    label={t("Use {name}", { name: s.name })}
                    onClick={() => onLibraryOffChange?.(on ? [...skipped, s.id] : skipped.filter((x) => x !== s.id))}
                  />
                  <span className="size-7 shrink-0" aria-hidden />
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {(builtIn.length > 0 || (showLibrary && library.length > 0)) && value.length > 0 && (
        <p className="-mb-1.5 text-xs font-medium text-muted-foreground">{t("Your skills")}</p>
      )}
      {value.length > 0 ? (
        <ul className="divide-y divide-line rounded-lg border border-line">
          {value.map((s) => (
            <li key={s.id} className="row-hover anim-in px-3 py-2.5">
              <div className="flex items-center gap-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface-2 text-muted-foreground">
                  <BookOpenText size={15} />
                </span>
                <button type="button" onClick={() => setOpen(open === s.id ? null : s.id)} className="min-w-0 flex-1 text-left">
                  <span className="block truncate font-mono text-[11.5px] font-medium">{s.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{s.description}</span>
                </button>
                <Toggle on={s.enabled} label={t("Use {name}", { name: s.name })} onClick={() => onChange(value.map((x) => (x.id === s.id ? { ...x, enabled: !x.enabled } : x)))} />
                <button
                  type="button"
                  onClick={() => onChange(value.filter((x) => x.id !== s.id))}
                  aria-label={t("Remove {site}", { site: s.name })}
                  className="grid size-7 shrink-0 place-items-center rounded-md text-faint hover:bg-danger-soft hover:text-danger"
                >
                  <Trash size={13} />
                </button>
              </div>
              {open === s.id && (
                <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-md bg-surface-2 p-3 font-mono text-[10px] leading-relaxed text-muted-foreground">{s.body}</pre>
              )}
            </li>
          ))}
        </ul>
      ) : (
        !adding && builtIn.length === 0 && !(showLibrary && library.length > 0) && <p className="text-[11.5px] text-muted-foreground">{t("None yet.")}</p>
      )}

      {adding ? (
        <div className="anim-in space-y-2.5 rounded-lg border border-line p-3">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={9}
            spellCheck={false}
            aria-label="SKILL.md"
            placeholder={TEMPLATE}
            className="w-full resize-y rounded-md border border-line bg-surface px-2.5 py-2 font-mono text-[10.5px] leading-relaxed outline-none placeholder:text-faint focus:border-primary focus:ring-2 focus:ring-primary/15"
          />
          {info?.error ? (
            <p className="text-xs text-danger">{t(info.error)}</p>
          ) : taken ? (
            <p className="text-xs text-danger">{t("This bot already has a skill named {name}.", { name: info?.name ?? "" })}</p>
          ) : info ? (
            <p className="text-xs text-muted-foreground">
              <span className="font-mono">{info.name}</span>: {info.description}
            </p>
          ) : (
            <p className="text-[10px] text-faint">{t("Paste a SKILL.md, or upload one. Its front matter needs a name and a description.")}</p>
          )}
          <div className="flex items-center justify-between gap-2">
            <button type="button" onClick={() => file.current?.click()} className={btn.ghost}>
              <UploadSimple size={13} /> {t("Upload SKILL.md")}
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
                {t("Cancel")}
              </button>
              <button type="button" onClick={add} disabled={!info || Boolean(info.error) || Boolean(taken)} className={btn.primary}>
                {t("Add skill")}
              </button>
            </span>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className={btn.line}>
          <Plus size={13} weight="bold" /> {t("Add skill")}
        </button>
      )}
    </div>
  );
}
