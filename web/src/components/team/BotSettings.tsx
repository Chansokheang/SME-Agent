"use client";

import RepoConnect from "@/components/bots/RepoConnect";
import { ArrowCounterClockwise, BookmarkSimple, CaretDown, Check, CircleNotch, Lock, MagicWand, Plus, SealCheck, Lightning, X, LinkBreak, type Icon } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Logo } from "@/components/ui/brands";
import type { LogoBrand } from "@/components/ui/brand-logos";
import { Toggle } from "@/components/ui/motion";
import { RowMenu } from "@/components/ui/kit";
import { api, type ClaudeAccounts, OPENAI_COMPUTER, type OpenAIAccounts, type OpenAIModel } from "@/lib/api";
import { useT } from "@/lib/i18n";
import BotConnectors from "./BotConnectors";
import BrowserSites from "./BrowserSites";
import CheckCommands from "./CheckCommands";
import ComputerStatus from "./ComputerStatus";
import FileAccess from "./FileAccess";
import ImageAccount from "./ImageAccount";
import LookPicker from "./LookPicker";
import { BotAutomations } from "@/components/automations/AutomationsPanel";
import AttachConnectors, { useConnectors } from "@/components/connectors/AttachConnectors";
import Skills, { useLibrarySkills } from "./Skills";
import {
  type AgentView,
  type Approval,
  BROWSER_BOTS,
  BUILT_IN,
  builtInSkillsFor,
  type CustomAgent,
  CUSTOM_TOOLS,
  HELPERS,
  LEAD,
  type Model,
  type Prefs,
  TOOLS,
} from "./agents";

const MODELS: { id: Model; name: string; note: string }[] = [
  { id: "opus", name: "Opus", note: "Most careful" },
  { id: "sonnet", name: "Sonnet", note: "Faster" },
  { id: "haiku", name: "Haiku", note: "Quickest" },
];

const APPROVAL: { id: Approval; name: string; note: string; icon: typeof SealCheck }[] = [
  { id: "ask", name: "Wait for my approval", note: "The lead lets you know and waits.", icon: SealCheck },
  { id: "auto", name: "Approve automatically", note: "The lead approves it and moves on.", icon: Lightning },
];

