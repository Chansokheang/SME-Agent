"use client";

import { Terminal, X } from "@phosphor-icons/react";
import { useState } from "react";

/** Mirrors backend custom_bots.clean_checks: plain commands only, so one entry is exactly one command. */
const BANNED = /[;|&><`$\n\r]/;
const MAX = 10;
const LENGTH = 200;

/**
 * Under a bot's "Run checks" switch: the commands it may run (tests, type check, lint, build). Nothing
 * listed: it can't run any. Each runs on this computer, from the project folder or inside repo/, site/
 * or service/.
 */
export default function CheckCommands({ value, onChange }: { value: string[]; onChange: (commands: string[]) => void }) {
  const [draft, setDraft] = useState("");
  const command = draft.replace(/[ \t]+/g, " ").trim();
  const problem = !command
    ? null
    : BANNED.test(command)
      ? "One command per line, without ; | & > < $ or backticks. Add each command on its own."
      : command.length > LENGTH
        ? `Keep it under ${LENGTH} characters.`
        : value.length >= MAX
          ? `Up to ${MAX} commands.`
          : null;

  const add = () => {
    if (!command || problem) return;
    if (!value.includes(command)) onChange([...value, command]);
    setDraft("");
  };

  return (
    <div className="ml-11 basis-full space-y-1.5">
      {value.length > 0 && (
        <ul className="space-y-1">
          {value.map((c) => (
            <li key={c} className="flex items-center gap-2 rounded-md bg-muted px-2 py-1">
              <Terminal size={13} className="shrink-0 text-muted-foreground" />
              <code className="min-w-0 flex-1 truncate font-mono text-[12px]" title={c}>
                {c}
              </code>
              <button
                type="button"
                aria-label={`Remove ${c}`}
                onClick={() => onChange(value.filter((v) => v !== c))}
                className="grid size-5 place-items-center rounded text-muted-foreground hover:bg-surface hover:text-foreground"
              >
                <X size={11} weight="bold" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2 py-1.5 focus-within:border-primary">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          onBlur={add}
          placeholder={value.length ? "Add a command" : "e.g. npm test, npx tsc --noEmit, pytest -q"}
          aria-label="Commands the bot may run"
          className="h-6 min-w-0 flex-1 bg-transparent font-mono text-[12.5px] outline-none placeholder:font-sans placeholder:text-faint"
        />
      </div>
      <p className={`text-[11px] leading-snug ${problem ? "text-amber-700" : "text-faint"}`}>
        {problem ??
          (value.length
            ? "Only these, with any arguments, from the project folder or after cd repo. They run on this computer with the project's own scripts, so list ones you trust."
            : "None listed: it can't run anything yet. Add the project's test, type check, lint and build commands.")}
      </p>
    </div>
  );
}
