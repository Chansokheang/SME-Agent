"use client";

import { ChatsCircle, DotsThreeOutline, Folders, GearSix, House, Sparkle, Stack, type Icon } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import BrandMark from "@/components/BrandMark";
import { QUICK, SPRING } from "@/components/ui/motion";
import { useT } from "@/lib/i18n";
import { ChatRows, useLeadChats } from "./ChatList";

export { CHATS_EVENT, ChatAvatar } from "./ChatList";

/** What the phone's floating menu keeps behind "More". */
const MORE: { href: string; label: string; icon: Icon }[] = [
  { href: "/templates", label: "Templates", icon: Stack },
  { href: "/settings", label: "Settings", icon: GearSix },
  { href: "/", label: "Stackee home", icon: House },
];

/**
 * The console's frame. On a computer: a fixed sidebar (sections, lead chats, account) and the page
 * beside it. On a phone, as in a messenger: the chats are the home screen, a floating menu sits at
 * the bottom centre of the screen, and a chat opens full screen with its own header and a way back.
 */
export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const inChat = pathname.startsWith("/chats/");
  // The chat screens draw their own phone header (a big "Chats" title, or the chat's name and a way back).
  const ownHeader = pathname === "/chats" || inChat;

  return (
    // shadcn's "inset" layout: the sidebar sits on a near-white ground and the page is a white
    // panel beside it, with a hairline border and soft corners.
    <div className="flex min-h-[100dvh] bg-canvas lg:bg-sidebar">
      <aside className="sticky top-0 hidden h-[100dvh] w-[272px] shrink-0 bg-sidebar lg:block">
        <SidebarBody />
      </aside>

      <div
        className={`flex min-w-0 flex-1 flex-col overflow-x-clip bg-canvas lg:my-2 lg:mr-2 lg:min-h-[calc(100dvh-1rem)] lg:overflow-clip lg:rounded-xl lg:border lg:border-line lg:shadow-xs ${
          inChat ? "" : "pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-0"
        }`}
      >
        {!ownHeader && (
          <div className="flex h-12 items-center border-b border-line bg-surface px-4 lg:hidden">
            <BrandMark />
          </div>
        )}
        {children}
      </div>

      {!inChat && <FloatingMenu pathname={pathname} />}
    </div>
  );
}

/**
 * The phone's menu: a pill floating at the bottom centre, Chats first. The chosen item's highlight
 * slides between items; "More" opens a small card above the pill with the rest.
 */
