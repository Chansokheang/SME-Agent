"use client";

import { Terminal, X } from "@phosphor-icons/react";
import { useState } from "react";
import { useT } from "@/lib/i18n";

/** Mirrors backend custom_bots.clean_checks: plain commands only, so one entry is exactly one command. */
const BANNED = /[;|&><`$\n\r]/;
const MAX = 10;
const LENGTH = 200;

/**
 * Under a bot's "Use a computer" switch: the checks it runs before it reports (tests, type check, lint,
 * build). On its computer it may run any command anyway; when the computer can't start here, these are
 * the only commands it may run, on this computer, from the project folder or inside repo/, site/ or service/.
 */
export default function CheckCommands({ value, onChange }: { value: string[]; onChange: (commands: string[]) => void }) {
  const t = useT();
  const [draft, setDraft] = useState("");
  const command = draft.replace(/[ \t]+/g, " ").trim();
  const problem = !command
    ? null
    : BANNED.test(command)
      ? t("One command per line, without ; | & > < $ or backticks. Add each command on its own.")
      : command.length > LENGTH
        ? t("Keep it under {n} characters.", { n: LENGTH })
        : value.length >= MAX
          ? t("Up to {n} commands.", { n: MAX })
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
              <code className="min-w-0 flex-1 truncate font-mono text-[10.5px]" title={c}>
                {c}
              </code>
              <button
                type="button"
                aria-label={t("Remove {site}", { site: c })}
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
          placeholder={value.length ? t("Add a command") : t("e.g. npm test, npx tsc --noEmit, pytest -q")}
          aria-label={t("Commands the bot may run")}
          className="h-6 min-w-0 flex-1 bg-transparent font-mono text-[11px] outline-none placeholder:font-sans placeholder:text-faint"
        />
      </div>
      <p className={`text-[10px] leading-snug ${problem ? "text-amber-700" : "text-faint"}`}>
        {problem ??
          (value.length
            ? t("It runs these before it reports, and quotes the results. On its computer it can run other commands too.")
            : t("None listed: it finds the project's tests and build itself. List them to make sure they always run."))}
      </p>
    </div>
  );
}
