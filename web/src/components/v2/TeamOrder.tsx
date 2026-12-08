"use client";

import { ArrowRight, Info } from "@phosphor-icons/react";
import type { LeadTask } from "@/lib/api";
import type { AgentView } from "@/components/team/agents";
import { OrbFace } from "@/components/team/Orb";
import { useT, useTText } from "@/lib/i18n";

/**
 * Who waits for whom, without opening the team map: the bots in the order they work (bots in the same
 * step side by side), and what each bot with work in line is waiting for right now (the lead's own
 * reason, from the task board). A team with no order says so plainly.
 */
export default function TeamOrder({
  agents,
  tasks,
  onMap,
}: {
  /** The bots connected to the lead. */
  agents: AgentView[];
  tasks: LeadTask[];
  onMap: () => void;
}) {
  const tt = useT(); // `t` is a task below
  const tText = useTText();
  if (agents.length < 2) return null;
  const steps = new Map<number, AgentView[]>();
  for (const a of [...agents].sort((x, y) => x.wave - y.wave)) steps.set(a.wave, [...(steps.get(a.wave) ?? []), a]);
  const groups = [...steps.values()];
  const loose = groups.length === 1;
  const names = Object.fromEntries(agents.map((a) => [a.stage.key, a.look.name]));
  // Each bot's first task in line that waits, with the lead's reason.
  const seen = new Set<string>();
  const waits = tasks
    .filter((t) => t.status === "todo" && t.note && /^(Waits|After)/.test(t.note))
    .filter((t) => (seen.has(t.bot) ? false : (seen.add(t.bot), true)))
    .slice(0, 3);

  return (
    <section className="space-y-2">
      <p className="text-[12px] font-medium text-faint">{tt("Who waits for whom")}</p>
      {loose ? (
        <div className="flex items-start gap-2 rounded-lg bg-amber-50 px-2.5 py-2 text-[12px] leading-snug text-amber-900">
          <Info size={14} weight="bold" className="mt-px shrink-0" />
          <span>
            {tt("No order set: these bots don't wait for each other.")}{" "}
            <button type="button" onClick={onMap} className="font-medium underline underline-offset-2 hover:no-underline">
              {tt("Set who waits for whom")}
            </button>
          </span>
        </div>
      ) : (
        <ol className="flex flex-wrap items-center gap-x-1 gap-y-1.5" aria-label={tt("The order the bots work in")}>
          {groups.map((group, n) => (
            <li key={n} className="flex items-center gap-1">
              {n > 0 && <ArrowRight size={11} weight="bold" className="mr-0.5 shrink-0 text-faint" aria-hidden />}
              <span
                className="inline-flex items-center gap-1 rounded-full bg-surface-2 py-0.5 pl-0.5 pr-2 text-[11.5px] text-ink"
                title={group.length > 1 ? tt("These work at the same time") : undefined}
              >
                {group.map((a) => (
                  <OrbFace key={a.stage.key} color={a.look.color} character={a.look.character} icon={a.look.icon} state="idle" size={16} />
                ))}
                {group.map((a) => a.look.name).join(" + ")}
              </span>
            </li>
          ))}
        </ol>
      )}
      {waits.length > 0 && (
        <ul className="space-y-0.5">
          {waits.map((t) => {
            // In Korean the lead's reason reads as its own phrase after the name.
            const said = tText(t.note!);
            return (
              <li key={t.id} className="text-[12px] leading-snug text-muted-foreground">
                <span className="font-medium text-ink">{names[t.bot] ?? t.bot}</span>
                {said !== t.note ? (
                  `: ${said}`
                ) : (
                  <>
                    {" "}
                    {t.note!.charAt(0).toLowerCase()}
                    {t.note!.slice(1)}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
