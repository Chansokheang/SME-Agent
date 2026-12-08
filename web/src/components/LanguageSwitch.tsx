"use client";

import { Translate } from "@phosphor-icons/react";
import { useEffect } from "react";
import { api } from "@/lib/api";
import { currentLang, LANGS, setLang, useLang, useT } from "@/lib/i18n";

/**
 * Keeps the page's language in step: the <html lang> for screen readers and fonts, and, once per page,
 * the pick saved on the server (made in another browser, say). Mounted once, in the root layout.
 */
export function LanguageSync() {
  const lang = useLang();
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  useEffect(() => {
    // An embedded bot page follows the page around it (they share this browser's pick).
    if (window.self !== window.top) return;
    api.getLanguage().then(
      ({ language }) => language !== currentLang() && setLang(language, { remote: false }),
      () => undefined,
    );
  }, []);
  return null;
}

/** English or Korean, side by side (Settings). */
export function LanguagePicker() {
  const lang = useLang();
  const t = useT();
  return (
    <div role="radiogroup" aria-label={t("Language")} className="flex rounded-full bg-[#ececec] p-0.5">
      {LANGS.map((l) => (
        <button
          key={l.id}
          type="button"
          role="radio"
          aria-checked={lang === l.id}
          onClick={() => setLang(l.id)}
          className={`h-8 flex-1 rounded-full px-3 text-[12.5px] font-semibold transition ${
            lang === l.id ? "bg-surface text-ink shadow-sm" : "text-muted-foreground hover:text-ink"
          }`}
        >
          {l.label}
        </button>
      ))}
    </div>
  );
}

/** One button on the rail: shows the other language and switches to it. */
export function LanguageToggle({ className = "" }: { className?: string }) {
  const lang = useLang();
  const t = useT();
  const other = LANGS.find((l) => l.id !== lang) ?? LANGS[0];
  const label = other.id === "en" ? t("Switch to English") : t("Switch to Korean");
  return (
    <button
      type="button"
      onClick={() => setLang(other.id)}
      aria-label={label}
      className={`group relative grid size-11 place-items-center rounded-xl text-muted-foreground transition-colors hover:bg-[#ececec] hover:text-ink ${className}`}
    >
      <span className="relative">
        <Translate size={22} />
        <span className="absolute -bottom-1.5 -right-2 rounded-[5px] bg-ink px-[3px] text-[9px] font-bold leading-[13px] text-white">
          {LANGS.find((l) => l.id === lang)?.short}
        </span>
      </span>
      <span
        role="tooltip"
        className="pointer-events-none absolute left-full top-1/2 z-50 ml-2.5 -translate-x-1 -translate-y-1/2 whitespace-nowrap rounded-md bg-ink px-2.5 py-1.5 text-[11.5px] font-medium text-white opacity-0 shadow-lg transition duration-150 group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100"
      >
        {label}
      </span>
    </button>
  );
}
