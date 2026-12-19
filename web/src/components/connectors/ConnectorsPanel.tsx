"use client";

import { Check, CircleNotch, Code, FolderOpen, Plug, Plus, SignIn, Terminal, Trash, Warning } from "@phosphor-icons/react";
import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/shell/AppShell";
import { type Brand, BrandTile } from "@/components/ui/brands";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { btn, SearchBox } from "@/components/ui/kit";
import { api, type Connector, type ConnectorDetails } from "@/lib/api";
import { tr, useT } from "@/lib/i18n";
import { CONNECTORS_CHANGED } from "./AttachConnectors";
import ConnectorTools from "./ConnectorTools";
import GoogleAppSetup, { useGoogleApp } from "./GoogleApp";
import KakaoFriends from "./KakaoFriends";
import TokenSetup, { GitHubAccounts } from "./TokenSetup";
import { CATALOG, CATEGORIES, type CatalogItem, type Category, catalogFor, keyList, looksLikeSecret, parseMcpConfig, TRANSPORT, withFolder } from "./catalog";
import { needsSignIn, openSignInWindow, signInToService } from "./signin";

type Open = { kind: "catalog"; item: CatalogItem } | { kind: "manage"; id: string } | { kind: "custom" } | null;

/** Grey pill buttons, as in an app directory. */
const pill = "inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-surface-2 px-3.5 text-[11.5px] font-medium text-ink transition hover:bg-[#e8e8e8] active:scale-[0.97]";

/** The same pill, filled: the one thing to do next. */
const pillDark = "inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-ink px-3.5 text-[11.5px] font-medium text-white transition hover:bg-ink/85 active:scale-[0.97] disabled:opacity-60";

const input =
  "h-9 w-full rounded-md border border-line bg-surface px-2.5 text-[11.5px] outline-none transition placeholder:text-faint focus:border-primary focus:ring-2 focus:ring-primary/15";

/** A key as the owner knows it: its field's name on a well-known service ("App password"), else the key's own name. */
export const keyLabel = (c: Connector, key: string) => {
  const label = catalogFor(c)?.fields?.[key]?.label;
  return label ? tr(label) : key;
};

/** What a connector still needs before a bot can use it. */
export const missingKeys = (c: Connector) => c.keys.filter((k) => !c.set.includes(k));

/**
 * Everything a service still needs before a bot can use it: its keys (unless the project holds them,
 * as a run looks there too) and, for one that signs in, the owner's sign-in.
 */
export const stillNeeds = (c: Connector, projectKeys?: Set<string> | null) => [
  ...missingKeys(c)
    .filter((k) => !projectKeys?.has(k))
    .map((k) => keyLabel(c, k)),
  ...(needsSignIn(c) ? [tr("a sign-in")] : []),
  ...(c.token_only && !c.keys.length ? [tr("a token")] : []),
];

/**
 * Signs in to a service (OAuth): its own sign-in page opens in a small window, straight from the
 * click so the browser doesn't block it. What went wrong shows on the button's title and goes to `onError`.
 */