function FloatingMenu({ pathname }: { pathname: string }) {
  const tt = useT(); // `t` is a menu item below
  const chats = useLeadChats();
  const waiting = chats?.filter((c) => c.needs_you).length ?? 0;
  const [more, setMore] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const inMore = MORE.some((m) => m.href === pathname) || pathname.startsWith("/settings");

  useEffect(() => setMore(false), [pathname]);
  useEffect(() => {
    if (!more) return;
    const close = (e: PointerEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setMore(false);
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", close);
    };
  }, [more]);

  const items: { href?: string; label: string; icon: Icon; active: boolean; badge?: number }[] = [
    { href: "/chats", label: tt("Chats"), icon: ChatsCircle, active: pathname === "/chats", badge: waiting },
    { href: "/projects", label: tt("Teams"), icon: Folders, active: pathname === "/projects" },
    { href: "/bots", label: tt("Bots"), icon: Sparkle, active: pathname === "/bots" },
    { label: tt("More"), icon: DotsThreeOutline, active: inMore || more },
  ];

  return (
    <div
      ref={box}
      className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex flex-col items-center pb-[calc(0.875rem+env(safe-area-inset-bottom))] lg:hidden"
    >
      <AnimatePresence>
        {more && (
          <motion.nav
            aria-label={tt("More")}
            initial={{ opacity: 0, y: 12, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={SPRING}
            style={{ originY: 1 }}
            className="pointer-events-auto mb-2.5 w-[min(18rem,calc(100vw-2rem))] rounded-2xl border border-line bg-surface/95 p-1.5 shadow-[0_18px_40px_-16px_rgba(15,23,42,0.35)] backdrop-blur-xl"
          >
            {MORE.map((m, i) => {
              const active = pathname === m.href;
              return (
                <motion.div key={m.href} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ ...QUICK, delay: 0.03 * i }}>
                  <Link
                    href={m.href}
                    aria-current={active ? "page" : undefined}
                    className={`flex h-11 items-center gap-3 rounded-xl px-3 text-[13px] font-medium transition-[background-color,transform] duration-150 active:scale-[0.97] ${
                      active ? "bg-surface-2 text-ink" : "text-[#404040] hover:bg-surface-2"
                    }`}
                  >
                    <m.icon size={19} weight={active ? "fill" : "regular"} />
                    {tt(m.label)}
                  </Link>
                </motion.div>
              );
            })}
          </motion.nav>
        )}
      </AnimatePresence>

      <motion.nav
        aria-label={tt("Sections")}
        initial={{ y: 24, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={SPRING}
        className="pointer-events-auto rounded-full border border-line/80 bg-surface/85 p-1.5 shadow-[0_12px_32px_-12px_rgba(15,23,42,0.35),0_2px_6px_-2px_rgba(15,23,42,0.12)] backdrop-blur-xl"
      >
        <ul className="flex items-center gap-1">
          {items.map((t) => {
            const body = (
              <>
                {t.active && <motion.span layoutId="menu-pill" transition={QUICK} className="absolute inset-0 rounded-full bg-ink" />}
                <span className="relative">
                  <t.icon size={21} weight={t.active ? "fill" : "regular"} />
                  {t.badge ? (
                    <span className="absolute -top-1.5 -right-2 grid h-4 min-w-4 place-items-center rounded-full border-2 border-surface bg-amber-500 px-0.5 text-[9px] font-bold leading-none text-white">
                      {t.badge}
                    </span>
                  ) : null}
                </span>
                {t.active && (
                  <motion.span
                    initial={{ opacity: 0, width: 0 }}
                    animate={{ opacity: 1, width: "auto" }}
                    transition={QUICK}
                    className="relative overflow-hidden whitespace-nowrap text-[11.5px] font-semibold"
                  >
                    {t.label}
                  </motion.span>
                )}
              </>
            );
            const cls = `relative flex h-11 items-center justify-center gap-1.5 rounded-full transition-[color,transform] duration-150 active:scale-90 ${
              t.active ? "px-4 text-white" : "w-11 text-muted-foreground hover:text-ink"
            }`;
            return (
              <li key={t.label}>
                {t.href ? (
                  <Link href={t.href} aria-current={t.active ? "page" : undefined} aria-label={t.label} className={cls}>
                    {body}
                  </Link>
                ) : (
                  <button type="button" onClick={() => setMore((v) => !v)} aria-expanded={more} aria-label={t.label} className={cls}>
                    {body}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </motion.nav>
    </div>
  );
}

function SidebarBody() {
  const t = useT();
  const pathname = usePathname();
  const chats = useLeadChats();
  const waiting = chats?.filter((c) => c.needs_you).length ?? 0;

  const inProject = pathname.startsWith("/projects/");
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center px-4">
        <BrandMark />
      </div>

      <nav className="space-y-0.5 px-2" aria-label={t("Console")}>
        <NavLink href="/projects" icon={Folders} label="Teams" active={pathname === "/projects" || inProject} />
        <NavLink href="/bots" icon={Sparkle} label="Bots" active={pathname === "/bots"} />
        <NavLink href="/templates" icon={Stack} label="Templates" active={pathname === "/templates"} />
      </nav>

      <div className="mt-6 min-h-0 flex-1 overflow-y-auto px-2">
        <p className="flex items-center justify-between px-2.5 pb-1.5 text-[10.5px] font-medium text-faint">
          {t("Lead chats")}
          {waiting > 0 && (
            <span className="rounded-full bg-amber-100 px-1.5 text-[10px] font-semibold text-amber-800">
              {waiting === 1 ? t("1 needs you") : t("{n} need you", { n: waiting })}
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
          <p className="px-2.5 text-xs text-faint">{t("No teams yet")}</p>
        ) : (
          <ChatRows chats={chats} activeId={pathname.startsWith("/chats/") ? pathname.slice(7) : undefined} variant="sidebar" />
        )}
      </div>

      <div className="space-y-1 border-t border-line p-2">
        <NavLink href="/" icon={House} label="Stackee home" active={false} />
        <NavLink
          href="/settings"
          icon={GearSix}
          label="Settings"
          active={pathname === "/settings" || pathname.startsWith("/settings/")}
        />
      </div>
    </div>
  );
}

function NavLink({ href, icon: IconMark, label, active }: { href: string; icon: Icon; label: string; active: boolean }) {
  const t = useT();
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[12.5px] font-medium transition ${
        active ? "bg-[#f0f0f0] text-ink" : "text-[#525252] hover:bg-[#f0f0f0] hover:text-ink"
      }`}
    >
      <IconMark size={18} weight={active ? "fill" : "regular"} />
      {t(label)}
    </Link>
  );
}

/** A page's title row: title, one line of description, and its actions on the right. */
export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}
