"use client";

import { CaretDown, CaretLeft, CaretRight, CaretUp, CaretUpDown, DotsThree, MagnifyingGlass, X, type Icon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";

/* Building blocks for the console's data tables: search, filter tabs, sortable headers, a row
 * menu and pagination. Tables themselves are plain <table>s styled with `tableClass`. */

export const btn = {
  primary:
    "inline-flex h-8 items-center gap-1.5 rounded-md bg-accent px-3 text-[13px] font-medium text-white transition hover:bg-accent-hover disabled:opacity-50",
  secondary:
    "inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-surface px-3 text-[13px] font-medium text-ink transition hover:bg-surface-2 disabled:opacity-50",
  ghost: "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium text-muted transition hover:bg-surface-2 hover:text-ink",
};

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="relative flex h-8 w-full items-center sm:w-64">
      <MagnifyingGlass size={14} className="pointer-events-none absolute left-2.5 text-faint" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-8 w-full rounded-md border border-line bg-surface pl-8 pr-7 text-[13px] outline-none transition placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent/15"
      />
      {value && (
        <button type="button" onClick={() => onChange("")} className="absolute right-1.5 grid size-5 place-items-center rounded text-faint hover:text-ink" aria-label="Clear search">
          <X size={12} />
        </button>
      )}
    </label>
  );
}

/** Filter tabs with counts, e.g. All 12 · Needs you 2. */
export function FilterTabs<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { id: T; label: string; count?: number }[];
}) {
  return (
    <div className="flex h-8 items-center gap-0.5 overflow-x-auto rounded-md border border-line bg-surface p-0.5" role="tablist">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="tab"
          aria-selected={value === o.id}
          onClick={() => onChange(o.id)}
          className={`inline-flex h-full shrink-0 items-center gap-1.5 rounded px-2.5 text-[13px] transition ${
            value === o.id ? "bg-surface-2 font-medium text-ink" : "text-muted hover:text-ink"
          }`}
        >
          {o.label}
          {o.count !== undefined && <span className="font-mono text-[11px] tabular-nums text-faint">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

export type SortDir = "asc" | "desc";

export function SortHeader<K extends string>({
  label,
  column,
  sort,
  onSort,
  align = "left",
}: {
  label: string;
  column: K;
  sort: { key: K; dir: SortDir };
  onSort: (key: K) => void;
  align?: "left" | "right";
}) {
  const active = sort.key === column;
  const Mark = !active ? CaretUpDown : sort.dir === "asc" ? CaretUp : CaretDown;
  return (
    <th scope="col" aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"} className={thClass + (align === "right" ? " text-right" : "")}>
      <button
        type="button"
        onClick={() => onSort(column)}
        className={`inline-flex items-center gap-1 rounded hover:text-ink ${active ? "text-ink" : ""} ${align === "right" ? "flex-row-reverse" : ""}`}
      >
        {label}
        <Mark size={11} weight="bold" className={active ? "" : "text-faint"} />
      </button>
    </th>
  );
}

export const tableWrap = "overflow-hidden rounded-lg border border-line bg-surface";
export const tableClass = "w-full border-collapse text-[13px]";
export const thClass = "h-9 whitespace-nowrap border-b border-line bg-surface-2/60 px-4 text-left text-xs font-medium text-muted";
export const tdClass = "h-12 border-b border-line px-4 align-middle";

/** Pagination footer: the range shown, rows per page, and page buttons. */
export function Pagination({
  page,
  pageSize,
  total,
  onPage,
  onPageSize,
  noun = "rows",
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (p: number) => void;
  onPageSize: (n: number) => void;
  noun?: string;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : page * pageSize + 1;
  const to = Math.min(total, (page + 1) * pageSize);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs text-muted">
      <span className="tabular-nums">
        {from}–{to} of {total} {noun}
      </span>
      <div className="flex items-center gap-3">
        <label className="hidden items-center gap-1.5 sm:flex">
          Rows per page
          <select
            value={pageSize}
            onChange={(e) => onPageSize(Number(e.target.value))}
            className="h-7 rounded-md border border-line bg-surface px-1.5 text-xs text-ink outline-none focus:border-accent"
          >
            {[10, 25, 50].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <span className="tabular-nums">
          Page {page + 1} of {pages}
        </span>
        <div className="flex gap-1">
          <button
            type="button"
            onClick={() => onPage(page - 1)}
            disabled={page === 0}
            className="grid size-7 place-items-center rounded-md border border-line bg-surface text-ink transition hover:bg-surface-2 disabled:opacity-40"
            aria-label="Previous page"
          >
            <CaretLeft size={12} weight="bold" />
          </button>
          <button
            type="button"
            onClick={() => onPage(page + 1)}
            disabled={page >= pages - 1}
            className="grid size-7 place-items-center rounded-md border border-line bg-surface text-ink transition hover:bg-surface-2 disabled:opacity-40"
            aria-label="Next page"
          >
            <CaretRight size={12} weight="bold" />
          </button>
        </div>
      </div>
    </div>
  );
}

export interface MenuItem {
  label: string;
  icon?: Icon;
  onClick: () => void;
  danger?: boolean;
}

/** A row's "..." menu. */
export function RowMenu({ items, label }: { items: MenuItem[]; label: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div ref={box} className="relative inline-block">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        className="grid size-7 place-items-center rounded-md text-muted transition hover:bg-surface-2 hover:text-ink"
      >
        <DotsThree size={18} weight="bold" />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-8 z-30 min-w-[208px] rounded-lg border border-line bg-surface p-1 shadow-[0_12px_32px_-12px_rgba(14,27,44,0.35)]"
          style={{ animation: "overlay-in 120ms ease-out" }}
        >
          {items.map((item, i) => (
            <div key={item.label}>
              {/* Destructive actions sit apart, under a divider. */}
              {item.danger && i > 0 && !items[i - 1].danger && <div className="-mx-1 my-1 h-px bg-line" role="separator" />}
              <button
                type="button"
                role="menuitem"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen(false);
                  item.onClick();
                }}
                className={`flex h-8 w-full items-center gap-2.5 whitespace-nowrap rounded-md px-2 text-left text-[13px] transition ${
                  item.danger ? "text-danger hover:bg-danger-soft" : "text-ink hover:bg-surface-2"
                }`}
              >
                <span className={`grid size-4 shrink-0 place-items-center ${item.danger ? "" : "text-muted"}`}>
                  {item.icon && <item.icon size={15} />}
                </span>
                <span className="truncate">{item.label}</span>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export type Tone = "blue" | "amber" | "green" | "gray" | "red";

const TONES: Record<Tone, string> = {
  blue: "bg-[#e8f0fd] text-[#1a4f9e]",
  amber: "bg-[#fdf3e4] text-[#94570f]",
  green: "bg-[#e6f5ee] text-[#16714a]",
  gray: "bg-surface-2 text-muted",
  red: "bg-danger-soft text-danger",
};

export function Badge({ tone, children, pulse = false }: { tone: Tone; children: React.ReactNode; pulse?: boolean }) {
  return (
    <span className={`inline-flex h-5 items-center gap-1.5 whitespace-nowrap rounded px-1.5 text-xs font-medium ${TONES[tone]}`}>
      <span className={`size-1.5 rounded-full bg-current ${pulse ? "animate-pulse" : ""}`} />
      {children}
    </span>
  );
}
