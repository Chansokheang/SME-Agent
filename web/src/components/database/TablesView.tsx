"use client";

import { ArrowUpRight, FileXls, Key, LinkSimple, PencilSimple, Plus, Trash, X } from "@phosphor-icons/react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useState } from "react";
import { FIELD_KINDS, type FieldKind, type TableChange } from "@/components/database/tableChanges";
import type { DatabaseSchema, DbTable } from "@/lib/api";
import { typeLabel } from "@/lib/dbTypes";
import { useT, useTText } from "@/lib/i18n";

const INPUT =
  "min-w-0 rounded-lg border border-line-strong bg-surface px-2.5 py-1 text-sm outline-none transition placeholder:text-faint focus:border-primary focus:ring-4 focus:ring-accent";

type Connection = { table: string; text: string };

/** How one table relates to the others, phrased from that table's point of view. */
function connectionsOf(
  table: DbTable,
  schema: DatabaseSchema,
  labelOf: (name: string) => string,
  t: (text: string, vars?: Record<string, string>) => string,
): Connection[] {
  const result: Connection[] = [];
  for (const r of schema.relations) {
    if (r.type === "many-to-many" && (r.from_table === table.name || r.to_table === table.name)) {
      const other = r.from_table === table.name ? r.to_table : r.from_table;
      result.push({ table: other, text: t("Linked with {table}", { table: labelOf(other) }) });
    } else if (r.from_table === table.name) {
      result.push({
        table: r.to_table,
        text: t(r.type === "one-to-one" ? "Has one {table}" : "Has many {table}", { table: labelOf(r.to_table) }),
      });
    } else if (r.to_table === table.name) {
      result.push({ table: r.from_table, text: t("Belongs to {table}", { table: labelOf(r.from_table) }) });
    }
  }
  return result;
}

/**
 * List of tables on the left, the selected table's fields on the right. When `onQueue` is given,
 * the owner can queue small edits (rename, add, remove, required); Stackee applies them together.
 */
