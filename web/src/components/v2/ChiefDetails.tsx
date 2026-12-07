"use client";

import { Browser, Globe, X } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import AttachConnectors, { useConnectors } from "@/components/connectors/AttachConnectors";
import Skills, { useLibrarySkills } from "@/components/team/Skills";
import { Toggle } from "@/components/ui/motion";
import { api, type ChiefSettings } from "@/lib/api";
import { ChiefAvatar, CHIEF_EVENT, useChief } from "./ChiefChat";
import PanelCard from "./PanelCard";

/* The Chief's details, in the right panel beside its chat, as a bot's settings are: its name and the
 * owner's instructions for it, its skills, what it remembers, and its history (compact or delete). */

const label = "mb-1.5 block text-[12px] font-medium text-faint";
const field =
  "w-full rounded-lg border border-line bg-surface px-3 text-[13px] text-ink outline-none transition placeholder:text-faint focus:border-ink/30 focus:ring-2 focus:ring-ink/5";
const button = "inline-flex h-9 shrink-0 items-center rounded-lg px-3.5 text-[12px] font-medium transition disabled:opacity-50";

function Section({ title, description, hint, children }: { title: string; description?: string; hint?: string; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-2.5">
        <div className="flex min-h-5 items-center gap-2">
          <h3 className="text-[13px] font-semibold text-ink">{title}</h3>
          {hint && <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[10px] font-medium tabular-nums text-muted-foreground">{hint}</span>}
        </div>
        {description && <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}

/** part: settings (its name, instructions, skills and tools) or details (what it remembers, its history). */
export default function ChiefDetails({ part = "settings" }: { part?: "details" | "settings" }) {
  const [me, setMe] = useState<ChiefSettings | null>(null);
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const [memory, setMemory] = useState<{ id: number; text: string }[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const library = useLibrarySkills();
  const connectors = useConnectors();

  useEffect(() => {
    let live = true;
    api
      .getChiefSettings()
      .then((s) => {
        if (!live) return;
        setMe(s);
        setName(s.name);
        setNotes(s.instructions);
      })
      .catch((e) => live && setProblem(e instanceof Error ? e.message : "Couldn't load the Chief's settings"));
    api
      .getChiefNotes()
      .then((r) => live && setMemory(r.notes))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const save = async (change: Parameters<typeof api.saveChiefSettings>[0]) => {
    setProblem(null);
    try {
      const next = await api.saveChiefSettings(change);
      setMe(next);
      window.dispatchEvent(new Event(CHIEF_EVENT)); // its chat and tile show the new name
      return next;
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "Couldn't save it");
      return null;
    }
  };
  const saveName = async () => {
    const next = name.trim();
    if (!me || next === me.name) return;
    if (!next) return setName(me.name);
    const saved = await save({ name: next });
    if (!saved) setName(me.name);
  };
  const saveNotes = () => {
    if (me && notes.trim() !== me.instructions.trim()) save({ instructions: notes.trim() });
  };

  if (!me)
    return problem ? (
      <p className="p-4 text-[12px] text-danger">{problem}</p>
    ) : (
      <div className="m-4 h-40 animate-pulse rounded-lg bg-surface-2" aria-label="Loading the Chief's settings" />
    );

  const skillsOn = me.skills.filter((s) => s.enabled).length + library.filter((s) => !me.library_off.includes(s.id)).length;
  const toolsOn = Number(me.tools.web) + Number(me.tools.browser) + me.tools.connectors.length;
  if (part === "details")
    return (
      <div className="flex flex-col gap-6">
        <Section title="Memory" description="What the Chief keeps for every team: your preferences, picked up as you talk.">
          {memory.length ? (
            <ul className="divide-y divide-line rounded-lg border border-line">
              {memory.map((n) => (
                <li key={n.id} className="flex items-start gap-2 px-3 py-2.5">
                  <span className="min-w-0 flex-1 text-[12px] leading-relaxed text-ink">{n.text}</span>
                  <button
                    type="button"
                    onClick={async () => setMemory((await api.forgetChiefNote(n.id)).notes)}
                    aria-label="Forget this"
                    title="Forget this"
                    className="grid size-7 shrink-0 place-items-center rounded-md text-faint transition hover:bg-danger-soft hover:text-danger"
                  >
                    <X size={13} weight="bold" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[11.5px] text-muted-foreground">Nothing yet.</p>
          )}
        </Section>

        <History compacted={me.compacted} onCompacted={() => setMe((m) => (m ? { ...m, compacted: true } : m))} />
      </div>
    );

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-4">
        <label className="block">
          <span className={label}>Name</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={saveName}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            maxLength={40}
            className={`${field} h-10`}
          />
        </label>
        <label className="block">
          <span className={label}>Instructions</span>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            onBlur={saveNotes}
            rows={4}
            maxLength={4000}
            placeholder="How the Chief works for you, e.g. Answer in Korean. Keep answers to a few lines. Start new teams with the developer bots."
            className={`${field} resize-y py-2 leading-relaxed`}
          />
          <span className="mt-1 block text-[11.5px] text-faint">The Chief follows these in every answer, across all your teams.</span>
        </label>
        {problem && <p className="text-[11.5px] text-danger">{problem}</p>}
      </section>

      <Section title="Skills" description="Know-how the Chief reads with every answer." hint={`${skillsOn} on`}>
        <Skills
          value={me.skills}
          onChange={(skills) => save({ skills })}
          library={library}
          libraryOff={me.library_off}
          onLibraryOffChange={(off) => save({ library_off: off })}
        />
      </Section>

      <Section title="Tools" description="What the Chief can use when it answers you. It never opens files or runs commands." hint={`${toolsOn} on`}>
        <ul className="divide-y divide-line rounded-lg border border-line">
          <ToolRow
            icon={<Globe size={16} />}
            name="Search the web"
            does="Looks things up and reads pages, for current facts and your links."
            on={me.tools.web}
            onToggle={() => save({ tools: { ...me.tools, web: !me.tools.web } })}
          />
          <ToolRow
            icon={<Browser size={16} />}
            name="Use a browser"
            does="A browser of its own you can watch in its chat. It hands it to you for sign-ins and asks before anything it can't undo."
            on={me.tools.browser}
            onToggle={() => save({ tools: { ...me.tools, browser: !me.tools.browser } })}
          />
        </ul>
        <p className="mb-1.5 mt-4 text-[12px] font-medium text-faint">Services</p>
        <AttachConnectors connectors={connectors} value={me.tools.connectors} onChange={(ids) => save({ tools: { ...me.tools, connectors: ids } })} setKeys={null} />
      </Section>
    </div>
  );
}

function ToolRow({ icon, name, does, on, onToggle }: { icon: React.ReactNode; name: string; does: string; on: boolean; onToggle: () => void }) {
  return (
    <li className="flex items-center gap-3 px-3 py-2.5">
      <span className={`grid size-8 shrink-0 place-items-center rounded-lg bg-surface-2 transition-colors ${on ? "text-ink" : "text-faint"}`}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className={`block text-[12.5px] font-medium transition-colors ${on ? "text-ink" : "text-muted-foreground"}`}>{name}</span>
        <span className="block text-[11.5px] leading-snug text-muted-foreground">{does}</span>
      </span>
      <Toggle on={on} label={name} onClick={onToggle} />
    </li>
  );
}

/** Compact context and Delete history, as a project's details have them. */
function History({ compacted, onCompacted }: { compacted: boolean; onCompacted: () => void }) {
  const [compacting, setCompacting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);

  const compact = async () => {
    setCompacting(true);
    setNote(null);
    try {
      const r = await api.compactChief();
      setNote({ text: r.note });
      if (r.compacted) onCompacted();
    } catch (e) {
      setNote({ text: e instanceof Error ? e.message : "Couldn't compact the conversation", bad: true });
    } finally {
      setCompacting(false);
    }
  };
  const remove = async () => {
    setDeleting(true);
    setNote(null);
    try {
      await api.clearChief();
      window.dispatchEvent(new Event(CHIEF_EVENT));
      setNote({ text: "The Chief's chat is deleted. What it remembers stays." });
    } catch (e) {
      setNote({ text: e instanceof Error ? e.message : "Couldn't delete the history", bad: true });
    } finally {
      setDeleting(false);
      setConfirming(false);
    }
  };

  return (
    <section>
      <div className="divide-y divide-line rounded-xl border border-line">
        <div className="flex items-center gap-3 px-3.5 py-3">
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-semibold text-ink">Compact context</span>
            <span className="block text-[11.5px] leading-snug text-muted-foreground">
              {compacted
                ? "The older chat is a short summary now. Compact again to fold in what came since."
                : "The Chief keeps a short summary of the chat so far and uses fewer tokens."}
            </span>
          </span>
          <button type="button" onClick={compact} disabled={compacting || deleting} className={`${button} border border-line bg-surface text-ink hover:bg-surface-2`}>
            {compacting ? "Compacting..." : "Compact now"}
          </button>
        </div>
        <div className="flex items-center gap-3 px-3.5 py-3">
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-semibold text-ink">Delete history</span>
            <span className="block text-[11.5px] leading-snug text-muted-foreground">
              {confirming
                ? "Delete every message in the Chief's chat? This can't be undone."
                : "The chat's messages go and the Chief starts fresh. Its memory and your teams stay."}
            </span>
          </span>
          {confirming ? (
            <span className="flex shrink-0 gap-1.5">
              <button type="button" onClick={() => setConfirming(false)} disabled={deleting} className={`${button} text-muted-foreground hover:bg-surface-2`}>
                Cancel
              </button>
              <button type="button" onClick={remove} disabled={deleting} className={`${button} bg-danger text-white hover:bg-danger/90`}>
                {deleting ? "Deleting..." : "Delete"}
              </button>
            </span>
          ) : (
            <button type="button" onClick={() => setConfirming(true)} disabled={compacting} className={`${button} bg-danger-soft text-danger hover:bg-danger/15`}>
              Delete
            </button>
          )}
        </div>
      </div>
      {note && <p className={`mt-2 text-[11.5px] ${note.bad ? "text-danger" : "text-muted-foreground"}`}>{note.text}</p>}
    </section>
  );
}

/** The Chief's right panel: its card (face, name), then Details (memory, history) or Settings. */
export function ChiefPanel({ close }: { close: React.ReactNode }) {
  const { chat } = useChief();
  const [tab, setTab] = useState<"details" | "settings">("details");
  return (
    <>
      <PanelCard
        color="#ff6a3d"
        face={<ChiefAvatar size={74} busy={chat?.busy} />}
        name={chat?.name || "Chief"}
        does="Looks after all your teams, and starts new ones for you."
        close={close}
        tabs={[
          { id: "details", label: "Details" },
          { id: "settings", label: "Settings" },
        ]}
        tab={tab}
        onTab={setTab}
      />
      <div className="min-h-0 flex-1 overflow-y-auto p-4 pb-10">
        <ChiefDetails key={tab} part={tab} />
      </div>
    </>
  );
}
