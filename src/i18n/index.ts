/**
 * Frontend localization store.
 *
 * English source text is the translation key. Missing entries fall back to the
 * source string:
 *
 * ```ts
 * t("File") // Uses the zh-CN entry, or returns "File" when absent.
 * ```
 *
 * Only translated entries belong in the zh-CN table. A new UI string can call
 * `t("...")` without a registration step. Changing the English source changes
 * the key, so the old translation becomes inactive.
 *
 * The host reports the effective startup language. Changing the language setting
 * requires a restart because plugins load their localization tables at startup.
 *
 * This is a module-level store rather than a React context because pure helper
 * modules also translate text. Components should use `useT` so they subscribe
 * to language changes. Non-component code uses `t`.
 *
 * The frontend fallback must remain `en`, matching the host fallback in
 * `src-tauri/src/lang.rs`.
 */

import { useSyncExternalStore } from "react";

import { middleTextTable } from "@/i18n/zh";

/** Matches the host fallback. Used only when the system language is unknown. */
const fallback = "en";

export type TranslationTable = Record<string, string>;

/** Translation tables. English is absent because source text is the fallback. */
const translationTables: Record<string, TranslationTable> = {
  "zh-CN": middleTextTable,
};

let current = fallback;
let devTranslations: TranslationTable | null = null;
let revision = 0;
const seenSources = new Set<string>();
const listenMany = new Set<() => void>();

function notify(): void {
  revision += 1;
  listenMany.forEach((listener) => listener());
}

/** Apply the language reported by the host during startup. */
export function setLanguage(language: string): void {
  if (language === current) return;
  current = language;
  notify();
}

/** Register a validated external language table and switch to it. */
export function applyLanguage(
  language: string,
  entries: TranslationTable,
): void {
  if (language !== fallback && language !== "zh-CN") {
    translationTables[language] = { ...entries };
  }
  if (language === current && translationTables[language] !== undefined) {
    notify();
    return;
  }
  setLanguage(language);
}

/** Register a host-provided language table without changing the active locale. */
export function registerLanguageTranslations(
  languageTag: string,
  entries: TranslationTable,
): void {
  if (languageTag === fallback || languageTag === "zh-CN") return;
  translationTables[languageTag] = { ...entries };
  if (languageTag === current) notify();
}

/** Current interface language. */
export function language(): string {
  return current;
}

/** Return the active locale table before a dev-language overlay is applied. */
export function currentInterfaceMessages(): TranslationTable {
  return translationTables[current] ?? {};
}

/** Enable or disable the in-memory dev overlay. */
export function setDevTranslations(entries: TranslationTable | null): void {
  if (entries === null && devTranslations === null) return;
  devTranslations = entries === null ? null : { ...entries };
  notify();
}

export function devLanguageActive(): boolean {
  return devTranslations !== null;
}

/** Resolve one source string through the active dev overlay and base locale. */
export function translationForSource(source: string): string {
  return (
    devTranslations?.[source] ??
    translationTables[current]?.[source] ??
    source
  );
}

/** Resolve one source string in the language pack a dev pack is based on. */
export function translationForSourceIn(
  languageTag: string,
  source: string,
): string {
  return translationTables[languageTag]?.[source] ?? source;
}

/**
 * Translate a source string. `{0}`, `{1}` and later values are placeholders.
 * Use distinct source strings when one source needs different translations.
 */
export function t(source: string, ...parameter: (string | number)[]): string {
  seenSources.add(source);
  const sentence = translationForSource(source);
  if (parameter.length === 0) return sentence;
  return sentence.replace(/\{(\d+)\}/g, (whole, i: string) => {
    const v = parameter[Number(i)];
    return v === undefined ? whole : String(v);
  });
}

function normalizedText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function translationPattern(template: string): RegExp {
  const pieces = template.split(/(\{\d+\})/g).map((piece) =>
    /^\{\d+\}$/.test(piece) ? "(.+?)" : escapeRegExp(piece),
  );
  return new RegExp(`^${pieces.join("")}$`);
}

/**
 * Find source strings whose currently rendered translation matches interface
 * text. Dynamic placeholders are accepted so status-bar counters remain
 * editable in development mode.
 */
export function findTranslationSources(displayText: string): string[] {
  const wanted = normalizedText(displayText);
  if (!wanted) return [];
  const variants = [wanted];
  const withoutAccelerator = wanted.replace(/\s+\([^()]{1,8}\)$/u, "").trim();
  if (withoutAccelerator && withoutAccelerator !== wanted) {
    variants.push(withoutAccelerator);
  }
  const patterns: string[] = [];
  for (const candidate of variants) {
    const exact: string[] = [];
    for (const source of seenSources) {
      const translated = normalizedText(translationForSource(source));
      if (translated === candidate) exact.push(source);
      else if (
        translated.includes("{") &&
        translationPattern(translated).test(candidate)
      ) {
        patterns.push(source);
      }
    }
    if (exact.length > 0) return exact;
  }
  return Array.from(new Set(patterns));
}

export function placeholderError(source: string, translated: string): string | null {
  const expected = Array.from(source.matchAll(/\{(\d+)\}/g), (match) => match[1]).sort();
  const actual = Array.from(translated.matchAll(/\{(\d+)\}/g), (match) => match[1]).sort();
  if (expected.join("\u0000") === actual.join("\u0000")) return null;
  return t(
    "Placeholders must match: {0}",
    expected.map((item) => `{${item}}`).join(", ") || t("none"),
  );
}

/**
 * Localize language-neutral untitled document names. The Unicode escape keeps
 * legacy host titles compatible while source remains ASCII.
 */
export function localizedDocumentTitle(title: string): string {
  const untitled = /^(?:Untitled|\u672a\u547d\u540d) (\d+)$/.exec(title);
  return untitled ? t("Untitled {0}", untitled[1] ?? "") : title;
}

function subscribeRead(f: () => void): () => void {
  listenMany.add(f);
  return () => listenMany.delete(f);
}

/** Component hook that subscribes to language changes and returns `t`. */
export function useT(): typeof t {
  useSyncExternalStore(subscribeRead, () => revision, () => revision);
  return t;
}

/**
 * Subscribe to the current language value for effects that rebuild language-
 * dependent state but do not render translated text.
 */
export function useLanguage(): string {
  return useSyncExternalStore(subscribeRead, language, language);
}
