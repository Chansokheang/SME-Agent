"use client";

import { CircleNotch, HardDrives, Play, Square } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";
import { api, previewAddress, type PreviewInfo } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { usePreviewAccess } from "@/lib/usePreviewAccess";

const BUSY: PreviewInfo["status"][] = ["installing", "building", "starting"];

/**
 * What the project runs on this computer: its website and, for a site with its own API service, that
 * service, each with its port. Start and Stop act on the website; the API service starts and stops with it.
 */
export default function ServersList({ projectId }: { projectId: string }) {
  const t = useT();
  const access = usePreviewAccess();
  const [info, setInfo] = useState<PreviewInfo | null>(null);
  const [site, setSite] = useState(false);
  const [acting, setActing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(() => api.getPreview(projectId).then(setInfo).catch(() => undefined), [projectId]);
  useEffect(() => {
    let live = true;
    api
      .getBuild(projectId)
      .then((b) => {
        if (!live) return;
        setSite(b.site_exists);
        setInfo(b.preview);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [projectId]);
  // Follow it closely while it starts, and now and then otherwise (a bot may start or stop it).
  const busy = !!info && BUSY.includes(info.status);
  useEffect(() => {
    if (!site) return;
    const timer = window.setInterval(load, busy ? 2000 : 15000);
    return () => window.clearInterval(timer);
  }, [site, busy, load]);

  if (!site || !info) return null;
  const running = info.status === "running";
  const act = async () => {
    setActing(true);
    setProblem(null);
    try {
      setInfo(running || busy ? await api.stopPreview(projectId) : await api.startPreview(projectId));
    } catch (e) {
      setProblem(e instanceof Error ? e.message : t("It couldn't start."));
    } finally {
      setActing(false);
    }
  };
  const href = running && info.url ? previewAddress(info.url.replace(/\/$/, ""), "/", access) : null;
  const caption = busy ? t("Starting") : info.status === "failed" ? t("Stopped with a problem") : null;
  const row = "flex items-center gap-3 px-3 py-2.5";
  const name = (on: boolean) => `min-w-0 flex-1 truncate text-[13px] ${on ? "text-ink" : "text-muted-foreground"}`;
  const port = (n: number | null | undefined) => (n ? <span className="shrink-0 text-[12px] tabular-nums text-muted-foreground">:{n}</span> : null);
  return (
    <section>
      <p className="mb-2.5 text-[12px] font-medium text-faint">{t("Running on this computer")}</p>
      <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
        <div className={row}>
          <HardDrives size={16} className={running ? "shrink-0 text-ink" : "shrink-0 text-muted-foreground"} />
          <span className={name(running || busy)}>
            {href ? (
              <a href={href} target="_blank" rel="noreferrer" className="hover:underline hover:underline-offset-2" title={t("Open the website")}>
                {t("Website")}
              </a>
            ) : (
              t("Website")
            )}
            {caption && <span className="ml-2 text-[11px] text-muted-foreground">{caption}</span>}
          </span>
          {port(info.port)}
          <button
            type="button"
            onClick={act}
            disabled={acting}
            aria-label={running || busy ? t("Stop the website") : t("Start the website")}
            title={running || busy ? t("Stop the website") : t("Start the website")}
            className={`grid size-8 shrink-0 place-items-center rounded-lg transition active:scale-[0.95] disabled:opacity-60 ${
              running || busy ? "bg-danger-soft text-danger hover:brightness-95" : "bg-surface-2 text-ink hover:bg-accent"
            }`}
          >
            {acting ? (
              <CircleNotch size={14} className="animate-spin" />
            ) : running || busy ? (
              <Square size={12} weight="fill" />
            ) : (
              <Play size={14} />
            )}
          </button>
        </div>
        {info.has_api && (
          <div className={row}>
            <HardDrives size={16} className={info.api_port ? "shrink-0 text-ink" : "shrink-0 text-muted-foreground"} />
            <span className={name(!!info.api_port)}>
              {t("API service")}
              <span className="ml-2 text-[11px] text-muted-foreground">{t("Starts with the website")}</span>
            </span>
            {port(info.api_port)}
            <span className="size-8 shrink-0" />
          </div>
        )}
      </div>
      {problem && <p className="mt-2 text-[12px] text-danger">{problem}</p>}
    </section>
  );
}