/** One bot's settings, shown in its side panel next to its chat. */
export default function BotSettings({
  projectId,
  agent,
  prefs,
  isApi,
  update,
  attach,
  detach,
  who,
  onDisconnect,
  onEdit,
  setKeys = null,
  projectName = "",
}: {
  projectId: string;
  /** For naming things it makes, such as the GitHub repository. */
  projectName?: string;
  agent: AgentView;
  prefs: Prefs;
  isApi: boolean;
  update: (change: (p: Prefs) => Prefs) => void;
  attach: (helper: string) => void;
  detach: (helper: string) => void;
  /** A connected bot's name and colour (or the lead's). */
  who: (key: string) => { name: string; color: string };
  onDisconnect: (from: string, to: string) => void;
  /** Only for bots the owner added: their name, job and colour. */
  onEdit?: (change: Partial<CustomAgent>) => void;
  /** The project's keys that have a value, to tell whether each MCP server is ready. */
  setKeys?: Set<string> | null;
  /** A token was set from these settings: read the project's keys again. */
  onKeysChanged?: () => void;
}) {
  const t = useT();
  const { look, stage } = agent;
  const key = stage.key;
  // A bot you made runs on Sonnet unless you pick another model (backend custom_bots.stage).
  const model = prefs.models[key] ?? (agent.custom ? "sonnet" : "opus");
  const turns = prefs.turns[key] ?? look.turns;
  const notes = prefs.notes[key] ?? "";
  const toolPrefs = prefs.tools[key] ?? {};
  // Stackee's own skills on it (a bot you made gets secure-coding while it may change code).
  const ownBuiltIn = builtInSkillsFor(key, !!agent.custom, toolPrefs.code ?? false);
  const attached = prefs.helpers[key] ?? [];
  const approval = prefs.approval[key] ?? "ask";
  const builtIn = (BUILT_IN[key] ?? []).filter((m) => !m.apiOnly || isApi);
  const fitting = agent.custom ? HELPERS : HELPERS.filter((h) => h.stages.includes(key));
  const tools = TOOLS[key] ?? CUSTOM_TOOLS;
  const edges = prefs.canvas?.edges ?? [];
  const from = edges.filter((e) => e.to === key);
  const to = edges.filter((e) => e.from === key);
  const onTeam = Boolean(prefs.canvas?.nodes[key]);
  // The account it runs on, as its picker reports it: an OpenAI one shows OpenAI's models instead of Claude's.
  const [account, setAccount] = useState("");
  // The short part (job, instructions, skills, approval, files, connectors) shows; the rest waits under Advanced.
  const [advanced, setAdvanced] = useState(false);
  const onOpenAI = account.startsWith("openai:");
  const library = useLibrarySkills();
  const connectors = useConnectors();
  const onConnectors = (prefs.connectors?.[key] ?? []).filter((id) => connectors?.some((c) => c.id === id));

  const set = <K extends "models" | "turns" | "notes" | "tools" | "approval">(field: K, value: Prefs[K][string]) =>
    update((p) => ({ ...p, [field]: { ...p[field], [key]: value } }));

  return (
    <div>
      {agent.custom && onEdit && (
        <Section title="Bot" description="Its name and job.">
          <div className="flex items-center gap-3">
            <span
              className="grid size-[76px] shrink-0 place-items-center rounded-2xl transition-colors duration-200"
              style={{ background: look.soft, color: look.color }}
              aria-hidden
            >
              <look.icon size={30} weight="fill" />
            </span>
            <div className="min-w-0 flex-1 space-y-2">
              <input
                value={agent.custom.name}
                onChange={(e) => onEdit({ name: e.target.value })}
                aria-label={t("Name")}
                className="h-9 w-full rounded-lg border border-line bg-surface px-3 text-sm font-semibold outline-none transition-shadow focus:ring-2"
                style={{ ["--tw-ring-color" as string]: `${look.color}40` }}
              />
              <input
                value={agent.custom.does}
                onChange={(e) => onEdit({ does: e.target.value })}
                aria-label={t("What it does")}
                placeholder={t("What it does")}
                className="h-9 w-full rounded-lg border border-line bg-surface px-3 text-sm outline-none transition-shadow focus:ring-2"
                style={{ ["--tw-ring-color" as string]: `${look.color}40` }}
              />
            </div>
          </div>
        </Section>
      )}

      <Section title="Instructions" description="Added to every run.">
        <textarea
          value={notes}
          onChange={(e) => set("notes", e.target.value)}
          rows={notes.split("\n").length > 3 ? 7 : 3}
          placeholder={t("e.g. friendly tone, prices in won, mention free parking")}
          className="w-full resize-y rounded-lg border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-transparent focus:ring-2"
          style={{ ["--tw-ring-color" as string]: look.color }}
        />
        <Enhance projectId={projectId} bot={key} name={look.name} does={look.does} brief={notes} color={look.color} onUse={(text) => set("notes", text)} />
      </Section>

      <Section
        title="Skills"
        description="Know-how it follows on every run."
        hint={t("{n} on", {
          n:
            ownBuiltIn.filter((b) => !(prefs.skillsOff?.[key] ?? []).includes(b.id)).length +
            library.filter((s) => !(prefs.libraryOff?.[key] ?? []).includes(s.id)).length +
            (prefs.skills?.[key] ?? []).filter((x) => x.enabled).length,
        })}
      >
        <Skills
          value={prefs.skills?.[key] ?? []}
          onChange={(skills) => update((p) => ({ ...p, skills: { ...p.skills, [key]: skills } }))}
          builtIn={ownBuiltIn}
          off={prefs.skillsOff?.[key] ?? []}
          onOffChange={(off) => update((p) => ({ ...p, skillsOff: { ...p.skillsOff, [key]: off } }))}
          library={library}
          libraryOff={prefs.libraryOff?.[key] ?? []}
          onLibraryOffChange={(off) => update((p) => ({ ...p, libraryOff: { ...p.libraryOff, [key]: off } }))}
        />
      </Section>

      {key === "05-deploy" && (
        <Section title="Accounts" description="Where this team's site goes online.">
          <BotConnectors projectId={projectId} projectName={projectName} />
        </Section>
      )}

      {agent.custom && (
        <Section
          title="GitHub repository"
          description="The repo it works on. Saved back on approval."
          hint={(toolPrefs.github ?? false) ? t("on") : t("off")}
        >
          <RepoConnect
            projectId={projectId}
            compact
            onChange={(info) => info.connected && !(toolPrefs.github ?? false) && set("tools", { ...toolPrefs, github: true })}
          />
        </Section>
      )}

      <Section title="When its work is ready" description="It reports to the lead either way.">
        <div role="radiogroup" aria-label={t("When its work is ready")} className="grid grid-cols-2 gap-2">
          {APPROVAL.map((a) => {
            const on = approval === a.id;
            return (
              <button
                key={a.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => set("approval", a.id)}
                className="flex min-w-0 items-start gap-2 rounded-lg border px-3 py-2 text-left transition-[background-color,border-color,transform] duration-150 hover:bg-surface-2 active:scale-[0.98]"
                style={on ? { borderColor: look.color, background: `${look.color}0d` } : { borderColor: "var(--color-line)" }}
              >
                <a.icon
                  size={15}
                  weight={on ? "fill" : "regular"}
                  className="mt-0.5 shrink-0"
                  style={{ color: on ? look.color : "var(--color-muted-foreground)" }}
                />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold" style={{ color: on ? look.color : "var(--color-ink)" }}>
                    {t(a.name)}
                  </span>
                  <span className="block text-[10px] leading-snug text-muted-foreground">{t(a.note)}</span>
                </span>
              </button>
            );
          })}
        </div>
      </Section>

      <Section title="Files" description="What it may do with files.">
        <FileAccess projectId={projectId} bot={key} color={look.color} />
      </Section>

      <Section title="Connectors" description="Services it may use. Set them up in Settings, Connectors." hint={t("{n} on", { n: onConnectors.length })}>
        <AttachConnectors
          connectors={connectors}
          value={onConnectors}
          setKeys={setKeys}
          onChange={(ids) => update((p) => ({ ...p, connectors: { ...p.connectors, [key]: ids } }))}
        />
      </Section>

      <Section title="Automations" description="Work it does on a schedule.">
        <BotAutomations projectId={projectId} bot={key} />
      </Section>

      <button
        type="button"
        onClick={() => setAdvanced((v) => !v)}
        aria-expanded={advanced}
        className="group mt-2 flex w-full items-center gap-3 rounded-lg px-1 py-3 text-left"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-ink">{t("Advanced")}</span>
          <span className="block truncate text-[11.5px] text-muted-foreground">
            {agent.custom
              ? t("Tools, helpers, account, model, look and wiring. The defaults work.")
              : t("Tools, helpers, account, model and wiring. The defaults work.")}
          </span>
        </span>
        <CaretDown size={14} weight="bold" className={`shrink-0 text-muted-foreground transition-transform duration-200 group-hover:text-ink ${advanced ? "rotate-180" : ""}`} />
      </button>

      {advanced && (
      <div className="anim-in border-t border-line">

      <Section title="Tools" description="What it may use.">
        <ul className="divide-y divide-line rounded-lg border border-line">
          {tools.map((tool) => {
            // "Use a computer": on for a bot that changes code until you set it (backend custom_bots.tools).
            const fallback = tool.id === "checks" && agent.custom ? Boolean(toolPrefs.code ?? false) : tool.on;
            const on = tool.required ? true : (toolPrefs[tool.id] ?? fallback);
            return (
              <li key={tool.id} className="row-hover flex flex-wrap items-center gap-3 px-3 py-2.5">
                <Tile icon={tool.icon} brand={TOOL_BRANDS[tool.id]} on={on} color={look.color} soft={look.soft} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{t(tool.name)}</span>
                  <span className="block text-xs text-muted-foreground">{t(tool.does)}</span>
                </span>
                {tool.required && (
                  <span className="inline-flex items-center gap-1 text-[10px] text-faint" title={t("Part of this bot's job, so it stays on")}>
                    <Lock size={11} /> {t("Required")}
                  </span>
                )}
                <Switch
                  on={on}
                  color={look.color}
                  label={tool.required ? t("{name} (required)", { name: t(tool.name) }) : t(tool.name)}
                  disabled={tool.required}
                  onClick={() => set("tools", { ...toolPrefs, [tool.id]: !on })}
                />
                {tool.id === "images" && on && agent.custom && (
                  <ImageAccount
                    projectId={projectId}
                    bot={key}
                    value={prefs.imageAccounts?.[key] ?? ""}
                    onChange={(id) => update((p) => ({ ...p, imageAccounts: { ...p.imageAccounts, [key]: id } }))}
                    model={prefs.imageModels?.[key] ?? ""}
                    onModel={(model) => update((p) => ({ ...p, imageModels: { ...p.imageModels, [key]: model } }))}
                  />
                )}
                {tool.id === "browser" && on && (agent.custom || BROWSER_BOTS.has(key)) && (
                  <BrowserSites
                    projectId={projectId}
                    bot={key}
                    value={prefs.browserSites?.[key] ?? []}
                    onChange={(sites) => update((p) => ({ ...p, browserSites: { ...p.browserSites, [key]: sites } }))}
                  />
                )}
                {tool.id === "checks" && on && !agent.custom && <ComputerStatus projectId={projectId} />}
                {tool.id === "checks" && on && agent.custom && (
                  <>
                    <ComputerStatus projectId={projectId} commands />
                    <CheckCommands
                      value={prefs.checks?.[key] ?? []}
                      onChange={(commands) => update((p) => ({ ...p, checks: { ...p.checks, [key]: commands } }))}
                    />
                  </>
                )}
              </li>
            );
          })}
        </ul>
      </Section>




      <Section title="Helpers" description="Smaller bots working under it." hint={t("{n} on this bot", { n: attached.length + builtIn.length })}>
        <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line">
          {builtIn.map((m) => (
            <li key={m.name} className="flex items-center gap-3 px-3 py-2.5">
              <Tile icon={m.icon} on color={look.color} soft={look.soft} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{t(m.name)}</span>
                <span className="block text-xs text-muted-foreground">{t("Part of this bot")}</span>
              </span>
              <span className="inline-flex w-[5.5rem] items-center justify-center gap-1 text-[10px] text-faint">
                <Lock size={11} /> {t("Built in")}
              </span>
            </li>
          ))}
          {fitting.map((h) => {
            const on = attached.includes(h.id);
            return (
              <li key={h.id} className="row-hover flex items-center gap-3 px-3 py-2.5">
                <Tile icon={h.icon} on={on} color={look.color} soft={look.soft} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{t(h.name)}</span>
                  <span className="block text-xs text-muted-foreground">{t(h.does)}</span>
                </span>
                <button
                  type="button"
                  onClick={() => (on ? detach(h.id) : attach(h.id))}
                  aria-pressed={on}
                  title={on ? t("Detach {name}", { name: t(h.name) }) : t("Attach {name}", { name: t(h.name) })}
                  className={`inline-flex h-7 w-[5.5rem] shrink-0 items-center justify-center gap-1 rounded-md text-xs font-semibold transition-[background-color,color,border-color,transform] duration-150 active:scale-95 ${
                    on ? "text-white" : "border border-line-strong bg-surface text-ink hover:bg-surface-2"
                  }`}
                  style={on ? { background: look.color } : undefined}
                >
                  {on ? <Check size={12} weight="bold" /> : <Plus size={12} weight="bold" />}
                  {on ? t("Attached") : t("Attach")}
                </button>
              </li>
            );
          })}
        </ul>
      </Section>

      <Section title="Account" description="One job at a time per account.">
        <BotAccount projectId={projectId} bot={key} onChosen={setAccount} />
      </Section>

      {onOpenAI ? (
        <Section title="Model" description="The OpenAI model.">
          <OpenAIModels
            value={prefs.openai?.[key] ?? ""}
            color={look.color}
            onChange={(id) =>
              update((p) => {
                const next = { ...(p.openai ?? {}) };
                if (id) next[key] = id;
                else delete next[key];
                return { ...p, openai: next };
              })
            }
          />
        </Section>
      ) : (
      <Section title="Model" description="The Claude model.">
        <div className="grid grid-cols-3 gap-2">
          {MODELS.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => set("models", m.id)}
              aria-pressed={model === m.id}
              className="rounded-lg border px-3 py-2 text-left transition-[background-color,border-color,transform] duration-150 hover:bg-surface-2 active:scale-[0.98]"
              style={model === m.id ? { borderColor: look.color, background: `${look.color}0d` } : { borderColor: "var(--color-line)" }}
            >
              <span className="block text-sm font-semibold" style={{ color: model === m.id ? look.color : "var(--color-ink)" }}>
                {m.name}
              </span>
              <span className="block text-[10px] text-muted-foreground">{t(m.note)}</span>
            </button>
          ))}
        </div>
      </Section>
      )}

      <Section title="Turns per run" description="Steps before it reports back.">
        <div className="flex items-center gap-4">
        <input
          type="range"
          min={5}
          max={look.turns * 2}
          step={5}
          value={turns}
          onChange={(e) => set("turns", Number(e.target.value))}
          className="w-full"
          style={{ accentColor: look.color }}
          aria-label={t("Turns per run")}
        />
          <span className="w-10 shrink-0 text-right text-sm font-semibold tabular-nums">{turns}</span>
        </div>
        <p className="mt-1 text-[10px] text-faint">{t("Usually {n}", { n: look.turns })}</p>
      </Section>

      {agent.custom && onEdit && (
        <Section title="Look" description="Its colour and character on the team.">
          <LookPicker
            color={agent.custom.color}
            character={agent.custom.character}
            onColor={(color) => onEdit({ color })}
            onCharacter={(character) => onEdit({ character })}
          />
        </Section>
      )}

      <Section title="Wiring" description="Who it gets work from and hands to." hint={agent.connected ? t("step {n}", { n: agent.wave }) : onTeam ? t("not connected") : t("not on the team")}>
        {!onTeam ? (
          <p className="text-xs text-muted-foreground">{t("Add it to the team, then wire it on the canvas.")}</p>
        ) : (
          <div className="space-y-2.5">
            <ConnRow label="Gets work from" keys={from.map((e) => e.from)} who={who} onCut={(k) => onDisconnect(k, key)} empty="Nobody yet: draw a line on the canvas." />
            <ConnRow label="Hands work to" keys={to.map((e) => e.to)} who={who} onCut={(k) => onDisconnect(key, k)} empty="Nobody: it reports to the lead." />
          </div>
        )}
      </Section>
      </div>
      )}
    </div>
  );
}

