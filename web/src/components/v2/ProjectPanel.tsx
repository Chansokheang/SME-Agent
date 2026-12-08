"use client";

import { Crown, Plus } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { type AgentView } from "@/components/team/agents";
import ConfirmDialog from "@/components/stage/ConfirmDialog";
import { LeadOrb, OrbFace } from "@/components/team/Orb";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";

/* The project's own settings in the /v2 details panel: its name and instructions on top, its
 * conversations (compact or delete) and its members below, as a messenger shows a group's settings. */

export interface ProjectSettings {
  rename: (name: string) => Promise<void>;
  /** What the whole team works to: the lead follows it in every decision and briefs the bots with it. */
  instructions: string;
  setInstructions: (text: string) => void;
  /** Delete the team chat's messages (the lead forgets them); the team's setup stays. */
  clearHistory: () => Promise<void>;
}

const label = "mb-1.5 block text-[12px] font-medium text-faint";
const field =
  "w-full rounded-lg border border-line bg-surface px-3 text-[13px] text-ink outline-none transition placeholder:text-faint focus:border-ink/30 focus:ring-2 focus:ring-ink/5";

/** The group's face, name and instructions. */
export function ProjectHeader({
  projectId,
  name,
  agents,
  settings,
  bare = false,
}: {
  projectId: string;
  name: string;
  agents: AgentView[];
  settings: ProjectSettings;
  /** Without the team's face on top (a card above it shows it). */
  bare?: boolean;
}) {
  const t = useT();
  const [draft, setDraft] = useState(name);
  const [notes, setNotes] = useState(settings.instructions);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => setDraft(name), [name]);
  useEffect(() => setNotes(settings.instructions), [settings.instructions]);

  const saveName = async () => {
    const next = draft.trim();
    if (!next || next === name) return setDraft(name);
    setProblem(null);
    try {
      await settings.rename(next);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : t("Couldn't rename the team"));
      setDraft(name);
    }
  };
  const saveNotes = () => {
    if (notes.trim() !== settings.instructions.trim()) settings.setInstructions(notes.trim());
  };

  return (
    <section className="flex flex-col gap-4">
      {/* The team as one face: the lead in front, a few of its bots around it. */}
      {!bare && <div className="relative mx-auto mt-1 h-[72px] w-[92px]" aria-hidden>
        <span className="absolute left-1/2 top-0 -translate-x-1/2">
          <LeadOrb projectId={projectId} size={56} mark={false} />
        </span>
        {agents.slice(0, 3).map((a, i) => (
          <span
            key={a.stage.key}
            className="absolute rounded-full bg-surface p-[2px]"
            style={{ left: [0, 34, 66][i], top: 44 }}
          >
            <OrbFace color={a.look.color} character={a.look.character} state="idle" size={24} />
          </span>
        ))}
      </div>}
      <label className="block">
        <span className={label}>{t("Name")}</span>
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={saveName}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          maxLength={120}
          className={`${field} h-10`}
        />
      </label>
      <label className="block">
        <span className={label}>{t("Instructions")}</span>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={saveNotes}
          rows={4}
          maxLength={4000}
          placeholder={t("What the whole team works to, e.g. Plan and run Friday's launch. Keep the copy short.")}
          className={`${field} resize-y py-2 leading-relaxed`}
        />
        <span className="mt-1 block text-[11.5px] text-faint">{t("The lead follows these in every decision and passes them on to the bots.")}</span>
      </label>
      {problem && <p className="text-[11.5px] text-danger">{problem}</p>}
    </section>
  );
}

