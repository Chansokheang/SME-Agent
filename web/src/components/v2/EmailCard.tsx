"use client";

import { CheckCircle, CircleNotch, EnvelopeSimple, PaperPlaneTilt, WarningCircle } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { EmailCard as Email, EmailEdits } from "@/lib/api";
import { useT, useTText } from "@/lib/i18n";

const field =
  "w-full rounded-md border border-transparent bg-transparent px-2 py-1 text-[12.5px] text-ink outline-none transition placeholder:text-faint hover:border-line focus:border-primary focus:bg-surface focus:ring-2 focus:ring-primary/15";

/** A [placeholder] the Chief left for the owner to fill in: the email isn't sent while one is left. */
const PLACEHOLDER = /\[[^\]\n]{2,60}\]/;

/**
 * An email the Chief drafted (backend chief_email.py). While it waits, the owner edits To, Cc, Subject
 * and the text right here and picks the mailbox: Send sends it from that mailbox, Save draft puts it in
 * its Drafts. The edits are kept as they type, so "send it" in the chat sends what's on the card.
 */
export default function EmailCard({
  card,
  onPress,
  onEdit,
}: {
  card: Email;
  onPress: (go: boolean, edits?: EmailEdits, send?: boolean) => Promise<void>;
  onEdit: (edits: EmailEdits) => void;
}) {
  const t = useT();
  const tText = useTText();
  const waiting = card.status === "waiting";
  const [draft, setDraft] = useState<EmailEdits>({ to: card.to, cc: card.cc, subject: card.subject, body: card.body, account: card.account });
  const [showCc, setShowCc] = useState(Boolean(card.cc));
  const [busy, setBusy] = useState<"send" | "go" | "no" | null>(null);
  const set = (change: Partial<EmailEdits>) => setDraft((d) => ({ ...d, ...change }));
  // Kept on the card a moment after the owner stops typing.
  const first = useRef(true);
  const keep = useRef(onEdit);
  keep.current = onEdit;
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const timer = window.setTimeout(() => keep.current(draft), 700);
    return () => window.clearTimeout(timer);
  }, [draft]);
  const ready = card.accounts.filter((a) => a.ready);
  const missing = !draft.to.trim() ? t("Add who it goes to") : !draft.account ? t("Connect a mailbox to save it") : null;
  const blank = (draft.subject + " " + draft.body).match(PLACEHOLDER)?.[0];
  const press = async (go: boolean, send = false) => {
    setBusy(send ? "send" : go ? "go" : "no");
    await onPress(go, go ? draft : undefined, send);
    setBusy(null);
  };
  const shown = waiting ? draft : card;
  const mailbox = card.accounts.find((a) => a.id === shown.account)?.name;

  return (
    <div className="rounded-xl border border-line bg-surface px-3.5 py-3 shadow-[0_10px_28px_-24px_rgba(14,27,44,0.5)]">
      <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-ink">
        <EnvelopeSimple size={15} />
        {t("Email")}
        {!waiting && mailbox && <span className="font-normal text-muted-foreground">· {mailbox}</span>}
      </p>

      <div className="mt-2.5 rounded-lg bg-surface-2/70 px-1.5 py-1.5">
        <div className="flex items-center gap-1 border-b border-line/70 pb-1">
          <span className="w-14 shrink-0 pl-2 text-[11.5px] text-muted-foreground">{t("To")}</span>
          {waiting ? (
            <input className={field} value={draft.to} onChange={(e) => set({ to: e.target.value })} placeholder="name@example.com" aria-label={t("To")} />
          ) : (
            <span className="px-2 py-1 text-[12.5px] text-ink">{card.to}</span>
          )}
          {waiting && !showCc && (
            <button type="button" onClick={() => setShowCc(true)} className="shrink-0 px-2 text-[11.5px] font-medium text-muted-foreground hover:text-ink">
              {t("Cc")}
            </button>
          )}
        </div>
        {(showCc || (!waiting && card.cc)) && (
          <div className="flex items-center gap-1 border-b border-line/70 py-1">
            <span className="w-14 shrink-0 pl-2 text-[11.5px] text-muted-foreground">{t("Cc")}</span>
            {waiting ? (
              <input className={field} value={draft.cc} onChange={(e) => set({ cc: e.target.value })} aria-label={t("Cc")} />
            ) : (
              <span className="px-2 py-1 text-[12.5px] text-ink">{card.cc}</span>
            )}
          </div>
        )}
        <div className="flex items-center gap-1 border-b border-line/70 py-1">
          <span className="w-14 shrink-0 pl-2 text-[11.5px] text-muted-foreground">{t("Subject")}</span>
          {waiting ? (
            <input className={`${field} font-medium`} value={draft.subject} onChange={(e) => set({ subject: e.target.value })} aria-label={t("Subject")} />
          ) : (
            <span className="px-2 py-1 text-[12.5px] font-medium text-ink">{card.subject}</span>
          )}
        </div>
        {waiting ? (
          <textarea
            value={draft.body}
            onChange={(e) => set({ body: e.target.value })}
            rows={Math.min(14, Math.max(6, draft.body.split("\n").length + 1))}
            aria-label={t("Message")}
            className={`${field} mt-1 resize-y py-2 leading-relaxed`}
          />
        ) : (
          <p className="mt-1 max-h-60 overflow-y-auto whitespace-pre-wrap px-2 py-2 text-[12.5px] leading-relaxed text-ink">{card.body}</p>
        )}
      </div>

      {waiting && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          {card.accounts.length > 1 ? (
            <label className="flex min-w-0 items-center gap-1.5 text-[11.5px] text-muted-foreground">
              {t("Sends from")}
              <select value={draft.account} onChange={(e) => set({ account: e.target.value })} className="h-7 max-w-[220px] rounded-md border border-line bg-surface px-1.5 text-[11.5px] text-ink">
                {card.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                    {a.ready ? "" : ` (${t("not signed in")})`}
                  </option>
                ))}
              </select>
            </label>
          ) : mailbox ? (
            <span className="text-[11.5px] text-muted-foreground">{t("Sends from {name}", { name: mailbox })}</span>
          ) : null}
        </div>
      )}

      {waiting && card.accounts.length === 0 && (
        <p className="mt-2 text-[12px] text-muted-foreground">
          {t("Connect Gmail or another mailbox to save this as a draft.")}{" "}
          <Link href="/settings/connectors" className="font-medium text-ink underline underline-offset-2">
            {t("Open Connections")}
          </Link>
        </p>
      )}
      {waiting && card.accounts.length > 0 && ready.length === 0 && (
        <p className="mt-2 text-[12px] text-muted-foreground">{t("Your mailbox needs a sign-in first, under Connections.")}</p>
      )}

      {card.problem && waiting && (
        <p className="mt-2.5 flex items-start gap-1.5 rounded-lg bg-danger-soft px-2.5 py-2 text-[12px] leading-relaxed text-danger">
          <WarningCircle size={14} className="mt-0.5 shrink-0" />
          <span>{tText(card.problem)}</span>
        </p>
      )}

      {waiting ? (
        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            disabled={busy !== null || Boolean(missing) || Boolean(blank)}
            title={missing ?? (blank ? t("Fill in {what} first", { what: blank }) : t("Send it now from this mailbox"))}
            onClick={() => press(true, true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[12px] font-medium text-white transition hover:bg-ink/85 active:scale-[0.97] disabled:opacity-50"
          >
            {busy === "send" ? <CircleNotch size={12} className="animate-spin" /> : <PaperPlaneTilt size={13} weight="fill" />}
            {t("Send")}
          </button>
          <button
            type="button"
            disabled={busy !== null || Boolean(missing)}
            title={missing ?? undefined}
            onClick={() => press(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-surface-2 px-3.5 text-[12px] font-medium text-ink transition hover:bg-[#e8e8e8] active:scale-[0.97] disabled:opacity-50"
          >
            {busy === "go" && <CircleNotch size={12} className="animate-spin" />}
            {t("Save draft")}
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => press(false)}
            className="inline-flex h-8 items-center rounded-full px-3 text-[12px] font-medium text-muted-foreground transition hover:bg-surface-2 hover:text-ink active:scale-[0.97] disabled:opacity-50"
          >
            {t("Cancel")}
          </button>
          {(missing || blank) && (
            <span className="text-[11.5px] text-faint">{missing ?? t("Fill in {what} to send it", { what: blank ?? "" })}</span>
          )}
        </div>
      ) : (
        <p className={`mt-2.5 flex items-center gap-1.5 text-[12px] ${card.status === "failed" ? "text-danger" : "text-muted-foreground"}`}>
          {card.status === "done" && <CheckCircle size={14} weight="fill" className="text-[#16714a]" />}
          {card.status === "dismissed" ? (card.result ? tText(card.result) : t("Not saved.")) : card.result ? tText(card.result) : null}
        </p>
      )}
    </div>
  );
}
