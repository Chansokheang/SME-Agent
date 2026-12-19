"use client";

import { ArrowSquareOut, Browser, Check, CircleNotch, PaperPlaneRight, Sparkle, X } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import LiveBrowser, { useBotBrowser } from "@/components/bots/LiveBrowser";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { api, type BriefItem, type ErpRequest } from "@/lib/api";
import { useT, useTText } from "@/lib/i18n";

/**
 * What the owner does about something waiting on them, right from the Chief's card, so no team needs opening:
 * the bot's own browser, big in a popup, to sign in or approve in (a browser handed over), a reply to the lead (a question),
 * Approve or changes (work to review), Allow or not (a command for their server), Approve or Decline (a draft
 * entry in the project's ERP). The card is a snapshot,
 * so each one says when it went through, and a browser that's no longer waiting says so itself.
 */
export default function NeedsYouAction({ item, children }: { item: BriefItem; children: React.ReactNode }) {
  if (item.kind === "browser") return <BrowserTurn item={item}>{children}</BrowserTurn>;
  return (
    <>
      {children}
      {item.kind === "server" ? (
        <ServerTurn item={item} />
      ) : item.kind === "erp" ? (
        <ErpAnswer id={item.request_id ?? null} why={item.why} link={item.link} />
      ) : item.kind === "review" ? (
        <ReviewTurn item={item} />
      ) : item.kind === "question" || item.kind === "lead" ? (
        <Reply item={item} decide={item.kind === "question"} />
      ) : null}
    </>
  );
}

const small = "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] font-medium transition disabled:opacity-60";

function Done({ text }: { text: string }) {
  return (
    <p className="mt-2 inline-flex items-center gap-1.5 text-[12px] font-medium text-[#16714a]">
      <Check size={13} weight="bold" /> {text}
    </p>
  );
}

function Problem({ text }: { text: string | null }) {
  return text ? <p className="mt-1.5 text-[11.5px] text-danger">{text}</p> : null;
}

/** The bot's browser: the card says what it asks, and the browser opens big in a popup, where the owner signs in
 *  (or approves the step) and hands it back, or says they can't. Clicking the card opens it too. */
