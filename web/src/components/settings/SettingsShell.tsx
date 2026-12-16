"use client";

import { BookOpenText, Clock, GoogleChromeLogo, HandPalm, HardDrives, Key, LockKey, Plugs, UserCircle, type Icon } from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import AppShell from "@/components/shell/AppShell";
import { useT } from "@/lib/i18n";

/** Settings' sections, each at its own address. */
export const SETTINGS_SECTIONS: { href: string; label: string; icon: Icon }[] = [
  { href: "/settings", label: "AI accounts", icon: UserCircle },
  { href: "/settings/connectors", label: "Connectors", icon: Plugs },
  { href: "/settings/skills", label: "Skills", icon: BookOpenText },
  { href: "/settings/automations", label: "Automations", icon: Clock },
  { href: "/settings/keys", label: "Keys", icon: Key },
  { href: "/settings/sign-ins", label: "Saved sign-ins", icon: LockKey },
  { href: "/settings/chrome", label: "Your Chrome", icon: GoogleChromeLogo },
  { href: "/settings/servers", label: "Your servers", icon: HardDrives },
  // Use from anywhere is only in the current Settings popup (v2/SettingsDialog.tsx), not this old page.
  // { href: "/settings/anywhere", label: "Use from anywhere", icon: GlobeHemisphereWest },
  { href: "/settings/rules", label: "What needs your OK", icon: HandPalm },
];

/**
 * Settings: one place for what every bot shares. AI accounts they run on, connectors (the services
 * they can reach), skills, automations (bots on a schedule), and the keys projects use. A list of sections on the left (a row of chips on
 * a phone), the chosen one on the right.
 */
export default function SettingsShell({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  const pathname = usePathname();
  const t = useT();
  return (
    <AppShell>
      <main className={`mx-auto w-full px-4 py-6 md:px-8 ${wide ? "max-w-[1280px]" : "max-w-[1120px]"}`}>
        <div className="lg:grid lg:grid-cols-[190px_minmax(0,1fr)] lg:gap-8">
          <nav aria-label={t("Settings")} className="-mx-4 mb-5 flex gap-1.5 overflow-x-auto px-4 lg:sticky lg:top-6 lg:mx-0 lg:mb-0 lg:block lg:space-y-0.5 lg:self-start lg:px-0">
            <p className="hidden px-2.5 pb-2 text-[10.5px] font-medium text-faint lg:block">{t("Settings")}</p>
            {SETTINGS_SECTIONS.map((s) => {
              const active = pathname === s.href;
              return (
                <Link
                  key={s.href}
                  href={s.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex h-9 shrink-0 items-center gap-2.5 rounded-md px-2.5 text-[12px] font-medium transition max-lg:rounded-full max-lg:border max-lg:border-line ${
                    active ? "bg-[#f0f0f0] text-ink" : "text-[#525252] hover:bg-[#f0f0f0] hover:text-ink"
                  }`}
                >
                  <s.icon size={17} weight={active ? "fill" : "regular"} />
                  {t(s.label)}
                </Link>
              );
            })}
          </nav>
          <div className="min-w-0">{children}</div>
        </div>
      </main>
    </AppShell>
  );
}