export function SignInButton({
  id,
  label = "Sign in",
  className = pill,
  onDone,
  onError,
}: {
  id: string;
  label?: string;
  className?: string;
  onDone?: (ok: boolean) => void;
  onError?: (message: string | null) => void;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const go = async () => {
    const win = openSignInWindow();
    setBusy(true);
    setFailed(null);
    onError?.(null);
    try {
      onDone?.(await signInToService(id, win));
    } catch (e) {
      const message = (e as Error).message;
      setFailed(message);
      onError?.(message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" onClick={go} disabled={busy} title={failed ?? undefined} className={className}>
      {busy ? <CircleNotch size={12} className="animate-spin" /> : <SignIn size={12} weight="bold" />}
      {busy ? t("Signing in") : t(label)}
    </button>
  );
}

/** A connector's logo: the service's own, or a plug (remote) or terminal (local). */
export function ConnectorTile({ brand, transport, size = 36 }: { brand?: string | null; transport: Connector["transport"]; size?: number }) {
  const known = CATALOG.some((i) => i.brand === brand);
  if (known) return <BrandTile brand={brand as Brand} size={size} />;
  return (
    <span className="grid shrink-0 place-items-center rounded-[9px] bg-surface-2 text-muted-foreground" style={{ width: size, height: size }}>
      {transport === "stdio" ? <Terminal size={Math.round(size * 0.45)} /> : <Plug size={Math.round(size * 0.45)} />}
    </span>
  );
}

/**
 * Connectors: the services bots can reach (MCP servers), set up once here with their tokens. A bot
 * gets one only when the owner attaches it in that bot's settings. Laid out like an app directory:
 * search, categories, what's connected, and well-known services to connect in one click.
 */
export default function ConnectorsPanel() {
  const t = useT();
  const [list, setList] = useState<Connector[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Category | "All">("All");
  const [open, setOpen] = useState<Open>(null);

  useEffect(() => {
    const load = () =>
      api
        .getServices()
        .then((r) => setList(r.connectors))
        .catch((e) => setError((e as Error).message));
    load();
    window.addEventListener(CONNECTORS_CHANGED, load); // a sign-in finished
    return () => window.removeEventListener(CONNECTORS_CHANGED, load);
  }, []);

  const q = query.trim().toLowerCase();
  const matches = (text: string) => !q || text.toLowerCase().includes(q);
  const connectedFor = (item: CatalogItem) => list?.filter((c) => catalogFor(c) === item) ?? [];
  const groups = useMemo(
    () =>
      CATEGORIES.filter((cat) => category === "All" || category === cat)
        .map((cat) => ({ cat, items: CATALOG.filter((i) => !i.retired && i.category === cat && matches(`${i.name} ${i.does} ${i.category}`)) }))
        .filter((g) => g.items.length),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [category, q],
  );
  const connected = (list ?? []).filter((c) => matches(`${c.name} ${c.url} ${c.command}`) && (category === "All" || catalogFor(c)?.category === category));
  const managing = open?.kind === "manage" ? list?.find((c) => c.id === open.id) : undefined;

  return (
    <>
      <PageHeader
        title={t("Connections")}
        description={t("Services your bots can reach. Connect one here once, then attach it to a bot in that bot's settings.")}
        actions={list && <span className="text-[11.5px] text-muted-foreground">{t("{n} connected", { n: list.length })}</span>}
      />
      {error && <p className="mt-4 rounded-lg bg-danger-soft px-3 py-2 text-[11.5px] text-danger">{error}</p>}

      <div className="mt-5 space-y-3">
        <SearchBox value={query} onChange={setQuery} placeholder={t("Search services")} />
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("Categories")}>
          {(["All", ...CATEGORIES] as const).map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={category === c}
              onClick={() => setCategory(c)}
              className={`h-8 rounded-full px-3.5 text-[11.5px] font-medium transition ${
                category === c ? "bg-ink text-white" : "bg-surface-2 text-[#404040] hover:bg-[#e8e8e8]"
              }`}
            >
              {t(c)}
            </button>
          ))}
        </div>
      </div>

      {!list ? (
        <div className="mt-6 grid gap-3 sm:grid-cols-2" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-[68px] animate-pulse rounded-xl bg-surface-2" />
          ))}
        </div>
      ) : (
        <div className="mt-7 space-y-8">
          {connected.length > 0 && (
            <Group title={t("Connected")}>
              {connected.map((c) => {
                const need = missingKeys(c).map((k) => keyLabel(c, k));
                const bots = c.used_by.length;
                const tokenOnly = Boolean(c.token_only && !c.keys.length);
                return (
                  <Row
                    key={c.id}
                    tile={<ConnectorTile brand={c.brand ?? catalogFor(c)?.brand} transport={c.transport} />}
                    name={c.name}
                    line={
                      need.length ? (
                        <span className="inline-flex items-center gap-1 text-[#94570f]">
                          <Warning size={11} weight="bold" /> {t("Needs {keys}", { keys: need.join(", ") })}
                        </span>
                      ) : needsSignIn(c) ? (
                        <span className="inline-flex items-center gap-1 text-[#94570f]">
                          <Warning size={11} weight="bold" /> {t("Needs a sign-in")}
                        </span>
                      ) : tokenOnly ? (
                        <span className="inline-flex items-center gap-1 text-[#94570f]">
                          <Warning size={11} weight="bold" /> {t("Needs a token")}
                        </span>
                      ) : c.problem ? (
                        // The last check failed (a wrong password, a server that's down): Manage says why.
                        <span className="text-danger" title={c.problem}>
                          <Warning size={11} weight="bold" className="mr-1 inline align-[-1px]" />
                          {t("Not working: {why}", { why: c.problem })}
                        </span>
                      ) : bots ? (
                        bots === 1 ? t("On 1 bot") : t("On {n} bots", { n: bots })
                      ) : (
                        t("Ready, not on a bot yet")
                      )
                    }
                    action={
                      <span className="flex shrink-0 items-center gap-1.5">
                        {needsSignIn(c) && <SignInButton id={c.id} className={pillDark} />}
                        {/* Something to fill in (a token, a password): the one thing to do next, like Sign in. */}
                        <button type="button" onClick={() => setOpen({ kind: "manage", id: c.id })} className={(need.length || tokenOnly) && !needsSignIn(c) ? pillDark : pill}>
                          {(need.length || tokenOnly) && !needsSignIn(c) ? t("Set up") : t("Manage")}
                        </button>
                      </span>
                    }
                  />
                );
              })}
            </Group>
          )}

          {groups.map((g) => (
            <Group key={g.cat} title={t(g.cat)}>
              {g.items.map((item) => {
                const all = connectedFor(item);
                const have = all[0];
                return (
                  <Row
                    key={item.name}
                    tile={<BrandTile brand={item.brand} size={36} />}
                    name={item.name}
                    line={t(item.does)}
                    action={
                      have && item.google ? (
                        // Google services take several accounts (each mailbox its own connector).
                        <span className="flex shrink-0 items-center gap-1">
                          <span className="inline-flex h-8 items-center gap-1 px-1.5 text-[11.5px] font-medium text-[#16714a]">
                            <Check size={13} weight="bold" /> {all.length > 1 ? t("{n} accounts", { n: all.length }) : t("Connected")}
                          </span>
                          <button type="button" onClick={() => setOpen({ kind: "catalog", item })} className={pill}>
                            <Plus size={11} weight="bold" /> {t("Add account")}
                          </button>
                        </span>
                      ) : have ? (
                        <button type="button" onClick={() => setOpen({ kind: "manage", id: have.id })} className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-[11.5px] font-medium text-[#16714a] hover:bg-surface-2">
                          <Check size={13} weight="bold" /> {t("Connected")}
                        </button>
                      ) : (
                        <button type="button" onClick={() => setOpen({ kind: "catalog", item })} className={pill}>
                          {t("Connect")}
                        </button>
                      )
                    }
                  />
                );
              })}
            </Group>
          ))}

          {category === "All" && matches("other custom mcp server") && (
            <Group title={t("Other")}>
              <Row
                tile={
                  <span className="grid size-9 shrink-0 place-items-center rounded-[9px] border border-dashed border-line-strong text-muted-foreground">
                    <Plus size={15} weight="bold" />
                  </span>
                }
                name={t("Any MCP server")}
                line={t("By its address or command, or paste a config")}
                action={
                  <button type="button" onClick={() => setOpen({ kind: "custom" })} className={pill}>
                    {t("Add")}
                  </button>
                }
              />
            </Group>
          )}
          {q && !connected.length && !groups.length && <p className="text-[11.5px] text-muted-foreground">{t("No services match “{query}”.", { query })}</p>}
        </div>
      )}

      {open && (open.kind !== "manage" || managing) && (
        <Dialog open onOpenChange={(o) => !o && setOpen(null)}>
          <DialogContent className="max-h-[min(720px,calc(100vh-2rem))] gap-0 overflow-y-auto p-0 sm:max-w-[520px]">
            {open.kind === "catalog" ? (
              <ConnectCatalog
                item={open.item}
                onDone={(next, id) => {
                  setList(next);
                  setOpen(id ? { kind: "manage", id } : null);
                }}
              />
            ) : open.kind === "custom" ? (
              <AddCustom
                onDone={(next, id) => {
                  setList(next);
                  setOpen(id ? { kind: "manage", id } : null);
                }}
              />
            ) : (
              <Manage
                c={managing!}
                onChange={setList}
                onRemoved={(next) => {
                  setList(next);
                  setOpen(null);
                }}
              />
            )}
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 text-[12px] font-semibold">{title}</h2>
      <ul className="grid gap-x-8 gap-y-1 xl:grid-cols-2">{children}</ul>
    </section>
  );
}

function Row({ tile, name, line, action }: { tile: React.ReactNode; name: string; line: React.ReactNode; action: React.ReactNode }) {
  return (
    <li className="anim-in flex min-w-0 items-center gap-3 rounded-lg py-2">
      {tile}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12px] font-medium">{name}</span>
        <span className="block truncate text-xs text-muted-foreground">{line}</span>
      </span>
      {action}
    </li>
  );
}

