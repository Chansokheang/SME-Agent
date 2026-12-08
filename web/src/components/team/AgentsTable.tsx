"use client";

import { ArrowUUpLeft, BookmarkSimple, ChatCircleDots, GearSix, LinkBreak, Plus, Trash } from "@phosphor-icons/react";
import type { Message } from "@/lib/api";
import { Badge, btn, type MenuItem, RowMenu, tableClass, tableWrap, tdClass, thClass, type Tone } from "@/components/ui/kit";
import { type AgentState, type AgentView, type Prefs, STATE_LABEL } from "./agents";
import { OrbFace } from "./Orb";
import { useT } from "@/lib/i18n";

const TONE: Record<AgentState, Tone> = {
  working: "blue",
  your_turn: "amber",
  done: "green",
  waiting: "gray",
  skipped: "gray",
  new: "gray",
  idle: "gray",
};

/** The team as a table: each agent's step, what it waits for, its state, model and reports. */
export default function AgentsTable({
  agents,
  offTeam,
  prefs,
  messages,
  onOpen,
  onChat,
  onSettings,
  onSave,
  onDetach,
  onAttach,
  onDelete,
  onAdd,
}: {
  agents: AgentView[];
  offTeam: AgentView[];
  prefs: Prefs;
  messages: Record<string, Message[]>;
  onOpen: (key: string) => void;
  onChat: (key: string) => void;
  onSettings: (key: string) => void;
  onSave: (agent: AgentView) => void;
  onDetach: (key: string) => void;
  onAttach: (key: string) => void;
  onDelete: (key: string) => void;
  onAdd: () => void;
}) {
  const t = useT();
  const name = (key: string) => t(agents.find((a) => a.stage.key === key)?.look.name ?? key);
  const rows = [...agents.map((a) => ({ agent: a, off: false })), ...offTeam.map((a) => ({ agent: a, off: true }))];

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11.5px] text-muted-foreground">
          {offTeam.length
            ? t("{n} on the team · {off} detached. Every bot reports to the Stackee lead.", { n: agents.length, off: offTeam.length })
            : t("{n} on the team. Every bot reports to the Stackee lead.", { n: agents.length })}
        </p>
        <button type="button" onClick={onAdd} className={btn.secondary}>
          <Plus size={13} weight="bold" /> {t("Add bot")}
        </button>
      </div>
      <div className={tableWrap}>
        <div className="overflow-x-auto">
          <table className={`${tableClass} min-w-[940px] table-fixed`}>
            <colgroup>
              <col />
              <col className="w-[64px]" />
              <col className="w-[200px]" />
              <col className="w-[120px]" />
              <col className="w-[84px]" />
              <col className="w-[80px]" />
              <col className="w-[80px]" />
              <col className="w-[52px]" />
            </colgroup>
            <thead>
              <tr>
                {["Bot", "Step", "Starts when", "Status", "Model", "Helpers", "Reports"].map((h, i) => (
                  <th key={h} scope="col" className={thClass + (i >= 5 ? " text-right" : "")}>
                    {t(h)}
                  </th>
                ))}
                <th scope="col" className={thClass}>
                  <span className="sr-only">{t("Actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ agent, off }) => {
                const key = agent.stage.key;
                const reports = (messages[key] ?? []).filter((m) => m.role === "assistant").length;
                const helpers = prefs.helpers[key]?.length ?? 0;
                const items: MenuItem[] = [];
                if (!off && (!agent.custom || agent.stage.implemented)) items.push({ label: t("Chat with {name}", { name: t(agent.look.name) }), icon: ChatCircleDots, onClick: () => onChat(key) });
                items.push({ label: t("Settings"), icon: GearSix, onClick: () => onSettings(key) });
                items.push({ label: t("Save to Bots"), icon: BookmarkSimple, onClick: () => onSave(agent) });
                if (off) items.push({ label: t("Attach to team"), icon: ArrowUUpLeft, onClick: () => onAttach(key) });
                else items.push({ label: t("Detach from team"), icon: LinkBreak, danger: true, onClick: () => onDetach(key) });
                if (off && agent.custom) items.push({ label: t("Delete bot"), icon: Trash, danger: true, onClick: () => onDelete(key) });
                return (
                  <tr
                    key={key}
                    onClick={() => (off ? onSettings(key) : onOpen(key))}
                    className={`cursor-pointer transition-colors hover:bg-surface-2/50 ${off ? "opacity-60" : ""}`}
                  >
                    <td className={tdClass}>
                      <div className="flex min-w-0 items-center gap-2.5">
                        <OrbFace color={agent.look.color} character={agent.look.character} icon={agent.look.icon} state={off ? "waiting" : agent.state} size={28} />
                        <div className="min-w-0">
                          <p className="truncate font-medium">{t(agent.look.name)}</p>
                          <p className="truncate text-xs text-muted-foreground">{t(agent.look.does)}</p>
                        </div>
                      </div>
                    </td>
                    <td className={`${tdClass} font-mono text-xs tabular-nums text-muted-foreground`}>{off ? "—" : agent.wave}</td>
                    <td className={`${tdClass} truncate text-xs text-muted-foreground`}>
                      {off ? "—" : agent.needs.length ? agent.needs.map(name).join(", ") : t("Right away")}
                    </td>
                    <td className={tdClass}>
                      {off ? <Badge tone="gray">{t("Detached")}</Badge> : <Badge tone={TONE[agent.state]} pulse={agent.state === "working"}>{t(STATE_LABEL[agent.state])}</Badge>}
                    </td>
                    <td className={`${tdClass} font-mono text-xs capitalize text-muted-foreground`}>{prefs.models[key] ?? "opus"}</td>
                    <td className={`${tdClass} text-right tabular-nums text-muted-foreground`}>{helpers}</td>
                    <td className={`${tdClass} text-right tabular-nums text-muted-foreground`}>{reports}</td>
                    <td className={`${tdClass} px-2 text-right`} onClick={(e) => e.stopPropagation()}>
                      <RowMenu label={t("Actions for {name}", { name: t(agent.look.name) })} items={items} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
