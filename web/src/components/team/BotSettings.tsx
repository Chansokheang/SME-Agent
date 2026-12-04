"use client";

import RepoConnect from "@/components/bots/RepoConnect";
import { ArrowCounterClockwise, BookmarkSimple, Check, CircleNotch, Lock, MagicWand, Plus, SealCheck, Lightning, X, LinkBreak, type Icon } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Toggle } from "@/components/ui/motion";
import { RowMenu } from "@/components/ui/kit";
import { api, type ClaudeAccounts, OPENAI_COMPUTER, type OpenAIAccounts } from "@/lib/api";
import BotConnectors from "./BotConnectors";
import LookPicker from "./LookPicker";
import McpServers from "./McpServers";
import Skills from "./Skills";
import {
  type AgentView,
  type Approval,
  BUILT_IN,
  BUILT_IN_SKILLS,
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
  onKeysChanged,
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
  const { look, stage } = agent;
  const key = stage.key;
  // A bot you made runs on Sonnet unless you pick another model (backend custom_bots.stage).
  const model = prefs.models[key] ?? (agent.custom ? "sonnet" : "opus");
  const turns = prefs.turns[key] ?? look.turns;
  const notes = prefs.notes[key] ?? "";
  const toolPrefs = prefs.tools[key] ?? {};
  const attached = prefs.helpers[key] ?? [];
  const approval = prefs.approval[key] ?? "ask";
  const builtIn = (BUILT_IN[key] ?? []).filter((m) => !m.apiOnly || isApi);
  const fitting = agent.custom ? HELPERS : HELPERS.filter((h) => h.stages.includes(key));
  const tools = TOOLS[key] ?? CUSTOM_TOOLS;
  const edges = prefs.canvas?.edges ?? [];
  const from = edges.filter((e) => e.to === key);
  const to = edges.filter((e) => e.from === key);
  const onTeam = Boolean(prefs.canvas?.nodes[key]);

  const set = <K extends "models" | "turns" | "notes" | "tools" | "approval">(field: K, value: Prefs[K][string]) =>
    update((p) => ({ ...p, [field]: { ...p[field], [key]: value } }));

  return (
    <div>
      {agent.custom && onEdit && (
        <Section title="Bot" description="Its name, what it does, and how it looks on the team.">
          <div className="flex items-center gap-3.5">
            <span
              className="grid size-[60px] shrink-0 place-items-center rounded-2xl transition-colors duration-200"
              style={{ background: look.soft, color: look.color }}
              aria-hidden
            >
              <look.icon size={26} weight="fill" />
            </span>
            <div className="min-w-0 flex-1 space-y-2">
              <input
                value={agent.custom.name}
                onChange={(e) => onEdit({ name: e.target.value })}
                aria-label="Name"
                className="h-9 w-full rounded-lg border border-line bg-surface px-3 text-sm font-semibold outline-none transition-shadow focus:ring-2"
                style={{ ["--tw-ring-color" as string]: `${look.color}40` }}
              />
              <input
                value={agent.custom.does}
                onChange={(e) => onEdit({ does: e.target.value })}
                aria-label="What it does"
                placeholder="What it does"
                className="h-9 w-full rounded-lg border border-line bg-surface px-3 text-sm outline-none transition-shadow focus:ring-2"
                style={{ ["--tw-ring-color" as string]: `${look.color}40` }}
              />
            </div>
          </div>
          <div className="mt-5 border-t border-line pt-4">
            <LookPicker
              color={agent.custom.color}
              icon={agent.custom.icon}
              onColor={(color) => onEdit({ color })}
              onIcon={(icon) => onEdit({ icon })}
            />
          </div>
        </Section>
      )}

      {key === "05-deploy" && (
        <Section title="Connectors" description="The accounts it puts your website online with. Connect each once: it's used on every run.">
          <BotConnectors projectId={projectId} projectName={projectName} />
        </Section>
      )}

      {agent.custom && (
        <Section
          title="GitHub repository"
          description="A repository it works on, shared by this project's bots with the GitHub switch on. Connecting turns the switch on for this bot. Saving changes back always waits for your approval."
          hint={(toolPrefs.github ?? false) ? "switch on" : "switch off"}
        >
          <RepoConnect
            projectId={projectId}
            compact
            onChange={(info) => info.connected && !(toolPrefs.github ?? false) && set("tools", { ...toolPrefs, github: true })}
          />
        </Section>
      )}

      <Section
        title="Services"
        description={
          key === "05-deploy"
            ? "Other services it can reach over MCP. GitHub and Vercel aren't needed here: connect them under Connectors above."
            : "Services it can reach while it works: pick a well-known one (Notion, Linear, Supabase, Stripe...), add your own by its MCP address or command, or paste a config. Set a service's token right here."
        }
        hint={`${(prefs.mcp[key] ?? []).filter((m) => m.enabled).length} on`}
      >
        <McpServers
          value={prefs.mcp[key] ?? []}
          setKeys={setKeys}
          projectId={projectId}
          onKeysChanged={onKeysChanged}
          onChange={(servers) => update((p) => ({ ...p, mcp: { ...p.mcp, [key]: servers } }))}
        />
      </Section>

      <Section title="Extra instructions" description="Added to its own instructions on every run. A brief idea is enough: Enhance writes it out.">
        <textarea
          value={notes}
          onChange={(e) => set("notes", e.target.value)}
          rows={notes.split("\n").length > 3 ? 7 : 3}
          placeholder="e.g. friendly tone, prices in won, mention free parking"
          className="w-full resize-y rounded-lg border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-transparent focus:ring-2"
          style={{ ["--tw-ring-color" as string]: look.color }}
        />
        <Enhance projectId={projectId} bot={key} name={look.name} does={look.does} brief={notes} color={look.color} onUse={(text) => set("notes", text)} />
      </Section>

      <Section title="Tools" description="What it may use. Some are needed for its job and stay on.">
        <ul className="divide-y divide-line rounded-lg border border-line">
          {tools.map((tool) => {
            const on = tool.required ? true : (toolPrefs[tool.id] ?? tool.on);
            return (
              <li key={tool.id} className="row-hover flex items-center gap-3 px-3 py-2.5">
                <Tile icon={tool.icon} on={on} color={look.color} soft={look.soft} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{tool.name}</span>
                  <span className="block text-xs text-muted-foreground">{tool.does}</span>
                </span>
                {tool.required && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-faint" title="Part of this bot's job, so it stays on">
                    <Lock size={11} /> Required
                  </span>
                )}
                <Switch
                  on={on}
                  color={look.color}
                  label={tool.required ? `${tool.name} (required)` : tool.name}
                  disabled={tool.required}
                  onClick={() => set("tools", { ...toolPrefs, [tool.id]: !on })}
                />
              </li>
            );
          })}
        </ul>
      </Section>


      <Section
        title="Skills"
        description="Know-how it follows on every run. Turn a default off, use the defaults again, or add your own SKILL.md."
        hint={`${(BUILT_IN_SKILLS[key] ?? []).filter((b) => !(prefs.skillsOff?.[key] ?? []).includes(b.id)).length + (prefs.skills?.[key] ?? []).filter((x) => x.enabled).length} on`}
      >
        <Skills
          value={prefs.skills?.[key] ?? []}
          onChange={(skills) => update((p) => ({ ...p, skills: { ...p.skills, [key]: skills } }))}
          builtIn={BUILT_IN_SKILLS[key] ?? []}
          off={prefs.skillsOff?.[key] ?? []}
          onOffChange={(off) => update((p) => ({ ...p, skillsOff: { ...p.skillsOff, [key]: off } }))}
        />
      </Section>


      <Section title="Helpers" description="Smaller bots that work under it on part of its job." hint={`${attached.length + builtIn.length} on this bot`}>
        <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line">
          {builtIn.map((m) => (
            <li key={m.name} className="flex items-center gap-3 px-3 py-2.5">
              <Tile icon={m.icon} on color={look.color} soft={look.soft} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{m.name}</span>
                <span className="block text-xs text-muted-foreground">Part of this bot</span>
              </span>
              <span className="inline-flex w-[5.5rem] items-center justify-center gap-1 text-[11px] text-faint">
                <Lock size={11} /> Built in
              </span>
            </li>
          ))}
          {fitting.map((h) => {
            const on = attached.includes(h.id);
            return (
              <li key={h.id} className="row-hover flex items-center gap-3 px-3 py-2.5">
                <Tile icon={h.icon} on={on} color={look.color} soft={look.soft} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{h.name}</span>
                  <span className="block text-xs text-muted-foreground">{h.does}</span>
                </span>
                <button
                  type="button"
                  onClick={() => (on ? detach(h.id) : attach(h.id))}
                  aria-pressed={on}
                  title={on ? `Detach ${h.name}` : `Attach ${h.name}`}
                  className={`inline-flex h-7 w-[5.5rem] shrink-0 items-center justify-center gap-1 rounded-md text-xs font-semibold transition-[background-color,color,border-color,transform] duration-150 active:scale-95 ${
                    on ? "text-white" : "border border-line-strong bg-surface text-ink hover:bg-surface-2"
                  }`}
                  style={on ? { background: look.color } : undefined}
                >
                  {on ? <Check size={12} weight="bold" /> : <Plus size={12} weight="bold" />}
                  {on ? "Attached" : "Attach"}
                </button>
              </li>
            );
          })}
        </ul>
      </Section>

      <Section title="Account" description="The account it runs on. Each account runs one job at a time, so bots on different accounts can work side by side.">
        <BotAccount projectId={projectId} bot={key} />
      </Section>

      <Section title="Model" description="The Claude model it runs on.">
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
              <span className="block text-[11px] text-muted-foreground">{m.note}</span>
            </button>
          ))}
        </div>
      </Section>

      <Section title="Turns per run" description="How many steps it may take before it stops and reports back.">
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
          aria-label="Turns per run"
        />
          <span className="w-10 shrink-0 text-right text-sm font-semibold tabular-nums">{turns}</span>
        </div>
        <p className="mt-1 text-[11px] text-faint">Usually {look.turns}</p>
      </Section>

      <Section title="When its work is ready" description="Either way it reports to the Gagesite lead when it finishes.">
        <div role="radiogroup" aria-label="When its work is ready" className="divide-y divide-line overflow-hidden rounded-lg border border-line">
          {APPROVAL.map((a) => {
            const on = approval === a.id;
            return (
              <button
                key={a.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => set("approval", a.id)}
                className="row-hover flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors duration-200"
                style={on ? { background: `${look.color}0d` } : undefined}
              >
                <Tile icon={a.icon} on={on} color={look.color} soft={look.soft} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{a.name}</span>
                  <span className="block text-xs text-muted-foreground">{a.note}</span>
                </span>
                <span
                  className="grid size-[18px] shrink-0 place-items-center rounded-full border-2 transition-colors duration-200"
                  style={{ borderColor: on ? look.color : "var(--color-line-strong)" }}
                  aria-hidden
                >
                  {on && <span className="anim-in size-2 rounded-full" style={{ background: look.color }} />}
                </span>
              </button>
            );
          })}
        </div>
      </Section>

      <Section title="Wiring" description="Who hands it work, and who it hands work to. Draw or remove lines on the canvas, or remove them here." hint={agent.connected ? `step ${agent.wave}` : onTeam ? "not connected" : "not on the team"}>
        {!onTeam ? (
          <p className="text-xs text-muted-foreground">Add it to the team from Add bot, then connect it on the canvas.</p>
        ) : (
          <div className="space-y-2.5">
            <ConnRow label="Gets work from" keys={from.map((e) => e.from)} who={who} onCut={(k) => onDisconnect(k, key)} empty="Nobody yet: drag from the lead's dot, or another bot's, to this bot." />
            <ConnRow label="Hands work to" keys={to.map((e) => e.to)} who={who} onCut={(k) => onDisconnect(key, k)} empty="Nobody: the lead gets its report and you decide what's next." />
          </div>
        )}
      </Section>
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
  onSave: () => void;
  onRemove: () => void;
}) {
  const key = agent.stage.key;
  const [saved, setSaved] = useState(false);
  const reset = () =>
    update((p) => {
      const drop = <T,>(record: Record<string, T> | undefined) => Object.fromEntries(Object.entries(record ?? {}).filter(([k]) => k !== key));
      return {
        ...p,
        models: drop(p.models),
        turns: drop(p.turns),
        notes: drop(p.notes),
        tools: drop(p.tools),
        helpers: drop(p.helpers),
        mcp: drop(p.mcp),
        skills: drop(p.skills),
        approval: drop(p.approval),
      };
    });
  return (
    <>
      <button
        type="button"
        onClick={() => {
          onSave();
          setSaved(true);
          window.setTimeout(() => setSaved(false), 2400);
        }}
        title="Saves its name, instructions and tools to Bots, to use in other projects"
        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line px-2.5 text-[13px] font-medium transition hover:bg-surface-2"
        style={saved ? { color: agent.look.color, borderColor: `${agent.look.color}66` } : undefined}
      >
        {saved ? <Check size={14} weight="bold" /> : <BookmarkSimple size={14} />}
        <span className="hidden sm:inline">{saved ? "Saved to Bots" : "Save to Bots"}</span>
      </button>
      <RowMenu
        label={`More for ${agent.look.name}`}
        items={[
          { label: "Reset settings", icon: ArrowCounterClockwise, onClick: reset },
          ...(onTeam ? [{ label: "Take off the team", icon: LinkBreak, danger: true, onClick: onRemove }] : []),
        ]}
      />
    </>
  );
}

