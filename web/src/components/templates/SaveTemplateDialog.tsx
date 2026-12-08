"use client";

import { CircleNotch } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api, type Project, type Template } from "@/lib/api";
import { useT } from "@/lib/i18n";

/**
 * Save a project's pipeline as a template: its bots, their wiring, settings and accounts, as they
 * are now. Opened from a project (its id given) or from the Templates page (pick the project here).
 */
export default function SaveTemplateDialog({
  project,
  onClose,
  onSaved,
}: {
  project?: { id: string; name: string };
  onClose: () => void;
  onSaved: (template: Template) => void;
}) {
  const t = useT();
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [projectId, setProjectId] = useState(project?.id ?? "");
  const [name, setName] = useState(project ? `${project.name} pipeline` : "");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (project) return;
    api
      .listProjects()
      .then((list) => {
        // Only projects with a team can be saved: that team is the template.
        const withTeam = list.filter((p) => p.team?.length);
        setProjects(withTeam);
        if (withTeam.length === 1) {
          setProjectId(withTeam[0].id);
          setName(`${withTeam[0].name} pipeline`);
        }
      })
      .catch((e) => setError((e as Error).message));
  }, [project]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!projectId || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      onSaved(await api.saveTemplate(projectId, name.trim(), description.trim()));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-[480px]">
        <form onSubmit={save} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{t("Save as template")}</DialogTitle>
            <DialogDescription>
              {t("Keeps this team as it is now: its bots, how they're wired, their settings, skills and accounts. New teams made from it start ready to run. Key values and the team's files stay behind.")}
            </DialogDescription>
          </DialogHeader>

          {!project && (
            <div className="grid gap-1.5">
              <Label htmlFor="template-project">{t("Team")}</Label>
              {projects && projects.length === 0 ? (
                <p className="rounded-md border border-dashed px-3 py-2 text-[11.5px] text-muted-foreground">
                  {t("No team has its bots wired yet. Open a team, wire its bots on the team view, then save it here.")}
                </p>
              ) : (
                <Select
                  value={projectId}
                  onValueChange={(id) => {
                    const p = projects?.find((x) => x.id === id);
                    setProjectId(id);
                    if (p && (!name.trim() || name.endsWith(" pipeline"))) setName(`${p.name} pipeline`);
                  }}
                >
                  <SelectTrigger id="template-project" className="w-full">
                    <SelectValue placeholder={projects ? t("Pick a team") : t("Loading teams…")} />
                  </SelectTrigger>
                  <SelectContent>
                    {projects?.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                        <span className="text-muted-foreground"> · {t("{n} bots", { n: p.team?.length ?? 0 })}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          )}

          <div className="grid gap-1.5">
            <Label htmlFor="template-name">{t("Template name")}</Label>
            <Input
              id="template-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={120}
              placeholder={t("e.g. Landing page in a day")}
              autoFocus
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="template-description">
              {t("What it's for")} <span className="font-normal text-muted-foreground">{t("(optional)")}</span>
            </Label>
            <Textarea
              id="template-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={500}
              rows={3}
              placeholder={t("e.g. Plan, build and ship a one-page site; Ship Bot asks before going live.")}
            />
          </div>

          {error && <p className="rounded-md bg-danger-soft px-3 py-2 text-[11.5px] text-danger">{error}</p>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              {t("Cancel")}
            </Button>
            <Button type="submit" disabled={busy || !projectId || !name.trim()}>
              {busy && <CircleNotch className="animate-spin" />}
              {busy ? t("Saving…") : t("Save template")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
