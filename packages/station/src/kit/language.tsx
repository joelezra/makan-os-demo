import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import type { Language } from '@makan/contracts/client';
import { fill, type CopyTable } from './copy.ts';
import { SHELL_WORDS, type ShellWord } from './words.ts';

const LanguageContext = createContext<{ readonly language: Language; readonly choose: (language: Language) => void }>({ language: 'en', choose: () => undefined });

/** The language a customer picked on this station; every screen and the frame read it. */
export function LanguageProvider({ initial = 'en', children }: { readonly initial?: Language; readonly children: ReactNode }) {
  const [language, choose] = useState<Language>(initial);
  return <LanguageContext.Provider value={{ language, choose }}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  return useContext(LanguageContext);
}

/** The shell's words in the chosen language. */
export function useShellWords(): (word: ShellWord) => string {
  const { language } = useLanguage();
  return (word) => SHELL_WORDS[language][word];
}

/** A screen's words in the chosen language, `{name}` holes filled from `values`. */
export function useCopy<K extends string>(table: CopyTable<K>): (word: K, values?: Readonly<Record<string, string | number>>) => string {
  const { language } = useLanguage();
  return useCallback((word: K, values?: Readonly<Record<string, string | number>>) => fill(table[language][word], values), [table, language]);
}

/**
 * The kiosk's pill order (Joel 2026-11-08: Malay in the middle). The station's
 * own order: contracts' LANGUAGES, which CRM's pages follow, stays as it is.
 */
export const STATION_LANGUAGES: readonly Language[] = ['en', 'ms', 'zh'];
