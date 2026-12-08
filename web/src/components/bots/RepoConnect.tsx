"use client";

import {
  ArrowsClockwise,
  CircleNotch,
  GitBranch,
  GithubLogo,
  LinkBreak,
  LockSimple,
  WarningCircle,
} from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";
import { btn } from "@/components/ui/kit";
import { api, type RepoInfo, type RepoSaveMode } from "@/lib/api";
import { useT, useTText } from "@/lib/i18n";

// How approved changes go back to GitHub (the repository's save mode). {branch} is filled in where shown.
const MODES: { mode: RepoSaveMode; label: string; hint: string }[] = [
  { mode: "pr", label: "Pull request", hint: "Each approved save opens a pull request into {branch} from a new branch. You merge it on GitHub." },
  { mode: "push", label: "Push to {branch}", hint: "Each approved save is committed and pushed straight to {branch}." },
  { mode: "clone", label: "Clone only", hint: "The bots work on a copy. Nothing is ever saved back to GitHub." },
];

const when = (at: string | null) =>
  at ? new Date(at.endsWith("Z") || at.includes("+") ? at : `${at}Z`).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "";

/**
 * The GitHub repository the project's bots work on (those with their "GitHub repository" switch on).
 * Stackee keeps the token encrypted on the server and does every git operation itself; it's never
 * shown again here, and no bot sees it. Saving back to GitHub happens only when the owner approves
 * the work of the bot that asked for it.
 */
