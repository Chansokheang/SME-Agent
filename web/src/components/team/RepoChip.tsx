"use client";

import { ArrowClockwise, ArrowSquareOut, CircleNotch, GitPullRequest, LockSimple, Warning } from "@phosphor-icons/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Logo } from "@/components/ui/brands";
import { api, type RepoInfo } from "@/lib/api";
import { useT } from "@/lib/i18n";

type T = (text: string, vars?: Record<string, string | number>) => string;

function ago(iso: string | null, t: T): string {
  if (!iso) return "";
  const at = new Date(iso.endsWith("Z") || iso.includes("+") ? iso : `${iso}Z`).getTime();
  const min = Math.round((Date.now() - at) / 60000);
  if (min < 1) return t("just now");
  if (min < 60) return t("{n}m ago", { n: min });
  const h = Math.round(min / 60);
  return h < 24 ? t("{n}h ago", { n: h }) : t("{n}d ago", { n: Math.round(h / 24) });
}

/**
 * Beside the branch chip under the lead chat: the GitHub repository the team works on. Its menu says how
 * approved work goes back (always a pull request the owner merges here), brings the team's copy up to
 * date with GitHub, and opens the repository. Nothing shows without a repository.
 */
export default function RepoChip({ projectId }: { projectId: string }) {
  const t = useT();
  const [repo, setRepo] = useState<RepoInfo | null>(null);
  const [open, setOpen] = useState(false);
  const [pulling, setPulling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(() => api.getRepo(projectId).then(setRepo).catch(() => undefined), [projectId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!open) {
      setError(null);
      return;
    }
    load();
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open, load]);

  if (!repo?.connected || !repo.repo) return null;
  const name = repo.repo.split("/").pop() ?? repo.repo;

  const pull = async () => {
    setPulling(true);
    setError(null);
    try {
      setRepo(await api.pullRepo(projectId));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPulling(false);
    }
  };

  return (
    <div ref={box} className="relative flex">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={t("The GitHub repository the team works on")}
        className={`inline-flex h-7 max-w-[14rem] items-center gap-1.5 rounded-md px-2 text-xs font-medium transition ${
          open ? "bg-surface-2 text-ink" : "text-muted-foreground hover:bg-surface-2 hover:text-ink"
        }`}
      >
        <Logo brand="github" size={13} />
        <span className="truncate">{name}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={t("GitHub repository")}
          className="anim-in absolute bottom-full left-0 z-40 mb-2 w-[min(20rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-line bg-surface shadow-lg"
        >
          <div className="flex items-center gap-2.5 border-b border-line px-3 py-2.5">
            <Logo brand="github" size={18} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold text-ink">{repo.repo}</p>
              <p className="truncate text-[11px] text-muted-foreground">
                {repo.pulled_at ? t("Copy updated {when}", { when: ago(repo.pulled_at, t) }) : t("Not copied yet")}
              </p>
            </div>
          </div>

          <div className="space-y-2 px-3 py-2.5 text-[11.5px] leading-relaxed text-muted-foreground">
            <p className="flex items-start gap-2">
              <GitPullRequest size={13} className="mt-0.5 shrink-0" />
              <span>{t("Approved work goes back as a pull request, and you merge it here.")}</span>
            </p>
            {!repo.can_push && (
              <p className="flex items-start gap-2 text-amber-700">
                <LockSimple size={13} className="mt-0.5 shrink-0" />
                <span>{t("This token can only read the repository, so work can't be saved back yet.")}</span>
              </p>
            )}
            {(error || repo.last_error) && (
              <p className="flex items-start gap-2 text-danger">
                <Warning size={13} className="mt-0.5 shrink-0" />
                <span>{error ?? repo.last_error}</span>
              </p>
            )}
          </div>

          <div className="flex items-center gap-1 border-t border-line px-1.5 py-1.5">
            <button
              type="button"
              onClick={pull}
              disabled={pulling}
              title={t("Bring the team's copy up to date with GitHub")}
              className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-surface-2 hover:text-ink disabled:opacity-50"
            >
              {pulling ? <CircleNotch size={12} className="animate-spin" /> : <ArrowClockwise size={12} />} {t("Get the latest")}
            </button>
            {repo.url && (
              <a
                href={repo.url}
                target="_blank"
                rel="noreferrer"
                className="ml-auto inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-surface-2 hover:text-ink"
              >
                {t("Open on GitHub")} <ArrowSquareOut size={11} />
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
