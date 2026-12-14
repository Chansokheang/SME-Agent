"use client";

import { CheckCircle, CircleNotch, Copy, HardDrives, Plus, Robot, Trash, WarningCircle } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { addToLibrary, loadLibrary } from "@/components/team/library";
import { api, type OwnerServer } from "@/lib/api";
import { useT } from "@/lib/i18n";

const BOT_NOTES = [
  "You look after the owner's own servers. Check their health, fix services that stop, and host their apps.",
  "Every command waits for the owner's OK, so keep each one to a single clear step with a plain reason.",
  "Look before you change, back up a file before you edit it, and prove each change worked.",
].join("\n");

/**
 * Settings, Your servers: the owner's own servers that a bot with "Use my server" works on (backend
 * server_bot.py). Stackee signs in with its own key, which the owner adds to their account once; sudo works
 * only for the commands on a list the owner installs on the server themselves. Every command a bot wants to
 * run waits for the owner's OK.
 */
export default function ServersPanel() {
  const t = useT();
  const router = useRouter();
  const [servers, setServers] = useState<OwnerServer[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState("");

  const load = () =>
    api
      .listServers()
      .then(setServers)
      .catch((e) => setProblem(e instanceof Error ? e.message : String(e)));
  useEffect(() => {
    load();
  }, []);

  const openBot = () => {
    const mine = loadLibrary().find((b) => b.tools?.server);
    const bot =
      mine ??
      addToLibrary({
        name: "Server bot",
        does: "checks your server, fixes services and hosts your apps, each command after your OK",
        color: "#334155",
        icon: "server",
        notes: BOT_NOTES,
        tools: { files: true, links: true, web: true, browser: false, server: true },
      });
    router.push(`/v2/bot/${bot.id}`);
  };

  return (
    <div className="space-y-4">
      <header>
        <h1 className="flex items-center gap-2 text-[18px] font-semibold text-ink">
          <HardDrives size={20} weight="fill" className="text-[#334155]" />
          {t("Your servers")}
        </h1>
        <p className="mt-1 max-w-[680px] text-[12.5px] leading-relaxed text-muted-foreground">
          {t(
            "A bot with \"Use my server\" can check your server, fix services and host your apps. Every command waits for your OK, here or on your phone, and a few dangerous ones are never run. sudo works only for the commands you list on the server yourself.",
          )}
        </p>
      </header>

      {problem && <p className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{problem}</p>}

      {servers?.map((s) => (
        <ServerCard key={s.id} server={s} onChange={load} />
      ))}

      {servers && servers.length === 0 && !adding && (
        <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-[12.5px] text-muted-foreground">
          {t("No server yet. Add one to let your Server bot work on it.")}
        </p>
      )}

      {adding ? (
        <ServerForm
          onDone={() => {
            setAdding(false);
            load();
          }}
          onCancel={() => setAdding(false)}
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-[12px] font-medium text-ink transition hover:bg-surface-2"
          >
            <Plus size={14} weight="bold" />
            {t("Add a server")}
          </button>
          {!!servers?.length && (
            <button
              type="button"
              onClick={openBot}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-ink px-3 text-[12px] font-medium text-white transition hover:opacity-90"
            >
              <Robot size={14} weight="fill" />
              {loadLibrary().some((b) => b.tools?.server) ? t("Open my Server bot") : t("Make my Server bot")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function ServerForm({ server, onDone, onCancel }: { server?: OwnerServer; onDone: () => void; onCancel: () => void }) {
  const t = useT();
  const [name, setName] = useState(server?.name ?? "");
  const [host, setHost] = useState(server?.host ?? "");
  const [port, setPort] = useState(String(server?.port ?? 22));
  const [user, setUser] = useState(server?.user ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setProblem("");
    try {
      const body = { name: name.trim(), host: host.trim(), port: Number(port) || 22, user: user.trim() };
      await (server ? api.changeServer(server.id, body) : api.addServer(body));
      onDone();
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const field = "h-9 w-full rounded-lg border border-line bg-surface px-2.5 text-[12.5px] text-ink outline-none focus:border-ink";
  return (
    <form onSubmit={save} className="space-y-3 rounded-xl border border-line bg-surface px-4 py-3.5">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-[12px] font-medium text-ink">
          {t("Name")}
          <input className={`${field} mt-1`} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("Office server")} required maxLength={60} />
        </label>
        <label className="block text-[12px] font-medium text-ink">
          {t("Your account on it")}
          <input className={`${field} mt-1`} value={user} onChange={(e) => setUser(e.target.value)} placeholder="ubuntu" required maxLength={32} autoComplete="off" />
        </label>
        <label className="block text-[12px] font-medium text-ink">
          {t("Address")}
          <input className={`${field} mt-1`} value={host} onChange={(e) => setHost(e.target.value)} placeholder="203.0.113.5" required maxLength={253} autoComplete="off" />
        </label>
        <label className="block text-[12px] font-medium text-ink">
          {t("SSH port")}
          <input className={`${field} mt-1`} value={port} onChange={(e) => setPort(e.target.value.replace(/\D/g, ""))} inputMode="numeric" maxLength={5} />
        </label>
      </div>
      <p className="text-[11.5px] leading-relaxed text-muted-foreground">
        {t("No password is needed: Stackee makes its own key for this server, and you add it to your account in the next step.")}
      </p>
      {problem && <p className="text-[12px] text-danger">{problem}</p>}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={busy}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-ink px-3 text-[12px] font-medium text-white transition hover:opacity-90 disabled:opacity-60"
        >
          {busy && <CircleNotch size={13} className="animate-spin" />}
          {server ? t("Save") : t("Add server")}
        </button>
        <button type="button" onClick={onCancel} className="inline-flex h-8 items-center rounded-lg px-3 text-[12px] text-muted-foreground transition hover:bg-surface-2">
          {t("Cancel")}
        </button>
      </div>
    </form>
  );
}

function Copyable({ text, label }: { text: string; label: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <div className="relative">
      <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-[#0f1720] px-3 py-2 pr-20 font-mono text-[11.5px] leading-relaxed text-[#e6edf3]">
        {text}
      </pre>
      <button
        type="button"
        aria-label={label}
        onClick={() =>
          void navigator.clipboard?.writeText(text).then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          })
        }
        className="absolute right-1.5 top-1.5 inline-flex h-7 items-center gap-1 rounded-md bg-white/10 px-2 text-[11px] font-medium text-white transition hover:bg-white/20"
      >
        <Copy size={12} />
        {copied ? t("Copied") : t("Copy")}
      </button>
    </div>
  );
}

function ServerCard({ server, onChange }: { server: OwnerServer; onChange: () => void }) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; who?: string; sudo?: string[]; sudo_problem?: string; problem?: string } | null>(null);

  if (editing) return <ServerForm server={server} onDone={() => { setEditing(false); onChange(); }} onCancel={() => setEditing(false)} />;

  const addKey = `mkdir -p ~/.ssh && chmod 700 ~/.ssh && echo '${server.public_key}' >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys`;
  const test = async () => {
    setTesting(true);
    try {
      setResult(await api.testServer(server.id));
      onChange();
    } catch (e) {
      setResult({ ok: false, problem: e instanceof Error ? e.message : String(e) });
    } finally {
      setTesting(false);
    }
  };

  return (
    <section className="rounded-xl border border-line bg-surface px-4 py-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <HardDrives size={18} weight="fill" className="text-[#334155]" />
        <h2 className="text-[14px] font-semibold text-ink">{server.name}</h2>
        <span className="font-mono text-[11.5px] text-muted-foreground">
          {server.user}@{server.host}
          {server.port !== 22 ? `:${server.port}` : ""}
        </span>
        {server.connected && (
          <span className="inline-flex items-center gap-1 rounded-full bg-[#eaf4ee] px-2 py-0.5 text-[10.5px] font-medium text-[#16714a]">
            <CheckCircle size={12} weight="fill" />
            {t("Connected")}
          </span>
        )}
        <span className="ml-auto flex gap-1">
          <button type="button" onClick={() => setEditing(true)} className="inline-flex h-7 items-center rounded-lg px-2 text-[12px] text-muted-foreground transition hover:bg-surface-2">
            {t("Edit")}
          </button>
          <button
            type="button"
            aria-label={t("Remove")}
            onClick={async () => {
              if (!window.confirm(t("Remove {name} from Stackee? Its key stays on the server until you take it out of authorized_keys.", { name: server.name }))) return;
              await api.removeServer(server.id);
              onChange();
            }}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-surface-2 hover:text-danger"
          >
            <Trash size={14} />
          </button>
        </span>
      </div>

      <ol className="mt-3 space-y-3 text-[12.5px] text-ink">
        <li>
          <p className="font-medium">{t("1. Let Stackee sign in")}</p>
          <p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">
            {t("Sign in to the server as {user} the way you usually do, and run this once. It adds Stackee's own key; no password is shared.", { user: server.user })}
          </p>
          <div className="mt-1.5">
            <Copyable text={addKey} label={t("Copy the command")} />
          </div>
        </li>
        <li>
          <p className="font-medium">{t("2. Choose what may run with sudo")}</p>
          <p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">
            {t("Stackee never types your password. Only the exact commands in this list can run with sudo. Edit the example to your own services, then install it on the server yourself with:")}{" "}
            <code className="rounded bg-surface-2 px-1 font-mono text-[11.5px]">sudo visudo -f /etc/sudoers.d/stackee-{server.user}</code>
          </p>
          <div className="mt-1.5">
            <Copyable text={server.sudoers} label={t("Copy the sudo list")} />
          </div>
          <p className="mt-1 flex items-start gap-1.5 text-[11.5px] leading-relaxed text-muted-foreground">
            <WarningCircle size={14} className="mt-0.5 shrink-0 text-[#b4690e]" />
            {t("Never add ALL, a shell, an editor or a * to this list: any of those gives the bot full control. Docker counts as full control too.")}
          </p>
        </li>
        <li>
          <p className="font-medium">{t("3. Check it works")}</p>
          <button
            type="button"
            disabled={testing}
            onClick={test}
            className="mt-1.5 inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-3 text-[12px] font-medium transition hover:bg-surface-2 disabled:opacity-60"
          >
            {testing && <CircleNotch size={13} className="animate-spin" />}
            {t("Test the connection")}
          </button>
          {result && (
            <div className={`mt-2 rounded-lg px-3 py-2 text-[12px] ${result.ok ? "bg-[#eaf4ee] text-ink" : "bg-danger-soft text-danger"}`}>
              {result.ok ? (
                <>
                  <p className="flex items-center gap-1.5 font-medium">
                    <CheckCircle size={14} weight="fill" className="text-[#16714a]" />
                    {t("Signed in as {who}", { who: result.who ?? "" })}
                  </p>
                  {result.sudo_problem ? (
                    <p className="mt-1 flex items-start gap-1.5 text-[#9a5a0c]">
                      <WarningCircle size={14} className="mt-0.5 shrink-0" />
                      {result.sudo_problem}
                    </p>
                  ) : (
                    <p className="mt-1 text-muted-foreground">
                      {result.sudo?.length ? t("sudo without a password:") : t("No sudo commands are allowed without a password yet.")}
                    </p>
                  )}
                  {!!result.sudo?.length && (
                    <ul className="mt-0.5 list-disc pl-5 font-mono text-[11.5px]">
                      {result.sudo.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  )}
                </>
              ) : (
                <p>{result.problem}</p>
              )}
            </div>
          )}
        </li>
      </ol>
    </section>
  );
}
