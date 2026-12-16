"use client";

import { CircleNotch, Folder, FolderPlus, GlobeHemisphereWest, LinkBreak, X } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { api, type HubLink } from "@/lib/api";
import { useT } from "@/lib/i18n";

/**
 * Settings, Use from anywhere: connect this PC to the owner's Stackee account on a hub (backend hub_link.py).
 * The owner pastes the hub's address and the code from its Devices page, and Stackee keeps the connector
 * running by itself. Below, the folders other devices may open, added with this PC's own folder picker.
 */
export default function HubLinkPanel() {
  const t = useT();
  const [link, setLink] = useState<HubLink | null>(null);
  const [hub, setHub] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");

  const load = () =>
    api
      .hubLink()
      .then((l) => {
        setLink(l);
        setHub((h) => h || l.hub);
      })
      .catch((e) => setProblem(e instanceof Error ? e.message : String(e)));

  useEffect(() => {
    load();
    const timer = window.setInterval(load, 4000); // the connector's state changes by itself
    return () => window.clearInterval(timer);
  }, []);

  const act = async (what: string, job: () => Promise<HubLink>) => {
    setBusy(what);
    setProblem("");
    try {
      const next = await job();
      setLink(next);
      if (next.problem) setProblem(next.problem);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  };

  const connect = (e: React.FormEvent) => {
    e.preventDefault();
    act("pair", () => api.hubLinkPair(hub, code)).then(() => setCode(""));
  };

  const field = "h-9 w-full rounded-lg border border-line bg-surface px-2.5 text-[12.5px] text-ink outline-none focus:border-ink disabled:opacity-60";
  const here = link?.here ?? true;

  return (
    <div className="space-y-4">
      <header>
        <h1 className="flex items-center gap-2 text-[18px] font-semibold text-ink">
          <GlobeHemisphereWest size={20} weight="fill" className="text-[#0f766e]" />
          {t("Use from anywhere")}
        </h1>
        <p className="mt-1 max-w-[680px] text-[12.5px] leading-relaxed text-muted-foreground">
          {t(
            "Connect this PC to your Stackee account. Then open your account's address on any computer or phone, and your AI team works here, on this PC. Nothing on this PC is opened to the internet: it keeps one link out to your account.",
          )}
        </p>
      </header>

      {problem && <p className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{problem}</p>}
      {!here && (
        <p className="rounded-lg bg-surface-2 px-3 py-2 text-[12.5px] text-muted-foreground">
          {t("You're using this PC from another device. Change these on the PC itself.")}
        </p>
      )}

      {link && link.paired ? (
        <section className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3.5">
          <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${link.connected ? "bg-[#16a34a] shadow-[0_0_0_4px_rgba(22,163,74,0.15)]" : "bg-[#d4d4d4]"}`} />
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-medium text-ink">{link.connected ? t("Connected") : t(link.status || "Connecting...")}</p>
            <a href={link.hub} target="_blank" rel="noreferrer" className="block truncate text-[12px] text-muted-foreground hover:underline">
              {link.hub}
            </a>
          </div>
          {here && (
            <button
              type="button"
              onClick={() => act("disconnect", api.hubLinkDisconnect)}
              disabled={!!busy}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-[12px] font-medium text-ink transition hover:bg-surface-2 disabled:opacity-60"
            >
              {busy === "disconnect" ? <CircleNotch size={14} className="animate-spin" /> : <LinkBreak size={14} />}
              {t("Disconnect this PC")}
            </button>
          )}
        </section>
      ) : (
        link &&
        here && (
          <form onSubmit={connect} className="space-y-3 rounded-xl border border-line bg-surface px-4 py-3.5">
            {link.status && <p className="text-[12.5px] text-muted-foreground">{t(link.status)}</p>}
            <ol className="list-decimal space-y-1 pl-5 text-[12.5px] text-muted-foreground">
              <li>{t("Open your Stackee account's address and sign in.")}</li>
              <li>{t("Go to Your PC (the address ends in /hub/devices) and press Connect this PC.")}</li>
              <li>{t("Paste the address and the code here.")}</li>
            </ol>
            <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
              <label className="block text-[12px] font-medium text-ink">
                {t("Your account's address")}
                <input value={hub} onChange={(e) => setHub(e.target.value)} placeholder="https://stackee.example.com" required spellCheck={false} disabled={!!busy} className={`${field} mt-1`} />
              </label>
              <label className="block text-[12px] font-medium text-ink">
                {t("Code")}
                <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="ABCD-EFGH" required spellCheck={false} autoComplete="off" disabled={!!busy} className={`${field} mt-1 font-mono uppercase tracking-wider`} />
              </label>
            </div>
            <button
              type="submit"
              disabled={!!busy}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-ink px-3 text-[12px] font-medium text-white transition hover:opacity-90 disabled:opacity-60"
            >
              {busy === "pair" && <CircleNotch size={14} className="animate-spin" />}
              {busy === "pair" ? t("Connecting...") : t("Connect this PC")}
            </button>
          </form>
        )
      )}

      {link && (
        <section className="space-y-2 rounded-xl border border-line bg-surface px-4 py-3.5">
          <div>
            <h2 className="text-[13px] font-semibold text-ink">{t("Folders you can open from other devices")}</h2>
            <p className="mt-0.5 text-[12px] text-muted-foreground">
              {t("New teams started from another device can only pick folders inside these.")}
            </p>
          </div>
          <ul className="divide-y divide-line">
            {(link.folders.length ? link.folders : [link.home]).map((folder) => (
              <li key={folder} className="flex items-center gap-2 py-2 text-[12.5px] text-ink">
                <Folder size={15} className="shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate font-mono text-[11.5px]">{folder}</span>
                {link.folders.length === 0 ? (
                  <span className="shrink-0 text-[11.5px] text-muted-foreground">{t("Your home folder, until you add one")}</span>
                ) : (
                  here && (
                    <button
                      type="button"
                      onClick={() => act("remove", () => api.hubLinkRemoveFolder(folder))}
                      disabled={!!busy}
                      aria-label={t("Remove")}
                      className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-surface-2 hover:text-ink disabled:opacity-60"
                    >
                      <X size={13} />
                    </button>
                  )
                )}
              </li>
            ))}
          </ul>
          {here && (
            <button
              type="button"
              onClick={() => act("add", api.hubLinkAddFolder)}
              disabled={!!busy}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-[12px] font-medium text-ink transition hover:bg-surface-2 disabled:opacity-60"
            >
              {busy === "add" ? <CircleNotch size={14} className="animate-spin" /> : <FolderPlus size={14} />}
              {busy === "add" ? t("The folder picker is open on this PC. It may be behind this window.") : t("Add a folder")}
            </button>
          )}
        </section>
      )}
    </div>
  );
}
