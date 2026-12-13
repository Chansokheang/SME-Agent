"use client";

import { CheckCircle, CircleNotch, HandPalm, Prohibit, ShieldCheck, Sun } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { api, type BriefSettings, type OwnerRule, type OwnerRules } from "@/lib/api";
import { useT, useTText } from "@/lib/i18n";

/**
 * "What needs your OK": when the Chief tells the owner things (the daily brief, what can't wait), then
 * what bots do on their own, what they ask first and what they never do, each with how it's kept.
 */
export default function OwnerRulesPanel() {
  const t = useT();
  const [rules, setRules] = useState<OwnerRules | null>(null);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    api.ownerRules().then(setRules).catch(() => setProblem("Couldn't load the rules"));
  }, []);
  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-[20px] font-semibold tracking-tight text-ink">{t("What needs your OK")}</h1>
        <p className="mt-1 max-w-[620px] text-[13px] leading-relaxed text-muted-foreground">
          {t("What your bots do on their own, what they ask you first, and what they never do, even if asked.")}
        </p>
      </header>
      <BriefSection />
      {problem && <p className="text-[12.5px] text-danger">{t(problem)}</p>}
      {!rules && !problem && <CircleNotch size={18} className="animate-spin text-faint" />}
      {rules && (
        <>
          <Group icon={<CheckCircle size={18} weight="fill" className="text-[#16714a]" />} title="Bots do this on their own" rules={rules.own} />
          <Group icon={<HandPalm size={18} weight="fill" className="text-[#b4690e]" />} title="Bots ask you first" rules={rules.ask} />
          <Group icon={<Prohibit size={18} weight="bold" className="text-danger" />} title="Bots never do this, even if asked" rules={rules.never} />
          <p className="flex items-start gap-2 text-[12px] leading-relaxed text-muted-foreground">
            <ShieldCheck size={16} className="mt-px shrink-0" />
            {t("\"Kept by Stackee\" means a bot can't get around it. \"Bots are told\" means every bot is told and its work is checked where it can be, but a bot could still get it wrong: tell its lead if one does.")}
          </p>
        </>
      )}
    </div>
  );
}

function Group({ icon, title, rules }: { icon: React.ReactNode; title: string; rules: OwnerRule[] }) {
  const t = useT();
  const tText = useTText();
  return (
    <section>
      <h2 className="flex items-center gap-2 text-[14px] font-semibold text-ink">
        {icon}
        {t(title)}
      </h2>
      <ul className="mt-2.5 divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
        {rules.map((r) => (
          <li key={r.text} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-start sm:gap-4">
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium leading-snug text-ink">{tText(r.text)}</p>
              <p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">{tText(r.detail)}</p>
            </div>
            <span
              className={`inline-flex h-6 shrink-0 items-center self-start rounded-full px-2 text-[11px] font-medium ${
                r.enforced === "code" ? "bg-[#e8f5ee] text-[#16714a]" : "bg-surface-2 text-muted-foreground"
              }`}
            >
              {r.enforced === "code" ? t("Kept by Stackee") : t("Bots are told")}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The daily brief (on, and at what time) and whether what can't wait is told at once. */
function BriefSection() {
  const t = useT();
  const [brief, setBrief] = useState<BriefSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [sent, setSent] = useState(false);
  const zone = typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "";
  useEffect(() => {
    api.getBrief().then(setBrief).catch(() => setBrief(null));
  }, []);
  const change = async (body: Partial<BriefSettings>) => {
    setSaving(true);
    try {
      setBrief(await api.setBrief({ ...body, tz: zone || undefined }));
    } finally {
      setSaving(false);
    }
  };
  if (!brief) return null;
  return (
    <section className="rounded-xl border border-line bg-surface px-4 py-3.5">
      <h2 className="flex items-center gap-2 text-[14px] font-semibold text-ink">
        <Sun size={18} weight="fill" className="text-[#b4690e]" />
        {t("How the Chief tells you")}
      </h2>
      <div className="mt-3 space-y-3">
        <Switch
          on={brief.on}
          disabled={saving}
          onChange={(on) => change({ on })}
          label={t("A daily brief")}
          note={t("What's waiting on you, what finished and what stopped, in the Chief's chat. No news, no brief.")}
        >
          {brief.on && (
            <input
              type="time"
              value={brief.at}
              disabled={saving}
              onChange={(e) => e.target.value && change({ at: e.target.value })}
              className="h-8 rounded-md border border-line bg-surface px-2 text-[12.5px] text-ink"
              aria-label={t("Time of the daily brief")}
            />
          )}
        </Switch>
        <Switch
          on={brief.now}
          disabled={saving}
          onChange={(now) => change({ now })}
          label={t("Tell me at once when a team is stuck on me")}
          note={t("A question or a review that holds a team up (after a few minutes, when you're not on that project), and a bot waiting for you in its browser.")}
        />
        <Switch
          on={brief.feed}
          disabled={saving}
          onChange={(feed) => change({ feed })}
          label={t("Every team's results, as they happen")}
          note={t("Each task a bot finishes or stops on, in its own words, and the lead's answers, on a card in that project's colour.")}
        />
        <button
          type="button"
          onClick={async () => {
            await api.briefNow();
            setSent(true);
          }}
          className="inline-flex h-8 items-center rounded-lg border border-line px-3 text-[12px] font-medium text-ink transition hover:bg-surface-2"
        >
          {sent ? t("Sent to the Chief's chat") : t("Send me the brief now")}
        </button>
      </div>
    </section>
  );
}

function Switch({
  on,
  disabled,
  onChange,
  label,
  note,
  children,
}: {
  on: boolean;
  disabled: boolean;
  onChange: (on: boolean) => void;
  label: string;
  note: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-3">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!on)}
        className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition disabled:opacity-60 ${on ? "bg-ink" : "bg-[#d4d4d4]"}`}
      >
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-[13px] font-medium text-ink">{label}</p>
          {children}
        </div>
        <p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">{note}</p>
      </div>
    </div>
  );
}
