import { LANGUAGES, type Language } from '@makan/contracts/client';

/**
 * Which language a page is in: the one choice every strings object is
 * picked by. Apart from the words themselves (strings.ts), so the ordering
 * site's entry (kit/site) picks its language without the staff kit's words.
 */

/** The languages a page is written in (@makan/contracts/client: a command that records one takes the same union). */
export const LOCALES = LANGUAGES;
export type Locale = Language;

/** Each language's own name: what the language menu lists. */
export const LANGUAGE_NAMES: Readonly<Record<Locale, string>> = { en: 'English', zh: '中文', ms: 'Bahasa Melayu' };

/** Each language as the menu's button shows it when in force: short enough for a phone's brand band. */
export const LANGUAGE_SHORT: Readonly<Record<Locale, string>> = { en: 'EN', zh: '中文', ms: 'BM' };

/** Where this device keeps an explicit choice of language. */
const SAVED = 'makan.locale';

const isLocale = (value: unknown): value is Locale => LOCALES.some((one) => one === value);

function saved(): Locale | null {
  try {
    const value = localStorage.getItem(SAVED);
    return isLocale(value) ? value : null;
  } catch {
    return null;
  }
}

/** The page language a browser's language reads as: Chinese of any script or region reads zh, Malay ms, anything else en. */
function ofBrowser(language: string): Locale {
  const primary = language.toLowerCase().split('-')[0];
  return primary === 'zh' ? 'zh' : primary === 'ms' ? 'ms' : 'en';
}

/** The choice saved on this device, else the page's `?lang=`, else the browser's language, else en. */
function resolve(): Locale {
  if (typeof window === 'undefined') return 'en';
  const asked = new URLSearchParams(location.search).get('lang');
  return saved() ?? (isLocale(asked) ? asked : null) ?? ofBrowser(navigator.language);
}

let inForce: Locale | undefined;

/** The locale in force, read once per page load: every strings object is picked at module load, so switching reloads the page (switchLocale). */
export function locale(): Locale {
  inForce ??= resolve();
  return inForce;
}

/** The `<html lang>` of the locale in force: zh is written in Simplified Chinese. */
export function htmlLang(): string {
  return locale() === 'zh' ? 'zh-Hans' : locale();
}

/**
 * Saves the choice on this device and reloads in it. Saved, the page's
 * `?lang=` is dropped (the choice outranks it); when the device keeps
 * nothing (a private window), `?lang=` carries the choice instead.
 */
export function switchLocale(to: Locale): void {
  const url = new URL(location.href);
  try {
    localStorage.setItem(SAVED, to);
    url.searchParams.delete('lang');
  } catch {
    url.searchParams.set('lang', to);
  }
  if (url.href === location.href) location.reload();
  else location.replace(url.href);
}

/** Picks the strings of the locale in force from one object per locale: a feature's strings.ts ends with `byLocale({ en, zh, ms })`. */
export function byLocale<S>(strings: Readonly<Record<Locale, S>>): S {
  return strings[locale()];
}
