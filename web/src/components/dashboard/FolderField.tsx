"use client";

import { CircleNotch, FolderOpen } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";

/**
 * Where a new project's files go, when Stackee runs on your own computer. It suggests a folder
 * named after the project until you type one or pick one with this computer's folder picker.
 * Returns `local: false` (and renders nothing) when Stackee runs on a server.
 */
export function useProjectFolder(name: string) {
  const [local, setLocal] = useState(false);
  const [folder, setFolder] = useState("");
  const touched = useRef(false);

  useEffect(() => {
    if (touched.current) return;
    const timer = window.setTimeout(() => {
      api
        .localInfo(name.trim())
        .then((info) => {
          setLocal(info.local_folders);
          if (!touched.current) setFolder(info.suggested ?? "");
        })
        .catch(() => setLocal(false));
    }, 200);
    return () => window.clearTimeout(timer);
  }, [name]);

  return {
    local,
    folder: local ? folder.trim() : null,
    value: folder,
    set: (value: string) => {
      touched.current = true;
      setFolder(value);
    },
  };
}

export default function FolderField({
  state,
  tone = "light",
}: {
  state: ReturnType<typeof useProjectFolder>;
  tone?: "light" | "dark" | "popup";
}) {
  const t = useT();
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!state.local) return null;
  const dark = tone === "dark";
  const popup = tone === "popup";

  async function pick() {
    setPicking(true);
    setError(null);
    try {
      const { folder } = await api.pickFolder();
      if (folder) state.set(folder);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPicking(false);
    }
  }

  return (
    <div>
      <label htmlFor="project-folder" className={popup ? "text-[12px] font-medium text-ink" : `text-[11.5px] font-medium ${dark ? "text-white/85" : ""}`}>
        {t("Folder on this PC")}
      </label>
      <div className="mt-1.5 flex gap-2">
        <input
          id="project-folder"
          value={state.value}
          onChange={(e) => state.set(e.target.value)}
          spellCheck={false}
          placeholder="D:\Projects\my-shop"
          className={
            popup
              ? "h-11 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3.5 font-mono text-[11.5px] outline-none transition placeholder:text-faint focus:border-line-strong"
              : dark
              ? "h-11 min-w-0 flex-1 rounded-full border border-white/25 bg-white/10 px-5 font-mono text-[11.5px] text-white outline-none placeholder:text-white/45 focus:border-white/70"
              : "h-9 min-w-0 flex-1 rounded-md border border-line bg-surface px-3 font-mono text-[11px] outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
          }
        />
        <button
          type="button"
          onClick={pick}
          disabled={picking}
          className={
            popup
              ? "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-line bg-surface px-4 text-[12.5px] font-medium text-ink transition hover:bg-surface-2 disabled:opacity-60"
              : dark
              ? "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border border-white/25 px-4 text-sm font-medium text-white hover:bg-white/10 disabled:opacity-60"
              : "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-line px-3 text-[11.5px] font-medium hover:bg-surface-2 disabled:opacity-60"
          }
        >
          {picking ? <CircleNotch size={14} className="animate-spin" /> : <FolderOpen size={15} />} {t("Browse")}
        </button>
      </div>
      <p className={`mt-1.5 text-xs ${dark ? "text-white/60" : "text-faint"}`}>
        {picking ? t("The folder picker is open on this PC. It may be behind this window.") : t("The bots write the team's files here. Use a new or empty folder.")}
      </p>
      {error && <p className={`mt-1.5 text-xs ${dark ? "text-white" : "text-danger"}`}>{error}</p>}
    </div>
  );
}
