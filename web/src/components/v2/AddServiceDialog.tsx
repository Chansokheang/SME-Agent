"use client";

import { ArrowRight, Check, CircleNotch, Warning } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { CATALOG, CATEGORIES, type Category, catalogFor } from "@/components/connectors/catalog";
import { CONNECTORS_CHANGED } from "@/components/connectors/AttachConnectors";
import { ConnectorTile, missingKeys, SignInButton, stillNeeds } from "@/components/connectors/ConnectorsPanel";
import { needsSignIn, openSignInWindow, signInToService } from "@/components/connectors/signin";
import { BrandTile } from "@/components/ui/brands";
import { SearchBox } from "@/components/ui/kit";
import { api, type Connector } from "@/lib/api";
import { tr, useT } from "@/lib/i18n";
import { Popup } from "./Harnesses";

const pill = "inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-surface-2 px-3.5 text-[11.5px] font-medium text-ink transition hover:bg-[#e8e8e8] active:scale-[0.97] disabled:opacity-60";
const pillDark = "inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-ink px-3.5 text-[11.5px] font-medium text-white transition hover:bg-ink/85 active:scale-[0.97] disabled:opacity-60";

/**
 * The project's services, on the lead itself (not on a bot): GitHub, Vercel, Slack and the rest, laid out
 * like the Connections page. The ones you've connected come first (add one to the lead, or take it off);
 * under them the catalog by kind, where a well-known service connects in one click (with its sign-in, if
 * it has one). Tokens are set on the Connections page.
 */
