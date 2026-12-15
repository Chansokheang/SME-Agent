"use client";

import { ArrowSquareOut, Check, CircleNotch, Copy, GitBranch, GitPullRequest, MagnifyingGlass, Warning } from "@phosphor-icons/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type RepoBranches } from "@/lib/api";
import { useT } from "@/lib/i18n";

type T = (text: string, vars?: Record<string, string | number>) => string;

function ago(iso: string | null, t: T): string {
  if (!iso) return "";
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return t("just now");
  if (min < 60) return t("{n}m ago", { n: min });
  const h = Math.round(min / 60);
  return h < 24 ? t("{n}h ago", { n: h }) : t("{n}d ago", { n: Math.round(h / 24) });
}

/**
 * Under the lead chat, when the team works on a GitHub repository: the branch it's on. Opens a menu with
 * the branches (the team's ticked, each bot's open pull request named), switching the team to another
 * branch, copying the name, and the recent saves. Nothing shows without a repository.
 */
export default function BranchChip({ projectId, nameOf, className = "" }: { projectId: string; nameOf?: (bot: string) => string; className?: string }) {
  const t = useT();
  const [data, setData] = useState<RepoBranches | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [asking, setAsking] = useState<string | null>(null); // the branch the owner picked, to confirm
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(
    (fresh = false) =>
      api
        .repoBranches(projectId, fresh)
        .then(setData)
        .catch(() => undefined),
    [projectId],
  );

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!open) return;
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

  useEffect(() => {
    if (!open) {
      setQuery("");
      setAsking(null);
      setError(null);
    }
  }, [open]);

  if (!data?.connected || !data.branch || !data.repo) return null;
  const repo = data.repo;
  const who = (bot: string) => nameOf?.(bot) ?? bot;
  const q = query.trim().toLowerCase();
  const shown = data.branches.filter((b) => !q || b.name.toLowerCase().includes(q));

  const copy = () => {
    navigator.clipboard?.writeText(data.branch ?? "").then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };

  const switchTo = async (branch: string) => {
    setSwitching(true);
    setError(null);
    try {
      await api.connectRepo(projectId, { repo, token: "", branch });
      await load(true);
      setAsking(null);
      setOpen(false);
      window.postMessage({ type: "gagesite:stage-changed" }, window.location.origin);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSwitching(false);
    }
  };

  return (
    <div ref={box} className={`relative flex ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={t("The branch the team works on in {repo}", { repo })}
        className={`inline-flex h-7 max-w-[16rem] items-center gap-1.5 rounded-md px-2 text-xs font-medium transition ${
          open ? "bg-surface-2 text-ink" : "text-muted-foreground hover:bg-surface-2 hover:text-ink"
        }`}
      >
        <GitBranch size={13} weight="bold" className="shrink-0" />
        <span className="truncate">{data.branch}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={t("Branches")}
          className="anim-in absolute bottom-full left-0 z-40 mb-2 flex max-h-[min(70vh,520px)] w-[min(22rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-lg"
        >
          <div className="flex items-center gap-2 border-b border-line px-3 py-2">
            <MagnifyingGlass size={13} className="shrink-0 text-faint" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("Search branches")}
              aria-label={t("Search branches")}
              className="h-7 min-w-0 flex-1 bg-transparent text-[12.5px] outline-none placeholder:text-faint"
            />
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto py-1">
            {shown.map((b) => {
              const mine = b.bot ? who(b.bot) : null;
              const confirming = asking === b.name;
              return (
                <div key={b.name}>
                  <div className="flex items-center gap-2 px-1.5">
                    <button
                      type="button"
                      disabled={b.current || Boolean(b.bot) || switching}
                      onClick={() => setAsking(confirming ? null : b.name)}
                      title={b.bot ? t("{name}'s pull request: it goes into {branch} when you merge it", { name: mine ?? "", branch: data.branch ?? "" }) : undefined}
                      className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1.5 text-left text-[12.5px] enabled:hover:bg-surface-2 disabled:cursor-default"
                    >
                      {b.bot ? (
                        <GitPullRequest size={13} className="shrink-0 text-muted-foreground" />
                      ) : (
                        <GitBranch size={13} className="shrink-0 text-muted-foreground" />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate ${b.current ? "font-semibold text-ink" : "text-ink"}`}>{b.name}</span>
                        {mine && <span className="block truncate text-[10.5px] text-muted-foreground">{t("{name}'s pull request", { name: mine })}</span>}
                      </span>
                      {b.current && <Check size={13} weight="bold" className="shrink-0 text-primary" aria-label={t("The team's branch")} />}
                    </button>
                    {b.pr_url && (
                      <a
                        href={b.pr_url}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={t("Open the pull request")}
                        title={t("Open the pull request")}
                        className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-surface-2 hover:text-ink"
                      >
                        <ArrowSquareOut size={12} />
                      </a>
                    )}
                  </div>
                  {confirming && (
                    <div className="mx-3 mb-1.5 mt-0.5 rounded-lg bg-surface-2 px-2.5 py-2 text-[11.5px] leading-relaxed text-muted-foreground">
                      {t("Move the team to {branch}? The bots work on it from now on, and their pull requests go into it.", { branch: b.name })}
                      <div className="mt-2 flex items-center justify-end gap-3">
                        <button type="button" onClick={() => setAsking(null)} className="text-xs font-medium text-muted-foreground hover:text-ink">
                          {t("Cancel")}
                        </button>
                        <button
                          type="button"
                          onClick={() => switchTo(b.name)}
                          disabled={switching}
                          className="inline-flex h-7 items-center gap-1.5 rounded-full bg-ink px-3 text-xs font-medium text-white hover:bg-ink/85 disabled:opacity-50"
                        >
                          {switching && <CircleNotch size={12} className="animate-spin" />} {t("Switch branch")}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
            {!shown.length && <p className="px-3 py-3 text-xs text-muted-foreground">{t("No branch by that name.")}</p>}

            {(error || data.error) && (
              <p className="mx-3 my-1.5 flex items-start gap-1.5 text-[11.5px] leading-relaxed text-danger">
                <Warning size={13} className="mt-0.5 shrink-0" /> {error ?? data.error}
              </p>
            )}

            {!q && !data.error && (
              <div className="mt-1 border-t border-line pt-2">
                <p className="px-3 pb-1 text-[10.5px] font-semibold uppercase tracking-wide text-faint">{t("Recent saves")}</p>
                {!data.recent.length && (
                  <p className="px-3 pb-2 pt-0.5 text-xs leading-relaxed text-muted-foreground">
                    {t("This team hasn't saved anything to {branch} yet.", { branch: data.branch })}
                  </p>
                )}
                {data.recent.map((c) => (
                  <a
                    key={c.sha}
                    href={c.url}
                    target="_blank"
                    rel="noreferrer"
                    className="mx-1.5 flex items-baseline gap-2 rounded-md px-1.5 py-1.5 hover:bg-surface-2"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12px] text-ink">{c.message}</span>
                      <span className="block truncate text-[10.5px] text-muted-foreground">
                        {c.bot ? who(c.bot) : c.author} · {ago(c.date, t)}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-faint">{c.short}</span>
                  </a>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1 border-t border-line px-1.5 py-1.5">
            <button
              type="button"
              onClick={copy}
              className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-surface-2 hover:text-ink"
            >
              {copied ? <Check size={12} weight="bold" /> : <Copy size={12} />} {copied ? t("Copied") : t("Copy branch name")}
            </button>
            {data.url && (
              <a
                href={`${data.url}/tree/${encodeURI(data.branch)}`}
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
