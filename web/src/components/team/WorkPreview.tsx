"use client";

import { ArrowSquareOut, ArrowsOut, Browser, Globe, PaintBrush } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import ScaledFrame from "@/components/design/ScaledFrame";
import { api, type BuildArtifact, type DeployArtifact, type DesignArtifact } from "@/lib/api";
import { useT } from "@/lib/i18n";
import DatabaseCard from "./DatabaseCard";
import ScopeCard from "./ScopeCard";

/** The steps whose work shows right in the team chat. Other bots show the pictures of their last reply. */
const PREVIEWS = new Set(["01-scope", "02-database", "03-design", "04-build", "05-deploy"]);
export const hasPreview = (stage: string) => PREVIEWS.has(stage);

/**
 * A bot's work in the team chat itself, so it's checked there (before approving, or when the lead asks
 * about it): the plan, the database canvas, the designed pages, the built website, the live website.
 * "Full size" opens the same work beside the chat.
 */
export default function WorkPreview({
  projectId,
  stage,
  refresh,
  onOpen,
  noStyles = false,
}: {
  projectId: string;
  stage: string;
  /** Changes when the chat does: the work is read again. */
  refresh?: unknown;
  onOpen?: () => void;
  /** The styles to pick from show in their own card nearby: not again here. */
  noStyles?: boolean;
}) {
  if (stage === "01-scope") return <ScopeCard projectId={projectId} />;
  if (stage === "02-database") return <DatabaseCard projectId={projectId} refresh={refresh} onOpen={onOpen} />;
  if (stage === "03-design") return <DesignPreview projectId={projectId} refresh={refresh} onOpen={onOpen} noStyles={noStyles} />;
  if (stage === "04-build") return <BuildPreview projectId={projectId} refresh={refresh} onOpen={onOpen} />;
  if (stage === "05-deploy") return <DeployPreview projectId={projectId} refresh={refresh} onOpen={onOpen} />;
  return null;
}

/** The card the previews share: a title row (with "Full size"), tabs when there are several, the view. */
function Shell({
  icon,
  title,
  note,
  onOpen,
  tabs,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  note?: string;
  onOpen?: () => void;
  tabs?: { items: string[]; at: number; pick: (i: number) => void };
  children: React.ReactNode;
}) {
  const t = useT();
  return (
    <div className="mt-2.5 overflow-hidden rounded-xl border border-line bg-surface">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <span className="shrink-0 text-muted-foreground">{icon}</span>
        <p className="min-w-0 flex-1 truncate text-[12px] font-semibold text-ink">
          {title} {note && <span className="font-normal text-muted-foreground">{note}</span>}
        </p>
        {onOpen && (
          <button
            type="button"
            onClick={onOpen}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-[11.5px] font-medium text-muted-foreground transition hover:bg-surface-2 hover:text-ink"
          >
            <ArrowsOut size={12} weight="bold" /> {t("Full size")}
          </button>
        )}
      </div>
      {tabs && tabs.items.length > 1 && (
        <div className="flex gap-1 overflow-x-auto border-b border-line px-2 py-1.5 [scrollbar-width:none]">
          {tabs.items.map((item, i) => (
            <button
              key={`${item}-${i}`}
              type="button"
              onClick={() => tabs.pick(i)}
              aria-pressed={tabs.at === i}
              className={`h-7 shrink-0 rounded-md px-2.5 text-[11.5px] font-medium transition ${
                tabs.at === i ? "bg-ink text-white" : "text-muted-foreground hover:bg-surface-2 hover:text-ink"
              }`}
            >
              {item}
            </button>
          ))}
        </div>
      )}
      {children}
    </div>
  );
}

function useArtifact<T>(load: () => Promise<T>, deps: unknown[]) {
  const [value, setValue] = useState<T | null>(null);
  useEffect(() => {
    let live = true;
    load()
      .then((v) => live && setValue(v))
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read again when the project or the chat changes
  }, deps);
  return value;
}

/** The UI designer's pages (or, before a style is picked, its styles), each drawn at desktop width. */
function DesignPreview({ projectId, refresh, onOpen, noStyles }: { projectId: string; refresh?: unknown; onOpen?: () => void; noStyles?: boolean }) {
  const t = useT();
  const design = useArtifact<DesignArtifact>(() => api.getDesign(projectId), [projectId, refresh]);
  const [at, setAt] = useState(0);
  if (!design || design.skipped) return null;
  const choosing = design.status === "choosing" && design.chosen_direction == null;
  if (choosing && noStyles) return null;
  const styles = design.directions.filter((d) => d.exists).map((d) => ({ name: `${d.id}. ${d.name}`, file: d.file }));
  const pages = design.pages.filter((p) => p.exists).map((p) => ({ name: p.name, file: p.file }));
  const shown = choosing
    ? styles
    : pages.length
      ? pages
      : design.components_file
        ? [{ name: t("Components"), file: design.components_file }]
        : [];
  if (!shown.length) return null;
  const page = shown[Math.min(at, shown.length - 1)];
  const chosen = design.directions.find((d) => d.id === design.chosen_direction);
  return (
    <Shell
      icon={<PaintBrush size={14} weight="bold" />}
      title={t("Design")}
      note={
        choosing
          ? t("{n} style samples to pick from, not finished pages", { n: styles.length })
          : `${pages.length ? (pages.length === 1 ? t("1 page") : t("{n} pages", { n: pages.length })) : t("components")}${chosen ? `, ${chosen.name}` : ""}`
      }
      onOpen={onOpen}
      tabs={{ items: shown.map((p) => p.name), at: Math.min(at, shown.length - 1), pick: setAt }}
    >
      <div className="h-[360px] bg-surface-2">
        <ScaledFrame src={api.previewUrl(projectId, `docs/03-design/${page.file}`)} title={page.name} version={design.version} />
      </div>
    </Shell>
  );
}