export default function AddServiceDialog({ value, onChange, onClose }: { value: string[]; onChange: (ids: string[]) => void; onClose: () => void }) {
  const t = useT();
  const [list, setList] = useState<Connector[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Category | "All">("All");

  useEffect(() => {
    let live = true;
    const load = () =>
      api
        .getServices()
        .then((r) => live && setList(r.connectors))
        .catch((e) => live && setProblem(e instanceof Error ? e.message : tr("Couldn't load your services")));
    load();
    window.addEventListener(CONNECTORS_CHANGED, load); // a sign-in finished
    return () => {
      live = false;
      window.removeEventListener(CONNECTORS_CHANGED, load);
    };
  }, []);

  const q = query.trim().toLowerCase();
  const matches = (text: string) => !q || text.toLowerCase().includes(q);
  const inCategory = (c: Category | undefined) => category === "All" || category === c;
  const connected = (list ?? []).filter((c) => matches(`${c.name} ${c.url} ${c.command}`) && inCategory(catalogFor(c)?.category));
  const have = (brand: string) => (list ?? []).find((c) => (c.brand ?? catalogFor(c)?.brand) === brand);
  const groups = CATEGORIES.filter((cat) => inCategory(cat))
    .map((cat) => ({ cat, items: CATALOG.filter((i) => i.category === cat && matches(`${i.name} ${i.does} ${i.category}`)) }))
    .filter((g) => g.items.length);

  const connect = async (brand: string) => {
    const item = CATALOG.find((i) => i.brand === brand);
    if (!item || busy) return;
    const win = item.signin ? openSignInWindow() : null; // opened on the click, or it's blocked
    setBusy(brand);
    setProblem(null);
    try {
      const { connectors } = await api.addService({ name: item.name, brand: item.brand, transport: item.transport, url: item.url, command: item.command, keys: item.keys });
      setList(connectors);
      const made = connectors.find((c) => c.brand === brand);
      if (made) onChange([...value, made.id]);
      if (made && item.signin) await signInToService(made.id, win);
    } catch (e) {
      win?.close();
      setProblem(e instanceof Error ? e.message : t("Couldn't connect {name}", { name: item.name }));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Popup
      title={t("Add a service")}
      subtitle={t("Services for the lead itself. Ask it to check an issue, look at a deployment or post an update.")}
      onClose={onClose}
      footer={
        <>
          {problem && <p className="mr-auto text-[11.5px] text-danger">{problem}</p>}
          <Link href="/settings/connectors" className="mr-auto inline-flex items-center gap-1 text-[11.5px] font-medium text-muted-foreground hover:text-ink">
            {t("Manage tokens on the Connections page")} <ArrowRight size={12} />
          </Link>
          <button type="button" onClick={onClose} className="h-10 rounded-full bg-ink px-5 text-[12.5px] font-medium text-white transition hover:bg-ink/85">
            {t("Done")}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="max-w-[300px]">
          <SearchBox value={query} onChange={setQuery} placeholder={t("Search services")} />
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("Categories")}>
          {(["All", ...CATEGORIES] as const).map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={category === c}
              onClick={() => setCategory(c)}
              className={`h-8 rounded-full px-3.5 text-[11.5px] font-medium transition ${category === c ? "bg-ink text-white" : "bg-surface-2 text-[#404040] hover:bg-[#e8e8e8]"}`}
            >
              {t(c)}
            </button>
          ))}
        </div>
      </div>

      {list === null ? (
        <div className="mt-6 grid gap-3 sm:grid-cols-2" aria-label={t("Loading")}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-[52px] animate-pulse rounded-xl bg-surface-2" />
          ))}
        </div>
      ) : (
        <div className="mt-6 space-y-7">
          {connected.length > 0 && (
            <Group title={t("Connected")}>
              {connected.map((c) => {
                const on = value.includes(c.id);
                const lacking = stillNeeds(c);
                const keys = missingKeys(c);
                return (
                  <Row
                    key={c.id}
                    tile={<ConnectorTile brand={c.brand ?? catalogFor(c)?.brand} transport={c.transport} size={36} />}
                    name={c.name}
                    line={
                      lacking.length ? (
                        <span className="inline-flex items-center gap-1 text-[#94570f]">
                          <Warning size={11} weight="bold" />{" "}
                          {keys.length > 0
                            ? t("Needs {what} on the Connections page", { what: lacking.map((w) => t(w)).join(", ") })
                            : t("Needs {what}", { what: lacking.map((w) => t(w)).join(", ") })}
                        </span>
                      ) : on ? (
                        <span className="inline-flex items-center gap-1 text-[#16714a]">
                          <Check size={11} weight="bold" /> {t("On the lead")}
                        </span>
                      ) : (
                        t("Ready, not on the lead yet")
                      )
                    }
                    action={
                      <span className="flex shrink-0 items-center gap-1.5">
                        {needsSignIn(c) && <SignInButton id={c.id} className={pillDark} />}
                        {on ? (
                          <button type="button" onClick={() => onChange(value.filter((x) => x !== c.id))} className={pill}>
                            {t("Remove")}
                          </button>
                        ) : (
                          <button type="button" onClick={() => onChange([...value, c.id])} className={pill}>
                            {t("Add")}
                          </button>
                        )}
                      </span>
                    }
                  />
                );
              })}
            </Group>
          )}

          {groups.map((g) => (
            <Group key={g.cat} title={t(g.cat)}>
              {g.items.map((item) => (
                <Row
                  key={item.brand}
                  tile={<BrandTile brand={item.brand} size={36} />}
                  name={item.name}
                  line={t(item.does)}
                  action={
                    have(item.brand) ? (
                      <span className="inline-flex h-8 shrink-0 items-center gap-1 px-3 text-[11.5px] font-medium text-[#16714a]">
                        <Check size={13} weight="bold" /> {t("Connected")}
                      </span>
                    ) : item.folder ? (
                      // A service that needs a folder (Obsidian's vault) is set up on the Connections page.
                      <Link href="/settings/connectors" className={pill}>
                        {t("Set up")}
                      </Link>
                    ) : (
                      <button type="button" onClick={() => connect(item.brand)} disabled={busy !== null} className={pill}>
                        {busy === item.brand && <CircleNotch size={12} className="animate-spin" />}
                        {busy === item.brand && item.signin ? t("Signing in") : t("Connect")}
                      </button>
                    )
                  }
                />
              ))}
            </Group>
          ))}

          {q && !connected.length && !groups.length && <p className="text-[11.5px] text-muted-foreground">{t("No services match “{query}”.", { query })}</p>}
          <p className="text-[11.5px] text-muted-foreground">
            {t("Services here are the lead's. To let a bot use one too, switch it on in that bot's settings. The lead uses them when it runs on a Claude account.")}
          </p>
        </div>
      )}
    </Popup>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-1.5 text-[12px] font-semibold text-ink">{title}</h3>
      <ul className="grid gap-x-8 gap-y-1 sm:grid-cols-2">{children}</ul>
    </section>
  );
}

function Row({ tile, name, line, action }: { tile: React.ReactNode; name: string; line: React.ReactNode; action: React.ReactNode }) {
  return (
    <li className="flex min-w-0 items-center gap-3 py-2">
      {tile}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12.5px] font-medium text-ink">{name}</span>
        <span className="block truncate text-[11.5px] text-muted-foreground">{line}</span>
      </span>
      {action}
    </li>
  );
}