/** Compact context and Delete history: housekeeping for the team's conversations. */
export function ProjectHistory({ projectId, settings }: { projectId: string; settings: ProjectSettings }) {
  const t = useT();
  const [compacting, setCompacting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);

  const compact = async () => {
    setCompacting(true);
    setNote(null);
    try {
      const r = await api.compactProject(projectId);
      setNote({
        text:
          r.compacted + r.failed === 0
            ? t("Nothing to compact yet: no bot has a conversation.")
            : `${[
                r.compacted === 1 ? t("1 bot compacted") : t("{n} bots compacted", { n: r.compacted }),
                ...(r.failed ? [t("{n} couldn't be", { n: r.failed })] : []),
                ...(r.skipped ? [t("{n} on OpenAI left as they are", { n: r.skipped })] : []),
              ].join(", ")}.`,
        bad: r.failed > 0 && r.compacted === 0,
      });
    } catch (e) {
      setNote({ text: e instanceof Error ? e.message : t("Couldn't compact the conversations"), bad: true });
    } finally {
      setCompacting(false);
    }
  };
  // Runs inside the confirmation dialog: an error keeps the dialog open and shows there.
  const remove = async () => {
    setDeleting(true);
    setNote(null);
    try {
      await settings.clearHistory();
      setNote({ text: t("Team chat cleared. The team and its work stay.") });
    } finally {
      setDeleting(false);
    }
  };

  const button = "inline-flex h-9 shrink-0 items-center rounded-lg px-3.5 text-[12px] font-medium transition disabled:opacity-50";
  return (
    <section>
      <div className="divide-y divide-line rounded-xl border border-line">
        <div className="flex items-center gap-3 px-3.5 py-3">
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-semibold text-ink">{t("Compact context")}</span>
            <span className="block text-[11.5px] leading-snug text-muted-foreground">
              {t("Each bot keeps a short summary of its conversation and uses fewer tokens.")}
            </span>
          </span>
          <button type="button" onClick={compact} disabled={compacting || deleting} className={`${button} border border-line bg-surface text-ink hover:bg-surface-2`}>
            {compacting ? t("Compacting...") : t("Compact now")}
          </button>
        </div>
        <div className="flex items-center gap-3 px-3.5 py-3">
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-semibold text-ink">{t("Delete history")}</span>
            <span className="block text-[11.5px] leading-snug text-muted-foreground">
              {t("Clears the team chat, and the lead forgets it. The team and its work stay.")}
            </span>
          </span>
          <button type="button" onClick={() => setConfirming(true)} disabled={compacting || deleting} className={`${button} bg-danger-soft text-danger hover:bg-danger/15`}>
            {t("Delete")}
          </button>
        </div>
      </div>
      {confirming && (
        <ConfirmDialog
          title={t("Delete the team chat?")}
          description={t("Every message in this team's chat is deleted, and the lead forgets them. You can't undo this.")}
          rows={[
            [t("Deleted"), t("The team chat and what the lead remembers of it")],
            [t("Kept"), t("The team, its bots, their work and files")],
          ]}
          confirmLabel={t("Delete chat")}
          busyLabel={t("Deleting...")}
          danger
          onConfirm={remove}
          onClose={() => setConfirming(false)}
        />
      )}
      {note && <p className={`mt-2 text-[11.5px] ${note.bad ? "text-danger" : "text-muted-foreground"}`}>{note.text}</p>}
    </section>
  );
}

/** Who's in the project: the lead (it runs the team), every bot, and Add member. */
export function ProjectMembers({
  projectId,
  agents,
  onOpenLead,
  onOpenBot,
  onAdd,
}: {
  projectId: string;
  agents: AgentView[];
  onOpenLead: () => void;
  onOpenBot: (key: string) => void;
  onAdd: () => void;
}) {
  const t = useT();
  const row = "flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left transition hover:bg-surface-2";
  return (
    <section>
      <p className="mb-1.5 text-[12px] font-medium text-faint">{t("Members")}</p>
      <div className="space-y-0.5">
        <button type="button" onClick={onOpenLead} className={row}>
          <LeadOrb projectId={projectId} size={28} mark={false} />
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">{t("Stackee lead")}</span>
          <Crown size={17} className="shrink-0 text-muted-foreground" aria-label={t("Runs the team")} />
        </button>
        {agents.map((a) => (
          <button key={a.stage.key} type="button" onClick={() => onOpenBot(a.stage.key)} className={row} title={a.look.does}>
            <OrbFace color={a.look.color} character={a.look.character} icon={a.look.icon} state={a.state === "working" ? "working" : "idle"} size={28} />
            <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">{a.look.name}</span>
          </button>
        ))}
        <button type="button" onClick={onAdd} className={`${row} text-muted-foreground hover:text-ink`}>
          <span className="grid size-7 place-items-center">
            <Plus size={16} weight="bold" />
          </span>
          <span className="text-[13px] font-medium">{t("Add member")}</span>
        </button>
      </div>
    </section>
  );
}
