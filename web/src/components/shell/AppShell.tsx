"use client";

import { Folders, GearSix, House, Key, List, Sparkle, X, type Icon } from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import BrandMark from "@/components/BrandMark";
import Logo from "@/components/Logo";
import { api, type LeadChatSummary } from "@/lib/api";

/** The lead chats, shared by every page of the console so the sidebar doesn't flicker. */
let chatsCache: LeadChatSummary[] | null = null;
/** Sent when a lead chat changed (a message went out), so the sidebar reloads at once. */
export const CHATS_EVENT = "gagesite:chats-changed";

const chatTime = (iso: string) => {
  const at = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);
  const today = new Date().toDateString() === at.toDateString();
  return today
    ? at.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
    : at.toLocaleDateString(undefined, { month: "short", day: "numeric" });
};

/** The last line of a chat, as a messenger shows it: who said it, then what. */
function preview(chat: LeadChatSummary): string {
  const last = chat.last;
  if (!last) return "Say hello to the lead";
  if (last.role === "user") return `You: ${last.text}`;
  if (last.kind === "to_bot") return `@${last.bot_name ?? "a bot"} ${last.text}`;
  if (last.kind === "from_bot") return `${last.bot_name ?? "A bot"}: ${last.text}`;
  if (last.kind === "ask" || last.kind === "permit" || last.kind === "approve") return `@Human ${last.text}`;
  return `Lead: ${last.text}`;
}

/** The spectrum the ring turns through while a project's lead or bots are working. */
const WORKING_RING =
  "conic-gradient(#ef4444, #f59e0b, #eab308, #22c55e, #06b6d4, #2266d4, #7c5cf0, #ec4899, #ef4444)";

/**
 * A chat's avatar: the Gagesite mark. While the project is working a gradient ring turns around
 * it; when it needs the owner an amber dot sits on it; otherwise it rests, plain.
 */
export function ChatAvatar({ busy, needsYou }: { busy: boolean; needsYou: boolean }) {
  return (
    <span
      className="relative grid size-9 shrink-0 place-items-center rounded-full"
      title={needsYou ? "Needs you" : busy ? "Working" : undefined}
    >
      {busy ? (
        <span
          className="absolute inset-0 animate-[orbit_2.4s_linear_infinite] rounded-full motion-reduce:animate-none"
          style={{ background: WORKING_RING }}
          aria-hidden
        />
      ) : (
        <span className="absolute inset-0 rounded-full bg-line" aria-hidden />
      )}
      <span className="absolute inset-[2px] rounded-full bg-surface" aria-hidden />
      <span className={`relative transition-opacity ${busy || needsYou ? "" : "opacity-60 grayscale-[35%]"}`}>
        <Logo size={20} />
      </span>
      {needsYou && (
        <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-surface bg-amber-500" />
      )}
      <span className="sr-only">{needsYou ? "Needs you" : busy ? "Working" : ""}</span>
    </span>
  );
}

/**
 * The console's frame: a fixed sidebar (sections, recent projects, account) and the page beside
 * it. On a phone the sidebar becomes a drawer behind a menu button.
 */
