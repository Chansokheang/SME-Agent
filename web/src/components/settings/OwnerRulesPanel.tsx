"use client";

import { CheckCircle, CircleNotch, DeviceMobile, HandPalm, Heartbeat, Prohibit, ShieldCheck, Sun } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, type BriefSettings, type CheckinSettings, type OwnerRule, type OwnerRules, type PhoneSettings } from "@/lib/api";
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
      <CheckinSection />
      <PhoneSection />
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

const EVERY = [30, 60, 120, 240];

/** The Chief's check-in now and then: on, how often, the owner's hours, and their own checklist. */
function CheckinSection() {
  const t = useT();
  const [checkin, setCheckin] = useState<CheckinSettings | null>(null);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [asked, setAsked] = useState<"" | "asking" | "sent">("");
  useEffect(() => {
    api
      .getCheckin()
      .then((c) => {
        setCheckin(c);
        setNotes(c.notes);
      })
      .catch(() => setCheckin(null));
  }, []);
  const change = async (body: Partial<Omit<CheckinSettings, "last_at">>) => {
    setSaving(true);
    try {
      const saved = await api.setCheckin(body);
      setCheckin(saved);
      if (body.notes !== undefined) setNotes(saved.notes);
    } finally {
      setSaving(false);
    }
  };
  if (!checkin) return null;
  const every = (m: number) => (m < 60 ? t("Every {n} minutes", { n: m }) : m === 60 ? t("Every hour") : t("Every {n} hours", { n: m / 60 }));
  const field = "h-8 rounded-md border border-line bg-surface px-2 text-[12.5px] text-ink";
  return (
    <section className="rounded-xl border border-line bg-surface px-4 py-3.5">
      <h2 className="flex items-center gap-2 text-[14px] font-semibold text-ink">
        <Heartbeat size={18} weight="fill" className="text-[#2a7ab8]" />
        {t("The Chief's check-in")}
      </h2>
      <div className="mt-3 space-y-3">
        <Switch
          on={checkin.on}
          disabled={saving}
          onChange={(on) => change({ on })}
          label={t("Check in on my projects")}
          note={t("A team that stopped moving, a bot running for over 90 minutes, a website that stopped answering, and a question you haven't answered for a day. Nothing wrong, no message.")}
        />
        {checkin.on && (
          <div className="flex flex-wrap items-center gap-2 pl-12 text-[12.5px] text-muted-foreground">
            <select
              value={checkin.every}
              disabled={saving}
              onChange={(e) => change({ every: Number(e.target.value) })}
              className={field}
              aria-label={t("How often")}
            >
              {EVERY.map((m) => (
                <option key={m} value={m}>
                  {every(m)}
                </option>
              ))}
            </select>
            <input
              type="time"
              value={checkin.start}
              disabled={saving}
              onChange={(e) => e.target.value && change({ start: e.target.value })}
              className={field}
              aria-label={t("Check-ins start at")}
            />
            <span aria-hidden>–</span>
            <input
              type="time"
              value={checkin.end}
              disabled={saving}
              onChange={(e) => e.target.value && change({ end: e.target.value })}
              className={field}
              aria-label={t("Check-ins end at")}
            />
          </div>
        )}
        {checkin.on && (
          <div className="pl-12">
            <label htmlFor="checkin-notes" className="text-[13px] font-medium text-ink">
              {t("Also check (optional)")}
            </label>
            <p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">
              {t("Your own list, one thing a line. The Chief reads it on each check-in and tells you only when something on it needs you. This uses your Claude account once per check-in; leave it empty and check-ins cost nothing.")}
            </p>
            <textarea
              id="checkin-notes"
              value={notes}
              maxLength={1500}
              rows={3}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t("Tell me if no one worked on the cafe website for a whole day")}
              className="mt-2 w-full resize-y rounded-lg border border-line bg-surface px-3 py-2 text-[12.5px] leading-relaxed text-ink outline-none focus:border-ink"
            />
            {notes.trim() !== checkin.notes && (
              <button
                type="button"
                disabled={saving}
                onClick={() => change({ notes })}
                className="mt-1.5 inline-flex h-8 items-center rounded-lg bg-ink px-3 text-[12px] font-medium text-white transition hover:opacity-90 disabled:opacity-60"
              >
                {t("Save the list")}
              </button>
            )}
          </div>
        )}
        <button
          type="button"
          disabled={asked === "asking"}
          onClick={async () => {
            setAsked("asking");
            try {
              await api.checkinNow();
              setAsked("sent");
            } catch {
              setAsked("");
            }
          }}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-3 text-[12px] font-medium text-ink transition hover:bg-surface-2 disabled:opacity-60"
        >
          {asked === "asking" && <CircleNotch size={13} className="animate-spin" />}
          {asked === "sent" ? t("Sent to the Chief's chat") : t("Check in now")}
        </button>
      </div>
    </section>
  );
}

