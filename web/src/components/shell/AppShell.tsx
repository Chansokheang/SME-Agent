"use client";

import { Folders, GearSix, House, Key, List, Sparkle, X, type Icon } from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import BrandMark from "@/components/BrandMark";
import { api, type Project } from "@/lib/api";

/** Recent projects, shared by every page of the console so the sidebar doesn't flicker. */
let recentCache: Project[] | null = null;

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
  const [recent, setRecent] = useState<Project[] | null>(recentCache);

  useEffect(() => {
    api
      .listProjects()
      .then((list) => {
        recentCache = [...list].sort((a, b) => b.created_at.localeCompare(a.created_at));
        setRecent(recentCache);
      })
      .catch(() => undefined);
  }, []);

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
        <p className="px-2.5 pb-1.5 text-[11px] font-medium text-faint">Recent projects</p>
        {recent === null ? (
          <div className="space-y-1.5 px-2.5" aria-hidden>
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-5 animate-pulse rounded bg-surface-2" />
            ))}
          </div>
        ) : recent.length === 0 ? (
          <p className="px-2.5 text-xs text-faint">None yet</p>
        ) : (
          <ul className="space-y-0.5">
            {recent.slice(0, 6).map((p) => {
              const active = pathname.startsWith(`/projects/${p.id}`);
              return (
                <li key={p.id}>
                  <Link
                    href={`/projects/${p.id}`}
                    className={`flex h-8 items-center gap-2 rounded-md px-2.5 text-[13px] transition ${
                      active ? "bg-surface-2 font-medium text-ink" : "text-muted hover:bg-surface-2 hover:text-ink"
                    }`}
                  >
                    <span className="grid size-[18px] shrink-0 place-items-center rounded bg-accent-soft text-[10px] font-semibold text-accent-ink">
                      {p.name.charAt(0).toUpperCase()}
                    </span>
                    <span className="truncate">{p.name}</span>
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
