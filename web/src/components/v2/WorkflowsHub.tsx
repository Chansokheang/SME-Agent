"use client";

import { ArrowRight, PencilSimple, Plus, Trash } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";
import ConfirmDialog from "@/components/stage/ConfirmDialog";
import type { AgentLook } from "@/components/team/agents";
import { OrbFace } from "@/components/team/Orb";
import { EditTemplateDialog, membersOf } from "@/components/templates/TemplatesPage";
import { RowMenu } from "@/components/ui/kit";
import { api, type Template } from "@/lib/api";
import { tr, useLang, useT } from "@/lib/i18n";
import CreateWorkflowDialog from "./CreateWorkflowDialog";

/** A workflow drawn as a small map: each bot in the order they run, joined by arrows. */
function FlowMap({ steps }: { steps: { key: string; name: string; look: AgentLook }[] }) {
  const t = useT();
  const node = (key: string, face: React.ReactNode, label: string) => (
    <li key={key} className="flex w-[72px] shrink-0 flex-col items-center gap-1.5">
      {face}
      <span className="line-clamp-2 w-full text-center text-[10px] leading-tight text-muted-foreground" title={label}>
        {label}
      </span>
    </li>
  );
  const arrow = (key: string) => (
    <li key={key} aria-hidden className="-mx-2 mb-5 flex shrink-0 items-center text-line-strong">
      <span className="h-px w-4 bg-current" />
      <span className="size-0 border-y-[4px] border-l-[6px] border-y-transparent border-l-current" />
    </li>
  );
  return (
    <ol className="flex items-center overflow-x-auto rounded-xl bg-surface-2/60 px-3 pb-2 pt-3 [scrollbar-width:none]">
      {steps.flatMap((s, i) => [
        ...(i > 0 ? [arrow(`to-${s.key}`)] : []),
        node(s.key, <OrbFace color={s.look.color} character={s.look.character} state="idle" size={34} />, s.name),
      ])}
      {steps.length === 0 && <li className="px-2 pb-1 text-[11px] text-faint">{t("No bots yet")}</li>}
    </ol>
  );
}

/**
 * Workflows: bots that work one after another (templates), made here or ready-made. Each starts a
 * new project with its team.
 */