function BrowserTurn({ item, children }: { item: BriefItem; children: React.ReactNode }) {
  const t = useT();
  const tText = useTText();
  // browser:<project>:<browser key>:<ask id>: a Build team developer has its own browser ("04-build-ui").
  const key = item.id.split(":")[2] || item.bot || "";
  const [open, setOpen] = useState(false);
  const [over, setOver] = useState(false);
  const { status, reload } = useBotBrowser(item.project, key, Boolean(key) && !over);
  // Handed back (in the popup or anywhere else): the popup closes and nothing asks for pictures any more.
  const handedBack = Boolean(status && !status.ask);
  useEffect(() => {
    if (!handedBack) return;
    setOver(true);
    setOpen(false);
  }, [handedBack]);
  if (!key) return <>{children}</>;
  const name = tText(item.bot_name || "");
  return (
    <>
      {over ? (
        children
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="-m-1 block w-[calc(100%+0.5rem)] rounded-lg p-1 text-left transition hover:bg-surface-2">
          {children}
        </button>
      )}
      {over ? (
        <Done text={t("Nothing to do here any more: the bot has its browser back.")} />
      ) : (
        <button type="button" onClick={() => setOpen(true)} className={`${small} mt-2 bg-ink text-white hover:bg-ink/85`}>
          <Browser size={14} weight="bold" /> {t("Open the browser")}
        </button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] w-[min(1180px,calc(100vw-2rem))] gap-0 overflow-y-auto p-5 sm:max-w-none">
          <DialogTitle className="pr-8 text-[15px] font-semibold text-ink">
            {t("{name}'s browser", { name: name || item.project_name })}
            <span className="ml-2 text-[12.5px] font-normal text-muted-foreground">{item.project_name}</span>
          </DialogTitle>
          <DialogDescription className="sr-only">{item.text}</DialogDescription>
          <LiveBrowser projectId={item.project} botKey={key} name={name} status={status} reload={reload} />
        </DialogContent>
      </Dialog>
    </>
  );
}

/** A reply that goes to the team's lead, which passes it to the bot that asked. */
function Reply({ item, decide }: { item: BriefItem; decide: boolean }) {
  const t = useT();
  const tText = useTText();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const go = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      setSent(done);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("It didn't go through"));
    } finally {
      setBusy(false);
    }
  };
  if (sent) return <Done text={sent} />;
  const send = () => text.trim() && go(() => api.tellLead(item.project, text.trim()), t("Sent to the lead."));
  const picks = decide ? (item.options ?? []) : [];
  return (
    <div className="mt-2">
      {picks.length > 0 && (
        <div className="mb-1.5 flex flex-wrap gap-1.5">
          {picks.map((o, n) => (
            <button
              key={o}
              type="button"
              disabled={busy}
              onClick={() => go(() => api.tellLead(item.project, o), t("Sent to the lead."))}
              className={`${small} ${n === 0 ? "bg-ink text-white hover:bg-ink/85" : "border border-line bg-surface text-ink hover:bg-surface-2"}`}
            >
              {o}
            </button>
          ))}
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        className="flex items-end gap-1.5 rounded-xl border border-line bg-surface px-2.5 py-1.5 focus-within:border-line-strong"
      >
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          rows={1}
          placeholder={picks.length ? t("Or write your answer") : t("Your answer")}
          aria-label={t("Your answer to {name}", { name: tText(item.bot_name || item.project_name) })}
          className="max-h-32 min-h-[26px] flex-1 resize-none bg-transparent py-1 text-[13px] text-ink outline-none [field-sizing:content] placeholder:text-faint"
        />
        <button
          type="submit"
          disabled={busy || !text.trim()}
          aria-label={t("Send")}
          className="grid size-7 shrink-0 place-items-center rounded-full bg-ink text-white transition hover:bg-ink/85 disabled:opacity-40"
        >
          {busy ? <CircleNotch size={13} className="animate-spin" /> : <PaperPlaneRight size={13} weight="fill" />}
        </button>
      </form>
      {decide && (
        <button
          type="button"
          disabled={busy}
          onClick={() => go(() => api.leadDecide(item.project), t("The lead is deciding it for you."))}
          className={`${small} mt-1.5 -ml-1 px-1.5 text-muted-foreground hover:text-ink`}
        >
          <Sparkle size={13} weight="fill" /> {t("Let the lead decide")}
        </button>
      )}
      <Problem text={error} />
    </div>
  );
}

/** Work waiting for the owner's OK: Approve here, or say what to change. */
function ReviewTurn({ item }: { item: BriefItem }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [changes, setChanges] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (done) return <Done text={t("Approved. The team carries on.")} />;
  if (changes) return <Reply item={item} decide={false} />;
  const approve = async () => {
    if (!item.bot) return;
    setBusy(true);
    setError(null);
    try {
      await api.approve(item.project, item.bot);
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("It didn't go through"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-2">
      <div className="flex flex-wrap gap-1.5">
        <button type="button" disabled={busy || !item.bot} onClick={approve} className={`${small} bg-ink text-white hover:bg-ink/85`}>
          {busy ? <CircleNotch size={13} className="animate-spin" /> : <Check size={13} weight="bold" />} {t("Approve")}
        </button>
        <button type="button" disabled={busy} onClick={() => setChanges(true)} className={`${small} border border-line bg-surface text-ink hover:bg-surface-2`}>
          {t("Ask for changes")}
        </button>
      </div>
      <Problem text={error} />
    </div>
  );
}

/** A command a Server bot waits to run on the owner's server. */
function ServerTurn({ item }: { item: BriefItem }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const id = item.command_id;
  if (done) return <Done text={done} />;
  const answer = async (allow: boolean) => {
    if (id == null) return;
    setBusy(true);
    setError(null);
    try {
      await api.answerServerCommand(id, allow);
      setDone(allow ? t("Allowed. It runs now.") : t("Not allowed. The bot hears it."));
    } catch (e) {
      setError(e instanceof Error ? e.message : t("It didn't go through"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-2">
      {item.why && <p className="mb-1.5 text-[12px] leading-relaxed text-muted-foreground">{item.why}</p>}
      <div className="flex flex-wrap gap-1.5">
        <button type="button" disabled={busy || id == null} onClick={() => answer(true)} className={`${small} bg-ink text-white hover:bg-ink/85`}>
          {busy ? <CircleNotch size={13} className="animate-spin" /> : <Check size={13} weight="bold" />} {t("Allow")}
        </button>
        <button type="button" disabled={busy || id == null} onClick={() => answer(false)} className={`${small} border border-line bg-surface text-ink hover:bg-surface-2`}>
          <X size={13} weight="bold" /> {t("Don't allow")}
        </button>
      </div>
      <Problem text={error} />
    </div>
  );
}

/** What became of an ERP draft the owner answered, in their words. */
function erpOutcome(row: ErpRequest, t: (text: string) => string, tText: (text: string) => string): { ok: boolean; text: string } {
  if (row.status === "done") return { ok: true, text: t("Approved and submitted.") };
  if (row.status === "submitting") return { ok: true, text: t("Approved. Submitting it now.") };
  if (row.status === "declined") return { ok: true, text: t("Declined.") };
  return { ok: false, text: row.result ? tText(row.result) : t("It didn't go through") };
}

/**
 * A draft entry a bot made in the project's ERP, waiting for the owner's OK (backend erp.py): the bot's why,
 * the draft in ERPNext, and Approve (Stackee makes it final) or Decline. Once answered it says what happened.
 * Used by the Chief's cards and the team's ERP panel.
 */
export function ErpAnswer({ id, why, link, onAnswered }: { id: number | null; why?: string; link?: string; onAnswered?: (row: ErpRequest) => void }) {
  const t = useT();
  const tText = useTText();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ ok: boolean; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const answer = async (approve: boolean) => {
    if (id == null) return;
    setBusy(true);
    setError(null);
    try {
      const row = await api.answerErpRequest(id, approve);
      setDone(erpOutcome(row, t, tText));
      onAnswered?.(row);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("It didn't go through"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-2">
      {why && <p className="mb-1.5 text-[12px] leading-relaxed text-muted-foreground">{why}</p>}
      <div className="flex flex-wrap items-center gap-1.5">
        {!done && (
          <>
            <button type="button" disabled={busy || id == null} onClick={() => answer(true)} className={`${small} bg-ink text-white hover:bg-ink/85`}>
              {busy ? <CircleNotch size={13} className="animate-spin" /> : <Check size={13} weight="bold" />} {t("Approve entry")}
            </button>
            <button type="button" disabled={busy || id == null} onClick={() => answer(false)} className={`${small} border border-line bg-surface text-ink hover:bg-surface-2`}>
              <X size={13} weight="bold" /> {t("Decline")}
            </button>
          </>
        )}
        {link && (
          <a href={link} target="_blank" rel="noreferrer" className={`${small} px-1.5 text-muted-foreground hover:text-ink`}>
            <ArrowSquareOut size={13} weight="bold" /> {t("Open in ERP")}
          </a>
        )}
      </div>
      {done && (done.ok ? <Done text={done.text} /> : <Problem text={done.text} />)}
      <Problem text={error} />
    </div>
  );
}
