import { API_URL, api, type Connector } from "@/lib/api";
import { tr } from "@/lib/i18n";
import { CONNECTORS_CHANGED } from "./AttachConnectors";

/** The service signs in (OAuth) and the owner hasn't yet: bots can't use it until they do. */
export const needsSignIn = (c: Pick<Connector, "signin" | "signed_in">) => Boolean(c.signin && !c.signed_in);

/**
 * The small window the service's own sign-in page opens in. Open it straight from the click (before
 * any await), or the browser blocks it as a pop-up.
 */
export const openSignInWindow = () => window.open("about:blank", "stackee-signin", "width=520,height=720");

const WAIT = 10 * 60_000;

/**
 * Signs in to a service: its sign-in page in a small window; the owner signs in and allows access
 * there (Stackee never sees their password). Resolves true once Stackee holds the sign-in, false when
 * access wasn't allowed, `cancel` was called or ten minutes passed. Every Services list reloads after.
 *
 * Some sign-in pages cut the window off from this page (a cross-origin opener policy), so the window
 * can't be watched: Stackee asks the server whether the sign-in arrived instead.
 */
export async function signInToService(id: string, win: Window | null, cancel?: AbortSignal): Promise<boolean> {
  if (!win) throw new Error(tr("Your browser blocked the sign-in window. Allow pop-ups for Stackee and try again."));
  let url: string;
  try {
    url = (await api.signInService(id)).url;
  } catch (e) {
    win.close();
    throw e;
  }
  win.location.href = url;
  const from = API_URL ? new URL(API_URL, window.location.href).origin : window.location.origin;
  const started = Date.now();
  return new Promise((resolve) => {
    let timer = 0;
    let over = false;
    const done = (ok: boolean) => {
      if (over) return;
      over = true;
      window.removeEventListener("message", heard);
      window.clearInterval(timer);
      cancel?.removeEventListener("abort", stop);
      window.dispatchEvent(new Event(CONNECTORS_CHANGED));
      resolve(ok);
    };
    const stop = () => done(false);
    // The callback page says how it went (when the window can still reach this page).
    const heard = (e: MessageEvent) => {
      if (e.origin === from && e.data?.type === "stackee:service-signin") done(Boolean(e.data.ok));
    };
    window.addEventListener("message", heard);
    cancel?.addEventListener("abort", stop);
    timer = window.setInterval(() => {
      if (Date.now() - started > WAIT) return done(false);
      api
        .getServices()
        .then(({ connectors }) => connectors.find((c) => c.id === id)?.signed_in && done(true))
        .catch(() => undefined);
    }, 2000);
  });
}