/** The id of the connector a call added (the one that wasn't there before). */
const added = (before: Connector[] | undefined, after: Connector[]) => after.find((c) => !before?.some((b) => b.id === c.id))?.id;

/** Connect a well-known service: its address is known; its token, if it needs one, goes in here. */
export function ConnectCatalog({ item, onDone }: { item: CatalogItem; onDone: (list: Connector[], id?: string) => void }) {
  const t = useT();
  // KakaoTalk with Stackee's own Kakao app set: a sign-in alone, the owner's own app behind a link.
  const [kakaoBuiltin, setKakaoBuiltin] = useState<boolean | null>(item.kakao ? null : false);
  const [ownKakao, setOwnKakao] = useState(false);
  useEffect(() => {
    if (!item.kakao) return;
    api
      .getKakaoApp()
      .then((a) => setKakaoBuiltin(a.builtin))
      .catch(() => setKakaoBuiltin(false));
  }, [item.kakao]);
  const kakaoSimple = Boolean(item.kakao && kakaoBuiltin && !ownKakao);
  const keys = kakaoSimple || (item.kakao && kakaoBuiltin === null) ? [] : (item.keys ?? []);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [folder, setFolder] = useState("");
  const [picking, setPicking] = useState(false);
  const google = useGoogleApp();
  const needsApp = Boolean(item.google && !google.app?.ready);
  // Stackee's own Google app is set: nothing to set up, so the owner's-own-app setup waits behind a link.
  const [ownApp, setOwnApp] = useState(false);
  const simple = Boolean(google.app?.builtin && !google.app.set && !ownApp);
  const command = item.command && item.folder && folder.trim() ? withFolder(item.command, folder) : item.command;
  const pickFolder = async () => {
    setPicking(true);
    setError(null);
    try {
      const { folder: picked } = await api.pickFolder();
      if (picked) setFolder(picked);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPicking(false);
    }
  };
  const connect = async () => {
    if (item.folder && !folder.trim()) {
      const named = t(item.folder);
      return setError(t("Pick {folder} first.", { folder: named === item.folder ? item.folder.toLowerCase() : named }));
    }
    // The sign-in window opens on the click itself, or the browser blocks it.
    const win = item.signin ? openSignInWindow() : null;
    setBusy(true);
    setError(null);
    let id: string | undefined;
    let fresh = false; // this Connect made the entry (not one an earlier, unfinished try left)
    try {
      const before = (await api.getServices()).connectors;
      const made = await api.addService({ name: item.name, brand: item.brand, transport: item.transport, url: item.url, command, keys });
      let after = made.connectors;
      id = made.id ?? added(before, after);
      fresh = !made.reused;
      const typed = Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim()));
      if (id && Object.keys(typed).length) after = (await api.setServiceValues(id, typed)).connectors;
      if (id && item.signin) {
        const signedIn = await signInToService(id, win);
        // Google refused it or the window was closed: no empty entry is left behind.
        if (!signedIn && item.google && fresh) {
          await api.removeService(id).catch(() => undefined);
          id = undefined;
        }
        after = (await api.getServices()).connectors;
      }
      onDone(after, id);
    } catch (e) {
      win?.close();
      if (id && item.google && fresh) {
        await api.removeService(id).catch(() => undefined);
        id = undefined;
      }
      if (id) {
        // Connected, but the sign-in didn't start: Manage has Sign in to try again.
        onDone((await api.getServices()).connectors, id);
        return;
      }
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div className="p-6">
      <div className="flex items-center gap-3">
        <BrandTile brand={item.brand} size={44} />
        <div className="min-w-0">
          <DialogTitle>{t("Connect {name}", { name: item.name })}</DialogTitle>
          <DialogDescription className="mt-0.5 text-[11.5px]">{t(item.does)}</DialogDescription>
        </div>
      </div>
      {!item.google && (
        <p className="mt-4 truncate rounded-md bg-surface-2 px-2.5 py-1.5 font-mono text-[10px] text-muted-foreground" title={item.url ?? command}>
          {item.url ?? command}
        </p>
      )}
      {item.google &&
        (google.app && simple ? null : google.app ? (
          <GoogleAppSetup app={google.app} onChange={google.setApp} />
        ) : google.error ? (
          <p className="mt-3 text-xs text-danger">{google.error}</p>
        ) : (
          <div className="mt-4 h-10 animate-pulse rounded-lg bg-surface-2" aria-hidden />
        ))}
      {item.folder && (
        <div className="mt-4">
          <span className="mb-1 block text-[11.5px] font-medium">{t(item.folder)}</span>
          <div className="flex gap-2">
            <input
              value={folder}
              onChange={(e) => {
                setFolder(e.target.value);
                setError(null);
              }}
              placeholder="D:\Notes\My vault"
              aria-label={t(item.folder)}
              spellCheck={false}
              className={`${input} font-mono`}
            />
            <button
              type="button"
              onClick={pickFolder}
              disabled={picking}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-line px-3 text-[11.5px] font-medium transition hover:bg-surface-2 disabled:opacity-60"
            >
              {picking ? <CircleNotch size={14} className="animate-spin" /> : <FolderOpen size={15} />} {t("Browse")}
            </button>
          </div>
          <p className="mt-1.5 text-[10px] leading-relaxed text-faint">
            {picking
              ? t("The folder picker is open on this PC. It may be behind this window.")
              : t("The folder with your notes, the one {name} opens. Bots that use it can read and change the notes in it.", { name: item.name })}
          </p>
        </div>
      )}
      {keys.length > 0 ? (
        <div className="mt-4 space-y-2.5">
          {keys.map((k) => {
            const field = item.fields?.[k];
            return (
              <label key={k} className="block">
                <span className={`mb-1 block text-[10.5px] font-medium ${field ? "" : "font-mono"}`}>{field ? t(field.label) : k}</span>
                <input
                  type={!field || field.hidden ? "password" : "text"}
                  value={values[k] ?? ""}
                  onChange={(e) => setValues((v) => ({ ...v, [k]: e.target.value }))}
                  placeholder={field ? t(field.placeholder) : t("Paste your {name} token", { name: item.name })}
                  autoComplete="off"
                  spellCheck={false}
                  className={`${input} ${field ? "" : "font-mono"}`}
                />
              </label>
            );
          })}
          {item.help && <p className="text-[10.5px] leading-relaxed text-muted-foreground">{t(item.help)}</p>}
          <p className="text-[10px] leading-relaxed text-faint">{t("Kept encrypted on this computer. A bot gets it only while it runs, never in its instructions. You can add it later too.")}</p>
        </div>
      ) : item.google ? (
        <>
          <p className="mt-4 text-[11.5px] leading-relaxed text-muted-foreground">
            {t("Google's sign-in opens in a small window: pick the account to use and allow access. Stackee never sees your password. For another account, press Add account later.")}
          </p>
          {simple && (
            <p className="mt-2 text-[10.5px] leading-relaxed text-faint">
              {t("If Google says it hasn't verified Stackee yet, press Continue.")}{" "}
              <button type="button" onClick={() => setOwnApp(true)} className="font-medium text-muted-foreground underline-offset-2 hover:text-ink hover:underline">
                {t("Use your own Google app instead")}
              </button>
            </p>
          )}
        </>
      ) : item.kakao && kakaoBuiltin === null ? (
        <div className="mt-4 h-10 animate-pulse rounded-lg bg-surface-2" aria-hidden />
      ) : kakaoSimple ? (
        <>
          <p className="mt-4 text-[11.5px] leading-relaxed text-muted-foreground">
            {t("Kakao's sign-in opens in a small window: allow messages and your friends list there. Stackee never sees your password. Messages carry text and a link, not files.")}
          </p>
          <p className="mt-2 text-[10.5px] leading-relaxed text-faint">
            <button type="button" onClick={() => setOwnKakao(true)} className="font-medium text-muted-foreground underline-offset-2 hover:text-ink hover:underline">
              {t("Use your own Kakao app instead")}
            </button>
          </p>
        </>
      ) : item.signin ? (
        <p className="mt-4 text-[11.5px] leading-relaxed text-muted-foreground">
          {t("You sign in on {name}'s own page, in a small window, and choose what to allow. Stackee never sees your password: it keeps only the access {name} gives it, encrypted on this computer.", { name: item.name })}
        </p>
      ) : (
        <p className="mt-4 text-[11.5px] text-muted-foreground">{t("No token to paste here. Once it's connected, attach it to a bot in that bot's settings.")}</p>
      )}
      {error && <p className="mt-3 text-xs text-danger">{error}</p>}
      <div className="mt-5 flex justify-end">
        <button type="button" onClick={connect} disabled={busy || needsApp} title={needsApp ? t("Save your Google app first") : undefined} className={btn.primary}>
          {busy && <CircleNotch size={14} className="animate-spin" />} {item.signin ? (busy ? t("Waiting for the sign-in") : item.google ? t("Sign in with Google") : kakaoSimple ? t("Sign in with Kakao") : t("Connect and sign in")) : t("Connect")}
        </button>
      </div>
    </div>
  );
}

