"use client";

import { ArrowRight, CaretRight, PencilSimple, Plus, Stack, Trash, UserCircle } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import AppShell, { PageHeader } from "@/components/shell/AppShell";
import ConfirmDialog from "@/components/stage/ConfirmDialog";
import { AGENTS, type AgentLook, customLook } from "@/components/team/agents";
import { OrbFace } from "@/components/team/Orb";
import SaveTemplateDialog from "@/components/templates/SaveTemplateDialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Badge, RowMenu, SearchBox } from "@/components/ui/kit";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api, type Template } from "@/lib/api";
import { useT, useTText } from "@/lib/i18n";

/** A template's bots as they look on the canvas: the built-in ones in run order, then the owner's own. */
export function membersOf(t: Template): { key: string; name: string; look: AgentLook; asks: boolean }[] {
  const built = t.bots.map((b) => {
    const look = AGENTS[b.key] ?? AGENTS["01-scope"];
    return { key: b.key, name: b.name || look.name, look, asks: b.approval === "ask" };
  });
  const own = t.custom.map((c) => ({ key: c.id, name: c.name, look: customLook(c), asks: false }));
  return [...built, ...own];
}

/**
 * Templates: pipelines saved from projects. "Use template" starts a new project with the same
 * team (bots, wiring, settings, skills, accounts), so it doesn't have to be set up again.
 */