/** A bot's actions, in its panel's header: save it to Bots, reset its settings, take it off the team. */
export function BotActions({
  agent,
  onTeam,
  update,
  onSave,
  onRemove,
}: {
  agent: AgentView;
  onTeam: boolean;
  update: (change: (p: Prefs) => Prefs) => void;
  /** Save to Bots; no button without it (/v2). */
  onSave?: () => void;
  onRemove: () => void;
}) {
  const t = useT();
  const key = agent.stage.key;
  const [saved, setSaved] = useState(false);
  const reset = () =>
    update((p) => {
      const drop = <T,>(record: Record<string, T> | undefined) => Object.fromEntries(Object.entries(record ?? {}).filter(([k]) => k !== key));
      return {
        ...p,
        models: drop(p.models),
        openai: drop(p.openai),
        turns: drop(p.turns),
        notes: drop(p.notes),
        tools: drop(p.tools),
        helpers: drop(p.helpers),
        mcp: drop(p.mcp),
        connectors: drop(p.connectors),
        skills: drop(p.skills),
        approval: drop(p.approval),
      };
    });
  return (
    <>
      {onSave && (
      <button
        type="button"
        onClick={() => {
          onSave();
          setSaved(true);
          window.setTimeout(() => setSaved(false), 2400);
        }}
        title={t("Saves its name, instructions and tools to Bots, to use in other teams")}
        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line px-2.5 text-[11.5px] font-medium transition hover:bg-surface-2"
        style={saved ? { color: agent.look.color, borderColor: `${agent.look.color}66` } : undefined}
      >
        {saved ? <Check size={14} weight="bold" /> : <BookmarkSimple size={14} />}
        <span className="hidden sm:inline">{saved ? t("Saved to Bots") : t("Save to Bots")}</span>
      </button>
      )}
      <RowMenu
        label={t("More for {name}", { name: t(agent.look.name) })}
        items={[
          { label: t("Reset settings"), icon: ArrowCounterClockwise, onClick: reset },
          ...(onTeam ? [{ label: t("Take off the team"), icon: LinkBreak, danger: true, onClick: onRemove }] : []),
        ]}
      />
    </>
  );
}

