"use client";

import {
  ArrowCounterClockwise,
  Browser,
  CaretDown,
  CheckCircle,
  CircleNotch,
  DownloadSimple,
  FileText,
  GithubLogo,
  ImageSquare,
  Kanban,
  SealCheck,
  Sparkle,
  WarningCircle,
} from "@phosphor-icons/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import ChatColumn from "@/components/stage/ChatColumn";
import StageLayout from "@/components/stage/StageLayout";
import { ChatGreeting } from "@/components/stage/StartPanel";
import { AGENT_ICONS, type CustomAgent, customLook } from "@/components/team/agents";
import { ChatFace } from "@/components/stage/ChatColumn";
import { useSearchParams } from "next/navigation";
import { Badge, btn } from "@/components/ui/kit";
import { api, type BotArtifact, type BotImage, type BotItem, type StageInfo } from "@/lib/api";
import { useStageRun } from "@/lib/useStageRun";
import { useT, useTText } from "@/lib/i18n";
import LiveBrowser, { useBotBrowser } from "./LiveBrowser";
import ServerAsks from "@/components/server/ServerAsks";
import SendAsks from "@/components/v2/SendAsks";
import RepoConnect from "./RepoConnect";

// "Open{status}" (filled with nothing) shows as "Open": its own key, apart from the verb "Open" elsewhere.
const STATUS_LABEL: Record<BotItem["status"], string> = { open: "Open{status}", doing: "In progress", done: "Done", wont_do: "Won't do" };
const STATUS_TONE: Record<BotItem["status"], "amber" | "blue" | "green" | "gray"> = {
  open: "amber",
  doing: "blue",
  done: "green",
  wont_do: "gray",
};
const PRIORITY_DOT: Record<BotItem["priority"], string> = { high: "bg-red-500", medium: "bg-amber-400", low: "bg-slate-300" };
const PRIORITY_RANK: Record<BotItem["priority"], number> = { high: 0, medium: 1, low: 2 };
const STATUS_RANK: Record<BotItem["status"], number> = { open: 0, doing: 1, done: 2, wont_do: 3 };

/**
 * The page of a bot the owner made: its chat, and what it produced (its report, its task board, and
 * the GitHub repository it works on), to read, approve and download.
 */
