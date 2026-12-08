"use client";

/**
 * The app's language: English or Korean, picked with the switch on the rail or in Settings.
 *
 * Screens write their words in English and pass them through `t()`; in Korean, `t()` looks the words up
 * in the Korean dictionary (lib/ko) and falls back to the English when there's no entry yet. Words with a
 * changing part use a placeholder: t("Answer these {n}", { n: 3 }). Text the server or the AI writes
 * (task notes, the lead's fixed headings) goes through `tText()`, which also knows a few patterns.
 *
 * The pick is kept in this browser (and its frames, the embedded bot pages) and on the server, which
 * tells the AI to write in the same language (backend owner_lang.py).
 */

import { useCallback, useSyncExternalStore } from "react";
import { KO, KO_PATTERNS } from "./ko";

export type Lang = "en" | "ko";
export const LANGS: { id: Lang; label: string; short: string }[] = [
  { id: "en", label: "English", short: "EN" },
  { id: "ko", label: "한국어", short: "한" },
];

const KEY = "stackee:lang";
const EVENT = "stackee:lang";

export function currentLang(): Lang {
  if (typeof window === "undefined") return "en";
  try {
    return window.localStorage.getItem(KEY) === "ko" ? "ko" : "en";
  } catch {
    return "en";
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange); // another tab, or the page around an embedded one
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** The language now (English on the server, then this browser's pick once the page is running). */
export function useLang(): Lang {
  return useSyncExternalStore(subscribe, currentLang, () => "en");
}

type Vars = Record<string, string | number>;

function fill(text: string, vars?: Vars) {
  return vars ? text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole)) : text;
}

export function translate(lang: Lang, text: string, vars?: Vars): string {
  return fill(lang === "ko" ? (KO[text] ?? text) : text, vars);
}

/** Text from the server or the AI: a whole entry if there is one, else its known patterns. */
export function translateText(lang: Lang, text: string): string {
  if (lang !== "ko" || !text) return text;
  if (KO[text]) return KO[text];
  let out = text;
  for (const [pattern, korean] of KO_PATTERNS) out = out.replace(pattern, korean);
  return out;
}

/** `t` for a component: re-renders it when the language changes. */
export function useT() {
  const lang = useLang();
  return useCallback((text: string, vars?: Vars) => translate(lang, text, vars), [lang]);
}

/** `tText` for a component: for words the server or the AI wrote. */
export function useTText() {
  const lang = useLang();
  return useCallback((text: string) => translateText(lang, text), [lang]);
}

/** Outside a component (labels in a list built once, messages in plain functions): the language now. */
export const tr = (text: string, vars?: Vars) => translate(currentLang(), text, vars);

/** Switches the language here, in every frame of this browser, and on the server (for the AI). */
export function setLang(lang: Lang, { remote = true } = {}) {
  try {
    window.localStorage.setItem(KEY, lang);
  } catch {
    // Private mode: this page still switches.
  }
  document.documentElement.lang = lang;
  window.dispatchEvent(new Event(EVENT));
  if (remote) {
    import("./api").then(({ api }) => api.setLanguage(lang)).catch(() => undefined);
  }
}