/** Writes out the owner's brief idea as clear instructions; the owner keeps, edits or discards them. */
function Enhance({ projectId, bot, name, does, brief, color, onUse }: { projectId: string; bot: string; name: string; does: string; brief: string; color: string; onUse: (text: string) => void }) {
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
          title={ready ? "Write these out as clear instructions" : "Write a brief idea first"}
          className="inline-flex h-7 items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 text-xs font-medium text-ink transition hover:bg-surface-2 disabled:opacity-50"
        >
          {busy ? <CircleNotch size={13} className="animate-spin" /> : <MagicWand size={13} style={{ color }} />}
          {busy ? "Writing..." : "Enhance"}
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
            <ArrowCounterClockwise size={12} /> Back to my idea
          </button>
        )}
        {!ready && !busy && <span className="text-[11px] text-faint">Write a few words, then let Enhance turn them into instructions.</span>}
      </div>
      {error && <p className="mt-1.5 text-xs text-danger">{error}</p>}
      {draft && (
        <div className="mt-2 rounded-lg border p-3" style={{ borderColor: `${color}55`, background: `${color}0d` }}>
          <p className="text-[11px] font-medium text-muted-foreground">Suggested instructions</p>
          <p className="mt-1.5 whitespace-pre-wrap text-[13px] leading-relaxed">{draft}</p>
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
              <Check size={12} weight="bold" /> Use these
            </button>
            <button type="button" onClick={run} disabled={busy} className="h-7 rounded-md px-2 text-xs text-muted-foreground hover:text-ink">
              Try again
            </button>
            <button type="button" onClick={() => setDraft(null)} className="h-7 rounded-md px-2 text-xs text-muted-foreground hover:text-ink">
              Discard
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Which account the bot runs on: the default, this computer's login, or one of the saved accounts. */
export function BotAccount({ projectId, bot }: { projectId: string; bot: string }) {
  const [claude, setClaude] = useState<ClaudeAccounts | null>(null);
  const [openai, setOpenai] = useState<OpenAIAccounts | null>(null);
  const [chosen, setChosen] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    Promise.all([api.getClaudeAccounts(), api.getBotAccounts(projectId), api.getOpenAIAccounts().catch(() => null)])
      .then(([c, b, o]) => {
        if (!live) return;
        setClaude(c);
        setOpenai(o);
        const mine = b.accounts[bot] ?? "";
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
    } catch (e) {
      setChosen(previous);
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const fallback = claude?.accounts.find((a) => a.active)?.name ?? "this computer's login";
  return (
    <div>
      <div className="flex items-center gap-2">
        <select
          value={chosen}
          onChange={(e) => choose(e.target.value)}
          disabled={!claude || saving}
          aria-label="Account"
          className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 text-sm outline-none focus:border-primary disabled:opacity-60"
        >
          <option value="">Default ({claude ? fallback : "loading"})</option>
          <optgroup label="Claude">
            <option value="computer">This computer&apos;s login</option>
            {claude?.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.kind === "api_key" ? "API key" : "subscription"} …{a.hint})
              </option>
            ))}
          </optgroup>
          {openai && (openai.accounts.length > 0 || openai.computer.logged_in || chosen.startsWith("openai:")) && (
            <optgroup label="OpenAI (runs with Codex)">
              {(openai.computer.logged_in || chosen === OPENAI_COMPUTER) && (
                <option value={OPENAI_COMPUTER}>This computer&apos;s Codex login</option>
              )}
              {openai.accounts.map((a) => (
                <option key={a.id} value={`openai:${a.id}`} disabled={a.kind === "chatgpt" && a.logged_in === false}>
                  {a.name} ({a.kind === "api_key" ? `API key …${a.hint}` : a.logged_in === false ? "ChatGPT, signed out" : "ChatGPT"})
                </option>
              ))}
            </optgroup>
          )}
        </select>
        {saving && <CircleNotch size={14} className="animate-spin text-muted-foreground" />}
      </div>
      {chosen.startsWith("openai:") && (
        <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
          Runs on OpenAI with Codex. Its earlier Claude conversation carries on as a recap, and the model choice below
          applies to Claude only.
        </p>
      )}
      <p className="mt-1.5 text-[11px] text-faint">
        Add or remove accounts in{" "}
        <Link href="/settings" className="text-primary hover:underline">
          Settings
        </Link>
        .
      </p>
      {error && <p className="mt-1 text-xs text-danger">{error}</p>}
    </div>
  );
}