export default function CustomBotStage({
  projectId,
  stage,
  activeRunId,
  onStageChange,
}: {
  projectId: string;
  stage: StageInfo;
  activeRunId: string | null;
  onStageChange: () => void;
}) {
  const t = useT();
  const key = stage.key;
  const [artifact, setArtifact] = useState<BotArtifact | null>(null);
  const [me, setMe] = useState<CustomAgent | null>(null);
  const [busy, setBusy] = useState(false);
  const loadArtifact = useCallback(() => {
    api
      .getBotArtifact(projectId, key)
      .then(setArtifact)
      .catch(() => undefined);
  }, [projectId, key]);
  useEffect(loadArtifact, [loadArtifact]);
  useEffect(() => {
    api
      .getTeamLayout(projectId)
      .then((saved) => {
        const list = (saved.view?.custom as CustomAgent[] | undefined) ?? [];
        setMe(list.find((c) => c.id === key) ?? null);
      })
      .catch(() => undefined);
  }, [projectId, key]);

  const run = useStageRun({ projectId, stageKey: key, activeRunId, onArtifactChange: loadArtifact, onDone: onStageChange });
  const approved = stage.status === "approved";
  const name = me?.name || stage.title || t("Your bot");
  // On /v2 (box=pill) its chat shows its own face, as the screen around it does.
  const pill = useSearchParams().get("box") === "pill";
  const face = pill && me ? customLook(me) : null;
  const BotIcon = (me && AGENT_ICONS[me.icon]) || Sparkle;

  async function act(action: "approve" | "reopen") {
    setBusy(true);
    run.setError(null);
    try {
      await (action === "approve" ? api.approve(projectId, key) : api.reopen(projectId, key));
      loadArtifact();
      onStageChange();
    } catch (e) {
      run.setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <StageLayout
      chatBusy={run.running}
      panelLabel={t("Work")}
      panelIcon={Kanban}
      wide
      chat={
        <ChatFace.Provider value={face}>
        <ChatColumn
          projectId={projectId}
          title={name}
          subtitle={me?.does ? t("Your bot: {does}", { does: me.does }) : t("A bot you made. The lead hands it work; you can talk to it here too.")}
          messages={run.messages}
          live={run.live}
          queued={run.queued}
          onUnqueue={run.unqueue}
          error={run.error}
          approved={approved}
          placeholder={t("Tell {name} what to do, or answer its questions...", { name })}
          onSend={(text, files) => run.send(text, files)}
          onStop={run.stop}
          stopping={run.stopping}
          notice={
            <>
              {artifact?.tools.server && (
                <div className="mb-2 empty:hidden">
                  <ServerAsks project_id={projectId} bot={key} />
                </div>
              )}
              <div className="mb-2 empty:hidden">
                <SendAsks project_id={projectId} bot={key} />
              </div>
            </>
          }
          emptyState={
            <ChatGreeting title={t("{name} is ready", { name })}>
              {key === "agent-solo"
                ? t("It runs on its own, without a team: tell it what to do here. It keeps a report and a task board, which you can download.")
                : t("The Stackee lead hands it work along the lines you drew on the team. You can also write to it here. It keeps a report and a task board on the right, which you can download.")}
            </ChatGreeting>
          }
        />
        </ChatFace.Provider>
      }
      panel={
        <WorkPanel
          projectId={projectId}
          botKey={key}
          name={name}
          color={me?.color ?? "#5b6cff"}
          icon={<BotIcon size={18} weight="fill" />}
          artifact={artifact}
          approved={approved}
          approvedAt={stage.approved_at}
          running={run.running}
          busy={busy}
          onApprove={() => act("approve")}
          onReopen={() => act("reopen")}
          onRepo={loadArtifact}
        />
      }
    />
  );
}

function WorkPanel({
  projectId,
  botKey,
  name,
  color,
  icon,
  artifact,
  approved,
  approvedAt,
  running,
  busy,
  onApprove,
  onReopen,
  onRepo,
}: {
  projectId: string;
  botKey: string;
  name: string;
  color: string;
  icon: React.ReactNode;
  artifact: BotArtifact | null;
  approved: boolean;
  approvedAt: string | null;
  running: boolean;
  busy: boolean;
  onApprove: () => void;
  onReopen: () => void;
  onRepo: () => void;
}) {
  const t = useT();
  const tText = useTText();
  const [tab, setTab] = useState<"board" | "report" | "images" | "browser">("board");
  const images = artifact?.images ?? [];
  // Its browser ("Use a browser"): watched live, and opened by itself when the bot hands it over.
  const browser = useBotBrowser(projectId, botKey, Boolean(artifact?.tools.browser));
  const askId = browser.status?.ask?.id;
  useEffect(() => {
    if (askId) setTab("browser");
  }, [askId]);
  useEffect(() => {
    if (running && browser.status?.open && artifact && !artifact.items.length && !artifact.report && !images.length) setTab("browser");
  }, [running, browser.status?.open, artifact, images.length]);
  const has = Boolean(artifact && (artifact.items.length || artifact.report || images.length));
  // Open where its work is: its images (an image bot), else its report when its board is empty.
  const newest = images[0]?.file;
  useEffect(() => {
    if (!artifact) return;
    if (newest) setTab((current) => (current === "board" && !artifact.items.length ? "images" : current));
    else if (!artifact.items.length && artifact.report) setTab("report");
  }, [artifact, newest]);

  if (!artifact)
    return (
      <div className="h-full animate-pulse bg-surface p-6">
        <div className="h-20 rounded-xl bg-surface-2" />
        <div className="mt-4 h-64 rounded-xl bg-surface-2" />
      </div>
    );

  const canApprove = artifact.approvable ?? artifact.ready;
  const pushCommits = artifact.push?.grouped ? (artifact.push.commits ?? []) : [];
  const state = approved
    ? { label: t("Approved"), tone: "green" as const }
    : running
      ? { label: t("Working"), tone: "blue" as const }
      : canApprove
        ? { label: t("Ready for review"), tone: "amber" as const }
        : has
          ? { label: t("Draft"), tone: "gray" as const }
          : { label: t("No work yet"), tone: "gray" as const };

  return (
    <div className="h-full overflow-y-auto border-l border-line bg-surface">
      <div className="mx-auto max-w-[880px] px-5 pb-12 pt-5 md:px-7">
        {/* What it made, and what's next */}
        <div className="flex flex-wrap items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl text-white" style={{ background: color }}>
            {icon}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[13px] font-semibold">{t("{name}'s work", { name })}</h2>
              <Badge tone={state.tone} pulse={state.tone === "blue"}>
                {state.label}
              </Badge>
            </div>
            <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
              {artifact.summary ||
                (has ? t("Its report and task board are below.") : t("When {name} finishes a task, its report and task board show here.", { name }))}
            </p>
            {approved && approvedAt && (
              <p className="mt-1 text-xs text-faint">{t("Approved {when}", { when: new Date(/(Z|[+-]\d\d:?\d\d)$/.test(approvedAt) ? approvedAt : `${approvedAt}Z`).toLocaleString() })}</p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {approved ? (
              <button type="button" onClick={onReopen} disabled={busy || running} className={btn.secondary}>
                <ArrowCounterClockwise size={14} /> {t("Reopen")}
              </button>
            ) : (
              <button type="button" onClick={onApprove} disabled={!canApprove || busy || running} className={btn.primary}
                title={canApprove ? undefined : t("It hasn't finished a task yet")}>
                {busy ? <CircleNotch size={14} className="animate-spin" /> : <SealCheck size={14} weight="bold" />}
                {artifact.push ? t("Approve and save to GitHub") : t("Approve")}
              </button>
            )}
          </div>
        </div>

        {artifact.push && !approved && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-[11.5px] text-amber-950">
            <p className="flex items-center gap-1.5 font-semibold">
              <GithubLogo size={15} weight="fill" />
              {pushCommits.length > 1
                ? t("Ready to save to GitHub as {n} commits", { n: pushCommits.length })
                : t("Ready to save to GitHub: “{message}”", { message: artifact.push.message })}
            </p>
            {pushCommits.length > 1 && (
              <ol className="mt-2 space-y-1.5">
                {pushCommits.map((c, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="mt-px w-4 shrink-0 text-right font-semibold tabular-nums text-amber-800">{i + 1}.</span>
                    <span className="min-w-0">
                      <span className="font-medium">{c.message}</span>
                      <span className="block truncate font-mono text-[10px] text-amber-800" title={c.files.join("\n")}>
                        {c.files.join(", ")}
                      </span>
                    </span>
                  </li>
                ))}
              </ol>
            )}
            {artifact.push.summary && <p className="mt-2 whitespace-pre-line leading-relaxed">{artifact.push.summary}</p>}
            <p className="mt-1.5 text-xs text-amber-800">
              {pushCommits.length > 1
                ? t("Nothing is saved until you approve. Approving makes these commits in this order and pushes them.")
                : t("Nothing is saved until you approve. Approving commits and pushes these changes.")}
            </p>
          </div>
        )}

        {artifact.errors.length > 0 && (
          <div className="mt-4 rounded-xl bg-danger-soft px-4 py-3 text-[11.5px] text-danger">
            <p className="flex items-center gap-1.5 font-semibold">
              <WarningCircle size={15} weight="fill" /> {t("Its output has problems to fix before it can be approved")}
            </p>
            <ul className="mt-1 list-disc pl-5">
              {artifact.errors.map((e) => (
                <li key={e}>{tText(e)}</li>
              ))}
            </ul>
          </div>
        )}

        {artifact.tools.images && artifact.image_problem && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-[11.5px] text-amber-950">
            <ImageSquare size={16} weight="fill" className="mt-0.5 shrink-0" />
            <p>
              <span className="font-semibold">{t("It can't make images yet.")} </span>
              {tText(artifact.image_problem)}
            </p>
          </div>
        )}

        {artifact.tools.browser && artifact.browser_problem && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-[11.5px] text-amber-950">
            <Browser size={16} weight="fill" className="mt-0.5 shrink-0" />
            <p>
              <span className="font-semibold">{t("It can't use a browser yet.")} </span>
              {tText(artifact.browser_problem)}
            </p>
          </div>
        )}

        {artifact.tools.server && (
          <section className="mt-5">
            <ServerAsks project_id={projectId} bot={botKey} history />
          </section>
        )}

        {artifact.tools.github && (
          <section className="mt-5">
            <RepoConnect projectId={projectId} initial={artifact.repo} onChange={onRepo} statusOnly />
          </section>
        )}

        {/* The report and the task board, to read and to download */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-b border-line">
          <div className="flex gap-5" role="tablist">
            {(
              [
                ["board", "Task board", artifact.items.length],
                ["report", "Report", null],
                ...(images.length || artifact.tools.images ? ([["images", "Images", images.length]] as const) : []),
                ...(artifact.tools.browser || browser.status?.open ? ([["browser", "Browser", null]] as const) : []),
              ] as const
            ).map(([id, label, count]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={`inline-flex h-10 items-center gap-1.5 border-b-2 text-[11.5px] font-medium transition ${
                  tab === id ? "border-ink text-ink" : "border-transparent text-muted-foreground hover:text-ink"
                }`}
              >
                {id === "board" ? (
                  <Kanban size={15} />
                ) : id === "images" ? (
                  <ImageSquare size={15} />
                ) : id === "browser" ? (
                  <Browser size={15} />
                ) : (
                  <FileText size={15} />
                )}
                {t(label)}
                {id === "browser" && browser.status?.ask ? (
                  <span className="size-2 rounded-full bg-amber-500" aria-label={t("Waiting for you")} />
                ) : id === "browser" && running && browser.status?.open ? (
                  <span className="size-2 animate-pulse rounded-full bg-blue-500" aria-label={t("In use")} />
                ) : null}
                {count ? <span className="rounded-full bg-surface-2 px-1.5 text-[10px] text-muted-foreground">{count}</span> : null}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1 pb-1.5">
            <a
              href={api.botDownloadUrl(projectId, botKey, "report")}
              className={`${btn.ghost} ${artifact.report ? "" : "pointer-events-none opacity-40"}`}
              aria-disabled={!artifact.report}
              download
            >
              <DownloadSimple size={14} /> {t("Report (.md)")}
            </a>
            <a
              href={api.botDownloadUrl(projectId, botKey, "board")}
              className={`${btn.ghost} ${artifact.items.length ? "" : "pointer-events-none opacity-40"}`}
              aria-disabled={!artifact.items.length}
              download
            >
              <DownloadSimple size={14} /> {t("Task board (.json)")}
            </a>
          </div>
        </div>

        {tab === "browser" ? (
          <LiveBrowser projectId={projectId} botKey={botKey} name={name} status={browser.status} reload={browser.reload} />
        ) : tab === "images" ? (
          <Gallery projectId={projectId} botKey={botKey} images={images} name={name} />
        ) : tab === "board" ? (
          <Board items={artifact.items} counts={artifact.counts} />
        ) : artifact.report ? (
          <article className="prose-doc mt-5 text-[12px]">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                // Its report shows the images it made by their path in its folder (images/<file>.png),
                // and the screenshots it took with its browser (browser/<file>.png).
                img: ({ src, alt }) => {
                  const shot = typeof src === "string" ? /(?:^|\/)browser\/([^/?#]+\.(?:png|jpe?g))$/.exec(src)?.[1] : undefined;
                  if (shot)
                    // eslint-disable-next-line @next/next/no-img-element -- served by the backend
                    return <img src={api.botBrowserFileUrl(projectId, botKey, decodeURIComponent(shot))} alt={alt ?? ""} className="max-w-full rounded-lg border border-line" />;
                  const file = typeof src === "string" ? /(?:^|\/)images\/([^/?#]+\.(?:png|jpe?g|webp))$/.exec(src)?.[1] : undefined;
                  const name = file ? decodeURIComponent(file) : "";
                  const version = images.find((i) => i.file === name)?.version;
                  // eslint-disable-next-line @next/next/no-img-element -- served by the backend
                  return <img src={file ? api.botImageUrl(projectId, botKey, name, false, version) : (src as string)} alt={alt ?? ""} className="max-w-full rounded-lg border border-line" />;
                },
              }}
            >
              {artifact.report}
            </ReactMarkdown>
          </article>
        ) : (
          <Empty text={t("{name} hasn't written a report yet.", { name })} />
        )}
      </div>
    </div>
  );
}

function Board({ items, counts }: { items: BotItem[]; counts: BotArtifact["counts"] }) {
  const t = useT();
  const [filter, setFilter] = useState<"all" | BotItem["status"]>("all");
  const [open, setOpen] = useState<string | null>(null);
  const shown = useMemo(
    () =>
      items
        .filter((i) => filter === "all" || i.status === filter)
        .sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]),
    [items, filter],
  );
  if (!items.length) return <Empty text={t("Nothing on its task board yet.")} />;
  return (
    <div className="mt-4">
      <div className="flex flex-wrap gap-1.5">
        {(["all", "open", "doing", "done", "wont_do"] as const).map((f) => {
          const n = f === "all" ? items.length : counts[f] ?? 0;
          if (f !== "all" && !n) return null;
          return (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              aria-pressed={filter === f}
              className={`h-7 rounded-full border px-3 text-xs font-medium transition ${
                filter === f ? "border-ink bg-ink text-white" : "border-line bg-surface text-muted-foreground hover:text-ink"
              }`}
            >
              {f === "all" ? t("All") : t(STATUS_LABEL[f], { status: "" })} · {n}
            </button>
          );
        })}
      </div>
      <ul className="mt-3 divide-y divide-line overflow-hidden rounded-xl border border-line">
        {shown.map((item) => {
          const expanded = open === item.id;
          const more = item.details || item.steps || item.note || item.source;
          return (
            <li key={item.id} className="bg-surface">
              <button
                type="button"
                onClick={() => setOpen(expanded ? null : item.id)}
                aria-expanded={expanded}
                disabled={!more}
                className="flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-surface-2/50 disabled:cursor-default disabled:hover:bg-transparent"
              >
                <span className={`mt-1.5 size-2 shrink-0 rounded-full ${PRIORITY_DOT[item.priority]}`} title={t(`${item.priority} priority`)} />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-mono text-[10px] text-faint">{item.id}</span>
                    <span className="text-[11.5px] font-medium leading-snug">{item.title}</span>
                  </span>
                  <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                    {item.kind && <span className="capitalize">{item.kind}</span>}
                    {item.file && (
                      <span className="truncate font-mono text-[10px]">
                        {item.file}
                        {item.line ? `:${item.line}` : ""}
                      </span>
                    )}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  {item.status === "done" ? (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                      <CheckCircle size={14} weight="fill" /> {t("Done")}
                    </span>
                  ) : (
                    <Badge tone={STATUS_TONE[item.status]}>{t(STATUS_LABEL[item.status], { status: "" })}</Badge>
                  )}
                  {more && <CaretDown size={13} className={`text-faint transition ${expanded ? "rotate-180" : ""}`} />}
                </span>
              </button>
              {expanded && (
                <div className="space-y-2 px-4 pb-4 pl-9 text-[11.5px] leading-relaxed text-ink/90">
                  {item.details && <p className="whitespace-pre-line">{item.details}</p>}
                  {item.steps && (
                    <p className="whitespace-pre-line">
                      <span className="font-medium">{t("How to see it:")} </span>
                      {item.steps}
                    </p>
                  )}
                  {item.note && (
                    <p className="whitespace-pre-line">
                      <span className="font-medium">{t("Note:")} </span>
                      {item.note}
                    </p>
                  )}
                  {item.source && <p className="text-xs text-faint">{t("Follows up {source}", { source: item.source })}</p>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The images it made, newest first: each with its prompt, to open full size or download. */
function Gallery({ projectId, botKey, images, name }: { projectId: string; botKey: string; images: BotImage[]; name: string }) {
  const t = useT();
  if (!images.length) return <Empty text={t("{name} hasn't made any images yet.", { name })} />;
  return (
    <ul className="mt-4 grid gap-4 sm:grid-cols-2">
      {images.map((img) => {
        const src = api.botImageUrl(projectId, botKey, img.file, false, img.version);
        const when = img.created_at ? new Date(img.created_at) : null;
        return (
          <li key={img.file} className="overflow-hidden rounded-xl border border-line bg-surface">
            <a href={src} target="_blank" rel="noreferrer" className="block bg-surface-2" title={t("Open full size")}>
              {/* eslint-disable-next-line @next/next/no-img-element -- served by the backend, any size */}
              <img src={src} alt={img.prompt.slice(0, 120)} loading="lazy" className="aspect-square w-full object-contain" />
            </a>
            <div className="space-y-2 p-3">
              <p className="line-clamp-4 text-[11.5px] leading-snug text-ink/90" title={img.prompt}>
                {img.prompt}
              </p>
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[10px] text-faint">
                  {[img.size, img.quality && t("{quality} quality", { quality: img.quality }), img.model, when && when.toLocaleString()].filter(Boolean).join(" · ")}
                </span>
                <a href={api.botImageUrl(projectId, botKey, img.file, true, img.version)} download={img.file} className={`${btn.ghost} shrink-0`}>
                  <DownloadSimple size={14} /> PNG
                </a>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <div className="mt-6 grid place-items-center rounded-xl border border-dashed border-line-strong px-6 py-12 text-center text-[11.5px] text-muted-foreground">
      {text}
    </div>
  );
}
