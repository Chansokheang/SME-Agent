"use client";

import { ArrowRight, Check, CircleNotch, Plus, X } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import FolderField, { useProjectFolder } from "@/components/dashboard/FolderField";
import { api, type Template } from "@/lib/api";
import { tr, useT, useTText } from "@/lib/i18n";
import { customLook } from "@/components/team/agents";
import { OrbFace } from "@/components/team/Orb";

/** Stackee's website template: its five bots, one after another. */
const WEBSITE = "gagesite";
/** Older GitHub teams the developer teams cover ("Review and test", "Daily bug fixing"): kept for the
 * projects made from them and the Templates page, not offered here. */
const COVERED = new Set(["github-review", "github-fix"]);

/** The templates, ready-made developer teams (harnesses) first. Null while loading. */
function useTemplates(): { list: Template[] | null; error: string | null } {
  const [list, setList] = useState<Template[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api
      .listTemplates()
      .then((got) => {
        const all = got.filter((t) => !COVERED.has(t.id));
        if (live) setList([...all.filter((t) => t.harness), ...all.filter((t) => !t.harness)]);
      })
      .catch((e) => live && setError(e instanceof Error ? e.message : tr("Couldn't load the templates")));
    return () => {
      live = false;
    };
  }, []);
  return { list, error };
}

/** A popup over the /v2 screen, like Settings: Escape, the close button or a click outside closes it. */
export function Popup({ title, subtitle, onClose, children, footer }: { title: string; subtitle: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode }) {
  const t = useT();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-40 grid place-items-center p-4 max-md:p-0">
      <button type="button" aria-label={t("Close")} tabIndex={-1} onClick={onClose} className="absolute inset-0 cursor-default bg-ink/25 [animation:overlay-in_160ms_ease-out]" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="relative flex max-h-[min(860px,calc(100dvh-2rem))] w-[min(980px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-line bg-canvas shadow-[0_32px_80px_-24px_rgba(15,23,42,0.45)] [animation:rise-in_220ms_ease-out] max-md:h-[100dvh] max-md:max-h-none max-md:w-full max-md:rounded-none"
      >
        <header className="flex items-start justify-between gap-4 border-b border-line px-6 py-5">
          <div>
            <h2 className="text-[17.5px] font-semibold tracking-tight text-ink">{title}</h2>
            <p className="mt-0.5 text-[12.5px] text-muted-foreground">{subtitle}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={t("Close")} className="grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground transition hover:bg-surface-2 hover:text-ink">
            <X size={18} />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && <footer className="flex items-center justify-end gap-2 border-t border-line px-6 py-4">{footer}</footer>}
      </div>
    </div>
  );
}

/** The bots of a template, in the order they run: small faces joined by a line. */
function Chain({ t }: { t: Template }) {
  const tl = useT();
  const custom = t.custom.map((c) => customLook(c));
  return (
    <div className="flex flex-wrap items-center gap-y-1.5">
      {custom.length === 0 ? (
        <span className="text-[11.5px] text-muted-foreground">{tl("{n} bots, one after another", { n: t.bots.length })}</span>
      ) : (
        custom.map((look, i) => (
          <span key={`${look.name}-${i}`} className="flex items-center">
            {i > 0 && <span className="mx-1 h-px w-3 bg-line-strong" aria-hidden />}
            <span title={look.name}>
              <OrbFace color={look.color} character={look.character} icon={look.icon} state="idle" size={26} />
            </span>
          </span>
        ))
      )}
    </div>
  );
}

function names(t: Template): string {
  return t.custom.length ? t.custom.map((c) => c.name).join(", ") : t.bots.map((b) => b.name).join(", ");
}

/** One template as a card. `action` is the card's own button (Add to team), or none when the card itself picks. */
function TemplateCard({ t, selected, onPick, action }: { t: Template; selected?: boolean; onPick?: () => void; action?: React.ReactNode }) {
  const tl = useT();
  const tText = useTText();
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <span className="text-[14px] font-semibold text-ink">{tText(t.name)}</span>
        {selected && (
          <span className="grid size-5 shrink-0 place-items-center rounded-full bg-ink text-white">
            <Check size={11} weight="bold" />
          </span>
        )}
      </div>
      <p className="mt-1 line-clamp-3 text-[11.5px] leading-snug text-muted-foreground">{t.description ? tText(t.description) : tl("Saved from one of your teams.")}</p>
      <div className="mt-auto pt-3">
        <Chain t={t} />
        <p className="mt-1.5 truncate text-[11px] text-faint" title={names(t)}>
          {names(t)}
        </p>
      </div>
    </>
  );
  const frame = `flex h-full flex-col rounded-xl border p-4 text-left transition ${selected ? "border-ink bg-surface ring-1 ring-ink" : "border-line bg-surface hover:border-line-strong"}`;
  if (onPick)
    return (
      <button type="button" onClick={onPick} aria-pressed={selected} className={frame}>
        {body}
      </button>
    );
  return (
    <div className={frame}>
      {body}
      {action && <div className="mt-3 flex justify-end">{action}</div>}
    </div>
  );
}

function Grid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-3 gap-3 max-lg:grid-cols-2 max-sm:grid-cols-1">{children}</div>;
}

function Loading({ error }: { error: string | null }) {
  if (error) return <p className="text-[12px] text-danger">{error}</p>;
  return (
    <Grid>
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-44 animate-pulse rounded-xl bg-surface-2" />
      ))}
    </Grid>
  );
}

const BLANK = "";