function ConnRow({ label, keys, who, onCut, empty }: { label: string; keys: string[]; who: (key: string) => { name: string; color: string }; onCut: (key: string) => void; empty: string }) {
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-muted-foreground">{label}</p>
      {keys.length ? (
        <div className="flex flex-wrap gap-1.5">
          {keys.map((k) => {
            const w = who(k);
            return (
              <span key={k} className="inline-flex h-7 items-center gap-1.5 rounded-md border pl-2 pr-1 text-xs font-medium" style={{ borderColor: `${w.color}55`, color: w.color, background: `${w.color}0f` }}>
                {k === LEAD ? "Gagesite lead" : w.name}
                <button type="button" onClick={() => onCut(k)} aria-label={`Disconnect ${w.name}`} className="grid size-5 place-items-center rounded text-muted-foreground hover:bg-surface hover:text-danger">
                  <X size={11} weight="bold" />
                </button>
              </span>
            );
          })}
        </div>
      ) : (
        <p className="text-xs text-faint">{empty}</p>
      )}
    </div>
  );
}

function Switch({ on, color, label, onClick, disabled = false }: { on: boolean; color: string; label: string; onClick: () => void; disabled?: boolean }) {
  return <Toggle on={on} color={color} label={label} onClick={onClick} disabled={disabled} />;
}

/** A row's icon: tinted in the bot's colour when on, quiet when off. Every list here uses it. */
function Tile({ icon: Mark, on, color, soft }: { icon: Icon; on: boolean; color: string; soft: string }) {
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
  return (
    <section className="grid gap-4 border-b border-line py-7 md:grid-cols-[260px_minmax(0,1fr)] md:gap-10">
      <div>
        <div className="flex min-h-6 flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold text-ink">{title}</h3>
          {hint && (
            <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground">{hint}</span>
          )}
        </div>
        {description && <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{description}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}