export default function TemplatesPage() {
  const t = useT();
  const tText = useTText();
  const router = useRouter();
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<Template | null>(null);
  const [removing, setRemoving] = useState<Template | null>(null);

  const load = useCallback(() => {
    api
      .listTemplates()
      .then(setTemplates)
      .catch((e) => setError((e as Error).message));
  }, []);
  useEffect(load, [load]);

  const q = query.trim().toLowerCase();
  const shown = (templates ?? []).filter(
    (t) =>
      !q ||
      t.name.toLowerCase().includes(q) ||
      t.description.toLowerCase().includes(q) ||
      membersOf(t).some((m) => m.name.toLowerCase().includes(q)),
  );
  const use = (t: Template) => router.push(`/projects?new=1&template=${t.id}`);

  return (
    <AppShell>
      <main className="mx-auto w-full max-w-[1280px] px-4 py-6 md:px-8">
        <PageHeader
          title={t("Templates")}
          description={t("A team's pipeline, saved: start a new team with the same bots, already set up.")}
          actions={
            <Button onClick={() => setSaving(true)}>
              <Plus weight="bold" /> {t("Save a team")}
            </Button>
          }
        />

        {error && <p className="mt-6 rounded-md bg-danger-soft px-3 py-2 text-[11.5px] text-danger">{error}</p>}

        {templates && templates.length > 1 && (
          <div className="mt-6 max-w-sm">
            <SearchBox value={query} onChange={setQuery} placeholder={t("Search templates or bots")} />
          </div>
        )}

        <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {templates === null &&
            !error &&
            [0, 1, 2].map((i) => <div key={i} className="h-[228px] animate-pulse rounded-xl border bg-surface-2/60" aria-hidden />)}

          {shown.map((tpl) => {
            const members = membersOf(tpl);
            return (
              <article
                key={tpl.id}
                className="group flex flex-col rounded-xl border bg-card p-5 shadow-xs transition-colors hover:border-foreground/15"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex -space-x-2">
                    {members.slice(0, 6).map((m) => (
                      <span key={m.key} title={tText(m.name)} className="rounded-full ring-2 ring-card">
                        <OrbFace color={m.look.color} character={m.look.character} icon={m.look.icon} state="idle" size={34} />
                      </span>
                    ))}
                    {members.length > 6 && (
                      <span className="grid size-[34px] place-items-center rounded-full bg-muted text-[10px] font-medium ring-2 ring-card">
                        +{members.length - 6}
                      </span>
                    )}
                  </div>
                  {tpl.builtin ? (
                    <Badge tone="blue">{t("Built in")}</Badge>
                  ) : (
                    <RowMenu
                      label={t("Actions for {name}", { name: tpl.name })}
                      items={[
                        { label: t("Rename"), icon: PencilSimple, onClick: () => setEditing(tpl) },
                        { label: t("Delete template"), icon: Trash, danger: true, onClick: () => setRemoving(tpl) },
                      ]}
                    />
                  )}
                </div>

                <h2 className="mt-4 truncate font-semibold tracking-tight">{tpl.builtin ? tText(tpl.name) : tpl.name}</h2>
                <p className="mt-0.5 truncate text-[10.5px] text-faint">
                  {tpl.builtin ? (
                    t("Comes with Stackee")
                  ) : (
                    <>
                      {t("From {team}", { team: tpl.source_name ?? t("a team") })} ·{" "}
                      {new Date(tpl.created_at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}
                    </>
                  )}
                </p>
                <p className="mt-2 line-clamp-2 min-h-10 text-[11.5px] text-muted-foreground">
                  {(tpl.builtin ? tText(tpl.description) : tpl.description) || t("No description yet.")}
                </p>

                {/* The pipeline, in the order the bots run. */}
                <ol className="mt-4 flex flex-wrap items-center gap-x-1 gap-y-1.5 text-[10.5px]">
                  {members.map((m, i) => (
                    <li key={m.key} className="flex items-center gap-1">
                      {i > 0 && <CaretRight size={10} className="text-faint" />}
                      <span className="inline-flex items-center gap-1.5 rounded-md bg-muted px-1.5 py-0.5">
                        <span className="size-1.5 rounded-full" style={{ background: m.look.color }} />
                        {tText(m.name)}
                        {m.asks && <span className="text-muted-foreground">· {t("asks you")}</span>}
                      </span>
                    </li>
                  ))}
                </ol>

                <div className="mt-auto flex items-center justify-between gap-3 pt-5">
                  <div className="flex min-w-0 items-center gap-2 whitespace-nowrap text-[10.5px] text-muted-foreground">
                    {!tpl.builtin && (
                      <Badge tone={tpl.kind === "landing" ? "blue" : "gray"}>{tpl.kind === "landing" ? t("Landing page") : t("Website")}</Badge>
                    )}
                    {tpl.accounts > 0 && (
                      <span className="inline-flex items-center gap-1" title={t("Bots that run on their own account")}>
                        <UserCircle size={13} /> {tpl.accounts}
                      </span>
                    )}
                  </div>
                  <Button size="sm" onClick={() => use(tpl)}>
                    {t("Use template")} <ArrowRight weight="bold" />
                  </Button>
                </div>
              </article>
            );
          })}
        </div>

        {templates && templates.every((t) => t.builtin) && (
          <div className="mt-4 grid place-items-center rounded-xl border border-dashed px-6 py-12 text-center">
            <span className="grid size-11 place-items-center rounded-xl bg-muted text-muted-foreground">
              <Stack size={22} />
            </span>
            <h2 className="mt-4 font-semibold">{t("None of your own yet")}</h2>
            <p className="mt-1 max-w-md text-sm text-muted-foreground">
              {t("Wired a team you like? Save it here, or from the team's menu on Teams, and start your next team with the same bots, wiring and settings.")}
            </p>
            <Button className="mt-5" onClick={() => setSaving(true)}>
              <Plus weight="bold" /> {t("Save a team as a template")}
            </Button>
          </div>
        )}
        {templates && templates.length > 0 && shown.length === 0 && (
          <p className="mt-6 text-sm text-muted-foreground">{t("No template matches “{query}”.", { query })}</p>
        )}
      </main>

      {saving && (
        <SaveTemplateDialog
          onClose={() => setSaving(false)}
          onSaved={(t) => {
            setSaving(false);
            setTemplates((list) => [t, ...(list ?? [])]);
          }}
        />
      )}
      {editing && (
        <EditTemplateDialog
          template={editing}
          onClose={() => setEditing(null)}
          onSaved={(t) => {
            setEditing(null);
            setTemplates((list) => list?.map((x) => (x.id === t.id ? t : x)) ?? null);
          }}
        />
      )}
      {removing && (
        <ConfirmDialog
          title={t("Delete “{name}”?", { name: removing.builtin ? tText(removing.name) : removing.name })}
          description={t("Only the template goes. Teams already made from it keep their bots.")}
          confirmLabel={t("Delete template")}
          busyLabel={t("Deleting…")}
          danger
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await api.deleteTemplate(removing.id);
            const id = removing.id;
            setRemoving(null);
            setTemplates((list) => list?.filter((x) => x.id !== id) ?? null);
          }}
        />
      )}
    </AppShell>
  );
}

export function EditTemplateDialog({
  template,
  onClose,
  onSaved,
}: {
  template: Template;
  onClose: () => void;
  onSaved: (t: Template) => void;
}) {
  const t = useT();
  const [name, setName] = useState(template.name);
  const [description, setDescription] = useState(template.description);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-[440px]">
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!name.trim()) return;
            setBusy(true);
            setError(null);
            try {
              onSaved(await api.editTemplate(template.id, { name: name.trim(), description: description.trim() }));
            } catch (err) {
              setError((err as Error).message);
              setBusy(false);
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("Rename template")}</DialogTitle>
            <DialogDescription>{t("Its team stays as it was saved.")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="edit-template-name">{t("Name")}</Label>
            <Input id="edit-template-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="edit-template-description">{t("What it's for")}</Label>
            <Textarea
              id="edit-template-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={500}
              rows={3}
            />
          </div>
          {error && <p className="rounded-md bg-danger-soft px-3 py-2 text-[11.5px] text-danger">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              {t("Cancel")}
            </Button>
            <Button type="submit" disabled={busy || !name.trim()}>
              {busy ? t("Saving…") : t("Save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
