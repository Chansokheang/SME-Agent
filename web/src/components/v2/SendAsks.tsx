"use client";

import { CaretLeft, CaretRight, CheckCircle, CircleNotch, PaperPlaneRight, WarningCircle, X } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";
import { api, type SendRequest } from "@/lib/api";
import { useT, useTText } from "@/lib/i18n";

/**
 * Messages a bot wants to send for the owner (backend send_gate.py): nothing goes out before they press Send,
 * or say so to the Chief. The whole message is shown, because exactly this is what goes out. It sits over the
 * message box, like a team's questions. With `project_id` (and `bot`): a team's chat shows its own.
 */
export default function SendAsks({ project_id, bot }: { project_id?: string; bot?: string }) {
  const t = useT();
  const [rows, setRows] = useState<SendRequest[]>([]);
  const load = useCallback(async () => {
    try {
      setRows(await api.listSends({ project_id, bot }));
    } catch {
      // the next look tries again
    }
  }, [project_id, bot]);
  useEffect(() => {
    load();
    const timer = window.setInterval(() => document.visibilityState === "visible" && load(), 2500);
    return () => window.clearInterval(timer);
  }, [load]);

  // The Chief's chat says "Sent" and "Not sent" in its own messages: only a team's chat shows them here.
  const shown = rows.filter((r) => !["sent", "declined"].includes(r.status) || project_id);
  const [at, setAt] = useState(0); // the message being looked at, by its id
  useEffect(() => {
    const open = () => setAt(openSend.id);
    window.addEventListener(OPEN_SEND, open);
    return () => window.removeEventListener(OPEN_SEND, open);
  }, []);
  if (!shown.length) return null;
  const i = Math.max(0, shown.findIndex((r) => r.id === (at || openSend.id)));
  const turn = (by: number) => {
    openSend.id = 0;
    setAt(shown[(i + by + shown.length) % shown.length].id);
  };
  const arrow = "grid size-7 place-items-center rounded-lg text-ink transition hover:bg-ink/5";
  return (
    <div>
      {shown.length > 1 && (
        <div className="mb-1 flex items-center gap-1 pl-1">
          <p className="min-w-0 flex-1 truncate text-[12px] font-medium text-muted-foreground">{t("{n} messages wait for your OK", { n: shown.length })}</p>
          <button type="button" aria-label={t("Previous message")} onClick={() => turn(-1)} className={arrow}>
            <CaretLeft size={14} weight="bold" />
          </button>
          <span className="text-[12px] tabular-nums text-ink">{t("{i} of {n}", { i: i + 1, n: shown.length })}</span>
          <button type="button" aria-label={t("Next message")} onClick={() => turn(1)} className={arrow}>
            <CaretRight size={14} weight="bold" />
          </button>
        </div>
      )}
      <Ask key={shown[i].id} row={shown[i]} chief={!project_id} onChange={load} />
    </div>
  );
}

/** Which message to show first, when the owner pressed it on the Waiting page or a team's "Needs you". */
const openSend = { id: 0 };
const OPEN_SEND = "stackee:open-send";
export const showSend = (id: number) => {
  openSend.id = id;
  window.dispatchEvent(new Event(OPEN_SEND)); // the chat may be open already
};

