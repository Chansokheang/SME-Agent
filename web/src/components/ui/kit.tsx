"use client";

import { CaretDown, CaretLeft, CaretRight, CaretUp, CaretUpDown, DotsThree, MagnifyingGlass, X, type Icon } from "@phosphor-icons/react";
import { Badge as UiBadge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

/* Building blocks for the console's data tables, made from shadcn/ui components: search, filter
 * tabs, sortable headers, a row menu and pagination. Tables are plain <table>s styled with
 * `tableClass`. */

/** shadcn Button looks, as class strings, for links and buttons that set their own markup. */
export const btn = {
  primary: buttonVariants(),
  secondary: buttonVariants({ variant: "outline" }),
  ghost: buttonVariants({ variant: "ghost" }) + " text-muted-foreground",
  /** A quiet button with a visible edge, for "Add ..." actions that sit under a list. */
  line: "inline-flex h-8 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-2.5 text-[11.5px] font-medium text-ink transition-[background-color,transform] duration-150 hover:bg-surface-2 active:scale-[0.97]",
};

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="relative flex w-full items-center sm:w-64">
      <MagnifyingGlass size={14} className="pointer-events-none absolute left-2.5 text-muted-foreground" />
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="pl-8 pr-7"
      />
      {value && (
        <Button type="button" variant="ghost" size="icon-xs" onClick={() => onChange("")} className="absolute right-1" aria-label="Clear search">
          <X size={12} />
        </Button>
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
    <Tabs value={value} onValueChange={(v) => onChange(v as T)} className="max-w-full overflow-x-auto overflow-y-hidden">
      <TabsList>
        {options.map((o) => (
          <TabsTrigger key={o.id} value={o.id} className="gap-1.5 px-2.5">
            {o.label}
            {o.count !== undefined && <span className="font-mono text-[10px] tabular-nums text-muted-foreground">{o.count}</span>}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

export type SortDir = "asc" | "desc";

export function SortHeader<K extends string>({
  label,
  column,
  sort,
  onSort,
  align = "left",
  className = "",
}: {
  label: string;
  column: K;
  sort: { key: K; dir: SortDir };
  onSort: (key: K) => void;
  align?: "left" | "right";
  /** e.g. hiding the column when the table is narrow. */
  className?: string;
}) {
  const active = sort.key === column;
  const Mark = !active ? CaretUpDown : sort.dir === "asc" ? CaretUp : CaretDown;
  return (
    <th scope="col" aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"} className={`${thClass}${align === "right" ? " text-right" : ""}${className ? ` ${className}` : ""}`}>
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

// Scrolls sideways on a narrow screen rather than cutting columns off.
export const tableWrap = "overflow-x-auto overflow-y-hidden rounded-lg border border-line bg-surface";
export const tableClass = "w-full border-collapse text-[11.5px]";
export const thClass = "h-9 whitespace-nowrap border-b border-line bg-surface-2/60 px-4 text-left text-xs font-medium text-muted-foreground";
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
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs text-muted-foreground">
      <span className="tabular-nums">
        {from}–{to} of {total} {noun}
      </span>
      <div className="flex items-center gap-3">
        <div className="hidden items-center gap-2 sm:flex">
          <span>Rows per page</span>
          <Select value={String(pageSize)} onValueChange={(v) => onPageSize(Number(v))}>
            <SelectTrigger size="sm" className="w-[68px]" aria-label="Rows per page">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              {[10, 25, 50].map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <span className="tabular-nums">
          Page {page + 1} of {pages}
        </span>
        <div className="flex gap-1">
          <Button variant="outline" size="icon-sm" onClick={() => onPage(page - 1)} disabled={page === 0} aria-label="Previous page">
            <CaretLeft size={12} weight="bold" />
          </Button>
          <Button variant="outline" size="icon-sm" onClick={() => onPage(page + 1)} disabled={page >= pages - 1} aria-label="Next page">
            <CaretRight size={12} weight="bold" />
          </Button>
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
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={label} className="text-muted-foreground" onClick={(e) => e.stopPropagation()}>
          <DotsThree size={18} weight="bold" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[208px]" onClick={(e) => e.stopPropagation()}>
        {items.map((item, i) => (
          <div key={item.label}>
            {/* Destructive actions sit apart, under a divider. */}
            {item.danger && i > 0 && !items[i - 1].danger && <DropdownMenuSeparator />}
            <DropdownMenuItem variant={item.danger ? "destructive" : "default"} onSelect={() => item.onClick()}>
              {item.icon && <item.icon size={15} className={item.danger ? "" : "text-muted-foreground"} />}
              <span className="truncate">{item.label}</span>
            </DropdownMenuItem>
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export type Tone = "blue" | "amber" | "green" | "gray" | "red";

const TONES: Record<Tone, string> = {
  blue: "bg-blue-50 text-blue-700",
  amber: "bg-amber-50 text-amber-700",
  green: "bg-emerald-50 text-emerald-700",
  gray: "bg-secondary text-secondary-foreground",
  red: "bg-destructive/10 text-destructive",
};

/** A status badge: shadcn's Badge with a tone and a dot. */
export function Badge({ tone, children, pulse = false }: { tone: Tone; children: React.ReactNode; pulse?: boolean }) {
  return (
    <UiBadge variant="secondary" className={`gap-1.5 ${TONES[tone]}`}>
      <span className={`size-1.5 rounded-full bg-current ${pulse ? "animate-pulse" : ""}`} />
      {children}
    </UiBadge>
  );
}