type Draft = { name: string; transport: Connector["transport"]; url: string; command: string; keys: string };

function DetailsForm({ draft, set }: { draft: Draft; set: (change: Partial<Draft>) => void }) {
  const t = useT();
  const secret = looksLikeSecret(draft.keys);
  return (
    <div className="space-y-2.5">
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_160px]">
        <input value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder={t("Name, e.g. My CRM")} aria-label={t("Name")} className={input} />
        <select value={draft.transport} onChange={(e) => set({ transport: e.target.value as Draft["transport"] })} aria-label={t("Connection")} className={input}>
          <option value="http">{t("Remote (HTTP)")}</option>
          <option value="sse">{t("Remote (SSE)")}</option>
          <option value="stdio">{t("Local command")}</option>
        </select>
      </div>
      {draft.transport === "stdio" ? (
        <input value={draft.command} onChange={(e) => set({ command: e.target.value })} placeholder="npx -y some-mcp-server --flag" aria-label={t("Command")} className={`${input} font-mono`} />
      ) : (
        <input value={draft.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://example.com/mcp" aria-label={t("Address")} className={`${input} font-mono`} />
      )}
      <input
        value={draft.keys}
        onChange={(e) => set({ keys: e.target.value })}
        placeholder={t("Names of the keys it needs (optional), e.g. CRM_TOKEN")}
        aria-label={t("Names of the keys that hold its tokens")}
        aria-invalid={secret}
        className={`${input} font-mono ${secret ? "border-danger focus:border-danger" : ""}`}
      />
      {secret ? (
        <p className="rounded-md bg-danger-soft px-2.5 py-1.5 text-xs text-danger">
          {t("That looks like a token itself. Write only a name here (e.g. CRM_TOKEN); the token goes in the field that appears once it's added. If you pasted a real token, revoke it and make a new one.")}
        </p>
      ) : (
        <p className="text-[10px] leading-relaxed text-faint">{t("Only the key's name here. Its value goes in a field you get once the connector is added.")}</p>
      )}
    </div>
  );
}

