"use client";

import { CheckCircle, CircleNotch } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { checkConnection, CONNECTION_EVENT } from "@/lib/api";
import { useT } from "@/lib/i18n";

/**
 * A calm note at the bottom of the screen while Stackee's server doesn't answer (it's restarting, or
 * stopped): it keeps trying on its own and says when it's back, instead of errors on every panel.
 * Nothing the owner did is lost: their work is saved on the server.
 */
export default function ConnectionNotice() {
  const t = useT();
  const [state, setState] = useState<"up" | "down" | "back">("up");

  useEffect(() => {
    const changed = (e: Event) => setState((e as CustomEvent<boolean>).detail ? "back" : "down");
    window.addEventListener(CONNECTION_EVENT, changed);
    return () => window.removeEventListener(CONNECTION_EVENT, changed);
  }, []);

  // While it's down, try again every few seconds; the first answer says it's back.
  useEffect(() => {
    if (state !== "down") return;
    const timer = window.setInterval(() => {
      void checkConnection().then((up) => up && setState((s) => (s === "down" ? "back" : s)));
    }, 3000);
    return () => window.clearInterval(timer);
  }, [state]);

  // "Back" shows a moment, then goes.
  useEffect(() => {
    if (state !== "back") return;
    const timer = window.setTimeout(() => setState("up"), 2500);
    return () => window.clearTimeout(timer);
  }, [state]);

  if (state === "up") return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-5 z-[100] flex justify-center px-4"
    >
      <p className="anim-in flex items-center gap-2 rounded-full bg-ink px-4 py-2 text-[12.5px] text-white shadow-[0_12px_30px_-12px_rgba(15,23,42,0.6)]">
        {state === "down" ? (
          <>
            <CircleNotch size={14} className="shrink-0 animate-spin" />
            {t("Reconnecting to Stackee. Your work is safe.")}
          </>
        ) : (
          <>
            <CheckCircle size={15} weight="fill" className="shrink-0 text-[#4ade80]" />
            {t("Connected again")}
          </>
        )}
      </p>
    </div>
  );
}
