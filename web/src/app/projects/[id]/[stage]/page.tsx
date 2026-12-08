"use client";

import { ArrowRight, WarningCircle } from "@phosphor-icons/react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import BuildStage from "@/components/build/BuildStage";
import CustomBotStage from "@/components/bots/CustomBotStage";
import DatabaseStage from "@/components/database/DatabaseStage";
import DeployStage from "@/components/deploy/DeployStage";
import DesignStage from "@/components/design/DesignStage";
import LandingBrief from "@/components/LandingBrief";
import PlaceholderStage from "@/components/PlaceholderStage";
import ScopeStage from "@/components/ScopeStage";
import StageSidebar, { MobileStageBar } from "@/components/StageSidebar";
import { ChatFace } from "@/components/stage/ChatColumn";
import { ChatFirst, ChatOnly, OutputOnly } from "@/components/stage/StageLayout";
import { AGENTS } from "@/components/team/agents";
import { api, type ProjectDetail } from "@/lib/api";

// Each stage is its own page, so switching stages starts this component afresh. The last
// details of each project are kept here so the switch shows them at once (no loading screen),
// and are then refreshed quietly.
const lastDetail = new Map<string, ProjectDetail>();

export default function StagePage() {
  const { id, stage } = useParams<{ id: string; stage: string }>();
  const router = useRouter();
  const search = useSearchParams();
  const fromSetup = search.get("from") === "setup";
  // Opened inside the team view's side panel: no sidebar of its own, and the team view hears of changes.
  const embedded = search.get("embed") === "1";
  // Opened from the lead chat's "Review": only the bot's output, no chat beside it.
  const outputOnly = embedded && search.get("view") === "output";
  // Opened from the lead chat by clicking a bot: only its chat (the panel's Work tab shows the rest).
  const chatOnly = embedded && search.get("view") === "chat";
  // On /v2 (box=pill) the chat shows the bot's own face, as the screen around it does.
  const face = search.get("box") === "pill" ? (AGENTS[stage] ?? null) : null;
  const [detail, setDetail] = useState<ProjectDetail | null>(() => lastDetail.get(id) ?? null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    api
      .getProject(id)
      .then((d) => {
        lastDetail.set(id, d);
        setDetail(d);
        if (window.parent !== window) window.parent.postMessage({ type: "gagesite:stage-changed" }, window.location.origin);
      })
      .catch((e) => setError(e.message));
  }, [id]);

  useEffect(refresh, [refresh]);
  // A change made from inside a stage (e.g. "Only need a landing page?") that reshapes the project.
  useEffect(() => {
    window.addEventListener("gagesite:project-changed", refresh);
    return () => window.removeEventListener("gagesite:project-changed", refresh);
  }, [refresh]);
  // Notice work started elsewhere (another tab, or the lead handing this bot a task): check every
  // few seconds while visible. Inside the team view the lead starts runs often, so check sooner.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, embedded ? 3000 : 8000);
    return () => window.clearInterval(timer);
  }, [refresh, embedded]);

  if (error) {
    return (
      <main className="grid h-[100dvh] place-items-center px-4">
        <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger">{error}</p>
      </main>
    );
  }
  if (!detail) return <WorkspaceSkeleton embedded={embedded} outputOnly={outputOnly} chatOnly={chatOnly} />;

  // This stage's run: bots with no line between them run at the same time, so look through all of them.
  const runId =
    detail.active_runs?.find((r) => r.stage_key === stage)?.id ??
    (detail.active_run?.stage_key === stage ? detail.active_run.id : null);
  // A bot the owner made: its own page (chat, report, task board), outside the website's steps.
  const made = detail.bots?.find((b) => b.key === stage);
  if (made) {
    const info = { key: made.key, order: 0, title: made.name || "", description: made.does || "", implemented: true, status: made.status, approved_at: made.approved_at };
    // The sidebar: the project's own bots (after the website's steps, when its team has them too).
    const own = (detail.bots ?? []).map((b, i) => ({
      key: b.key, order: i + 1, title: b.name || "Your bot", description: b.does || "", implemented: true, status: b.status, approved_at: b.approved_at,
    }));
    const steps = (detail.website === false ? own : [...detail.stages, ...own]).map((s, i) => ({ ...s, order: i + 1 }));
    return (
      <div className="flex h-[100dvh] overflow-hidden bg-canvas">
        {!embedded && <StageSidebar projectId={id} projectName={detail.project.name} stages={steps} currentKey={stage} />}
        <main className="flex min-w-0 flex-1 flex-col">
          {!embedded && <MobileStageBar projectId={id} projectName={detail.project.name} stages={steps} currentKey={stage} />}
          <div className="min-h-0 flex-1">
            <OutputOnly.Provider value={outputOnly}>
              <ChatFirst.Provider value={embedded && !outputOnly}>
                <ChatOnly.Provider value={chatOnly}><ChatFace.Provider value={face}>
                  <CustomBotStage key={stage} projectId={id} stage={info} activeRunId={runId} onStageChange={refresh} />
                </ChatFace.Provider></ChatOnly.Provider>
              </ChatFirst.Provider>
            </OutputOnly.Provider>
          </div>
        </main>
      </div>
    );
  }
  const current = detail.stages.find((s) => s.key === stage);
  if (!current) return <p className="p-10 text-sm text-muted-foreground">Unknown stage.</p>;
  // Approving a stage unlocks the next one: take the owner straight there.
  // After approving, go to the next stage that still needs work (later ones may still be approved).
  const next = detail.stages.find((s) => s.order > current.order && s.status !== "approved");
  // A reopened earlier stage must be finished first: everything after it builds on it. Only one that
  // was started (open again): a step never started isn't in this project's pipeline (e.g. a team of
  // Scope, Build and Ship has no Database Design), and one the brief covers needs nothing either.
  const covered = new Set(detail.handled_by_brief ?? []);
  const reopenedAll =
    current.status !== "locked"
      ? detail.stages.filter((s) => s.order < current.order && s.status === "active" && !covered.has(s.key))
      : [];
  const reopened = reopenedAll[0];
  const onApproved = next
    ? () => {
        refresh();
        router.push(`/projects/${id}/${next.key}${embedded ? "?embed=1" : ""}`);
      }
    : undefined;

  // A landing page has three steps: its brief (in place of Plan, Database and UI Design),
  // Implementation and Deployment. The brief's step opens the first stage, where the brief lives.
  const landing = detail.kind === "landing";
  const navStages = landing
    ? [
        {
          ...detail.stages[0],
          title: "Landing page brief",
          description: "What the page is about, its main action and key facts.",
          status: detail.brief_needed ? ("active" as const) : ("approved" as const),
        },
        ...detail.stages.filter((s) => s.key === "04-build" || s.key === "05-deploy"),
      ].map((s, i) => ({ ...s, order: i + 1 }))
    : detail.stages;
  const navKey = landing && (stage === "02-database" || stage === "03-design") ? "01-scope" : stage;
  // The brief form stands in for the first steps of a landing page, unless the lead runs the team:
  // inside the team view (or while it works) the Scope analyst shows its chat, so the task the
  // lead gave it and its reply appear here as they happen, the same as in the lead's chat.
  const showBrief =
    landing &&
    (stage === "01-scope" || stage === "02-database" || stage === "03-design") &&
    !(stage === "01-scope" && (embedded || runId));

  return (
    <div className="flex h-[100dvh] overflow-hidden bg-canvas">
      {!embedded && (
        <StageSidebar projectId={id} projectName={detail.project.name} stages={navStages} currentKey={navKey} />
      )}
      <main className="flex min-w-0 flex-1 flex-col">
        {!embedded && (
          <MobileStageBar projectId={id} projectName={detail.project.name} stages={navStages} currentKey={navKey} />
        )}
        {reopened && stage !== "04-build" && !outputOnly && (
          <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-amber-200 bg-amber-50 px-5 py-2.5 text-sm text-amber-950">
            <WarningCircle size={18} weight="fill" className="shrink-0 text-amber-500" />
            <p className="min-w-0 flex-1">
              {/* By the bot's name, as the team screen calls it. */}
              <span className="font-semibold">{AGENTS[reopened.key]?.name ?? reopened.title}</span>&apos;s work was reopened.
              Approve it again first: this step builds on it.
            </p>
            {/* Inside the team screen the bot is one click away in its list; the old full-page step isn't. */}
            {!embedded && (
            <Link
              href={`/projects/${id}/${reopened.key}`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-amber-950"
            >
              Go to {AGENTS[reopened.key]?.name ?? reopened.title}
              <ArrowRight size={13} weight="bold" />
            </Link>
            )}
          </div>
        )}
        {fromSetup && stage === "02-database" && current.status !== "approved" && (
          <div className="flex shrink-0 items-center gap-3 border-b border-primary/20 bg-accent px-5 py-2.5 text-sm text-accent-foreground">
            <WarningCircle size={18} weight="fill" className="shrink-0 text-primary" />
            <p className="min-w-0 flex-1">
              The build setup you chose has its own API, so your website needs a database. Design it here and approve it;
              you&apos;ll then go back to Implementation.
            </p>
          </div>
        )}
        <div className="min-h-0 flex-1">
          <OutputOnly.Provider value={outputOnly}>
          <ChatFirst.Provider value={embedded && !outputOnly}>
          <ChatOnly.Provider value={chatOnly}><ChatFace.Provider value={face}>
          {showBrief ? (
            <LandingBrief
              projectId={id}
              projectName={detail.project.name}
              onDone={() => {
                refresh();
                router.push(`/projects/${id}/04-build${embedded ? "?embed=1" : ""}`);
              }}
            />
          ) : current.status !== "locked" && stage === "01-scope" ? (
            <ScopeStage
              key={stage}
              projectId={id}
              stage={current}
              activeRunId={runId}
              onStageChange={refresh}
              onApproved={onApproved}
            />
          ) : current.status !== "locked" && stage === "02-database" ? (
            <DatabaseStage
              key={stage}
              projectId={id}
              stage={current}
              activeRunId={runId}
              onStageChange={refresh}
              onApproved={onApproved}
            />
          ) : current.status !== "locked" && stage === "03-design" ? (
            <DesignStage
              key={stage}
              projectId={id}
              stage={current}
              activeRunId={runId}
              onStageChange={refresh}
              onApproved={onApproved}
            />
          ) : current.status !== "locked" && stage === "04-build" ? (
            <BuildStage
              key={stage}
              projectId={id}
              stage={current}
              activeRunId={runId}
              onStageChange={refresh}
              onApproved={onApproved}
              earlierOpen={reopenedAll.map((s) => ({ key: s.key, title: s.title }))}
            />
          ) : current.status !== "locked" && stage === "05-deploy" ? (
            <DeployStage key={stage} projectId={id} stage={current} activeRunId={runId} onStageChange={refresh} />
          ) : (
            <PlaceholderStage stage={current} byLead={embedded} />
          )}
          </ChatFace.Provider></ChatOnly.Provider>
          </ChatFirst.Provider>
          </OutputOnly.Provider>
        </div>
      </main>
    </div>
  );
}