const draftValid = (d: Draft) => !looksLikeSecret(d.keys) && d.name.trim() && (d.transport === "stdio" ? d.command.trim() : /^https?:\/\/\S+$/.test(d.url.trim()));
const detailsOf = (d: Draft, brand?: string | null): ConnectorDetails => ({
  name: d.name.trim(),
  brand: brand ?? null,
  transport: d.transport,
  url: d.transport === "stdio" ? "" : d.url.trim(),
  command: d.transport === "stdio" ? d.command.trim() : "",
  keys: keyList(d.keys),
});

/** Any other MCP server: by its details, or from a config pasted from its docs. */
function AddCustom({ onDone }: { onDone: (list: Connector[], id?: string) => void }) {
  const t = useT();
  const [mode, setMode] = useState<"form" | "paste">("form");
  const [draft, setDraft] = useState<Draft>({ name: "", transport: "http", url: "", command: "", keys: "" });
  const [pasted, setPasted] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const parsed = pasted.trim() ? parseMcpConfig(pasted) : null;
  const ready = mode === "form" ? Boolean(draftValid(draft)) : Boolean(parsed && !parsed.error && parsed.servers.length);

  const add = async () => {
    setBusy(true);
    setError(null);
    try {
      const before = (await api.getServices()).connectors;
      let after = before;
      for (const details of mode === "form" ? [detailsOf(draft)] : parsed!.servers) after = (await api.addService(details)).connectors;
      const fresh = after.filter((c) => !before.some((b) => b.id === c.id));
      onDone(after, fresh.length === 1 ? fresh[0].id : undefined);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="p-6">
      <DialogTitle>{t("Add an MCP server")}</DialogTitle>
      <DialogDescription className="mt-0.5 text-[11.5px]">{t("Any service with an MCP server, remote or on this computer.")}</DialogDescription>
      <div className="mt-4 flex gap-4 border-b border-line" role="tablist">
        {(["form", "paste"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => setMode(m)}
            className={`-mb-px inline-flex items-center gap-1.5 border-b-2 pb-2 text-[11.5px] font-medium ${mode === m ? "border-ink text-ink" : "border-transparent text-muted-foreground hover:text-ink"}`}
          >
            {m === "paste" && <Code size={12} />}
            {m === "form" ? t("Enter details") : t("Paste a config")}
          </button>
        ))}
      </div>
      <div className="mt-4">
        {mode === "form" ? (
          <DetailsForm draft={draft} set={(change) => setDraft((d) => ({ ...d, ...change }))} />
        ) : (
          <div className="space-y-2">
            <textarea
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              rows={8}
              spellCheck={false}
              aria-label={t("MCP config JSON")}
              placeholder={'{\n  "mcpServers": {\n    "my-service": { "command": "npx", "args": ["-y", "my-mcp-server"], "env": { "MY_TOKEN": "..." } }\n  }\n}'}
              className="w-full resize-y rounded-md border border-line bg-surface px-2.5 py-2 font-mono text-[10.5px] leading-relaxed outline-none placeholder:text-faint focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
            {parsed?.error ? (
              <p className="text-xs text-danger">{t(parsed.error)}</p>
            ) : parsed ? (
              <p className="text-xs text-muted-foreground">
                {t("Found {names}.", { names: parsed.servers.map((s) => s.name).join(", ") })}
                {parsed.dropped > 0 && ` ${t("Token values in it are left out: you set them on the connector afterwards.")}`}
              </p>
            ) : (
              <p className="text-[10px] leading-relaxed text-faint">{t("Paste the JSON from the service's docs (Claude, Cursor or VS Code format). Token values are left out; you set them on the connector.")}</p>
            )}
          </div>
        )}
      </div>
      {error && <p className="mt-3 text-xs text-danger">{error}</p>}
      <div className="mt-5 flex justify-end">
        <button type="button" onClick={add} disabled={!ready || busy} className={btn.primary}>
          {busy && <CircleNotch size={14} className="animate-spin" />} {t("Add")}
        </button>
      </div>
    </div>
  );
}