/** The Build team's website: each finished page as the platform photographed it (scroll to see it all). */
function BuildPreview({ projectId, refresh, onOpen }: { projectId: string; refresh?: unknown; onOpen?: () => void }) {
  const t = useT();
  const build = useArtifact<BuildArtifact>(() => api.getBuild(projectId), [projectId, refresh]);
  const [at, setAt] = useState(0);
  if (!build || !build.exists) return null;
  const pages = build.pages.filter((p) => p.screenshot);
  const done = build.pages.filter((p) => p.status === "done").length;
  const live = build.preview?.status === "running" && build.preview.url ? build.preview.url : null;
  if (!pages.length && !live) return null;
  const page = pages[Math.min(at, pages.length - 1)];
  return (
    <Shell
      icon={<Browser size={14} weight="bold" />}
      title={t("Website")}
      note={build.pages.length === 1 ? t("{done} of 1 page built", { done }) : t("{done} of {n} pages built", { done, n: build.pages.length })}
      onOpen={onOpen}
      tabs={{ items: pages.map((p) => p.name), at: Math.min(at, pages.length - 1), pick: setAt }}
    >
      {page ? (
        <div className="h-[360px] overflow-y-auto bg-surface-2">
          {/* eslint-disable-next-line @next/next/no-img-element -- a screenshot the backend serves */}
          <img
            src={`${api.previewUrl(projectId, page.screenshot as string)}?t=${page.screenshot_at ?? 0}`}
            alt={t("The {name} page", { name: page.name })}
            className="block w-full"
          />
        </div>
      ) : (
        <p className="px-3 py-3 text-[12px] text-muted-foreground">{t("No page is photographed yet.")}</p>
      )}
      {live && (
        <div className="flex items-center gap-2 border-t border-line px-3 py-2 text-[11.5px] text-muted-foreground">
          <span className="size-1.5 shrink-0 rounded-full bg-[#1c9b62]" />
          <span className="min-w-0 flex-1 truncate">{t("Running on this computer")}</span>
          <a
            href={`${live.replace(/\/$/, "")}${page?.path && page.path.startsWith("/") ? page.preview || page.path : ""}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-7 items-center gap-1 rounded-md px-2 font-medium text-ink transition hover:bg-surface-2"
          >
            <ArrowSquareOut size={12} weight="bold" /> {t("Open the website")}
          </a>
        </div>
      )}
    </Shell>
  );
}

/** The Ship bot's work: the live website (or, before that, what going online needs). */
function DeployPreview({ projectId, refresh, onOpen }: { projectId: string; refresh?: unknown; onOpen?: () => void }) {
  const t = useT();
  const deploy = useArtifact<DeployArtifact>(() => api.getDeploy(projectId), [projectId, refresh]);
  if (!deploy || !deploy.exists) return null;
  const d = deploy.deployment;
  const url = d.status === "live" && !d.offline_at ? d.url : null;
  const host = url?.replace(/^https?:\/\//, "").replace(/\/$/, "");
  const needed = deploy.settings.length;
  return (
    <Shell
      icon={<Globe size={14} weight="bold" />}
      title={t("Going online")}
      note={
        url
          ? t("online")
          : d.status === "running"
            ? t("going online now")
            : d.status === "failed"
              ? t("the last try failed")
              : needed === 1
                ? t("1 setting to check")
                : t("{n} settings to check", { n: needed })
      }
      onOpen={onOpen}
    >
      {url ? (
        <>
          <div className="h-[320px] bg-surface-2">
            <ScaledFrame src={url} title={host ?? t("The website")} />
          </div>
          <div className="flex items-center gap-2 border-t border-line px-3 py-2 text-[11.5px]">
            <span className="size-1.5 shrink-0 rounded-full bg-[#1c9b62]" />
            <span className="min-w-0 flex-1 truncate font-medium text-ink">{host}</span>
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-7 items-center gap-1 rounded-md px-2 font-medium text-ink transition hover:bg-surface-2"
            >
              <ArrowSquareOut size={12} weight="bold" /> {t("Open")}
            </a>
          </div>
        </>
      ) : (
        <ul className="divide-y divide-line">
          {deploy.settings.slice(0, 5).map((s) => (
            <li key={s.name} className="flex items-center gap-2 px-3 py-2 text-[12px]">
              <span className="min-w-0 flex-1 truncate text-ink">{s.label || s.name}</span>
              <span className={`shrink-0 text-[11px] ${s.problem ? "text-danger" : "text-muted-foreground"}`}>
                {s.problem ? t("refused") : s.filled ? t("set") : s.required ? t("needed") : t("optional")}
              </span>
            </li>
          ))}
          {d.error && <li className="px-3 py-2 text-[12px] text-danger">{d.error}</li>}
          {!needed && !d.error && <li className="px-3 py-2 text-[12px] text-muted-foreground">{t("Nothing to set before going online.")}</li>}
        </ul>
      )}
    </Shell>
  );
}
