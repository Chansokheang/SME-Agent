"use client";

import { WarningCircle, X } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useT, useTText } from "@/lib/i18n";

const HOST = /^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?$/;

/** A host from what the owner typed: "https://www.shop.com/cart" becomes "www.shop.com". */
function host(text: string): string {
  return text.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").split("/")[0];
}

/**
 * Under a bot's "Use a browser" switch: the sites it may open (none listed: any), and why it can't
 * have a browser on this computer, when it can't. Mirrors backend bot_browser.clean_sites.
 */
export default function BrowserSites({
  projectId,
  bot,
  value,
  onChange,
}: {
  projectId: string;
  bot: string;
  value: string[];
  onChange: (sites: string[]) => void;
}) {
  const t = useT();
  const tText = useTText();
  const [draft, setDraft] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api
      .getBotBrowser(projectId, bot)
      .then((b) => live && setProblem(b.problem))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [projectId, bot]);

  const add = () => {
    const site = host(draft);
    if (!HOST.test(site)) return;
    if (!value.includes(site)) onChange([...value, site].slice(0, 30));
    setDraft("");
  };
  const bad = draft.trim() !== "" && !HOST.test(host(draft));

  return (
    <div className="ml-11 basis-full space-y-1.5">
      {problem ? (
        <p className="flex items-start gap-1.5 rounded-md bg-amber-50 px-2.5 py-2 text-xs leading-snug text-amber-900">
          <WarningCircle size={14} weight="fill" className="mt-px shrink-0" />
          <span>{tText(problem)}</span>
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-line bg-surface px-2 py-1.5 focus-within:border-primary">
        {value.map((site) => (
          <span key={site} className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10px]">
            {site}
            <button
              type="button"
              aria-label={t("Remove {site}", { site })}
              onClick={() => onChange(value.filter((s) => s !== site))}
              className="text-muted-foreground hover:text-foreground"
            >
              <X size={10} weight="bold" />
            </button>
          </span>
        ))}
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              add();
            }
          }}
          onBlur={add}
          placeholder={value.length ? t("Add a site") : t("Any site. Add one to limit it, e.g. shop.com")}
          aria-label={t("Sites the bot may open")}
          className="h-6 min-w-[10rem] flex-1 bg-transparent text-[11.5px] outline-none placeholder:text-faint"
        />
      </div>
      <p className={`text-[10px] ${bad ? "text-amber-700" : "text-faint"}`}>
        {bad
          ? t("That isn't a site address. Type one like shop.com or *.shop.com.")
          : t("It runs its own Chrome, which you can watch and take over in its work. It asks you before anything it can't undo, and hands you the browser to sign in.")}
      </p>
    </div>
  );
}