/** New project from /v2: a name and the team it starts with (a harness, another template, or none). */
export function NewProjectDialog({
  onClose,
  base = "",
  template,
}: {
  onClose: () => void;
  /** The screen the new project opens on. */
  base?: string;
  /** The team picked to start with (a template id); the engineering team when unset. */
  template?: string;
}) {
  const t = useT();
  const router = useRouter();
  const { list, error } = useTemplates();
  const [name, setName] = useState("");
  const [pick, setPick] = useState<string>(template ?? "engineering-team");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const folder = useProjectFolder(name);

  const create = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const project = await api.createProject(name.trim(), "website", "unsure", folder.folder || null, pick || null);
      router.push(`${base}/${project.id}`);
      onClose();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : t("Couldn't create the team"));
      setBusy(false);
    }
  };
  const website = list?.find((x) => x.id === WEBSITE);
  const harnesses = list?.filter((x) => x.harness) ?? [];
  const saved = list?.filter((x) => !x.harness && x.id !== WEBSITE) ?? [];

  return (
    <Popup
      title={t("New team")}
      subtitle={t("Pick the bots it starts with. You can add more later.")}
      onClose={onClose}
      footer={
        <>
          {problem && <p className="mr-auto text-[11.5px] text-danger">{problem}</p>}
          <button type="button" onClick={onClose} className="h-10 rounded-full px-4 text-[12.5px] font-medium text-muted-foreground transition hover:bg-surface-2 hover:text-ink">
            {t("Cancel")}
          </button>
          <button
            type="button"
            onClick={create}
            disabled={!name.trim() || busy}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-ink px-5 text-[12.5px] font-medium text-white transition hover:bg-ink/85 disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-faint"
          >
            {busy ? <CircleNotch size={16} className="animate-spin" /> : null}
            {t("Create team")}
            {!busy && <ArrowRight size={15} weight="bold" />}
          </button>
        </>
      }
    >
      <label className="block">
        <span className="text-[12px] font-medium text-ink">{t("Team name")}</span>
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && create()}
          placeholder={t("e.g. Shop backend, Mobile app API")}
          className="mt-1.5 h-11 w-full rounded-xl border border-line bg-surface px-3.5 text-[13px] outline-none transition placeholder:text-faint focus:border-line-strong"
        />
      </label>
      {(folder.local || folder.hosted) && (
        <div className="mt-4">
          <FolderField state={folder} tone="popup" />
        </div>
      )}

      <p className="mb-2.5 mt-6 text-[12px] font-medium text-ink">{t("Start simple")}</p>
      <Grid>
        <button
          type="button"
          onClick={() => setPick(BLANK)}
          aria-pressed={pick === BLANK}
          className={`flex h-full min-h-32 flex-col rounded-xl border border-dashed p-4 text-left transition ${pick === BLANK ? "border-ink bg-surface ring-1 ring-ink" : "border-line-strong hover:bg-surface"}`}
        >
          <span className="text-[14px] font-semibold text-ink">{t("Empty team")}</span>
          <span className="mt-1 text-[11.5px] text-muted-foreground">{t("Just the lead. Add bots yourself from the team map.")}</span>
        </button>
        {website && <TemplateCard t={website} selected={pick === website.id} onPick={() => setPick(website.id)} />}
      </Grid>

      <p className="mb-2.5 mt-6 text-[12px] font-medium text-ink">{t("Developer teams")}</p>
      {list === null ? (
        <Loading error={error} />
      ) : (
        <Grid>
          {harnesses.map((h) => (
            <TemplateCard key={h.id} t={h} selected={pick === h.id} onPick={() => setPick(h.id)} />
          ))}
        </Grid>
      )}

      {saved.length > 0 && (
        <>
          <p className="mb-2.5 mt-6 text-[12px] font-medium text-ink">{t("Your templates")}</p>
          <Grid>
            {saved.map((s) => (
              <TemplateCard key={s.id} t={s} selected={pick === s.id} onPick={() => setPick(s.id)} />
            ))}
          </Grid>
        </>
      )}
    </Popup>
  );
}

/** Add a whole team (a harness or a saved template) to the open project. `onAdd` says what it did. */
export function AddTeamDialog({ onAdd, onClose }: { onAdd: (templateId: string) => Promise<string>; onClose: () => void }) {
  const t = useT();
  const tText = useTText();
  const { list, error } = useTemplates();
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<Record<string, string>>({});

  const add = async (id: string) => {
    setBusy(id);
    try {
      const said = await onAdd(id);
      setDone((d) => ({ ...d, [id]: said }));
    } catch (e) {
      setDone((d) => ({ ...d, [id]: e instanceof Error ? e.message : t("Couldn't add the team") }));
    } finally {
      setBusy(null);
    }
  };
  // Stackee's own five stages need a website project's setup: not offered on a running project.
  const teams = list?.filter((x) => x.custom.length > 0) ?? [];

  return (
    <Popup title={t("Add a ready-made team's bots")} subtitle={t("They join this team's map, wired as in the template. Bots already here keep their settings.")} onClose={onClose}>
      {list === null ? (
        <Loading error={error} />
      ) : (
        <Grid>
          {teams.map((x) => (
            <TemplateCard
              key={x.id}
              t={x}
              action={
                done[x.id] ? (
                  <span className="text-right text-[11.5px] text-emerald-700">{tText(done[x.id])}</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => add(x.id)}
                    disabled={busy !== null}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[11.5px] font-medium text-white transition hover:bg-ink/85 disabled:opacity-50"
                  >
                    {busy === x.id ? <CircleNotch size={14} className="animate-spin" /> : <Plus size={14} weight="bold" />}
                    {t("Add to team")}
                  </button>
                )
              }
            />
          ))}
        </Grid>
      )}
    </Popup>
  );
}
