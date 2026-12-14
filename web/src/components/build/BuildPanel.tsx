"use client";

import {
  ArrowClockwise,
  ArrowSquareOut,
  Browsers,
  CheckCircle,
  CircleNotch,
  Desktop,
  MinusCircle,
  XCircle,
  DeviceMobile,
  DeviceTablet,
  DownloadSimple,
  GithubLogo,
  Hammer,
  Play,
  Stop,
  Warning,
  WifiSlash,
} from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import GitHubConnect from "@/components/build/GitHubConnect";
import ApprovalBar from "@/components/stage/ApprovalBar";
import EmptyCard from "@/components/stage/EmptyCard";
import { useT } from "@/lib/i18n";
import { usePreviewAccess } from "@/lib/usePreviewAccess";
import { api, type BuildArtifact, type BuildCheck, type BuildPage, type BuildPiece, type FeatureTests, type GitHubInfo, type PreviewInfo, apiAddress, apiLabel, previewAddress } from "@/lib/api";

type Tab = "preview" | "pages" | "summary" | "github";

const DEVICES = [
  { key: "desktop", icon: Desktop, label: "Desktop", width: "100%" },
  { key: "tablet", icon: DeviceTablet, label: "Tablet", width: "768px" },
  { key: "phone", icon: DeviceMobile, label: "Phone", width: "390px" },
] as const;

