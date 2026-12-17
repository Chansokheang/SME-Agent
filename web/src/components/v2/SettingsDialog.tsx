"use client";

import { ArrowSquareOut, CircleNotch, GlobeHemisphereWest, SignOut, X } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import AutomationsPanel from "@/components/automations/AutomationsPanel";
import ChromePanel from "@/components/settings/ChromePanel";
import ConnectorsPanel from "@/components/connectors/ConnectorsPanel";
import HubLinkPanel from "@/components/settings/HubLinkPanel";
import KeysPage from "@/components/dashboard/KeysPage";
import OwnerRulesPanel from "@/components/settings/OwnerRulesPanel";
import ServersPanel from "@/components/settings/ServersPanel";
import SettingsPage from "@/components/settings/SettingsPage";
import { SETTINGS_SECTIONS } from "@/components/settings/SettingsShell";
import SkillLibraryPage from "@/components/skills/SkillLibraryPage";
import VaultPanel from "@/components/settings/VaultPanel";
import { API_URL } from "@/lib/api";
import { LanguagePicker } from "@/components/LanguageSwitch";
import { useT } from "@/lib/i18n";

/** A section of Settings, by its page's address (as in SETTINGS_SECTIONS). */
export type SettingsSection = string;

/** What each section shows here. A section added to Settings later, before it's listed here, opens
 *  its own page instead. */
const PANELS: Record<string, () => React.ReactNode> = {
  "/settings": () => <SettingsPage />,
  "/settings/connectors": () => <ConnectorsPanel />,
  "/settings/skills": () => <SkillLibraryPage />,
  "/settings/automations": () => <AutomationsPanel />,
  "/settings/keys": () => <KeysPage />,
  "/settings/sign-ins": () => <VaultPanel />,
  "/settings/chrome": () => <ChromePanel />,
  "/settings/servers": () => <ServersPanel />,
  "/settings/anywhere": () => <HubLinkPanel />,
  "/settings/rules": () => <OwnerRulesPanel />,
};

/** The Settings page's sections, plus those only this popup has (the old Settings pages don't). */
const SECTIONS = SETTINGS_SECTIONS.flatMap((s) =>
  s.href === "/settings/servers" ? [s, { href: "/settings/anywhere", label: "Use from anywhere", icon: GlobeHemisphereWest }] : [s],
);

/** At the foot of the section list: ends this browser's session and opens the sign-in page. */
function LogOut() {
  const t = useT();
  const [leaving, setLeaving] = useState(false);
  const leave = async () => {
    setLeaving(true);
    try {
      // Opened through the hub (your Stackee account's address): sign out of the account there. The hub
      // answers with a redirect to its sign-in page; anywhere else nothing answers it that way.
      const hub = await fetch("/hub/logout", { method: "POST", credentials: "same-origin", redirect: "manual" });
      if (hub.type === "opaqueredirect") {
        window.location.href = "/hub/login";
        return;
      }
    } catch {
      // Not the hub: the old sign-in below.
    }
    try {
      await fetch(`${API_URL}/auth/logout`, { method: "POST", credentials: "include" });
    } catch {
      // The sign-in page still opens; a session the server didn't end just signs this browser back in.
    }
    window.location.href = "/login";
  };
  return (
    <button
      type="button"
      onClick={leave}
      disabled={leaving}
      className="flex h-10 shrink-0 items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] font-medium text-[#525252] transition-colors hover:bg-[#f0f0f0] hover:text-ink disabled:opacity-60 max-md:ml-auto max-md:mt-0"
    >
      {leaving ? <CircleNotch size={18} className="animate-spin" /> : <SignOut size={18} />}
      {leaving ? t("Logging out") : t("Log out")}
    </button>
  );
}

/**
 * Settings as a popup over the /v2 screen: the same sections as the Settings page (AI accounts,
 * connectors, skills, keys), a list on the left and the chosen one on the right. Escape, the close
 * button or a click outside closes it.
 *
 * It sits one layer under the app's own dialogs (z-40), so a section's dialogs (add a connector,
 * edit a key) open above it.
 */
export default function SettingsDialog({ start = "/settings", onClose }: { start?: SettingsSection; onClose: () => void }) {
  const t = useT();
  const [section, setSection] = useState<SettingsSection>(start);
  const body = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A section's own dialog closes first; this one only when nothing is open above it.
      if (e.key === "Escape" && !document.querySelector('[role="dialog"]:not([data-settings-popup]), [role="alertdialog"]')) onClose();
    };
    window.addEventListener("keydown", onKey);
    const was = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = was;
    };
  }, [onClose]);

  useEffect(() => {
    // In braces: newer browsers return a promise from scrollTo, which React would take for a cleanup.
    body.current?.scrollTo({ top: 0 });
  }, [section]);

  return (
    <div className="fixed inset-0 z-40 grid place-items-center p-4 max-md:p-0">
      <button
        type="button"
        aria-label={t("Close settings")}
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-ink/25 [animation:overlay-in_160ms_ease-out]"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("Settings")}
        data-settings-popup
        className="relative flex h-[min(860px,calc(100dvh-2rem))] w-[min(1180px,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-line bg-canvas shadow-[0_32px_80px_-24px_rgba(15,23,42,0.45)] [animation:rise-in_220ms_ease-out] max-md:h-[100dvh] max-md:w-full max-md:flex-col max-md:rounded-none"
      >
        <nav aria-label={t("Settings sections")} className="flex w-[230px] shrink-0 flex-col gap-0.5 border-r border-line bg-sidebar p-3 max-md:w-full max-md:flex-row max-md:overflow-x-auto max-md:border-b max-md:border-r-0 max-md:pr-14">
          <p className="px-2.5 pb-2 pt-1 text-[15px] font-semibold max-md:hidden">{t("Settings")}</p>
          {SECTIONS.map((s) => {
            const on = section === s.href;
            return (
              <button
                key={s.href}
                type="button"
                onClick={() => setSection(s.href)}
                aria-current={on ? "page" : undefined}
                className={`flex h-10 shrink-0 items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] font-medium transition-colors ${
                  on ? "bg-[#ececec] text-ink" : "text-[#525252] hover:bg-[#f0f0f0] hover:text-ink"
                }`}
              >
                <s.icon size={18} weight={on ? "fill" : "regular"} />
                {t(s.label)}
              </button>
            );
          })}
          <div className="mt-auto px-1 pb-1 pt-3 max-md:mt-0 max-md:w-44 max-md:shrink-0 max-md:p-0 max-md:pl-2 max-md:self-center">
            <p className="px-1.5 pb-1.5 text-[11px] font-medium text-muted-foreground max-md:hidden">{t("Language")}</p>
            <LanguagePicker />
          </div>
          <LogOut />
        </nav>

        <div ref={body} className="min-h-0 min-w-0 flex-1 overflow-y-auto">
          <div className="px-6 py-6 md:px-8">
            {PANELS[section] ? (
              PANELS[section]()
            ) : (
              <Link href={section} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-primary hover:underline">
                {t("Open this section")} <ArrowSquareOut size={15} />
              </Link>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label={t("Close settings")}
          className="absolute right-3 top-3 grid size-9 place-items-center rounded-full bg-canvas/90 text-muted-foreground backdrop-blur transition hover:bg-surface-2 hover:text-ink"
        >
          <X size={18} />
        </button>
      </div>
    </div>
  );
}