/** One connector: its tokens, which bots have it, its details, and removing it. */
function Manage({ c, onChange, onRemoved }: { c: Connector; onChange: (list: Connector[]) => void; onRemoved: (list: Connector[]) => void }) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft>({ name: c.name, transport: c.transport, url: c.url, command: c.command, keys: c.keys.join(", ") });
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const brand = c.brand ?? catalogFor(c)?.brand;
  const googleServices = catalogFor(c)?.google?.services;

  const run = async (work: () => Promise<{ connectors: Connector[] }>, after?: (list: Connector[]) => void) => {
    setBusy(true);
    setError(null);
    try {
      const r = await work();
      (after ?? onChange)(r.connectors);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-6">
      <div className="flex items-center gap-3">
        <ConnectorTile brand={brand} transport={c.transport} size={44} />
        <div className="min-w-0 flex-1">
          <DialogTitle className="truncate">{c.name}</DialogTitle>
          <DialogDescription className="mt-0.5 truncate font-mono text-[10px]" title={c.url || c.command}>
            {t(TRANSPORT[c.transport])} · {c.url || c.command}
          </DialogDescription>
        </div>
      </div>

      {googleServices && !c.signed_in && <ManageGoogleApp />}

      {c.signin && (
        <section className="mt-5">
          <h3 className="text-[11.5px] font-semibold">{t("Sign-in")}</h3>
          <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-line px-3 py-2">
            <span className="min-w-0 flex-1 text-[11.5px]">
              {c.signed_in ? (
                <span className="inline-flex items-center gap-1.5 text-[#16714a]">
                  <Check size={12} weight="bold" /> {c.since ? t("Signed in since {date}", { date: new Date(c.since).toLocaleDateString() }) : t("Signed in")}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[#94570f]">
                  <Warning size={12} weight="bold" /> {t("Not signed in: bots can't use it yet")}
                </span>
              )}
            </span>
            <SignInButton
              id={c.id}
              label={c.signed_in ? t("Sign in again") : t("Sign in")}
              className={c.signed_in ? pill : pillDark}
              onError={setError}
            />
            {c.signed_in && (
              <button
                type="button"
                disabled={busy}
                onClick={() => run(async () => (await api.signOutService(c.id), api.getServices()))}
                className="text-xs font-medium text-muted-foreground hover:text-danger"
              >
                {t("Sign out")}
              </button>
            )}
          </div>
          <p className="mt-1.5 text-[10px] leading-relaxed text-faint">
            {t("You sign in on the service's own page; Stackee never sees your password. It keeps only the access you allowed, encrypted on this computer, and a bot gets it only while it runs.")}
          </p>
        </section>
      )}

      {c.transport === "stdio" && c.command.trim().split(/\s+/)[0] === "stackee-kakao" && <KakaoFriends id={c.id} signedIn={Boolean(c.signed_in)} />}

      {c.token_only && c.keys.length === 0 && (
        <TokenSetup c={c} keyName={catalogFor(c)?.keys?.[0] ?? "ACCESS_TOKEN"} brand={brand} onChange={onChange} />
      )}

      {c.keys.length > 0 && (
        <section className="mt-5">
          <h3 className="text-[11.5px] font-semibold">{t("Tokens")}</h3>
          <ul className="mt-2 space-y-2">
            {c.keys.map((k) => (
              <TokenRow
                key={k}
                name={k}
                label={keyLabel(c, k)}
                set={c.set.includes(k)}
                busy={busy}
                onSave={(value) => run(() => api.setServiceValues(c.id, { [k]: value }))}
                onClear={() => run(() => api.setServiceValues(c.id, { [k]: null }))}
              />
            ))}
          </ul>
          {brand === "github" && !c.set.includes(c.keys[0]) && <GitHubAccounts c={c} keyName={c.keys[0]} onChange={onChange} />}
          <p className="mt-1.5 text-[10px] text-faint">{t("Kept encrypted on this computer. A bot gets them only while it runs.")}</p>
        </section>
      )}

      <ConnectorTools c={c} />

      <section className="mt-5">
        <h3 className="text-[11.5px] font-semibold">{t("On these bots")}</h3>
        {c.used_by.length ? (
          <ul className="mt-1.5 space-y-1 text-[11.5px]">
            {c.used_by.map((u) => (
              <li key={`${u.project_id}-${u.bot}`} className="flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-[#1c9b62]" />
                <span className="font-medium">{u.bot_name}</span>
                <span className="text-muted-foreground">{t("in {project}", { project: u.project })}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-[11.5px] text-muted-foreground">{t("None yet. Open a bot's settings and switch it on under Connections.")}</p>
        )}
      </section>

      <section className="mt-5">
        {editing ? (
          <div className="space-y-2.5">
            <h3 className="text-[11.5px] font-semibold">{t("Details")}</h3>
            <DetailsForm draft={draft} set={(change) => setDraft((d) => ({ ...d, ...change }))} />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(false)} className={btn.ghost}>
                {t("Cancel")}
              </button>
              <button
                type="button"
                disabled={!draftValid(draft) || busy}
                onClick={async () => (await run(() => api.changeService(c.id, detailsOf(draft, c.brand)))) && setEditing(false)}
                className={btn.primary}
              >
                {t("Save")}
              </button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setEditing(true)} className={btn.ghost}>
            {t("Edit details")}
          </button>
        )}
      </section>

      {error && <p className="mt-3 text-xs text-danger">{error}</p>}

      <div className="mt-6 border-t border-line pt-4">
        {confirm ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11.5px] text-danger">
              {c.used_by.length ? (c.used_by.length === 1 ? t("It comes off 1 bot, and its tokens are deleted.") : t("It comes off {n} bots, and its tokens are deleted.", { n: c.used_by.length })) : t("Its tokens are deleted.")}
            </p>
            <span className="flex gap-2">
              <button type="button" onClick={() => setConfirm(false)} className={btn.ghost}>
                {t("Keep it")}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => run(() => api.removeService(c.id), onRemoved)}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-danger px-3 text-[11.5px] font-semibold text-white disabled:opacity-50"
              >
                {t("Remove")}
              </button>
            </span>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirm(true)} className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-danger hover:underline">
            <Trash size={13} /> {t("Remove connector")}
          </button>
        )}
      </div>
    </div>
  );
}

