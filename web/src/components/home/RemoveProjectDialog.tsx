"use client";

import { Check, Globe } from "@phosphor-icons/react";
import { useState } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, type Project } from "@/lib/api";

/** Asks before removing a project; the owner types its name to confirm. Built on shadcn's AlertDialog. */
export default function RemoveProjectDialog({
  project,
  onClose,
  onRemoved,
}: {
  project: Project;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const [typed, setTyped] = useState("");
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const matches = typed.trim().toLowerCase() === project.name.trim().toLowerCase();
  const site = project.live_url?.replace(/^https?:\/\//, "");

  async function remove(event: React.FormEvent) {
    event.preventDefault();
    if (!matches || removing) return;
    setRemoving(true);
    setError(null);
    try {
      await api.deleteProject(project.id);
      onRemoved();
    } catch (e) {
      setError((e as Error).message);
      setRemoving(false);
    }
  }

  return (
    <AlertDialog open onOpenChange={(open) => !open && !removing && onClose()}>
      <AlertDialogContent className="sm:max-w-md">
        <form onSubmit={remove} className="grid gap-4">
          <AlertDialogHeader>
            <AlertDialogTitle>Remove project</AlertDialogTitle>
            <AlertDialogDescription className="leading-relaxed">
              <span className="font-medium text-foreground">{project.name}</span> and everything Gagesite made for it will
              be permanently removed. This can&rsquo;t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>

          <dl className="divide-y rounded-lg border text-sm">
            <div className="grid grid-cols-[7rem_1fr] gap-3 px-3 py-2.5">
              <dt className="text-muted-foreground">Removed</dt>
              <dd className="leading-relaxed">Conversations, plan, database and UI designs, website files, saved connections</dd>
            </div>
            <div className="grid grid-cols-[7rem_1fr] gap-3 px-3 py-2.5">
              <dt className="text-muted-foreground">Not affected</dt>
              <dd className="leading-relaxed">
                {site ? "Your live website, your" : "Your"} database and its rows, any copy on GitHub
              </dd>
            </div>
          </dl>

          {site && (
            <div className="flex gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm leading-relaxed text-amber-900">
              <Globe size={18} className="mt-0.5 shrink-0 text-amber-600" />
              <p>
                <span className="font-medium">{site}</span> stays online. To take it down, use Take offline in Deployment
                before removing this project.
              </p>
            </div>
          )}

          <div className="grid gap-2">
            <Label htmlFor="confirm-name" className="font-normal text-muted-foreground">
              To confirm, type <span className="font-medium text-foreground">{project.name}</span>
            </Label>
            <div className="relative">
              <Input
                id="confirm-name"
                autoFocus
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                disabled={removing}
                className="pr-9"
              />
              <Check
                size={16}
                weight="bold"
                aria-hidden
                className={`absolute right-3 top-1/2 -translate-y-1/2 text-emerald-600 transition duration-150 ${
                  matches ? "opacity-100" : "opacity-0"
                }`}
              />
            </div>
          </div>

          {error && (
            <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          )}

          <AlertDialogFooter>
            <AlertDialogCancel type="button" disabled={removing}>
              Cancel
            </AlertDialogCancel>
            <Button type="submit" variant="destructive" disabled={!matches || removing}>
              {removing && <span className="size-3.5 animate-spin rounded-full border-2 border-current/30 border-t-current" aria-hidden />}
              {removing ? "Removing..." : "Remove project"}
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}
