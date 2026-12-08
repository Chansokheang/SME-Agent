"use client";

import { CircleNotch, LockSimple, PencilSimple, Plus, ShieldCheck, Trash } from "@phosphor-icons/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, type ProjectKey, type ProjectKeys } from "@/lib/api";
import { useT } from "@/lib/i18n";

type Draft = { name: string; purpose: string; secret: boolean; value: string };
const EMPTY: Draft = { name: "", purpose: "", secret: true, value: "" };
const toName = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9_]/g, "_");

// shadcn looks for the fields and buttons this dialog lays out itself.
const FIELD =
  "h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-sm transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50";
const PRIMARY = buttonVariants();
const SECONDARY = buttonVariants({ variant: "outline" });
const ICON = `${buttonVariants({ variant: "ghost", size: "icon" })} text-muted-foreground`;

/**
 * Keys & settings, in a shadcn Dialog: the keys the website uses to reach other services.
 * The owner names them; the plan only suggests. Values are encrypted, never shown again (only their
 * last 4 characters), and only the running website gets them; the AI building it sees names only.
 */
export default function KeysDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const t = useT();
  const [data, setData] = useState<ProjectKeys | null>(null);
  const [open, setOpen] = useState<{ kind: "value" | "edit"; name: string } | null>(null);
  const [value, setValue] = useState("");
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const doneRef = useRef<HTMLButtonElement>(null);

  const load = useCallback(() => {
    api
      .getKeys(projectId)
      .then(setData)
      .catch((e) => setError((e as Error).message));
  }, [projectId]);
  useEffect(() => load(), [load]);
  // Escape closes an open editor first, then the dialog; nothing closes while a key is saving.
  const onEscape = (e: KeyboardEvent) => {
    if (busy) e.preventDefault();
    else if (open || adding) {
      e.preventDefault();
      setOpen(null);
      setAdding(false);
    }
  };

  async function act(id: string, action: () => Promise<ProjectKeys>) {
    setBusy(id);
    setError(null);
    try {
      setData(await action());
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(null);
    }
  }

  function openValue(name: string) {
    setAdding(false);
    setValue("");
    setOpen({ kind: "value", name });
  }
  function openEdit(k: ProjectKey) {
    setAdding(false);
    setDraft({ name: k.name, purpose: k.purpose, secret: k.secret, value: "" });
    setOpen({ kind: "edit", name: k.name });
  }
  function openAdd(start: Draft = EMPTY) {
    setOpen(null);
    setDraft({ ...start });
    setAdding(true);
  }

  async function saveValue(name: string) {
    if (value.trim() && (await act(`value-${name}`, () => api.setKeys(projectId, { [name]: value.trim() })))) {
      setValue("");
      setOpen(null);
    }
  }
  async function saveEdit(from: string) {
    if (await act(`edit-${from}`, () => api.editKey(projectId, from, draft))) setOpen(null);
  }
  async function add() {
    if (!draft.name.trim()) return setError(t("Give the key a name, e.g. MODEL_API_KEY."));
    if (await act("add", () => api.addKey(projectId, draft))) setAdding(false);
  }

  const keys = data?.keys ?? [];
  const suggestions = data?.suggestions ?? [];
  const missing = keys.filter((k) => k.required && !k.set).length;

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        showCloseButton={!busy}
        onEscapeKeyDown={onEscape}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          doneRef.current?.focus();
        }}
        className="flex max-h-[min(720px,calc(100vh-2rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-[560px]"
      >
        <DialogHeader className="border-b px-6 py-4">
          <DialogTitle>{t("Keys & settings")}</DialogTitle>
          <DialogDescription className="sr-only">{t("The keys your website uses to reach other services.")}</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
          <p className="text-sm leading-relaxed text-muted-foreground">
            {t("The keys your website uses to reach other services, named however you like.")}
          </p>

          {data === null ? (
            <div className="h-28 animate-pulse rounded-xl bg-surface-2" aria-label={t("Loading keys")} />
          ) : (
            <div className="divide-y divide-line overflow-hidden rounded-xl border border-line">
              {keys.length === 0 && !adding && (
                <p className="px-4 py-6 text-center text-sm text-muted-foreground">{t("No keys yet.")}</p>
              )}
              {keys.map((k) => {
                const own = k.source === "owner";
                const isOpen = open?.name === k.name;
                return (
                  <div key={k.name} className={`transition-colors ${isOpen ? "bg-surface-2/60" : "hover:bg-surface-2/40"}`}>
                    {open?.kind === "edit" && isOpen ? (
                      <div className="p-4 [animation:rise-in_160ms_ease-out]">
                        <KeyForm
                          draft={draft}
                          onChange={setDraft}
                          withValue={false}
                          busy={busy === `edit-${k.name}`}
                          submitLabel={t("Save changes")}
                          onSubmit={() => saveEdit(k.name)}
                          onCancel={() => setOpen(null)}
                        />
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-3 px-4 py-3">
                          <div className="min-w-0 flex-1">
                            <p className="flex items-center gap-1.5">
                              <code className="truncate font-mono text-[11.5px] font-semibold text-ink">{k.name}</code>
                              {k.secret && <LockSimple size={12} className="shrink-0 text-faint" aria-label={t("Secret")} />}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              {k.purpose || (own ? t("No description") : t("Needed by the website to go online"))}
                            </p>
                          </div>
                          <Status k={k} />
                          <div className="flex shrink-0 items-center">
                            <button
                              type="button"
                              onClick={() => (isOpen ? setOpen(null) : openValue(k.name))}
                              disabled={!!busy}
                              className="h-8 rounded-lg px-2.5 text-sm font-medium text-accent-foreground transition hover:bg-accent disabled:opacity-40"
                            >
                              {k.set ? t("Replace") : t("Set value")}
                            </button>
                            {own && (
                              <button
                                type="button"
                                onClick={() => openEdit(k)}
                                disabled={!!busy}
                                aria-label={t("Rename or describe {name}", { name: k.name })}
                                title={t("Rename or describe")}
                                className={ICON}
                              >
                                <PencilSimple size={15} />
                              </button>
                            )}
                            {(own || k.set) && (
                              <button
                                type="button"
                                onClick={() => act(`rm-${k.name}`, () => api.removeKey(projectId, k.name))}
                                disabled={!!busy}
                                aria-label={own ? t("Remove {name}", { name: k.name }) : t("Clear {name}", { name: k.name })}
                                title={own ? t("Remove this key") : t("Clear the value")}
                                className={`${ICON} hover:bg-danger-soft hover:text-danger`}
                              >
                                {busy === `rm-${k.name}` ? <CircleNotch size={15} className="animate-spin" /> : <Trash size={15} />}
                              </button>
                            )}
                          </div>
                        </div>
                        {open?.kind === "value" && isOpen && (
                          <form
                            className="flex gap-2 px-4 pb-3 [animation:rise-in_160ms_ease-out]"
                            onSubmit={(e) => {
                              e.preventDefault();
                              saveValue(k.name);
                            }}
                          >
                            <input
                              autoFocus
                              value={value}
                              onChange={(e) => setValue(e.target.value)}
                              type="password"
                              autoComplete="off"
                              spellCheck={false}
                              placeholder={k.set ? t("Paste the new value") : t("Paste the value")}
                              aria-label={t("Value for {name}", { name: k.name })}
                              className={`${FIELD} font-mono`}
                            />
                            <button type="submit" disabled={!value.trim() || !!busy} className={PRIMARY}>
                              {busy === `value-${k.name}` && <CircleNotch size={14} className="animate-spin" />}
                              {t("Save")}
                            </button>
                          </form>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
              {adding ? (
                <div className="bg-surface-2/60 p-4 [animation:rise-in_160ms_ease-out]">
                  <KeyForm
                    draft={draft}
                    onChange={setDraft}
                    withValue
                    busy={busy === "add"}
                    submitLabel={t("Add key")}
                    onSubmit={add}
                    onCancel={() => setAdding(false)}
                  />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => openAdd()}
                  className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-medium text-muted-foreground transition hover:bg-surface-2/60 hover:text-accent-foreground"
                >
                  <Plus size={14} weight="bold" />
                  {t("Add a key")}
                </button>
              )}
            </div>
          )}

          {suggestions.length > 0 && (
            <div>
              <p className="text-xs text-muted-foreground">{t("Suggested by your plan")}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {suggestions.map((s) => (
                  <button
                    key={s.name}
                    type="button"
                    onClick={() => openAdd({ name: s.name, purpose: s.purpose, secret: s.secret, value: "" })}
                    title={s.purpose}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-dashed border-line-strong px-2 font-mono text-[10.5px] text-muted-foreground transition hover:border-primary hover:bg-accent hover:text-accent-foreground"
                  >
                    <Plus size={11} weight="bold" />
                    {s.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {error && (
            <p role="alert" className="rounded-lg border border-danger/20 bg-danger-soft px-3 py-2 text-sm text-danger">
              {error}
            </p>
          )}

          <p className="flex items-start gap-2 text-xs leading-relaxed text-faint">
            <ShieldCheck size={14} weight="fill" className="mt-0.5 shrink-0 text-emerald-600" />
            {t("Encrypted and never shown again. Only your running website gets the values; Stackee's AI builds with the names alone, and values never go into the code, GitHub or the download.")}
          </p>
        </div>

        <footer className="flex items-center justify-between gap-3 border-t border-line bg-surface-2/50 px-6 py-4">
          <p className="text-xs text-muted-foreground">
            {missing > 0
              ? missing === 1
                ? t("1 key needs a value before going online.")
                : t("{n} keys need a value before going online.", { n: missing })
              : t("Demo answers until a key is set. Saving restarts the preview.")}
          </p>
          <Button ref={doneRef} variant="outline" onClick={onClose} disabled={!!busy}>
            {t("Done")}
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

/** Set (dots and the last 4 characters, never more) or not. */
function Status({ k }: { k: ProjectKey }) {
  const t = useT();
  if (k.set) {
    return (
      <span className="hidden shrink-0 items-center gap-1.5 text-xs text-muted-foreground sm:inline-flex" title={t("Set")}>
        <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden />
        {/* Never more than the last 4 characters, even if the server sent more. */}
        <span className="font-mono tracking-wider">••••&#8202;{k.hint.slice(-4)}</span>
      </span>
    );
  }
  return (
    <span
      className={`hidden shrink-0 items-center gap-1.5 text-xs sm:inline-flex ${k.required ? "text-amber-700" : "text-faint"}`}
    >
      <span className={`size-1.5 rounded-full ${k.required ? "bg-amber-500" : "bg-line-strong"}`} aria-hidden />
      {k.required ? t("Needed") : t("Not set")}
    </span>
  );
}

function KeyForm({
  draft,
  onChange,
  withValue,
  busy,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  draft: Draft;
  onChange: (d: Draft) => void;
  withValue: boolean;
  busy: boolean;
  submitLabel: string;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  return (
    <form
      className="space-y-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <input
          autoFocus
          value={draft.name}
          onChange={(e) => onChange({ ...draft, name: toName(e.target.value) })}
          placeholder={t("NAME, e.g. MODEL_API_KEY")}
          aria-label={t("Key name")}
          className={`${FIELD} font-mono`}
        />
        <input
          value={draft.purpose}
          onChange={(e) => onChange({ ...draft, purpose: e.target.value })}
          placeholder={t("What it's for")}
          aria-label={t("What it's for")}
          maxLength={200}
          className={FIELD}
        />
      </div>
      {withValue && (
        <input
          value={draft.value}
          onChange={(e) => onChange({ ...draft, value: e.target.value })}
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder={t("Value (optional, add it later if you like)")}
          aria-label={t("Value")}
          className={`${FIELD} font-mono`}
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={draft.secret}
            onChange={(e) => onChange({ ...draft, secret: e.target.checked })}
            className="size-3.5 accent-[var(--color-primary)]"
          />
          {t("Secret (a key or password)")}
        </label>
        <div className="flex gap-2">
          <button type="button" onClick={onCancel} className={SECONDARY}>
            {t("Cancel")}
          </button>
          <button type="submit" disabled={busy} className={PRIMARY}>
            {busy && <CircleNotch size={14} className="animate-spin" />}
            {submitLabel}
          </button>
        </div>
      </div>
    </form>
  );
}
