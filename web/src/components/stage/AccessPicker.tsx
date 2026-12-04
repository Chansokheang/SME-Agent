"use client";

import { CaretUp, Check, Eye, FolderOpen, PencilSimple, Plus, X } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { api, type ChatAccess } from "@/lib/api";

const EVENT = "gagesite:chat-access";
const QUICK = { duration: 0.16, ease: [0.2, 0, 0, 1] as const };

const MODES = [
  { id: "edit", icon: PencilSimple, title: "Edit files", text: "Bots read and change this project's files. The usual way to work." },
  { id: "read", icon: Eye, title: "Read only", text: "Bots read and answer, and change nothing. For questions and reviews." },
] as const;

/**
 * The chat's permissions, in the chat box: whether bots may change files or only read them, and which
 * folders on this computer, outside the project, they may read. One setting per project: the lead's
 * chat and every bot's chat show the same, and it applies from the next message on.
 */
export default function AccessPicker({ projectId }: { projectId: string }) {
  const [access, setAccess] = useState<ChatAccess | null>(null);
  const [open, setOpen] = useState(false);
  const [path, setPath] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    api
      .getChatAccess(projectId)
      .then((a) => live && setAccess(a))
      .catch(() => live && setAccess({ mode: "edit", folders: [] }));
    // The other chat boxes on the page show a change at once.
    const changed = (e: Event) => {
      const detail = (e as CustomEvent<{ projectId: string; access: ChatAccess }>).detail;
      if (detail.projectId === projectId) setAccess(detail.access);
    };
    window.addEventListener(EVENT, changed);
    return () => {
      live = false;
      window.removeEventListener(EVENT, changed);
    };
  }, [projectId]);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [open]);

  const save = async (next: ChatAccess) => {
    setSaving(true);
    setError(null);
    try {
      const saved = await api.setChatAccess(projectId, next);
      setAccess(saved);
      window.dispatchEvent(new CustomEvent(EVENT, { detail: { projectId, access: saved } }));
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setSaving(false);
    }
  };

  // One folder outside the project at most: sharing one replaces none, removing it frees the slot.
  const shareFolder = async () => {
    if (!access || !path.trim()) return;
    if (await save({ ...access, folders: [path.trim()] })) setPath("");
  };

  if (!access) return null;
  const read = access.mode === "read";
  const shared = access.folders[0] ?? "";
  const label = `${read ? "Read only" : "Edit files"}${shared ? " · 1 folder" : ""}`;

  return (
    <div
      ref={box}
      className="relative"
      // Escape closes this menu only, not the panel the chat sits in.
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        e.stopPropagation();
        setOpen(false);
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        title="What bots may do with files: change them or only read, and a folder outside the project they may read"
        className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium transition ${
          read ? "bg-sky-50 text-sky-800 hover:bg-sky-100" : "text-muted-foreground hover:bg-accent hover:text-primary"
        }`}
      >
        {read ? <Eye size={16} /> : <PencilSimple size={16} />}
        <span className="whitespace-nowrap">{label}</span>
        <CaretUp size={11} weight="bold" className={`transition ${open ? "" : "rotate-180"}`} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
            transition={QUICK}
            className="absolute bottom-full left-0 z-30 mb-2 w-[min(360px,88vw)] origin-bottom-left overflow-hidden rounded-xl border border-line bg-surface shadow-[0_18px_40px_-18px_rgba(14,27,44,0.45)]"
          >
            <p className="px-3.5 pb-1 pt-2.5 text-[11px] font-medium uppercase tracking-wide text-faint">Mode</p>
            {MODES.map(({ id, icon: Mark, title, text }) => (
              <button
                key={id}
                type="button"
                role="menuitemradio"
                aria-checked={access.mode === id}
                disabled={saving}
                onClick={() => access.mode !== id && save({ ...access, mode: id })}
                className="flex w-full items-start gap-2.5 px-3.5 py-2 text-left transition hover:bg-surface-2 disabled:opacity-60"
              >
                <Mark size={16} className="mt-0.5 shrink-0 text-primary" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold">{title}</span>
                  <span className="block text-xs leading-snug text-muted-foreground">{text}</span>
                </span>
                {access.mode === id && <Check size={14} weight="bold" className="mt-0.5 shrink-0 text-primary" />}
              </button>
            ))}

            <div className="mt-1 border-t border-line px-3.5 pb-3 pt-2.5">
              <p className="text-[11px] font-medium uppercase tracking-wide text-faint">Folder on this computer</p>
              <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
                One folder outside the project that bots may read, never change. Key and password files stay
                off-limits.
              </p>
              {shared ? (
                <div className="mt-2 flex items-center gap-2 rounded-lg bg-surface-2 py-1 pl-2 pr-1">
                  <FolderOpen size={14} className="shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate font-mono text-[11.5px]" title={shared}>
                    {shared}
                  </span>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => save({ ...access, folders: [] })}
                    aria-label={`Stop sharing ${shared}`}
                    title="Stop sharing it"
                    className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground transition hover:bg-surface hover:text-danger"
                  >
                    <X size={12} weight="bold" />
                  </button>
                </div>
              ) : (
              /* Not a <form>: the picker sits inside the chat box's form, and Enter here must share the
                 folder, not send the message. */
              <div className="mt-2 flex items-center gap-1.5">
                <input
                  value={path}
                  onChange={(e) => setPath(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                    e.preventDefault();
                    e.stopPropagation();
                    void shareFolder();
                  }}
                  placeholder="D:\Projects\shop"
                  aria-label="Folder path"
                  spellCheck={false}
                  className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 font-mono text-xs outline-none focus:border-primary"
                />
                <button
                  type="button"
                  onClick={() => void shareFolder()}
                  disabled={saving || !path.trim()}
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-line-strong bg-surface px-2.5 text-xs font-medium transition hover:bg-surface-2 active:scale-[0.97] disabled:opacity-50"
                >
                  <Plus size={12} weight="bold" />
                  Share
                </button>
              </div>
              )}
              {error && <p className="mt-1.5 text-xs leading-snug text-danger">{error}</p>}
            </div>
            <p className="border-t border-line bg-surface-2/60 px-3.5 py-2 text-[11px] leading-snug text-muted-foreground">
              Applies to every bot in this project from your next message, including work the lead hands out.
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