export default function AppShell({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  useEffect(() => setOpen(false), [pathname]);

  return (
    <div className="flex min-h-[100dvh] bg-canvas">
      <aside className="sticky top-0 hidden h-[100dvh] w-[232px] shrink-0 border-r border-line bg-surface lg:block">
        <SidebarBody />
      </aside>

      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" className="absolute inset-0 bg-ink/30" onClick={() => setOpen(false)} aria-label="Close menu" />
          <aside className="relative h-full w-[260px] border-r border-line bg-surface" style={{ animation: "fade-in 160ms ease-out" }}>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="absolute right-3 top-3.5 grid size-8 place-items-center rounded-md text-muted hover:bg-surface-2"
              aria-label="Close menu"
            >
              <X size={16} />
            </button>
            <SidebarBody />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col overflow-x-clip">
        <div className="flex h-12 items-center gap-2 border-b border-line bg-surface px-3 lg:hidden">
          <button type="button" onClick={() => setOpen(true)} className="grid size-8 place-items-center rounded-md text-muted hover:bg-surface-2" aria-label="Open menu">
            <List size={18} />
          </button>
          <BrandMark />
        </div>
        {children}
      </div>
    </div>
  );
}

function SidebarBody() {
  const pathname = usePathname();
  const [chats, setChats] = useState<LeadChatSummary[] | null>(chatsCache);

  useEffect(() => {
    const load = () =>
      api
        .leadChats()
        .then((list) => {
          chatsCache = list;
          setChats(list);
        })
        .catch(() => undefined);
    load();
    const timer = window.setInterval(() => document.visibilityState === "visible" && load(), 8000);
    window.addEventListener(CHATS_EVENT, load);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(CHATS_EVENT, load);
    };
  }, []);
  const waiting = chats?.filter((c) => c.needs_you).length ?? 0;

  const inProject = pathname.startsWith("/projects/");
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center px-4">
        <BrandMark />
      </div>

      <nav className="space-y-0.5 px-2" aria-label="Console">
        <NavLink href="/projects" icon={Folders} label="Projects" active={pathname === "/projects" || inProject} />
        <NavLink href="/bots" icon={Sparkle} label="Bots" active={pathname === "/bots"} />
        <NavLink href="/keys" icon={Key} label="Keys" active={pathname === "/keys"} />
      </nav>

      <div className="mt-6 min-h-0 flex-1 overflow-y-auto px-2">
        <p className="flex items-center justify-between px-2.5 pb-1.5 text-[11px] font-medium text-faint">
          Lead chats
          {waiting > 0 && (
            <span className="rounded-full bg-amber-100 px-1.5 text-[10px] font-semibold text-amber-800">
              {waiting} need{waiting === 1 ? "s" : ""} you
            </span>
          )}
        </p>
        {chats === null ? (
          <div className="space-y-2 px-2.5" aria-hidden>
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-9 animate-pulse rounded bg-surface-2" />
            ))}
          </div>
        ) : chats.length === 0 ? (
          <p className="px-2.5 text-xs text-faint">No projects yet</p>
        ) : (
          <ul className="space-y-0.5">
            {chats.map((c) => {
              const active = pathname === `/chats/${c.id}`;
              return (
                <li key={c.id}>
                  <Link
                    href={`/chats/${c.id}`}
                    aria-current={active ? "page" : undefined}
                    className={`flex items-center gap-2.5 rounded-md px-2 py-1.5 transition-colors ${
                      active ? "bg-accent-soft" : "hover:bg-surface-2"
                    }`}
                  >
                    <ChatAvatar busy={c.busy} needsYou={c.needs_you} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline gap-2">
                        <span className={`min-w-0 flex-1 truncate text-[13px] ${active ? "font-semibold text-ink" : "font-medium text-ink"}`}>
                          {c.name}
                        </span>
                        <span className="shrink-0 text-[10px] tabular-nums text-faint">
                          {chatTime(c.last?.at ?? c.created_at)}
                        </span>
                      </span>
                      <span className={`block truncate text-xs ${c.needs_you ? "font-medium text-amber-700" : "text-muted"}`}>
                        {preview(c)}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="space-y-1 border-t border-line p-2">
        <NavLink href="/" icon={House} label="Gagesite home" active={false} />
        <NavLink href="/settings" icon={GearSix} label="Settings" active={pathname === "/settings"} />
      </div>
    </div>
  );
}

function NavLink({ href, icon: IconMark, label, active }: { href: string; icon: Icon; label: string; active: boolean }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] font-medium transition ${
        active ? "bg-accent-soft text-accent-ink" : "text-muted hover:bg-surface-2 hover:text-ink"
      }`}
    >
      <IconMark size={17} weight="duotone" className={active ? "text-accent" : ""} />
      {label}
    </Link>
  );
}

/** A page's title row: title, one line of description, and its actions on the right. */
export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}