/** The owner's phone (Telegram): pair their chat once, then what reaches it, quiet hours and a limit. */
function PhoneSection() {
  const t = useT();
  const [phone, setPhone] = useState<PhoneSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [tested, setTested] = useState(false);

  useEffect(() => {
    api.getPhone().then(setPhone).catch(() => setPhone(null));
  }, []);
  // While a pairing code is out: look again every few seconds, so the page shows it paired.
  const waiting = !!phone?.code && !phone.paired;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => api.getPhone().then(setPhone).catch(() => {}), 3000);
    return () => clearInterval(timer);
  }, [waiting]);

  const act = async (run: () => Promise<PhoneSettings>) => {
    setBusy(true);
    setProblem("");
    try {
      setPhone(await run());
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  if (!phone) return null;
  const link = phone.code && phone.bot ? `https://t.me/${phone.bot}?start=${phone.code}` : "";

  return (
    <section className="rounded-xl border border-line bg-surface px-4 py-3.5">
      <h2 className="flex items-center gap-2 text-[14px] font-semibold text-ink">
        <DeviceMobile size={18} weight="fill" className="text-[#2a7ab8]" />
        {t("Your phone (Telegram)")}
      </h2>
      <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">
        {t("Write to your Chief from Telegram and get its answers there, plus the alerts you pick below. Only your own chat is listened to; anyone else who writes to your bot is ignored. Anything that needs your OK still waits for you in Stackee.")}
      </p>

      {(phone.hub_ready || phone.via === "hub") && (
        <div className="mt-3">
          <div role="radiogroup" aria-label={t("Which bot")} className="inline-flex rounded-lg border border-line bg-surface-2 p-0.5">
            {(["hub", "own"] as const).map((via) => (
              <button
                key={via}
                type="button"
                role="radio"
                aria-checked={phone.via === via}
                disabled={busy}
                onClick={() => phone.via !== via && act(() => api.setPhone({ via }))}
                className={`h-7 rounded-md px-3 text-[12px] font-medium transition disabled:opacity-60 ${
                  phone.via === via ? "bg-surface text-ink shadow-sm" : "text-muted-foreground hover:text-ink"
                }`}
              >
                {via === "hub" ? t("Stackee's bot") : t("My own bot")}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-[12px] text-muted-foreground">
            {phone.via === "hub"
              ? t("The bot your Stackee account shares with everyone: nothing to set up. While this PC is off, your messages wait and reach the Chief when it's back.")
              : t("A bot you made yourself in BotFather. Switching bots means pairing your chat again.")}
          </p>
        </div>
      )}

      {!phone.connected && phone.via === "hub" && (
        <p className="mt-3 text-[12.5px] text-ink">{t("Connect this PC to your Stackee account first: Settings, Use from anywhere.")}</p>
      )}

      {!phone.connected && phone.via !== "hub" && (
        <p className="mt-3 text-[12.5px] text-ink">
          {t("First make a bot: in Telegram, message @BotFather, send /newbot and copy the token it gives. Then add it under")}{" "}
          <Link href="/settings/connectors" className="font-medium underline underline-offset-2">
            {t("Connections")}
          </Link>
          .
        </p>
      )}

      {phone.connected && !phone.paired && (
        <div className="mt-3 space-y-2">
          {!phone.code ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => act(api.pairPhone)}
              className="inline-flex h-8 items-center rounded-lg bg-ink px-3 text-[12px] font-medium text-white transition hover:opacity-90 disabled:opacity-60"
            >
              {t("Pair my phone")}
            </button>
          ) : (
            <div className="rounded-lg bg-surface-2 px-3 py-2.5 text-[12.5px] text-ink">
              {link && (
                <a href={link} target="_blank" rel="noreferrer" className="font-medium underline underline-offset-2">
                  {t("Open your bot in Telegram and press Start")}
                </a>
              )}
              <p className="mt-1 text-muted-foreground">
                {phone.bot
                  ? t("Or send this code to @{bot}: {code}", { bot: phone.bot, code: phone.code })
                  : t("Send this code to your bot: {code}", { code: phone.code })}
              </p>
              <p className="mt-1 flex items-center gap-1.5 text-[12px] text-muted-foreground">
                <CircleNotch size={13} className="animate-spin" />
                {t("Waiting for your message. The code works for an hour.")}
              </p>
            </div>
          )}
        </div>
      )}

      {phone.paired && (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-ink">
            <CheckCircle size={16} weight="fill" className="text-[#16714a]" />
            {t("Paired with {name}", { name: phone.chat_name || t("your chat") })}
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                await act(api.testPhone);
                setTested(true);
              }}
              className="ml-1 inline-flex h-7 items-center rounded-lg border border-line px-2.5 text-[12px] font-medium transition hover:bg-surface-2"
            >
              {tested ? t("Sent. Check Telegram") : t("Send a test message")}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => act(api.unpairPhone)}
              className="inline-flex h-7 items-center rounded-lg px-2 text-[12px] text-muted-foreground transition hover:bg-surface-2"
            >
              {t("Unpair")}
            </button>
          </div>
          <Switch
            on={phone.on}
            disabled={busy}
            onChange={(on) => act(() => api.setPhone({ on }))}
            label={t("Use my phone")}
            note={t("Off: Stackee neither reads your bot's messages nor sends anything to Telegram.")}
          />
          {phone.on && (
            <>
              <Switch on={phone.urgent} disabled={busy} onChange={(urgent) => act(() => api.setPhone({ urgent }))}
                label={t("When a team is stuck on me")} note={t("A question, a review or a bot waiting for you in its browser.")} />
              <Switch on={phone.daily} disabled={busy} onChange={(daily) => act(() => api.setPhone({ daily }))}
                label={t("The daily brief")} note={t("The same brief as in the Chief's chat.")} />
              <Switch on={phone.finished} disabled={busy} onChange={(finished) => act(() => api.setPhone({ finished }))}
                label={t("When a request is done")} note={t("The lead's answer, a site going online, and work that stopped.")} />
              <Switch on={phone.every_task} disabled={busy} onChange={(every_task) => act(() => api.setPhone({ every_task }))}
                label={t("Every task a bot finishes")} note={t("Many messages on a busy day.")} />
              <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-ink">
                <span>{t("Quiet hours")}</span>
                <input type="time" value={phone.quiet_from} disabled={busy}
                  onChange={(e) => e.target.value && act(() => api.setPhone({ quiet_from: e.target.value }))}
                  aria-label={t("Quiet hours start")} className="h-8 rounded-md border border-line bg-surface px-2 text-[12.5px]" />
                <span>{t("to")}</span>
                <input type="time" value={phone.quiet_to} disabled={busy}
                  onChange={(e) => e.target.value && act(() => api.setPhone({ quiet_to: e.target.value }))}
                  aria-label={t("Quiet hours end")} className="h-8 rounded-md border border-line bg-surface px-2 text-[12.5px]" />
                <span className="ml-2">{t("At most")}</span>
                <select value={phone.per_hour} disabled={busy}
                  onChange={(e) => act(() => api.setPhone({ per_hour: Number(e.target.value) }))}
                  aria-label={t("Alerts an hour")} className="h-8 rounded-md border border-line bg-surface px-2 text-[12.5px]">
                  {[2, 4, 8, 20].map((n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
                <span>{t("an hour")}</span>
              </div>
              <p className="text-[12px] leading-relaxed text-muted-foreground">
                {t("Alerts held back by quiet hours or the limit come together in one message later. Your messages and the Chief's answers are never held.")}
                {phone.held > 0 && " " + t("{n} held now.", { n: phone.held })}
              </p>
            </>
          )}
        </div>
      )}
      {(problem || phone.problem) && <p className="mt-2 text-[12.5px] text-danger">{problem || t(phone.problem)}</p>}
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