export default function RepoConnect({
  projectId,
  initial,
  onChange,
  compact = false,
  statusOnly = false,
}: {
  projectId: string;
  /** What the page already knows (saves a request). */
  initial?: RepoInfo | null;
  onChange?: (info: RepoInfo) => void;
  /** In a bot's settings: a smaller card. */
  compact?: boolean;
  /** Only the state (on the bot's Work tab): connecting and changing it happen in its settings. */
  statusOnly?: boolean;
}) {
  const t = useT();
  const tText = useTText();
  const [info, setInfo] = useState<RepoInfo | null>(initial ?? null);
  const [editing, setEditing] = useState(false);
  const [repo, setRepo] = useState("");
  const [token, setToken] = useState("");
  const [branch, setBranch] = useState("");
  const [busy, setBusy] = useState<"" | "connect" | "pull" | "disconnect" | "mode">("");
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api
      .getRepo(projectId)
      .then(setInfo)
      .catch(() => undefined);
  }, [projectId]);
  useEffect(() => {
    if (initial) setInfo(initial);
    else load();
  }, [initial, load]);

  const done = (next: RepoInfo) => {
    setInfo(next);
    onChange?.(next);
  };
  const act = async (kind: "connect" | "pull" | "disconnect") => {
    setBusy(kind);
    setError("");
    try {
      if (kind === "connect") {
        done(await api.connectRepo(projectId, { repo: repo.trim(), token, branch: branch.trim() }));
        setToken("");
        setEditing(false);
      } else if (kind === "pull") done(await api.pullRepo(projectId));
      else done(await api.disconnectRepo(projectId));
    } catch (e) {
      setError(e instanceof Error ? e.message : t("That didn't work"));
    } finally {
      setBusy("");
    }
  };

  const pickMode = async (mode: RepoSaveMode) => {
    setBusy("mode");
    setError("");
    try {
      done(await api.setRepoSaveMode(projectId, mode));
    } catch (e) {
      setError(e instanceof Error ? e.message : t("That didn't work"));
    } finally {
      setBusy("");
    }
  };

  const card = `rounded-xl border border-line bg-surface ${compact ? "p-4" : "p-5"}`;
  if (!info) return <div className={`${card} h-24 animate-pulse`} aria-label={t("Loading the repository")} />;

  if (!info.connected && statusOnly)
    return (
      <div className={`${card} flex items-center gap-3 text-[11.5px] text-muted-foreground`}>
        <GithubLogo size={18} weight="fill" className="shrink-0 text-ink" />
        {t("No GitHub repository connected yet. Connect one in this bot's Settings, under GitHub repository.")}
      </div>
    );
  if (!info.connected || editing) {
    const changing = info.connected && editing;
    return (
      <form
        className={card}
        onSubmit={(e) => {
          e.preventDefault();
          if (repo.trim()) act("connect");
        }}
      >
        <div className="flex items-center gap-2">
          <GithubLogo size={18} weight="fill" />
          <p className="text-sm font-semibold">{changing ? t("Change the repository") : t("Connect a GitHub repository")}</p>
        </div>
        <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
          {t("Stackee copies it in for the bots with their GitHub switch on. They read it and report; changes are saved back to GitHub when their work is approved, by you or by the lead on auto-approve.")}
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <label className="block text-[11.5px] font-medium">
            {t("Repository")}
            <input
              value={repo}
              onChange={(e) => setRepo(e.target.value)}
              placeholder={t("owner/name or its GitHub link")}
              autoComplete="off"
              spellCheck={false}
              className="mt-1 h-9 w-full rounded-lg border border-line bg-surface px-3 text-[11.5px] font-normal outline-none focus:border-primary/60 focus:ring-4 focus:ring-primary/15"
            />
          </label>
          <label className="block text-[11.5px] font-medium">
            {t("Branch")} <span className="font-normal text-faint">{t("(optional)")}</span>
            <input
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              placeholder={t("its default branch")}
              autoComplete="off"
              spellCheck={false}
              className="mt-1 h-9 w-full rounded-lg border border-line bg-surface px-3 text-[11.5px] font-normal outline-none focus:border-primary/60 focus:ring-4 focus:ring-primary/15"
            />
          </label>
        </div>
        <label className="mt-3 block text-[11.5px] font-medium">
          {t("Access token")} {changing && <span className="font-normal text-faint">{t("(leave empty to keep the saved one)")}</span>}
          <input
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="github_pat_..."
            autoComplete="off"
            spellCheck={false}
            className="mt-1 h-9 w-full rounded-lg border border-line bg-surface px-3 font-mono text-[11px] font-normal outline-none focus:border-primary/60 focus:ring-4 focus:ring-primary/15"
          />
        </label>
        <p className="mt-1.5 flex items-start gap-1.5 text-xs leading-relaxed text-faint">
          <LockSimple size={13} className="mt-px shrink-0" />
          {t("A fine-grained token for this one repository: Contents read-only to review, or read and write to save fixes. It's kept encrypted on the server and never shown again.")}
        </p>
        {error && (
          <p role="alert" className="mt-3 flex items-start gap-1.5 rounded-lg bg-danger-soft px-3 py-2 text-[11.5px] text-danger">
            <WarningCircle size={15} weight="fill" className="mt-px shrink-0" />
            {tText(error)}
          </p>
        )}
        <div className="mt-4 flex items-center gap-2">
          <button type="submit" disabled={!repo.trim() || (!token && !changing) || busy !== ""} className={btn.primary}>
            {busy === "connect" ? <CircleNotch size={14} className="animate-spin" /> : <GithubLogo size={14} weight="fill" />}
            {busy === "connect" ? t("Copying it in...") : changing ? t("Save") : t("Connect")}
          </button>
          {changing && (
            <button type="button" onClick={() => setEditing(false)} className={btn.ghost}>
              {t("Cancel")}
            </button>
          )}
        </div>
      </form>
    );
  }

  return (
    <div className={card}>
      {/* The repository gets the full width; its actions sit in the footer, so nothing squeezes the name. */}
      <div className="flex items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-ink text-white">
          <GithubLogo size={18} weight="fill" />
        </span>
        <div className="min-w-0 flex-1">
          <a
            href={info.url ?? undefined}
            target="_blank"
            rel="noreferrer"
            title={info.repo ?? undefined}
            className="block truncate text-sm font-semibold hover:underline"
          >
            {info.repo}
          </a>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <GitBranch size={12} /> {info.branch}
            </span>
            {info.last_commit && <span className="font-mono text-faint">{info.last_commit}</span>}
            <span className={info.can_push ? "text-emerald-700" : ""}>{info.can_push ? t("Can save back") : t("Read-only")}</span>
          </p>
        </div>
        {!statusOnly && (
          <button
            type="button"
            onClick={() => window.confirm(t("Disconnect the repository? Stackee forgets its token and removes its copy.")) && act("disconnect")}
            disabled={busy !== "" || info.change_count > 0}
            title={info.change_count ? t("Save the changes first") : t("Disconnect")}
            aria-label={t("Disconnect")}
            className="grid size-8 shrink-0 place-items-center rounded-md text-faint transition hover:bg-danger-soft hover:text-danger disabled:opacity-40"
          >
            {busy === "disconnect" ? <CircleNotch size={14} className="animate-spin" /> : <LinkBreak size={14} />}
          </button>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line pt-3">
        <span
          title={info.pulled_at ? t("Updated {when}", { when: when(info.pulled_at) }) : undefined}
          className={`min-w-0 flex-1 truncate text-xs ${info.change_count ? "font-medium text-amber-700" : "text-muted-foreground"}`}
        >
          {!info.cloned
            ? t("Copied before the next run")
            : info.change_count
              ? info.change_count === 1
                ? t("1 change not saved")
                : t("{n} changes not saved", { n: info.change_count })
              : t("Up to date")}
        </span>
        {!statusOnly && (
          <span className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => act("pull")}
              disabled={busy !== ""}
              title={info.change_count ? t("Bring in GitHub's newer changes, keeping the changes that wait to be saved") : t("Bring the copy up to date with GitHub")}
              className={btn.line}
            >
              {busy === "pull" ? <CircleNotch size={14} className="animate-spin" /> : <ArrowsClockwise size={14} />}
              {t("Update")}
            </button>
            <button type="button" onClick={() => setEditing(true)} disabled={busy !== ""} className={btn.ghost}>
              {t("Change")}
            </button>
          </span>
        )}
      </div>
      {info.can_push && (
        <div className="mt-3 border-t border-line pt-3">
          {statusOnly ? (
            <p className="text-xs text-muted-foreground">{t((MODES.find((m) => m.mode === info.save_mode) ?? MODES[0]).hint, { branch: info.branch ?? t("the branch") })}</p>
          ) : (
            <>
              <p className="mb-1.5 text-[11px] font-medium text-muted-foreground">{t("When you approve its work, save it to GitHub as")}</p>
              <div role="radiogroup" aria-label={t("How changes go back to GitHub")} className="flex w-full rounded-lg bg-surface-2 p-0.5">
                {MODES.map((m) => (
                  <button
                    key={m.mode}
                    type="button"
                    role="radio"
                    aria-checked={info.save_mode === m.mode}
                    disabled={busy !== ""}
                    onClick={() => info.save_mode !== m.mode && pickMode(m.mode)}
                    className={`min-w-0 flex-1 truncate rounded-md px-2 py-1.5 text-xs font-medium transition ${
                      info.save_mode === m.mode ? "bg-surface text-ink shadow-xs" : "text-muted-foreground hover:text-ink"
                    }`}
                  >
                    {t(m.label, { branch: info.branch ?? t("branch") })}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">{t((MODES.find((m) => m.mode === info.save_mode) ?? MODES[0]).hint, { branch: info.branch ?? t("the branch") })}</p>
            </>
          )}
        </div>
      )}
      {info.pushed_at && (
        <p className="mt-1.5 text-[10px] text-faint">
          {t("Last saved to GitHub {when}", { when: when(info.pushed_at) })}
          {info.last_pr_url && (
            <>
              {" · "}
              <a href={info.last_pr_url} target="_blank" rel="noreferrer" className="font-medium text-ink hover:underline">
                {info.last_pr_url.includes("/pull/") ? t("Open the pull request") : t("Open the branch")}
              </a>
            </>
          )}
        </p>
      )}
      {!compact && info.change_count > 0 && (
        <ul className="mt-2 max-h-36 overflow-y-auto rounded-lg bg-surface-2/70 px-3 py-2 font-mono text-[10px] leading-5 text-muted-foreground">
          {info.changes.map((line) => (
            <li key={line} className="truncate">
              {line}
            </li>
          ))}
        </ul>
      )}
      {(error || info.last_error) && (
        <p role="alert" className="mt-3 flex items-start gap-1.5 rounded-lg bg-danger-soft px-3 py-2 text-[11.5px] text-danger">
          <WarningCircle size={15} weight="fill" className="mt-px shrink-0" />
          {tText(error || info.last_error || "")}
        </p>
      )}
    </div>
  );
}