/** Writes out the owner's brief idea as clear instructions; the owner keeps, edits or discards them. */
function Enhance({ projectId, bot, name, does, brief, color, onUse }: { projectId: string; bot: string; name: string; does: string; brief: string; color: string; onUse: (text: string) => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [before, setBefore] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ready = brief.trim().length >= 3;

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      setDraft((await api.enhanceInstructions(projectId, { name, does, brief: brief.trim(), bot })).instructions);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={run}
          disabled={!ready || busy}
          title={ready ? t("Write these out as clear instructions") : t("Write a brief idea first")}
          className="inline-flex h-7 items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 text-xs font-medium text-ink transition hover:bg-surface-2 disabled:opacity-50"
        >
          {busy ? <CircleNotch size={13} className="animate-spin" /> : <MagicWand size={13} style={{ color }} />}
          {busy ? t("Writing...") : t("Enhance")}
        </button>
        {before !== null && !draft && (
          <button
            type="button"
            onClick={() => {
              onUse(before);
              setBefore(null);
            }}
            className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:text-ink"
          >
            <ArrowCounterClockwise size={12} /> {t("Back to my idea")}
          </button>
        )}
        {!ready && !busy && <span className="text-[10px] text-faint">{t("A few words is enough.")}</span>}
      </div>
      {error && <p className="mt-1.5 text-xs text-danger">{error}</p>}
      {draft && (
        <div className="mt-2 rounded-lg border p-3" style={{ borderColor: `${color}55`, background: `${color}0d` }}>
          <p className="text-[10px] font-medium text-muted-foreground">{t("Suggested instructions")}</p>
          <p className="mt-1.5 whitespace-pre-wrap text-[11.5px] leading-relaxed">{draft}</p>
          <div className="mt-2.5 flex gap-2">
            <button
              type="button"
              onClick={() => {
                setBefore(brief);
                onUse(draft);
                setDraft(null);
              }}
              className="inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-xs font-medium text-white"
              style={{ background: color }}
            >
              <Check size={12} weight="bold" /> {t("Use these")}
            </button>
            <button type="button" onClick={run} disabled={busy} className="h-7 rounded-md px-2 text-xs text-muted-foreground hover:text-ink">
              {t("Try again")}
            </button>
            <button type="button" onClick={() => setDraft(null)} className="h-7 rounded-md px-2 text-xs text-muted-foreground hover:text-ink">
              {t("Discard")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** "GPT-6.2-Astra" reads "6.2 Astra" on a card, the way the Claude cards say "Opus". */
function shortName(name: string) {
  return name.replace(/^gpt[-\s]*/i, "").replace(/-/g, " ").trim() || name;
}

/** The first phrase of OpenAI's description, like the Claude cards' notes: "Most capable", "Fast". */
function tagline(note: string) {
  const head = note
    .replace(/^our\s+/i, "")
    .split(/,|\.|;|\s(?:for|that|with|and|which)\s/i)[0]
    .replace(/\s+model$/i, "")
    .trim();
  return head ? head[0].toUpperCase() + head.slice(1) : note;
}

/**
 * The OpenAI models Codex offers, for a bot on an OpenAI account: the newest three as cards, older
 * ones in a list. Nothing picked: Codex's own default.
 */
function OpenAIModels({ value, color, onChange }: { value: string; color: string; onChange: (id: string) => void }) {
  const t = useT();
  const [models, setModels] = useState<OpenAIModel[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api
      .getOpenAIModels()
      .then((r) => live && setModels(r.models))
      .catch((e) => live && setError((e as Error).message));
    return () => {
      live = false;
    };
  }, []);

  if (error) return <p className="text-xs text-danger">{t("Couldn't load OpenAI's models. {error}", { error })}</p>;
  if (!models) return <p className="text-xs text-muted-foreground">{t("Loading models…")}</p>;
  if (models.length === 0)
    return (
      <p className="text-xs leading-relaxed text-muted-foreground">
        {t("It uses Codex's default model. The list of models appears here after Codex has run once on this computer.")}
      </p>
    );

  const top = models.slice(0, 3);
  const older = models.slice(3);
  // A model Codex no longer lists still shows, so the choice isn't lost silently.
  const unknown = value && !models.some((m) => m.id === value) ? value : "";
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-3 gap-2">
        {top.map((m) => {
          const on = value === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => onChange(on ? "" : m.id)}
              aria-pressed={on}
              title={`${m.name}: ${m.note}`}
              className="min-w-0 rounded-lg border px-3 py-2 text-left transition-[background-color,border-color,transform] duration-150 hover:bg-surface-2 active:scale-[0.98]"
              style={on ? { borderColor: color, background: `${color}0d` } : { borderColor: "var(--color-line)" }}
            >
              <span className="block truncate text-sm font-semibold" style={{ color: on ? color : "var(--color-ink)" }}>
                {shortName(m.name)}
              </span>
              <span className="block truncate text-[10px] text-muted-foreground">{tagline(m.note)}</span>
            </button>
          );
        })}
      </div>
      {(older.length > 0 || unknown) && (
        <select
          value={older.some((m) => m.id === value) || unknown ? value : ""}
          onChange={(e) => onChange(e.target.value)}
          aria-label={t("Older OpenAI models")}
          className="h-9 w-full rounded-lg border border-line bg-surface px-2.5 text-sm outline-none focus:border-primary"
        >
          <option value="">{t("Older models…")}</option>
          {unknown && <option value={unknown}>{t("{model} (no longer listed)", { model: unknown })}</option>}
          {older.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}: {m.note}
            </option>
          ))}
        </select>
      )}
      <p className="text-[10px] text-faint">
        {value ? t("Click the chosen model again to go back to Codex's default.") : t("Nothing picked: it uses Codex's default model.")}
      </p>
    </div>
  );
}