export default function TablesView({
  schema,
  changes = [],
  onQueue,
  onUndo,
}: {
  schema: DatabaseSchema;
  changes?: TableChange[];
  onQueue?: (change: TableChange) => void;
  onUndo?: (change: TableChange) => void;
}) {
  const t = useT();
  const tText = useTText();
  const [selected, setSelected] = useState(schema.tables[0]?.name);
  const [renaming, setRenaming] = useState<string | null>(null); // field name, or "" for the table
  const [draft, setDraft] = useState("");
  const [adding, setAdding] = useState(false);
  const reduce = useReducedMotion();
  const labelOf = (name: string) => schema.tables.find((t) => t.name === name)?.label || name;
  const table = schema.tables.find((t) => t.name === selected) ?? schema.tables[0];
  if (!table) return null;

  const connections = connectionsOf(table, schema, labelOf, t);
  const imported = table.columns.filter((c) => c.source).length;
  const mine = changes.filter((c) => c.table === table.name);
  const pendingFor = (field: string) => mine.filter((c) => "field" in c && c.field === field);
  const tableLabel = mine.find((c): c is Extract<TableChange, { kind: "rename-table" }> => c.kind === "rename-table")?.label;
  const added = mine.filter((c): c is Extract<TableChange, { kind: "add-field" }> => c.kind === "add-field");
  const startRename = (field: string, current: string) => {
    setRenaming(field);
    setDraft(current);
  };
  const finishRename = () => {
    const to = draft.trim();
    if (renaming === "" && to && to !== (table.label || table.name))
      onQueue?.({ kind: "rename-table", table: table.name, label: to });
    if (renaming && to && to !== renaming) onQueue?.({ kind: "rename-field", table: table.name, field: renaming, to });
    setRenaming(null);
  };

  return (
    <div className="@container">
      <div className="grid gap-5 @2xl:grid-cols-[200px_minmax(0,1fr)] @2xl:gap-6">
        {/* Table list: a column on desktop, scrollable pills on small screens. */}
        <nav aria-label={t("Tables")} className="-mx-1 overflow-x-auto @2xl:mx-0 @2xl:overflow-visible @2xl:border-r @2xl:border-line @2xl:pr-4">
          <ul className="flex gap-1 px-1 @2xl:flex-col @2xl:px-0">
            {schema.tables.map((tb) => {
              const active = tb.name === table.name;
              return (
                <li key={tb.name} className="shrink-0">
                  <button
                    onClick={() => setSelected(tb.name)}
                    aria-current={active ? "true" : undefined}
                    className={`w-full rounded-xl px-3 py-2.5 text-left transition ${
                      active ? "bg-accent" : "hover:bg-surface-2"
                    }`}
                  >
                    <span className={`block whitespace-nowrap text-sm font-medium leading-snug @2xl:whitespace-normal ${active ? "text-accent-foreground" : ""}`}>
                      {tb.label || tb.name}
                    </span>
                    <span className="block text-xs text-faint">{t("{n} fields", { n: tb.columns.length })}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <AnimatePresence mode="wait">
          <motion.section
            key={table.name}
            initial={reduce ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? undefined : { opacity: 0 }}
            transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
            className="min-w-0"
          >
            <header>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                {renaming === "" ? (
                  <input
                    autoFocus
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={finishRename}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") finishRename();
                      if (e.key === "Escape") setRenaming(null);
                    }}
                    aria-label={t("New name for this list")}
                    className={`${INPUT} font-display text-lg font-bold`}
                  />
                ) : (
                  <h3 className="font-display text-xl font-bold tracking-tight">
                    {tableLabel ? (
                      <>
                        <span className="text-faint line-through decoration-1">{table.label || table.name}</span>{" "}
                        <span className="text-accent-foreground">{tableLabel}</span>
                      </>
                    ) : (
                      table.label || table.name
                    )}
                  </h3>
                )}
                <span className="font-mono text-xs text-faint">{table.name}</span>
                {onQueue && renaming !== "" && (
                  <button
                    onClick={() => startRename("", tableLabel ?? (table.label || table.name))}
                    aria-label={t("Rename this list")}
                    title={t("Rename this list")}
                    className="grid size-6 place-items-center rounded-md text-faint transition hover:bg-surface-2 hover:text-accent-foreground"
                  >
                    <PencilSimple size={13} />
                  </button>
                )}
              </div>
              {table.description && <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{table.description}</p>}
            </header>

            {connections.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-2">
                {connections.map((c, i) => (
                  <button
                    key={i}
                    onClick={() => setSelected(c.table)}
                    className="group inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-xs text-muted-foreground transition hover:border-primary hover:text-accent-foreground"
                  >
                    <LinkSimple size={12} weight="bold" className="text-primary" />
                    {c.text}
                    <ArrowUpRight size={11} className="opacity-0 transition group-hover:opacity-100" />
                  </button>
                ))}
              </div>
            )}

            {/* Columns size from this area, not the whole panel. */}
            <div className="@container mt-5">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 border-b border-line pb-2 text-xs font-medium text-faint @md:grid-cols-[minmax(7.5rem,11rem)_7rem_minmax(0,1fr)]">
                <span>{t("Field")}</span>
                <span>{t("Type")}</span>
                <span className="hidden @md:block">{t("Notes")}</span>
              </div>
              <ul>
                {table.columns.map((column) => {
                  const pending = pendingFor(column.name);
                  const removed = pending.some((c) => c.kind === "remove-field");
                  const renamedTo = pending.find(
                    (c): c is Extract<TableChange, { kind: "rename-field" }> => c.kind === "rename-field",
                  )?.to;
                  const requiredChange = pending.find(
                    (c): c is Extract<TableChange, { kind: "required" }> => c.kind === "required",
                  );
                  const required = requiredChange ? requiredChange.required : column.required;
                  // The identifier and links hold the design together: those stay as Stackee made them.
                  const locked = column.primary || !!column.references;
                  return (
                    <li
                      key={column.name}
                      className={`group relative grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-1 border-b border-line py-2.5 text-sm last:border-b-0 @md:grid-cols-[minmax(7.5rem,11rem)_7rem_minmax(0,1fr)] ${
                        removed ? "opacity-50" : ""
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        {column.primary ? (
                          <Key size={13} weight="fill" className="shrink-0 text-primary" aria-label={t("Identifier")} />
                        ) : column.references ? (
                          <LinkSimple size={13} weight="bold" className="shrink-0 text-primary" aria-label={t("Link")} />
                        ) : (
                          <span className="w-[13px] shrink-0" />
                        )}
                        {renaming === column.name ? (
                          <input
                            autoFocus
                            value={draft}
                            onChange={(e) => setDraft(e.target.value)}
                            onBlur={finishRename}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") finishRename();
                              if (e.key === "Escape") setRenaming(null);
                            }}
                            aria-label={t("New name for {field}", { field: column.name })}
                            className={`${INPUT} w-36`}
                          />
                        ) : (
                          <span className={`break-all font-medium ${removed ? "line-through" : ""}`}>
                            {renamedTo ? (
                              <>
                                <span className="text-faint line-through decoration-1">{column.name}</span>{" "}
                                <span className="text-accent-foreground">{renamedTo}</span>
                              </>
                            ) : (
                              column.name
                            )}
                          </span>
                        )}
                        {column.source && (
                          <FileXls
                            size={13}
                            weight="fill"
                            className="shrink-0 text-primary/70"
                            aria-label={t("Filled from {source}", { source: column.source })}
                          >
                            <title>{t("Filled from {source}", { source: column.source })}</title>
                          </FileXls>
                        )}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {tText(typeLabel(column, schema))}
                        {!required && <span className={requiredChange ? "text-accent-foreground" : "text-faint"}>{t(", optional")}</span>}
                        {required && requiredChange && <span className="text-accent-foreground">{t(", required")}</span>}
                      </span>
                      <span className="col-span-2 pl-[19px] text-xs leading-relaxed text-muted-foreground @md:col-span-1 @md:pl-0">
                        {column.references ? `${t("Links to {table}.", { table: labelOf(column.references.table) })} ` : ""}
                        {column.description}
                      </span>
                      {onQueue && !locked && renaming !== column.name && (
                        <span className="absolute right-0 top-1.5 flex items-center gap-0.5 rounded-lg bg-surface p-0.5 opacity-0 shadow-[0_0_0_1px_var(--color-line)] transition focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:static [@media(hover:none)]:col-span-full [@media(hover:none)]:mt-1 [@media(hover:none)]:w-fit [@media(hover:none)]:opacity-100">
                          {removed ? (
                            <button
                              onClick={() => pending.filter((c) => c.kind === "remove-field").forEach((c) => onUndo?.(c))}
                              className="rounded-md px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-surface-2 hover:text-ink"
                            >
                              {t("Keep it")}
                            </button>
                          ) : (
                            <>
                              <button
                                onClick={() => startRename(column.name, renamedTo ?? column.name)}
                                className="rounded-md px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-surface-2 hover:text-ink"
                              >
                                {t("Rename")}
                              </button>
                              <button
                                onClick={() =>
                                  // Back to how Stackee drew it: drop the change instead of queueing a no-op.
                                  requiredChange && !required === column.required
                                    ? onUndo?.(requiredChange)
                                    : onQueue({ kind: "required", table: table.name, field: column.name, required: !required })
                                }
                                className="rounded-md px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-surface-2 hover:text-ink"
                              >
                                {required ? t("Make optional") : t("Make required")}
                              </button>
                              <button
                                onClick={() => onQueue({ kind: "remove-field", table: table.name, field: column.name })}
                                aria-label={t("Remove {name}", { name: column.name })}
                                className="grid size-6 place-items-center rounded-md text-faint hover:bg-danger-soft hover:text-danger"
                              >
                                <Trash size={13} />
                              </button>
                            </>
                          )}
                        </span>
                      )}
                    </li>
                  );
                })}
                {added.map((c) => (
                  <li
                    key={c.name}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-1 border-b border-line bg-accent/40 py-2.5 text-sm last:border-b-0 @md:grid-cols-[minmax(7.5rem,11rem)_7rem_minmax(0,1fr)]"
                  >
                    <span className="flex min-w-0 items-center gap-1.5 pl-[19px]">
                      <span className="break-all font-medium text-accent-foreground">{c.name}</span>
                      <span className="rounded-full bg-primary px-1.5 text-[10px] font-semibold text-white">{t("new")}</span>
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {t(FIELD_KINDS.find((k) => k.key === c.type)?.label ?? "")}
                      {!c.required && <span className="text-faint">{t(", optional")}</span>}
                    </span>
                    <span className="col-span-2 pl-[19px] text-xs leading-relaxed text-muted-foreground @md:col-span-1 @md:pl-0">
                      {c.note}
                    </span>
                  </li>
                ))}
              </ul>
              {onQueue &&
                (adding ? (
                  <AddField
                    onCancel={() => setAdding(false)}
                    onAdd={(field) => {
                      onQueue({ kind: "add-field", table: table.name, ...field });
                      setAdding(false);
                    }}
                  />
                ) : (
                  <button
                    onClick={() => setAdding(true)}
                    className="mt-2 inline-flex items-center gap-1 rounded-md px-1 py-1 text-xs font-semibold text-accent-foreground hover:underline"
                  >
                    <Plus size={12} weight="bold" />
                    {t("Add a field")}
                  </button>
                ))}
            </div>

            {imported > 0 && (
              <p className="mt-4 flex items-center gap-1.5 text-xs text-faint">
                <FileXls size={13} weight="fill" className="text-primary/70" />
                {t("{imported} of {total} fields are filled from your spreadsheet. Hover the icon to see which column.", {
                  imported,
                  total: table.columns.length,
                })}
              </p>
            )}
          </motion.section>
        </AnimatePresence>
      </div>
    </div>
  );
}

/** A small form for one new field: its name in the owner's words, its kind, and whether it's needed. */
function AddField({
  onAdd,
  onCancel,
}: {
  onAdd: (field: { name: string; type: FieldKind; required: boolean; note: string }) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const [name, setName] = useState("");
  const [type, setType] = useState<FieldKind>("text");
  const [required, setRequired] = useState(false);
  const [note, setNote] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) onAdd({ name: name.trim(), type, required, note: note.trim() });
      }}
      className="mt-3 rounded-xl bg-surface-2/60 p-3 ring-1 ring-line"
    >
      <div className="flex flex-wrap items-center gap-2">
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t("Field name, e.g. allergy notes")}
          aria-label={t("Field name")}
          className={`${INPUT} flex-1`}
        />
        <select value={type} onChange={(e) => setType(e.target.value as FieldKind)} aria-label={t("Kind of field")} className={INPUT}>
          {FIELD_KINDS.map((k) => (
            <option key={k.key} value={k.key}>
              {t(k.label)}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={required}
            onChange={(e) => setRequired(e.target.checked)}
            className="accent-[var(--color-primary)]"
          />
          {t("Required")}
        </label>
      </div>
      <input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder={t("What is it for? (optional)")}
        aria-label={t("What the field is for")}
        className={`${INPUT} mt-2 w-full`}
      />
      <div className="mt-2.5 flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-muted-foreground hover:bg-surface-2"
        >
          <X size={12} weight="bold" />
          {t("Cancel")}
        </button>
        <button
          disabled={!name.trim()}
          className="rounded-lg bg-primary px-3 py-1 text-xs font-semibold text-white transition hover:bg-primary/90 disabled:bg-line-strong"
        >
          {t("Add to changes")}
        </button>
      </div>
    </form>
  );
}