export default function BuildPanel({
  projectId,
  artifact,
  approved,
  approvedAt,
  running,
  busy,
  github,
  onGitHubChange,
  onApprove,
  onReopen,
}: {
  projectId: string;
  artifact: BuildArtifact | null;
  approved: boolean;
  approvedAt: string | null;
  running: boolean;
  busy: boolean;
  github: GitHubInfo | null;
  onGitHubChange: (github: GitHubInfo | null) => void;
  onApprove: () => void;
  onReopen: () => void;
}) {
  const t = useT();
  const [tab, setTab] = useState<Tab>("preview");
  const [preview, setPreview] = useState<PreviewInfo | null>(artifact?.preview ?? null);
  const [path, setPath] = useState("/");
  const [device, setDevice] = useState<(typeof DEVICES)[number]>(DEVICES[0]);
  const [frameKey, setFrameKey] = useState(0);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const pages = artifact?.pages ?? [];
  const done = pages.filter((p) => p.status === "done").length;

  const refreshPreview = useCallback(() => {
    api
      .getPreview(projectId)
      .then(setPreview)
      // Stackee's server isn't answering: say so instead of showing a stale "Live".
      .catch(() => setPreview({ status: "offline", url: null, log: [] }));
  }, [projectId]);

  // Keep the status honest: follow it closely while it starts, and keep checking it runs.
  const waiting = preview?.status === "installing" || preview?.status === "building" || preview?.status === "starting";
  useEffect(() => {
    const timer = window.setInterval(refreshPreview, waiting ? 2000 : 8000);
    return () => window.clearInterval(timer);
  }, [waiting, refreshPreview]);
  useEffect(() => {
    if (artifact) setPreview(artifact.preview);
  }, [artifact]);

  const startPreview = useCallback(async () => {
    setPreviewError(null);
    try {
      setPreview(await api.startPreview(projectId));
    } catch (e) {
      setPreviewError((e as Error).message);
    }
  }, [projectId]);

  // Once packages are installed, keep a preview running while the owner is on this step.
  const canStart = !!artifact?.installed;
  useEffect(() => {
    if (canStart && preview?.status === "stopped") startPreview();
  }, [canStart, preview?.status, startPreview]);

  async function stopPreview() {
    setPreview(await api.stopPreview(projectId));
  }

  function open(page: BuildPage) {
    setPath(page.preview);
    setTab("preview");
    setFrameKey((n) => n + 1);
  }

  const tabs: {
    key: Tab;
    label: string;
    badge?: string;
    icon?: typeof GithubLogo;
  }[] = [
    { key: "preview", label: t("Preview") },
    {
      key: "pages",
      label: t("Pages"),
      badge: pages.length ? `${done}/${pages.length}` : undefined,
    },
    { key: "summary", label: t("Summary") },
    { key: "github", label: "GitHub", icon: GithubLogo },
  ];

  return (
    <section className="flex h-full min-h-0 w-full flex-col border-line bg-surface lg:border-l">
      <header className="flex flex-wrap items-center justify-between gap-3 px-6 pb-3 pt-5">
        <div className="flex items-center gap-2.5">
          <h2 className="font-display text-lg font-bold tracking-tight">{t("Your website")}</h2>
          {running && <span className="text-xs text-accent-foreground">{t("building...")}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <nav className="flex rounded-xl bg-surface-2 p-1" aria-label={t("Website views")}>
            {tabs.map((item) => (
              <button
                key={item.key}
                onClick={() => setTab(item.key)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  tab === item.key ? "bg-surface text-ink shadow-sm" : "text-muted-foreground hover:text-ink"
                }`}
              >
                {item.icon && <item.icon size={13} weight="fill" />}
                {item.label}
                {item.badge && (
                  <span className="rounded-full bg-accent px-1.5 text-[10px] text-accent-foreground">{item.badge}</span>
                )}
                {item.key === "github" && github && <span className="size-1.5 rounded-full bg-emerald-500" />}
              </button>
            ))}
          </nav>
          {/* Only once there is code to take away, and not halfway through a build. */}
          {artifact?.exists && !running && (
            <a
              href={api.downloadUrl(projectId)}
              title={t("Download the website's code and your plan as a zip file")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-line-strong bg-surface px-3 py-2 text-xs font-semibold transition hover:border-primary hover:text-accent-foreground active:scale-[0.98]"
            >
              <DownloadSimple size={13} weight="bold" />
              {t("Download code")}
            </a>
          )}
        </div>
      </header>

      {!github && tab !== "github" && (
        <div className="mx-6 mb-3 flex items-center gap-3 rounded-xl border border-amber-200/80 bg-amber-50 px-3.5 py-2 text-sm text-amber-950">
          <GithubLogo size={16} weight="fill" className="shrink-0" />
          <span className="min-w-0 flex-1">
            {t("Your code isn't saved to GitHub yet. You'll need it to put the website online.")}
          </span>
          <button
            onClick={() => setTab("github")}
            className="shrink-0 font-semibold text-amber-900 underline-offset-2 hover:underline"
          >
            {t("Connect")}
          </button>
        </div>
      )}

      <div className="@container flex min-h-0 flex-1 flex-col overflow-y-auto px-6 pb-6">
        {artifact === null ? (
          <div className="h-full min-h-[420px] animate-pulse rounded-3xl bg-surface-2" aria-label={t("Loading")} />
        ) : tab === "preview" ? (
          <PreviewView
            artifact={artifact}
            preview={preview}
            path={path}
            device={device}
            frameKey={frameKey}
            error={previewError}
            running={running}
            onPath={(p) => {
              setPath(p);
              setFrameKey((n) => n + 1);
            }}
            onDevice={setDevice}
            onReload={() => setFrameKey((n) => n + 1)}
            onStart={startPreview}
            onStop={stopPreview}
          />
        ) : tab === "pages" ? (
          <PagesView projectId={projectId} pages={pages} check={artifact.check} features={artifact.features} pieces={artifact.pieces} running={running} onOpen={open} />
        ) : tab === "summary" ? (
          <SummaryView artifact={artifact} />
        ) : (
          <div className="mx-auto w-full max-w-2xl pt-2">
            <GitHubConnect projectId={projectId} github={github} onChange={onGitHubChange} canPush={!running} />
          </div>
        )}
      </div>

      <ApprovalBar
        approved={approved}
        approvedAt={approvedAt}
        ready={artifact?.ready ?? false}
        openCount={artifact?.open_questions.length ?? 0}
        running={running}
        busy={busy}
        approveLabel={t("Approve website")}
        approvedLabel={t("Website approved")}
        readyHint={t("Approving unlocks putting your website online.")}
        draftHint={
          pages.length
            ? t("Stackee is building your website ({done} of {total} pages done).", { done, total: pages.length })
            : t("Stackee lists every page first, then builds them one by one.")
        }
        onApprove={onApprove}
        onReopen={onReopen}
      />
    </section>
  );
}

function PreviewView({
  artifact,
  preview,
  path,
  device,
  frameKey,
  error,
  running,
  onPath,
  onDevice,
  onReload,
  onStart,
  onStop,
}: {
  artifact: BuildArtifact;
  preview: PreviewInfo | null;
  path: string;
  device: (typeof DEVICES)[number];
  frameKey: number;
  error: string | null;
  running: boolean;
  onPath: (path: string) => void;
  onDevice: (device: (typeof DEVICES)[number]) => void;
  onReload: () => void;
  onStart: () => void;
  onStop: () => void;
}) {
  const t = useT();
  const status = preview?.status ?? "stopped";
  const previewAccess = usePreviewAccess();
  const donePages = artifact.pages.filter((p) => p.status === "done");

  if (!artifact.installed) {
    return (
      <EmptyCard
        icon={Hammer}
        title={running ? t("Stackee is setting up your website...") : t("Your website appears here")}
        text={t("Once the first pages are built, you can click through your real website here while Stackee works on the rest.")}
      />
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <select
            value={path}
            onChange={(e) => onPath(e.target.value)}
            aria-label={t("Page to show")}
            className="max-w-[16rem] rounded-lg border border-line-strong bg-surface px-2.5 py-1.5 text-xs font-medium outline-none focus:border-primary"
          >
            {!donePages.some((p) => p.preview === path) && <option value={path}>{path}</option>}
            {donePages.map((p) => (
              <option key={p.path} value={p.preview}>
                {p.name}
              </option>
            ))}
          </select>
          <span
            title={
              preview?.mode === "production"
                ? t("The finished website, built exactly as it will be online.")
                : t("The website as Stackee builds it: changes show at once.")
            }
          >
            <StatusChip status={status} mode={preview?.mode} />
          </span>
        </div>
        <div className="flex items-center gap-1">
          {DEVICES.map((d) => (
            <button
              key={d.key}
              onClick={() => onDevice(d)}
              aria-label={t(d.label)}
              aria-pressed={device.key === d.key}
              className={`grid size-8 place-items-center rounded-lg transition ${
                device.key === d.key ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-surface-2"
              }`}
            >
              <d.icon size={16} />
            </button>
          ))}
          <span className="mx-1 h-5 w-px bg-line" />
          {status === "running" ? (
            <>
              <button
                onClick={onReload}
                aria-label={t("Reload")}
                className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-surface-2"
              >
                <ArrowClockwise size={16} />
              </button>
              <a
                href={preview?.url ? previewAddress(preview.url, path, previewAccess) : undefined}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t("Open in a new tab")}
                className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-surface-2"
              >
                <ArrowSquareOut size={16} />
              </a>
              <button
                onClick={onStop}
                aria-label={t("Stop the preview")}
                className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-surface-2"
              >
                <Stop size={16} />
              </button>
            </>
          ) : (
            status !== "installing" &&
            status !== "building" &&
            status !== "starting" && (
              <button
                onClick={onStart}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary/90"
              >
                <Play size={13} weight="fill" /> {t("Start preview")}
              </button>
            )
          )}
        </div>
      </div>

      {/* "UI + dedicated API": the API answers on its own address too; its docs let the owner try each call. */}
      {status === "running" && preview?.api_url && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-line bg-surface px-3 py-2 text-xs">
          <span className="font-semibold text-ink">API</span>
          <a href={apiAddress(preview.api_url, "/", previewAccess)} target="_blank" rel="noopener noreferrer" className="font-mono text-muted-foreground hover:text-primary">
            {apiLabel(preview.api_url, previewAccess)}
          </a>
          <a
            href={apiAddress(preview.api_url, "/docs", previewAccess)}
            target="_blank"
            rel="noopener noreferrer"
            className="ml-auto inline-flex items-center gap-1 font-medium text-primary hover:underline"
          >
            {t("Try it in the API docs")} <ArrowSquareOut size={12} />
          </a>
        </div>
      )}

      {error && <p className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}

      <div className="relative min-h-[520px] flex-1 overflow-hidden rounded-2xl border border-line bg-surface-2">
        {status === "running" && preview?.url ? (
          <div
            className="mx-auto h-full transition-[width] duration-300"
            style={{ width: device.width, maxWidth: "100%" }}
          >
            <iframe
              key={frameKey}
              src={previewAddress(preview.url, path, previewAccess)}
              title={t("Your website")}
              className="h-full w-full bg-white"
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
            />
          </div>
        ) : (
          <div className="grid h-full place-items-center p-8 text-center">
            <div className="max-w-sm">
              {status === "installing" || status === "building" || status === "starting" ? (
                <>
                  <CircleNotch size={28} className="mx-auto animate-spin text-primary" />
                  <p className="mt-3 font-semibold">
                    {status === "installing"
                      ? t("Getting your website ready...")
                      : status === "building"
                        ? t("Preparing the final version...")
                        : t("Starting your website...")}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {status === "building"
                      ? t("The website is finished, so the preview now shows the final version: exactly what goes online. This takes 1 to 3 minutes.")
                      : t("The first start takes up to a minute.")}
                  </p>
                </>
              ) : status === "offline" ? (
                <>
                  <WifiSlash size={28} weight="duotone" className="mx-auto text-amber-500" />
                  <p className="mt-3 font-semibold">{t("Stackee isn't reachable")}</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {t("Your website is safe. The preview comes back on its own once Stackee is running again.")}
                  </p>
                </>
              ) : status === "failed" ? (
                <>
                  <Warning size={28} weight="fill" className="mx-auto text-amber-500" />
                  <p className="mt-3 font-semibold">{t("The preview didn't start")}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{t("Ask Stackee to fix it, or try again.")}</p>
                  {preview?.log.length ? (
                    <pre className="mt-3 max-h-40 overflow-auto rounded-xl bg-surface p-3 text-left text-[10px] text-muted-foreground">
                      {preview.log.slice(-12).join("\n")}
                    </pre>
                  ) : null}
                </>
              ) : (
                <>
                  <Browsers size={28} weight="duotone" className="mx-auto text-primary" />
                  <p className="mt-3 font-semibold">{t("The preview is stopped")}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{t("Start it to click through your website.")}</p>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function StatusChip({ status, mode }: { status: PreviewInfo["status"]; mode?: PreviewInfo["mode"] }) {
  const t = useT();
  const label = {
    // The finished site runs as its production build: what the owner sees is what goes online.
    running: mode === "production" ? "Final version" : "Live",
    installing: "Getting ready",
    building: "Preparing final version",
    starting: "Starting",
    stopped: "Stopped",
    failed: "Not running",
    offline: "Offline",
  }[status];
  const color =
    status === "running"
      ? "bg-emerald-50 text-emerald-700"
      : status === "failed" || status === "offline"
        ? "bg-danger-soft text-danger"
        : "bg-surface-2 text-muted-foreground";
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold ${color}`}>
      <span className={`size-1.5 rounded-full ${status === "running" ? "bg-emerald-500" : "bg-current opacity-60"}`} />
      {t(label)}
    </span>
  );
}

function PagesView({
  projectId,
  pages,
  check,
  features,
  pieces,
  running,
  onOpen,
}: {
  projectId: string;
  pages: BuildPage[];
  check: BuildCheck | null;
  features?: FeatureTests | null;
  pieces?: BuildPiece[];
  running: boolean;
  onOpen: (page: BuildPage) => void;
}) {
  const t = useT();
  if (!pages.length) {
    return (
      <EmptyCard
        icon={Hammer}
        title={running ? t("Stackee is planning the build...") : t("Your pages appear here")}
        text={t("Every page of your plan, checked off as it is built, with a picture of how it looks.")}
      />
    );
  }
  const problemPages = new Set(check?.problems.map((p) => p.page) ?? []);
  return (
    <div className="space-y-4 pt-1">
      {check && <CheckSummary check={check} running={running} />}
      {features && features.results.length + features.missing.length > 0 && <FeatureSummary features={features} />}
      {pieces && pieces.length > 0 && <PiecesSummary pieces={pieces} running={running} />}
      <ul className="grid gap-3 @xl:grid-cols-2">
        {pages.map((page) => (
          <li key={page.path} className="overflow-hidden rounded-2xl border border-line bg-surface">
            <button
              onClick={() => page.status === "done" && onOpen(page)}
              disabled={page.status !== "done"}
              className="block w-full text-left disabled:cursor-default"
            >
              <div className="aspect-[16/10] overflow-hidden border-b border-line bg-surface-2">
                {page.screenshot ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`${api.previewUrl(projectId, page.screenshot)}?t=${page.screenshot_at}`}
                    alt={t("{name} page", { name: page.name })}
                    className="w-full object-cover object-top"
                  />
                ) : (
                  <div className="grid h-full place-items-center text-xs text-faint">
                    {page.status === "done"
                      ? t("Picture comes after this round")
                      : running
                        ? t("Being built...")
                        : t("Not built yet")}
                  </div>
                )}
              </div>
              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{page.name}</p>
                  <p className="truncate font-mono text-[10px] text-faint">{page.path}</p>
                </div>
                {page.status === "done" && problemPages.has(page.path) ? (
                  <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-amber-700">
                    <Warning size={14} weight="fill" /> {t("Needs a fix")}
                  </span>
                ) : page.status === "done" ? (
                  <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-emerald-600">
                    <CheckCircle size={14} weight="fill" /> {t("Built")}
                  </span>
                ) : (
                  <span className="shrink-0 text-xs text-faint">{t("To do")}</span>
                )}
              </div>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function CheckSummary({ check, running }: { check: BuildCheck; running: boolean }) {
  const t = useT();
  if (check.ok) {
    return (
      <p className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-900">
        <CheckCircle size={16} weight="fill" className="mt-0.5 shrink-0 text-emerald-600" />
        {check.final
          ? check.api
            ? t("Final test passed: Stackee built the finished website the way it will run online and tested every page and all {n} API addresses, logged out and with each test account.", { n: check.api })
            : t("Final test passed: Stackee built the finished website the way it will run online and tested every page, logged out and with each test account.")
          : t("Stackee tested every finished page: each one opened without errors, logged out and with each test account.")}
      </p>
    );
  }
  const shown = check.problems.slice(0, 4);
  return (
    <div className="rounded-xl border border-amber-200/80 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-950">
      <p className="flex items-start gap-2 font-semibold">
        <Warning size={16} weight="fill" className="mt-0.5 shrink-0 text-amber-600" />
        {running
          ? check.problems.length === 1
            ? t("Stackee's test found 1 problem and is fixing it.")
            : t("Stackee's test found {n} problems and is fixing them.", { n: check.problems.length })
          : check.problems.length === 1
            ? t("Stackee's test found 1 problem. Ask Stackee to fix it.")
            : t("Stackee's test found {n} problems. Ask Stackee to fix them.", { n: check.problems.length })}
      </p>
      <ul className="mt-1.5 space-y-1 pl-6 text-[11.5px] text-amber-900">
        {shown.map((p, i) => (
          <li key={i} className="truncate">
            <span className="font-medium">{p.page || t("Website")}</span>: {p.problem.split("\n")[0]}
          </li>
        ))}
        {check.problems.length > shown.length && <li>{t("and {n} more", { n: check.problems.length - shown.length })}</li>}
      </ul>
    </div>
  );
}

/** Each feature of the plan and whether its test proved it works (passed), showed it doesn't (failed), or
 *  couldn't be tried here (a real email, the owner's own AI key). */
/** The build's small pieces, in build order: each one passes only after its own checks ran. */
function PiecesSummary({ pieces, running }: { pieces: BuildPiece[]; running: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const passed = pieces.filter((p) => p.passes).length;
  const next = pieces.find((p) => !p.passes);
  const all = passed === pieces.length;
  return (
    <div className="rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-start gap-2 text-left font-semibold text-ink">
        {all ? <CheckCircle size={16} weight="fill" className="mt-0.5 shrink-0 text-emerald-600" />
          : <Hammer size={16} className="mt-0.5 shrink-0 text-muted-foreground" />}
        <span className="min-w-0 flex-1">
          {t("Build steps: {n} of {total} done and checked", { n: passed, total: pieces.length })}
          {next && (
            <span className="font-normal text-muted-foreground">
              {" "}· {running ? t("now: {title}", { title: next.title }) : t("next: {title}", { title: next.title })}
            </span>
          )}
        </span>
        <span className="shrink-0 text-[11.5px] font-medium text-muted-foreground">{open ? t("Hide") : t("Show")}</span>
      </button>
      {open && (
        <ol className="mt-2 space-y-1.5 pl-6 text-[12px]">
          {pieces.map((p) => (
            <li key={p.id} className="flex items-start gap-1.5">
              {p.passes ? <CheckCircle size={14} weight="fill" className="mt-px shrink-0 text-emerald-600" />
                : <span className="mt-[3px] size-[10px] shrink-0 rounded-full border border-line-strong" />}
              <span className={p.passes ? "min-w-0 text-ink" : "min-w-0 text-muted-foreground"}>{p.title}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function FeatureSummary({ features }: { features: FeatureTests }) {
  const t = useT();
  const [open, setOpen] = useState(features.failed > 0 || features.missing.length > 0);
  const total = features.results.length + features.missing.length;
  const good = features.failed === 0 && features.missing.length === 0;
  const icon = {
    passed: <CheckCircle size={14} weight="fill" className="mt-px shrink-0 text-emerald-600" />,
    failed: <XCircle size={14} weight="fill" className="mt-px shrink-0 text-danger" />,
    skipped: <MinusCircle size={14} weight="fill" className="mt-px shrink-0 text-faint" />,
  };
  return (
    <div className="rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-start gap-2 text-left font-semibold text-ink">
        {good ? <CheckCircle size={16} weight="fill" className="mt-0.5 shrink-0 text-emerald-600" />
          : <Warning size={16} weight="fill" className="mt-0.5 shrink-0 text-amber-600" />}
        <span className="min-w-0 flex-1">
          {good
            ? t("Feature tests: {n} of {total} features proven to work", { n: features.passed, total })
            : t("Feature tests: {n} of {total} features not working yet", { n: features.failed + features.missing.length, total })}
          {features.skipped > 0 && (
            <span className="font-normal text-muted-foreground"> · {t("{n} can't be tried here", { n: features.skipped })}</span>
          )}
        </span>
        <span className="shrink-0 text-[11.5px] font-medium text-muted-foreground">{open ? t("Hide") : t("Show")}</span>
      </button>
      {open && (
        <ul className="mt-2 space-y-1.5 pl-6 text-[12px]">
          {features.results.map((r, i) => (
            <li key={i} className="flex items-start gap-1.5">
              {icon[r.status]}
              <span className="min-w-0">
                <span className="font-medium text-ink">{r.name || r.feature}</span>
                {r.status === "passed" && r.proves[0] && <span className="text-muted-foreground">: {r.proves.join("; ")}</span>}
                {r.status !== "passed" && r.problem && (
                  <span className={r.status === "failed" ? "text-danger" : "text-muted-foreground"}>: {r.problem.split("\n")[0]}</span>
                )}
              </span>
            </li>
          ))}
          {features.missing.map((m) => (
            <li key={m.feature} className="flex items-start gap-1.5">
              {icon.failed}
              <span className="min-w-0">
                <span className="font-medium text-ink">{m.name || m.feature}</span>
                <span className="text-danger">: {t("no test yet")}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SummaryView({ artifact }: { artifact: BuildArtifact }) {
  const t = useT();
  return (
    <div className="mx-auto w-full max-w-3xl space-y-8 pt-2">
      {artifact.test_accounts.length > 0 && (
        <section>
          <h3 className="mb-2.5 font-display text-[13px] font-bold tracking-tight">{t("Try it as each role")}</h3>
          <p className="mb-3 text-sm text-muted-foreground">
            {t("Test accounts in the preview only. They are not used once your website is online.")}
          </p>
          <ul className="divide-y divide-line border-y border-line text-sm">
            {artifact.test_accounts.map((a) => (
              <li key={a.email} className="grid gap-x-4 py-2.5 sm:grid-cols-[10rem_1fr_8rem]">
                <span className="font-medium">{a.role}</span>
                <span className="font-mono text-xs text-muted-foreground">{a.email}</span>
                <span className="font-mono text-xs text-muted-foreground">{a.password}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {artifact.markdown ? (
        <div className="prose-doc text-[13px]">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{artifact.markdown}</ReactMarkdown>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t("Stackee writes a plain summary of your website once it is built.")}</p>
      )}
    </div>
  );
}