function WorkspaceSkeleton({
  embedded,
  outputOnly,
  chatOnly,
}: {
  embedded: boolean;
  outputOnly: boolean;
  chatOnly: boolean;
}) {
  // Inside the team view a bot opens on its chat alone (or, for a review, its output alone): one layer.
  if (embedded) {
    return (
      <div className="flex h-[100dvh] animate-pulse bg-canvas" aria-label="Loading">
        {outputOnly ? (
          <div className="flex-1 p-6">
            <div className="h-full rounded-2xl bg-surface-2" />
          </div>
        ) : (
          <>
            <div className="flex min-w-0 flex-1 flex-col gap-4 px-5 py-6">
              <div className="h-5 w-44 rounded bg-surface-2" />
              <div className="h-3 w-64 rounded bg-surface-2" />
              <div className="mt-4 h-28 max-w-xl rounded-2xl bg-surface-2" />
              <div className="ml-auto h-12 w-full max-w-sm rounded-2xl bg-surface-2" />
              <div className="h-16 max-w-lg rounded-2xl bg-surface-2" />
              <div className="mt-auto h-24 rounded-2xl bg-surface-2" />
            </div>
            {!chatOnly && <div className="hidden w-[52px] shrink-0 border-l border-line bg-surface/70 lg:block" />}
          </>
        )}
      </div>
    );
  }
  return (
    <div className="flex h-[100dvh] animate-pulse bg-canvas" aria-label="Loading team">
      <div className="hidden w-[272px] shrink-0 space-y-4 border-r border-line bg-surface p-5 lg:block">
        <div className="h-8 w-40 rounded-lg bg-surface-2" />
        <div className="h-16 rounded-2xl bg-surface-2" />
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="h-11 rounded-xl bg-surface-2" />
        ))}
      </div>
      <div className="grid flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_500px]">
        <div className="space-y-4 p-8">
          <div className="h-5 w-48 rounded bg-surface-2" />
          <div className="h-24 max-w-xl rounded-2xl bg-surface-2" />
          <div className="ml-auto h-12 max-w-sm rounded-2xl bg-surface-2" />
        </div>
        <div className="hidden border-l border-line bg-surface lg:block" />
      </div>
    </div>
  );
}
