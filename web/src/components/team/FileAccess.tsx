"use client";

import { Eye, FolderOpen, PencilSimple, Plus, X } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { api, type ChatAccess } from "@/lib/api";
import { useT } from "@/lib/i18n";

const MODES = [
  { id: "edit", icon: PencilSimple, title: "Edit files", text: "Reads and changes the team's files." },
  { id: "read", icon: Eye, title: "Read only", text: "Reads and answers, changes nothing." },
] as const;

/**
 * What one bot may do with files, in its settings: change the project's files or only read them, and
 * one folder on this computer, outside the project, it may read (never change). Applies from its next
 * run, including work the lead hands it.
 */
export default function FileAccess({ projectId, bot, color }: { projectId: string; bot: string; color: string }) {
  const t = useT();
  const [access, setAccess] = useState<ChatAccess | null>(null);
  const [path, setPath] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setAccess(null);
    api
      .getChatAccess(projectId, bot)
      .then((a) => live && setAccess(a))
      .catch(() => live && setAccess({ mode: "edit", folders: [] }));
    return () => {
      live = false;
    };
  }, [projectId, bot]);

  const save = async (next: ChatAccess) => {
    setSaving(true);
    setError(null);
    try {
      setAccess(await api.setChatAccess(projectId, next, bot));
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setSaving(false);
    }
  };

  const share = async () => {
    if (!access || !path.trim()) return;
    if (await save({ ...access, folders: [path.trim()] })) setPath("");
  };

  if (!access) return <div className="h-[104px] animate-pulse rounded-lg bg-surface-2" aria-hidden />;
  const shared = access.folders[0] ?? "";

  return (
    <div className="space-y-3">
      <div role="radiogroup" aria-label={t("Files")} className="grid grid-cols-2 gap-2">
        {MODES.map(({ id, icon: Mark, title, text }) => {
          const on = access.mode === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={saving}
              onClick={() => !on && save({ ...access, mode: id })}
              className="flex min-w-0 items-start gap-2 rounded-lg border px-3 py-2 text-left transition-[background-color,border-color,transform] duration-150 hover:bg-surface-2 active:scale-[0.98] disabled:opacity-60"
              style={on ? { borderColor: color, background: `${color}0d` } : { borderColor: "var(--color-line)" }}
            >
              <Mark size={15} className="mt-0.5 shrink-0" style={{ color: on ? color : "var(--color-muted-foreground)" }} />
              <span className="min-w-0">
                <span className="block text-sm font-semibold" style={{ color: on ? color : "var(--color-ink)" }}>
                  {t(title)}
                </span>
                <span className="block text-[10px] leading-snug text-muted-foreground">{t(text)}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div>
        <p className="text-xs font-medium text-muted-foreground">{t("Folder outside the team's folder it may read")}</p>
        {shared ? (
          <div className="mt-1.5 flex items-center gap-2 rounded-lg border border-line bg-surface-2/60 py-1 pl-2.5 pr-1">
            <FolderOpen size={14} className="shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate font-mono text-[10px]" title={shared}>
              {shared}
            </span>
            <button
              type="button"
              disabled={saving}
              onClick={() => save({ ...access, folders: [] })}
              aria-label={t("Stop sharing {folder}", { folder: shared })}
              title={t("Stop sharing it")}
              className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground transition hover:bg-surface hover:text-danger"
            >
              <X size={12} weight="bold" />
            </button>
          </div>
        ) : (
          <div className="mt-1.5 flex items-center gap-1.5">
            <input
              value={path}
              onChange={(e) => setPath(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                e.preventDefault();
                void share();
              }}
              placeholder={t("D:\\Projects\\shop (optional)")}
              aria-label={t("Folder path")}
              spellCheck={false}
              className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 font-mono text-xs outline-none focus:border-primary"
            />
            <button
              type="button"
              onClick={() => void share()}
              disabled={saving || !path.trim()}
              className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg border border-line-strong bg-surface px-3 text-xs font-medium transition hover:bg-surface-2 active:scale-[0.97] disabled:opacity-50"
            >
              <Plus size={12} weight="bold" />
              {t("Share")}
            </button>
          </div>
        )}
        <p className="mt-1.5 text-[10px] text-faint">{t("Never changed. Key and password files stay off-limits.")}</p>
        {error && <p className="mt-1 text-xs leading-snug text-danger">{error}</p>}
      </div>
    </div>
  );
}