/** Which account the bot runs on: the default, this computer's login, or one of the saved accounts. */
export function BotAccount({
  projectId,
  bot,
  onChosen,
}: {
  projectId: string;
  bot: string;
  /** The account it runs on now ("" = the default; "openai:..." = OpenAI with Codex). */
  onChosen?: (account: string) => void;
}) {
  const t = useT();
  const [claude, setClaude] = useState<ClaudeAccounts | null>(null);
  const [openai, setOpenai] = useState<OpenAIAccounts | null>(null);
  const [chosen, setChosen] = useState<string>("");
  // The lead's own account: a bot with none of its own follows it ("" the default in Settings).
  const [leadAccount, setLeadAccount] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    onChosen?.(chosen);
  }, [chosen, onChosen]);

  useEffect(() => {
    let live = true;
    Promise.all([api.getClaudeAccounts(), api.getBotAccounts(projectId), api.getOpenAIAccounts().catch(() => null)])
      .then(([c, b, o]) => {
        if (!live) return;
        setClaude(c);
        setOpenai(o);
        const mine = b.accounts[bot] ?? "";
        setLeadAccount(bot === "lead" ? "" : (b.accounts.lead ?? ""));
        // An account removed since then: the bot is back on the default.
        const known =
          mine === "computer" ||
          mine === OPENAI_COMPUTER ||
          c.accounts.some((a) => a.id === mine) ||
          (o?.accounts ?? []).some((a) => `openai:${a.id}` === mine);
        setChosen(known ? mine : "");
      })
      .catch((e) => live && setError((e as Error).message));
    return () => {
      live = false;
    };
  }, [projectId, bot]);

  const choose = async (value: string) => {
    const previous = chosen;
    setChosen(value);
    setSaving(true);
    setError(null);
    try {
      await api.setBotAccount(projectId, bot, value || null);
      // The team view redraws the bot's card (Claude or OpenAI).
      window.postMessage({ type: "gagesite:stage-changed" }, window.location.origin);
    } catch (e) {
      setChosen(previous);
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const settingsDefault = claude?.accounts.find((a) => a.active)?.name ?? t("this computer's login");
  const nameOf = (id: string) =>
    !id
      ? settingsDefault
      : id === "computer"
        ? t("this computer's login")
        : id === OPENAI_COMPUTER
          ? t("this computer's Codex login")
          : (claude?.accounts.find((a) => a.id === id)?.name ?? openai?.accounts.find((a) => `openai:${a.id}` === id)?.name ?? settingsDefault);
  const fallback = nameOf(leadAccount);
  return (
    <div>
      <div className="flex items-center gap-2">
        <select
          value={chosen}
          onChange={(e) => choose(e.target.value)}
          disabled={!claude || saving}
          aria-label={t("Account")}
          className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 text-sm outline-none focus:border-primary disabled:opacity-60"
        >
          <option value="">
            {bot === "lead"
              ? t("Default ({account})", { account: claude ? fallback : t("loading") })
              : t("Same as the lead ({account})", { account: claude ? fallback : t("loading") })}
          </option>
          <optgroup label="Claude">
            <option value="computer">{t("This computer's login")}</option>
            {claude?.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.kind === "api_key"
                  ? t("{name} (API key …{hint})", { name: a.name, hint: a.hint })
                  : t("{name} (subscription …{hint})", { name: a.name, hint: a.hint })}
              </option>
            ))}
          </optgroup>
          {openai && (openai.accounts.length > 0 || openai.computer.logged_in || chosen.startsWith("openai:")) && (
            <optgroup label={t("OpenAI (runs with Codex)")}>
              {(openai.computer.logged_in || chosen === OPENAI_COMPUTER) && (
                <option value={OPENAI_COMPUTER}>{t("This computer's Codex login")}</option>
              )}
              {openai.accounts.map((a) => (
                <option key={a.id} value={`openai:${a.id}`} disabled={a.kind === "chatgpt" && a.logged_in === false}>
                  {a.kind === "api_key"
                    ? t("{name} (API key …{hint})", { name: a.name, hint: a.hint })
                    : a.logged_in === false
                      ? t("{name} (ChatGPT, signed out)", { name: a.name })
                      : `${a.name} (ChatGPT)`}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        {saving && <CircleNotch size={14} className="animate-spin text-muted-foreground" />}
      </div>
      {chosen.startsWith("openai:") && (
        <p className="mt-1.5 text-[10px] leading-relaxed text-muted-foreground">
          {t("Runs on OpenAI with Codex. Its earlier Claude conversation carries on as a recap.")}
        </p>
      )}
      <p className="mt-1.5 text-[10px] text-faint">
        {t("Add or remove accounts in {settings}.").split("{settings}")[0]}
        <Link href="/settings" className="text-primary hover:underline">
          {t("Settings")}
        </Link>
        {t("Add or remove accounts in {settings}.").split("{settings}")[1]}
      </p>
      {error && <p className="mt-1 text-xs text-danger">{error}</p>}
    </div>
  );
}

function ConnRow({ label, keys, who, onCut, empty }: { label: string; keys: string[]; who: (key: string) => { name: string; color: string }; onCut: (key: string) => void; empty: string }) {
  const t = useT();
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-muted-foreground">{t(label)}</p>
      {keys.length ? (
        <div className="flex flex-wrap gap-1.5">
          {keys.map((k) => {
            const w = who(k);
            return (
              <span key={k} className="inline-flex h-7 items-center gap-1.5 rounded-md border pl-2 pr-1 text-xs font-medium" style={{ borderColor: `${w.color}55`, color: w.color, background: `${w.color}0f` }}>
                {k === LEAD ? t("Stackee lead") : t(w.name)}
                <button type="button" onClick={() => onCut(k)} aria-label={t("Disconnect {name}", { name: t(w.name) })} className="grid size-5 place-items-center rounded text-muted-foreground hover:bg-surface hover:text-danger">
                  <X size={11} weight="bold" />
                </button>
              </span>
            );
          })}
        </div>
      ) : (
        <p className="text-xs text-faint">{t(empty)}</p>
      )}
    </div>
  );
}

function Switch({ on, color, label, onClick, disabled = false }: { on: boolean; color: string; label: string; onClick: () => void; disabled?: boolean }) {
  return <Toggle on={on} color={color} label={label} onClick={onClick} disabled={disabled} />;
}

/** Tools that are one company's service show that service's official icon. */
const TOOL_BRANDS: Record<string, LogoBrand | undefined> = { github: "github", images: "openai" };

/** A row's icon: tinted in the bot's colour when on, quiet when off. Every list here uses it. A service's
 *  own icon stays in its colours, faded while the tool is off. */
function Tile({ icon: Mark, brand, on, color, soft }: { icon: Icon; brand?: LogoBrand; on: boolean; color: string; soft: string }) {
  if (brand)
    return (
      <span
        className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface outline outline-1 -outline-offset-1 outline-line transition-opacity duration-200"
        style={{ opacity: on ? 1 : 0.55 }}
      >
        <Logo brand={brand} size={18} />
      </span>
    );
  return (
    <span
      className="grid size-8 shrink-0 place-items-center rounded-lg transition-colors duration-200"
      style={on ? { background: soft, color } : { background: "var(--color-surface-2)", color: "var(--color-muted-foreground)" }}
    >
      <Mark size={16} weight={on ? "bold" : "regular"} />
    </span>
  );
}

function Section({ title, description, hint, children }: { title: string; description?: string; hint?: string; children: React.ReactNode }) {
  const t = useT();
  return (
    // Title above its control: the settings sit in a narrow right column beside the page.
    <section className="border-b border-line py-5">
      <div className="mb-3">
        <div className="flex min-h-5 flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold text-ink">{t(title)}</h3>
          {hint && (
            <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[10px] font-medium tabular-nums text-muted-foreground">{hint}</span>
          )}
        </div>
        {description && <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted-foreground">{t(description)}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}
