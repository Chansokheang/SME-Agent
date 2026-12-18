"use client";

import { ArrowRight, ArrowUp, CaretRight, CircleNotch, Desktop, Folder, FolderOpen } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { api, PUBLIC, type LocalFolders } from "@/lib/api";
import { useT } from "@/lib/i18n";

/**
 * Where a new project's files go, when Stackee runs on your own computer. It suggests a folder
 * named after the project until you type one or pick one with this computer's folder picker.
 * Used from another device (through the hub), the PC's connector lists its folders here instead.
 * Returns `local: false` (and renders nothing) when Stackee runs on a server. A friend's online Stackee on
 * the hub (`hosted`) has no folders of theirs, so it shows the choice with "Connect your PC" for it.
 */
export function useProjectFolder(name: string) {
  const [local, setLocal] = useState(false);
  const [hosted, setHosted] = useState(false);
  const [folder, setFolder] = useState("");
  const touched = useRef(false);

  useEffect(() => {
    if (touched.current) return;
    const timer = window.setTimeout(() => {
      api
        .localInfo(name.trim())
        .then((info) => {
          setLocal(info.local_folders);
          setHosted(Boolean(info.hosted));
          if (!touched.current) setFolder(info.suggested ?? "");
        })
        .catch(() => setLocal(false));
    }, 200);
    return () => window.clearTimeout(timer);
  }, [name]);

  return {
    local,
    hosted,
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
  const [list, setList] = useState<LocalFolders | null>(null);
  const dark = tone === "dark";
  const popup = tone === "popup";
  if (state.hosted) return <ConnectPcForFolder dark={dark} popup={popup} />;
  if (!state.local) return null;

  async function open(path: string) {
    setPicking(true);
    setError(null);
    try {
      setList(await api.localFolders(path));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPicking(false);
    }
  }

  async function pick() {
    if (list) return setList(null);
    setPicking(true);
    setError(null);
    if (PUBLIC) {
      try {
        setList(await api.localFolders());
        setPicking(false);
        return;
      } catch (e) {
        // Reached without the hub (a tunnel straight to Stackee): no connector to list folders, so the
        // PC's own picker opens as before.
        if ((e as Error).message !== "Not Found") {
          setError((e as Error).message);
          setPicking(false);
          return;
        }
      }
    }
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
      {list && (
        <FolderList
          list={list}
          dark={dark}
          busy={picking}
          onOpen={open}
          onUse={(path) => {
            state.set(path);
            setList(null);
          }}
        />
      )}
      <p className={`mt-1.5 text-xs ${dark ? "text-white/60" : "text-faint"}`}>
        {picking && !PUBLIC ? t("The folder picker is open on this PC. It may be behind this window.") : t("The bots write the team's files here. Use a new or empty folder.")}
      </p>
      {error && <p className={`mt-1.5 text-xs ${dark ? "text-white" : "text-danger"}`}>{error}</p>}
    </div>
  );
}

/** The PC's folders, one level at a time: open one to see inside, or use the one you're in. */
function FolderList({
  list,
  dark,
  busy,
  onOpen,
  onUse,
}: {
  list: LocalFolders;
  dark: boolean;
  busy: boolean;
  onOpen: (path: string) => void;
  onUse: (path: string) => void;
}) {
  const t = useT();
  const line = dark ? "border-white/20" : "border-line";
  const row = `flex w-full items-center gap-2 px-3 py-2 text-left text-[12px] transition disabled:opacity-60 ${
    dark ? "text-white hover:bg-white/10" : "hover:bg-surface-2"
  }`;
  return (
    <div className={`mt-2 overflow-hidden rounded-xl border ${line} ${dark ? "bg-white/5" : "bg-surface"}`}>
      {list.path && (
        <div className={`flex items-center gap-2 border-b px-3 py-2 ${line}`}>
          <button
            type="button"
            disabled={busy}
            onClick={() => onOpen(list.parent ?? "")}
            aria-label={t("Up one folder")}
            className={`grid h-7 w-7 shrink-0 place-items-center rounded-md ${dark ? "hover:bg-white/10" : "hover:bg-surface-2"}`}
          >
            <ArrowUp size={14} />
          </button>
          <span className={`min-w-0 flex-1 truncate font-mono text-[11px] ${dark ? "text-white/80" : "text-faint"}`}>
            {list.path}
          </span>
          <button
            type="button"
            onClick={() => onUse(list.path as string)}
            className={`h-7 shrink-0 rounded-md px-2.5 text-[11.5px] font-medium ${
              dark ? "bg-white text-black" : "bg-ink text-white"
            }`}
          >
            {t("Use this folder")}
          </button>
        </div>
      )}
      <div className="max-h-56 overflow-y-auto">
        {list.folders.map((folder) => (
          <button key={folder.path} type="button" disabled={busy} onClick={() => onOpen(folder.path)} className={row}>
            <Folder size={14} className="shrink-0" />
            <span className="min-w-0 flex-1 truncate">{folder.name}</span>
            <CaretRight size={12} className="shrink-0 opacity-50" />
          </button>
        ))}
        {list.folders.length === 0 && (
          <p className={`px-3 py-3 text-[12px] ${dark ? "text-white/60" : "text-faint"}`}>
            {list.path ? t("No folders inside. Use this one, or add a new folder's name to the path above.") : t("No folders are shared from your PC yet.")}
          </p>
        )}
        {list.more && (
          <p className={`px-3 py-2 text-[11px] ${dark ? "text-white/60" : "text-faint"}`}>{t("Only the first 500 are shown.")}</p>
        )}
      </div>
    </div>
  );
}

/**
 * A friend's online Stackee: the team is kept online, and a folder on their own computer needs their PC
 * connected (the hub's Devices page). The choice stays visible so they know it's there.
 */
function ConnectPcForFolder({ dark, popup }: { dark: boolean; popup: boolean }) {
  const t = useT();
  return (
    <div>
      <p className={popup ? "text-[12px] font-medium text-ink" : `text-[11.5px] font-medium ${dark ? "text-white/85" : ""}`}>
        {t("Folder on your PC")}
      </p>
      <div
        className={`mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border px-3.5 py-2.5 ${
          dark ? "border-white/20 bg-white/5" : "border-line bg-surface-2/60"
        }`}
      >
        <Desktop size={18} className={`shrink-0 ${dark ? "text-white/70" : "text-muted-foreground"}`} />
        <p className={`min-w-[12rem] flex-1 text-[12px] leading-snug ${dark ? "text-white/75" : "text-muted-foreground"}`}>
          {t("This team is kept online. To work in a folder on your computer, connect your PC.")}
        </p>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- the hub's own page, not this app's */}
        <a
          href="/hub/devices"
          className={`ml-auto inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[12px] font-semibold transition active:scale-[0.98] ${
            dark ? "bg-white text-ink hover:bg-white/90" : "bg-ink text-white hover:bg-ink/85"
          }`}
        >
          {t("Connect your PC")}
          <ArrowRight size={12} />
        </a>
      </div>
    </div>
  );
}
