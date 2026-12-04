"use client";

import { ArrowRight, Check, CircleNotch, Plus, Warning } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { CATALOG, catalogFor } from "@/components/connectors/catalog";
import { ConnectorTile, missingKeys } from "@/components/connectors/ConnectorsPanel";
import { api, type Connector } from "@/lib/api";
import { Popup } from "./Harnesses";

/**
 * The project's services, on the lead itself (not on a bot): GitHub, Vercel, Slack and the rest. The
 * lead uses them when you ask it to (check an issue, post an update). A service is set up once, with
 * its token, on the Connectors page; a well-known one can be connected from here in one click.
 */
export default function AddServiceDialog({ value, onChange, onClose }: { value: string[]; onChange: (ids: string[]) => void; onClose: () => void }) {
  const [list, setList] = useState<Connector[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api
      .getServices()
      .then((r) => live && setList(r.connectors))
      .catch((e) => live && setProblem(e instanceof Error ? e.message : "Couldn't load your services"));
    return () => {
      live = false;
    };
  }, []);

  const on = (list ?? []).filter((c) => value.includes(c.id));
  const off = (list ?? []).filter((c) => !value.includes(c.id));
  const more = CATALOG.filter((item) => !(list ?? []).some((c) => (c.brand ?? catalogFor(c)?.brand) === item.brand));

  const connect = async (brand: string) => {
    const item = CATALOG.find((i) => i.brand === brand);
    if (!item || busy) return;
    setBusy(brand);
    setProblem(null);
    try {
      const { connectors } = await api.addService({ name: item.name, brand: item.brand, transport: item.transport, url: item.url, command: item.command, keys: item.keys });
      setList(connectors);
      const made = connectors.find((c) => c.brand === brand);
      if (made) onChange([...value, made.id]);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : `Couldn't connect ${item.name}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Popup
      title="Add a service"
      subtitle="Services for the lead itself. Ask it to check an issue, look at a deployment or post an update."
      onClose={onClose}
      footer={
        <>
          {problem && <p className="mr-auto text-[13.5px] text-danger">{problem}</p>}
          <Link href="/settings/connectors" className="mr-auto inline-flex items-center gap-1 text-[13.5px] font-medium text-muted-foreground hover:text-ink">
            Manage tokens on the Connectors page <ArrowRight size={12} />
          </Link>
          <button type="button" onClick={onClose} className="h-10 rounded-full bg-ink px-5 text-[14.5px] font-medium text-white transition hover:bg-ink/85">
            Done
          </button>
        </>
      }
    >
      {list === null ? (
        <div className="space-y-2" aria-label="Loading">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-14 animate-pulse rounded-xl bg-surface-2" />
          ))}
        </div>
      ) : (
        <div className="space-y-6">
          {on.length > 0 && (
            <Section title="On the lead">
              {on.map((c) => (
                <Row key={c.id} c={c} action={<Pill onClick={() => onChange(value.filter((x) => x !== c.id))}>Remove</Pill>} />
              ))}
            </Section>
          )}
          {off.length > 0 && (
            <Section title="Your services">
              {off.map((c) => (
                <Row
                  key={c.id}
                  c={c}
                  action={
                    <Pill primary onClick={() => onChange([...value, c.id])}>
                      <Plus size={13} weight="bold" /> Add
                    </Pill>
                  }
                />
              ))}
            </Section>
          )}
          {more.length > 0 && (
            <Section title="Connect a new one">
              {more.map((item) => (
                <li key={item.brand} className="flex items-center gap-3 px-3.5 py-3">
                  <ConnectorTile brand={item.brand} transport={item.transport} size={36} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium text-ink">{item.name}</span>
                    <span className="block truncate text-[13px] text-muted-foreground">{item.does}</span>
                  </span>
                  <Pill primary onClick={() => connect(item.brand)} disabled={busy !== null}>
                    {busy === item.brand ? <CircleNotch size={13} className="animate-spin" /> : <Plus size={13} weight="bold" />} Connect
                  </Pill>
                </li>
              ))}
            </Section>
          )}
          <p className="text-[13px] text-muted-foreground">
            Services here are the lead&apos;s. To let a bot use one too, switch it on in that bot&apos;s settings. The lead uses them when it runs on a
            Claude account.
          </p>
        </div>
      )}
    </Popup>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <p className="mb-2 text-[14px] font-medium text-ink">{title}</p>
      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">{children}</ul>
    </section>
  );
}

function Row({ c, action }: { c: Connector; action: React.ReactNode }) {
  const lacking = missingKeys(c);
  return (
    <li className="flex items-center gap-3 px-3.5 py-3">
      <ConnectorTile brand={c.brand ?? catalogFor(c)?.brand} transport={c.transport} size={36} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-medium text-ink">{c.name}</span>
        {lacking.length > 0 ? (
          <span className="flex items-center gap-1 text-[13px] text-[#94570f]">
            <Warning size={12} weight="bold" /> Needs {lacking.join(", ")} on the Connectors page
          </span>
        ) : (
          <span className="flex items-center gap-1 text-[13px] text-muted-foreground">
            <Check size={12} weight="bold" /> {catalogFor(c)?.does ?? (c.url || c.command)}
          </span>
        )}
      </span>
      {action}
    </li>
  );
}

function Pill({ children, onClick, primary, disabled }: { children: React.ReactNode; onClick: () => void; primary?: boolean; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13.5px] font-medium transition disabled:opacity-50 ${
        primary ? "bg-ink text-white hover:bg-ink/85" : "border border-line text-muted-foreground hover:bg-surface-2 hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}