/** The message itself. A long one scrolls here, with a button that opens it up, so nothing is approved unread. */
function Words({ text, line }: { text: string; line: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  const measure = useCallback((el: HTMLDivElement | null) => {
    if (el) setLong(el.scrollHeight > el.clientHeight + 4);
  }, []);
  return (
    <dd className={line ? "border-t border-line pt-1.5" : ""}>
      <div
        ref={measure}
        className={`overflow-y-auto overscroll-contain whitespace-pre-wrap break-words [scrollbar-gutter:auto] ${open ? "max-h-[46vh]" : "max-h-[16vh]"}`}
      >
        {text}
      </div>
      {(long || open) && (
        <button type="button" onClick={() => setOpen(!open)} className="mt-1 text-[12.5px] font-semibold text-[#2266d4] hover:underline">
          {open ? t("Show less") : t("Read all of it")}
        </button>
      )}
    </dd>
  );
}

const small = "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12.5px] font-semibold transition disabled:opacity-60";

function Ask({ row, chief, onChange }: { row: SendRequest; chief: boolean; onChange: () => Promise<void> }) {
  const t = useT();
  const tText = useTText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const act = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      await onChange();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("It didn't go through"));
    } finally {
      setBusy(false);
    }
  };
  const close = (
    <button
      type="button"
      aria-label={t("Close")}
      disabled={busy}
      onClick={() => act(() => api.closeSend(row.id))}
      className="grid size-7 shrink-0 place-items-center rounded-lg text-muted-foreground transition hover:bg-ink/5 hover:text-ink"
    >
      <X size={14} weight="bold" />
    </button>
  );
  const to = row.fields.find((f) => f.label === "To")?.text;

  if (row.status === "sent" || row.status === "sending" || row.status === "declined") {
    return (
      <div className="chat-words flex items-center gap-2 rounded-2xl border border-line bg-surface px-3.5 py-2 text-ink">
        {row.status === "sent" ? (
          <CheckCircle size={16} weight="fill" className="shrink-0 text-[#16714a]" />
        ) : row.status === "declined" ? (
          <X size={15} weight="bold" className="shrink-0 text-muted-foreground" />
        ) : (
          <CircleNotch size={16} className="shrink-0 animate-spin text-muted-foreground" />
        )}
        <p className="min-w-0 flex-1 truncate">
          {row.status === "sent" ? t("Sent") : row.status === "declined" ? t("Not sent") : t("Sending...")}
          {to ? `: ${to}` : ""}
        </p>
        {row.status !== "sending" && close}
      </div>
    );
  }
  const over = row.status === "failed" || row.status === "unsure";
  return (
    <div className={`chat-words rounded-2xl border px-3.5 py-2.5 text-ink ${over ? "border-red-200 bg-red-50" : "border-amber-200 bg-amber-50"}`}>
      <p className="truncate text-[12px] text-muted-foreground">
        {[row.project, tText(row.bot_name)].filter(Boolean).join(" · ")}
      </p>
      <div className="flex items-start gap-2">
        {over && <WarningCircle size={17} weight="fill" className="mt-0.5 shrink-0 text-danger" />}
        <p className="min-w-0 flex-1 font-semibold">
          {row.status === "failed"
            ? t("This message didn't go out")
            : row.status === "unsure"
              ? t("Not sure this message went out")
              : t("Send this with {service}?", { service: row.service })}
        </p>
        {over && close}
      </div>
      {over ? (
        <p>
          {row.result ? `${tText(row.result)} ` : ""}
          {row.status === "unsure" && t("Check the sent messages in {service} before sending it again.", { service: row.service })}
        </p>
      ) : (
        row.why && <p className="text-muted-foreground">{row.why}</p>
      )}
      {/* Everything that goes out, nothing left out: this is what the owner approves. */}
      <dl className="my-2 space-y-1 rounded-xl border border-ink/10 bg-white px-3 py-2">
        {row.fields.map((f, i) =>
          f.label === "Message" ? (
            <Words key={i} text={f.text} line={i > 0} />
          ) : (
            <div key={i} className="flex gap-2">
              <dt className="shrink-0 text-muted-foreground">{f.known ? t(f.label) : f.label}</dt>
              <dd className="max-h-[12vh] min-w-0 overflow-y-auto whitespace-pre-wrap break-words [scrollbar-gutter:auto]">{f.text}</dd>
            </div>
          ),
        )}
      </dl>
      {(!over || row.can_retry) && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" disabled={busy} onClick={() => act(() => api.answerSend(row.id, true))} className={`${small} bg-ink text-white hover:bg-ink/85`}>
            {busy ? <CircleNotch size={13} className="animate-spin" /> : <PaperPlaneRight size={13} weight="fill" />}
            {over ? t("Try again") : t("Send")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => act(() => api.answerSend(row.id, false))}
            className={`${small} border border-ink/15 bg-white text-ink hover:bg-white/60`}
          >
            {t("Don't send")}
          </button>
          {chief && !over && <span className="text-[12px] text-muted-foreground">{t("Or just tell me below.")}</span>}
        </div>
      )}
      {error && <p className="mt-1.5 text-[12px] text-danger">{error}</p>}
    </div>
  );
}