/** A Google service not signed in yet: its sign-in needs the owner's Google app first. */
function ManageGoogleApp() {
  const google = useGoogleApp();
  if (!google.app) return google.error ? <p className="mt-3 text-xs text-danger">{google.error}</p> : null;
  if (google.app.builtin && !google.app.set) return null; // Stackee's own app signs in: nothing to set up
  return <GoogleAppSetup app={google.app} onChange={google.setApp} />;
}

export function TokenRow({
  name,
  label,
  set,
  busy,
  onSave,
  onClear,
}: {
  name: string;
  /** What the owner calls it ("App password"), when it isn't the key's own name. */
  label?: string;
  set: boolean;
  busy: boolean;
  onSave: (value: string) => Promise<boolean>;
  onClear: () => void;
}) {
  const friendly = Boolean(label && label !== name);
  const t = useT();
  const [replacing, setReplacing] = useState(!set);
  const [value, setValue] = useState("");
  useEffect(() => setReplacing(!set), [set]);
  return (
    <li className="rounded-lg border border-line px-3 py-2">
      <div className="flex items-center gap-2">
        <span className={`min-w-0 flex-1 truncate font-medium ${friendly ? "text-[11.5px]" : "font-mono text-[10.5px]"}`} title={friendly ? name : undefined}>
          {friendly ? label : name}
        </span>
        {set ? (
          <span className="rounded bg-[#e6f5ee] px-1.5 text-[10px] font-medium text-[#16714a]">{t("Set")}</span>
        ) : (
          <span className="rounded bg-[#fdf3e4] px-1.5 text-[10px] font-medium text-[#94570f]">{t("Not set")}</span>
        )}
        {set && !replacing && (
          <>
            <button type="button" onClick={() => setReplacing(true)} className="text-xs font-medium text-muted-foreground hover:text-ink">
              {t("Replace")}
            </button>
            <button type="button" onClick={onClear} disabled={busy} className="text-xs font-medium text-muted-foreground hover:text-danger">
              {t("Remove")}
            </button>
          </>
        )}
      </div>
      {replacing && (
        <div className="mt-2 flex gap-1.5">
          <input
            type="password"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={async (e) => {
              if (e.key === "Enter" && value.trim()) {
                e.preventDefault();
                if (await onSave(value.trim())) setValue("");
              }
            }}
            placeholder={t("Paste {key}", { key: friendly ? label! : name })}
            aria-label={friendly ? label : name}
            autoComplete="off"
            spellCheck={false}
            className={`${input} h-8 font-mono`}
          />
          <button
            type="button"
            disabled={!value.trim() || busy}
            onClick={async () => (await onSave(value.trim())) && setValue("")}
            className="h-8 shrink-0 rounded-md bg-ink px-3 text-[10.5px] font-semibold text-white disabled:opacity-40"
          >
            {t("Save")}
          </button>
        </div>
      )}
    </li>
  );
}