export default function WorkflowsHub({
  onStartProject,
}: {
  /** Starts a new project with a workflow's team (New project, with it picked). */
  onStartProject: (templateId: string) => void;
}) {
  const t = useT();
  const lang = useLang();
  const [list, setList] = useState<Template[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<Template | null>(null);
  const [removing, setRemoving] = useState<Template | null>(null);

  const load = useCallback(() => {
    api
      .listTemplates()
      .then(setList)
      .catch((e) => setError(e instanceof Error ? e.message : tr("Couldn't load the workflows")));
  }, []);
  useEffect(load, [load]);

  const mine = list?.filter((t) => !t.builtin) ?? [];
  const ready = list?.filter((t) => t.builtin) ?? [];

  const card = (w: Template) => {
    const steps = membersOf(w);
    return (
      <article key={w.id} className="flex flex-col rounded-2xl border border-line bg-surface p-5 transition hover:border-line-strong max-sm:p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-[14px] font-semibold tracking-tight text-ink">{w.name}</h3>
            <p className="mt-0.5 truncate text-[10.5px] text-faint">
              {w.builtin
                ? t("Comes with Stackee")
                : `${w.source_name ? t("From {name}", { name: w.source_name }) : t("Made here")} · ${new Date(w.created_at).toLocaleDateString(lang === "ko" ? "ko-KR" : undefined, { month: "short", day: "numeric" })}`}
            </p>
          </div>
          {!w.builtin && (
            <RowMenu
              label={t("Actions for {name}", { name: w.name })}
              items={[
                { label: t("Rename"), icon: PencilSimple, onClick: () => setEditing(w) },
                { label: t("Delete workflow"), icon: Trash, danger: true, onClick: () => setRemoving(w) },
              ]}
            />
          )}
        </div>
        <p className="mt-2 line-clamp-2 min-h-[2.6em] text-[11.5px] leading-snug text-muted-foreground">{w.description || t("No description yet.")}</p>
        <div className="mt-3">
          <FlowMap steps={steps} />
        </div>
        <div className="mt-auto flex items-center justify-between gap-3 pt-4">
          <span className="text-[11px] text-faint">
            {steps.length === 1 ? t("1 bot") : t("{n} bots", { n: steps.length })}
          </span>
          <button
            type="button"
            onClick={() => onStartProject(w.id)}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[11.5px] font-medium text-white transition hover:bg-ink/85"
          >
            {t("Start a team")} <ArrowRight size={13} weight="bold" />
          </button>
        </div>
      </article>
    );
  };

  const section = (title: string, hint: string, items: Template[], empty: React.ReactNode) => (
    <section aria-label={title}>
      <div className="mb-1 flex items-baseline gap-2">
        <h2 className="text-[14px] font-semibold text-ink">{title}</h2>
        {list && <span className="text-[11.5px] tabular-nums text-faint">{items.length}</span>}
      </div>
      <p className="mb-3 text-[11.5px] text-muted-foreground">{hint}</p>
      {list === null && !error ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-[230px] animate-pulse rounded-2xl bg-surface-2" />
          ))}
        </div>
      ) : items.length ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-3">{items.map(card)}</div>
      ) : (
        empty
      )}
    </section>
  );

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[1180px] space-y-9 px-6 py-6 pb-12 max-sm:space-y-7 max-sm:px-4 max-sm:py-4">
        {/* On a phone the title and Create workflow share one row: a round + beside the title, as on Bots. */}
        <header className="flex flex-wrap items-end justify-between gap-4 max-sm:flex-nowrap max-sm:items-start max-sm:gap-3">
          <div className="min-w-0">
            <h1 className="text-[21px] font-semibold tracking-tight text-ink max-sm:text-[24px]">{t("Workflows")}</h1>
            <p className="mt-1 text-[12.5px] text-muted-foreground">{t("Bots that work one after another. Create one, then use it in any team.")}</p>
          </div>
          <button
            type="button"
            onClick={() => setSaving(true)}
            aria-label={t("Create workflow")}
            className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full bg-ink px-5 text-[12.5px] font-medium text-white transition hover:bg-ink/85 max-sm:w-10 max-sm:justify-center max-sm:px-0 max-sm:active:scale-95"
          >
            <Plus size={15} weight="bold" className="max-sm:size-[18px]" /> <span className="max-sm:sr-only">{t("Create workflow")}</span>
          </button>
        </header>

        {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-[11.5px] text-danger">{error}</p>}

        {section(
          t("Your workflows"),
          t("Workflows you made. Start a team with one and its bots work in that order."),
          mine,
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line-strong px-4 py-6 text-center text-[11.5px] text-muted-foreground">
            {t("None yet.")}
            <button
              type="button"
              onClick={() => setSaving(true)}
              className="hidden h-9 max-sm:inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-surface px-4 text-[12px] font-medium text-ink transition hover:bg-surface-2"
            >
              <Plus size={13} weight="bold" /> {t("Create workflow")}
            </button>
          </div>,
        )}
        {section(t("Ready-made"), t("Developer teams that come with Stackee."), ready, null)}
      </div>

      {saving && (
        <CreateWorkflowDialog
          onClose={() => setSaving(false)}
          onCreated={(t) => {
            setSaving(false);
            setList((l) => [t, ...(l ?? [])]);
          }}
        />
      )}
      {editing && (
        <EditTemplateDialog
          template={editing}
          onClose={() => setEditing(null)}
          onSaved={(t) => {
            setEditing(null);
            setList((l) => l?.map((x) => (x.id === t.id ? t : x)) ?? null);
          }}
        />
      )}
      {removing && (
        <ConfirmDialog
          title={t("Delete “{name}”?", { name: removing.name })}
          description={t("Only the workflow goes. Teams already using its bots keep them.")}
          confirmLabel={t("Delete workflow")}
          busyLabel={t("Deleting…")}
          danger
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await api.deleteTemplate(removing.id);
            const id = removing.id;
            setRemoving(null);
            setList((l) => l?.filter((x) => x.id !== id) ?? null);
          }}
        />
      )}
    </div>
  );
}
