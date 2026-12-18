import type { Language } from '@makan/contracts/client';

/** A screen's words in every kiosk language: the same keys in each (a missing one fails tsc). */
export type CopyTable<K extends string> = { readonly [L in Language]: { readonly [W in K]: string } };

/** Define a copy table: English is the shape every other language must match. */
export function defineCopy<const E extends Readonly<Record<string, string>>>(table: { readonly en: E } & { readonly [L in Exclude<Language, 'en'>]: { readonly [W in keyof E]: string } }): CopyTable<Extract<keyof E, string>> {
  return table;
}

/** A word with its `{name}` holes filled. */
export function fill(text: string, values: Readonly<Record<string, string | number>> = {}): string {
  return text.replace(/\{(\w+)\}/g, (hole, name: string) => {
    const value = values[name];
    return value === undefined ? hole : String(value);
  });
}
