"use client";

import { ArrowCounterClockwise, BookmarkSimple, Check, CircleNotch, Lock, MagicWand, Plus, SealCheck, Lightning, X, LinkBreak } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Toggle } from "@/components/ui/motion";
import { RowMenu } from "@/components/ui/table";
import { api, type ClaudeAccounts, OPENAI_COMPUTER, type OpenAIAccounts } from "@/lib/api";
import BotConnectors from "./BotConnectors";
import McpServers from "./McpServers";
import Skills from "./Skills";
import {
  AGENT_COLORS,
  AGENT_ICONS,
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
}) {
  const { look, stage } = agent;
  const key = stage.key;
  const model = prefs.models[key] ?? "opus";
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
          <div className="space-y-2">
            <input
              value={agent.custom.name}
              onChange={(e) => onEdit({ name: e.target.value })}
              aria-label="Name"
              className="w-full rounded-lg border border-line px-3 py-2 text-sm font-semibold outline-none focus:ring-2"
              style={{ ["--tw-ring-color" as string]: look.color }}
            />
            <input
              value={agent.custom.does}
              onChange={(e) => onEdit({ does: e.target.value })}
              aria-label="What it does"
              placeholder="What it does"
              className="w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:ring-2"
              style={{ ["--tw-ring-color" as string]: look.color }}
            />
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex gap-1.5">
                {AGENT_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => onEdit({ color: c })}
                    aria-label={`Colour ${c}`}
                    className="size-5 rounded-full"
                    style={{ background: c, boxShadow: agent.custom?.color === c ? `0 0 0 2px var(--color-surface), 0 0 0 3.5px ${c}` : undefined }}
                  />
                ))}
              </div>
              <div className="flex flex-wrap gap-1">
                {Object.entries(AGENT_ICONS).map(([id, Mark]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onEdit({ icon: id })}
                    aria-label={`Icon ${id}`}
                    aria-pressed={agent.custom?.icon === id}
                    className="grid size-7 place-items-center rounded-md border transition"
                    style={agent.custom?.icon === id ? { borderColor: look.color, color: look.color, background: look.soft } : { borderColor: "var(--color-line)", color: "var(--color-muted)" }}
                  >
                    <Mark size={14} weight="bold" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        </Section>
      )}

      {key === "05-deploy" && (
        <Section title="Connectors" description="The accounts it puts your website online with. Connect each once: it's used on every run.">
          <BotConnectors projectId={projectId} projectName={projectName} />
        </Section>
      )}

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
                <span className="grid size-8 shrink-0 place-items-center rounded-lg" style={{ background: look.soft, color: look.color }}>
                  <tool.icon size={15} weight="bold" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{tool.name}</span>
                  <span className="block text-xs text-muted">{tool.does}</span>
                </span>
                {tool.required && (
                  <span className="text-[11px] text-faint" title="Part of this bot's job, so it stays on">
                    Required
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

      <Section
        title="MCP servers"
        description={
          key === "05-deploy"
            ? "Other outside services it can reach over MCP. GitHub and Vercel aren't needed here: connect them under Connectors above."
            : "Any outside service it can reach over MCP. Tokens stay in the project's keys, never here."
        } hint={`${(prefs.mcp[key] ?? []).filter((m) => m.enabled).length} on`}>
        <McpServers value={prefs.mcp[key] ?? []} setKeys={setKeys} onChange={(servers) => update((p) => ({ ...p, mcp: { ...p.mcp, [key]: servers } }))} />
      </Section>

      <Section title="Helpers" description="Smaller bots that work under it on part of its job." hint={`${attached.length + builtIn.length} on this bot`}>
        <ul className="space-y-1.5">
          {builtIn.map((m) => (
            <li key={m.name} className="flex items-center gap-3 rounded-lg bg-surface-2 px-3 py-2">
              <m.icon size={15} weight="bold" className="text-muted" />
              <span className="flex-1 text-sm">{m.name}</span>
              <span className="inline-flex items-center gap-1 text-[11px] text-faint">
                <Lock size={11} /> Built in
              </span>
            </li>
          ))}
          {fitting.map((h) => {
            const on = attached.includes(h.id);
            return (
              <li
                key={h.id}
                className="flex items-center gap-3 rounded-lg border px-3 py-2 transition-colors"
                style={on ? { borderColor: `${look.color}66`, background: look.soft } : { borderColor: "var(--color-line)" }}
              >
                <h.icon size={15} weight="bold" style={{ color: on ? look.color : "var(--color-muted)" }} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{h.name}</span>
                  <span className="block text-xs text-muted">{h.does}</span>
                </span>
                <button
                  type="button"
                  onClick={() => (on ? detach(h.id) : attach(h.id))}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold transition"
                  style={on ? { color: look.color } : { color: "var(--color-muted)", border: "1px solid var(--color-line)" }}
                >
                  {on ? <Check size={12} weight="bold" /> : <Plus size={12} weight="bold" />} {on ? "Attached" : "Attach"}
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
              className="rounded-lg border px-3 py-2 text-left transition"
              style={model === m.id ? { borderColor: look.color, background: look.soft, boxShadow: `0 0 0 3px ${look.color}1f` } : { borderColor: "var(--color-line)" }}
            >
              <span className="block text-sm font-semibold" style={{ color: model === m.id ? look.color : "var(--color-ink)" }}>
                {m.name}
              </span>
              <span className="block text-[11px] text-muted">{m.note}</span>
            </button>
          ))}
        </div>
      </Section>

      <Section title="Turns per run" description="How many steps it may take before it stops and reports back." hint={`${turns} (usual ${look.turns})`}>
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
      </Section>

      <Section title="When its work is ready" description="Either way it reports to the Gagesite lead when it finishes.">
        <div className="grid gap-2 sm:grid-cols-2">
          {APPROVAL.map((a) => (
            <button
              key={a.id}
              type="button"
              aria-pressed={approval === a.id}
              onClick={() => set("approval", a.id)}
              className="flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left transition"
              style={approval === a.id ? { borderColor: look.color, background: look.soft, boxShadow: `0 0 0 3px ${look.color}1f` } : { borderColor: "var(--color-line)" }}
            >
              <a.icon size={16} weight={approval === a.id ? "fill" : "regular"} className="mt-0.5 shrink-0" style={{ color: approval === a.id ? look.color : "var(--color-muted)" }} />
              <span>
                <span className="block text-sm font-semibold">{a.name}</span>
                <span className="block text-xs text-muted">{a.note}</span>
              </span>
            </button>
          ))}
        </div>
      </Section>

      <Section title="Connections" description="Who hands it work, and who it hands work to. Draw or remove lines on the canvas, or remove them here." hint={agent.connected ? `step ${agent.wave}` : onTeam ? "not connected" : "not on the team"}>
        {!onTeam ? (
          <p className="text-xs text-muted">Add it to the team from Add bot, then connect it on the canvas.</p>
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
            className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-muted hover:text-ink"
          >
            <ArrowCounterClockwise size={12} /> Back to my idea
          </button>
        )}
        {!ready && !busy && <span className="text-[11px] text-faint">Write a few words, then let Enhance turn them into instructions.</span>}
      </div>
      {error && <p className="mt-1.5 text-xs text-danger">{error}</p>}
      {draft && (
        <div className="mt-2 rounded-lg border p-3" style={{ borderColor: `${color}55`, background: `${color}0d` }}>
          <p className="text-[11px] font-medium text-muted">Suggested instructions</p>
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
            <button type="button" onClick={run} disabled={busy} className="h-7 rounded-md px-2 text-xs text-muted hover:text-ink">
              Try again
            </button>
            <button type="button" onClick={() => setDraft(null)} className="h-7 rounded-md px-2 text-xs text-muted hover:text-ink">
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
          className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 text-sm outline-none focus:border-accent disabled:opacity-60"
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
        {saving && <CircleNotch size={14} className="animate-spin text-muted" />}
      </div>
      {chosen.startsWith("openai:") && (
        <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
          Runs on OpenAI with Codex. Its earlier Claude conversation carries on as a recap, and the model choice below
          applies to Claude only.
        </p>
      )}
      <p className="mt-1.5 text-[11px] text-faint">
        Add or remove accounts in{" "}
        <Link href="/settings" className="text-accent hover:underline">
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
      <p className="mb-1 text-xs font-medium text-muted">{label}</p>
      {keys.length ? (
        <div className="flex flex-wrap gap-1.5">
          {keys.map((k) => {
            const w = who(k);
            return (
              <span key={k} className="inline-flex h-7 items-center gap-1.5 rounded-md border pl-2 pr-1 text-xs font-medium" style={{ borderColor: `${w.color}55`, color: w.color, background: `${w.color}0f` }}>
                {k === LEAD ? "Gagesite lead" : w.name}
                <button type="button" onClick={() => onCut(k)} aria-label={`Disconnect ${w.name}`} className="grid size-5 place-items-center rounded text-muted hover:bg-surface hover:text-danger">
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

function Section({ title, description, hint, children }: { title: string; description?: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-4 border-b border-line py-7 md:grid-cols-[260px_minmax(0,1fr)] md:gap-10">
      <div>
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        {description && <p className="mt-1 text-[13px] leading-relaxed text-muted">{description}</p>}
        {hint && <p className="mt-2 font-mono text-xs text-faint">{hint}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}
