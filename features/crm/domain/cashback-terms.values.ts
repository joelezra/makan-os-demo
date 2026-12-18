import type { Language } from '@makan/contracts/client';

/**
 * The group's cashback terms as the member reads them (crm settings
 * `cashbackTerms`, set by `set cashback terms`): a short summary behind the
 * cashback (i) on the member card, and the full numbered terms with a closing
 * line on a public page of their own, with the date they were last updated.
 * English is required; Malay and Chinese, when the group sets them, are read
 * in their page, else the English is (Joel, 2026-11-11: English for every
 * language at launch, the client's checked translations later).
 */

/** How long and how many: a summary of a few lines, the terms of up to twenty points, a line as long as a voucher's term line. */
export const CASHBACK_TERMS = { titleLength: 120, summaryLines: 6, points: 20, lineLength: 400 } as const;

/** The marker around a bold run inside a line: `Valid for **365 days**.` The only markup a line holds. */
const BOLD = '**';

/** One language's terms as the group set them. */
export interface CashbackTermsText<L extends string = string> {
  readonly title: string;
  readonly summary: readonly L[];
  readonly points: readonly L[];
  readonly closing?: string | undefined;
}

/** The terms in every language the group set: English always, Malay and Chinese when it set them. */
export interface CashbackTermsSet<L extends string = string> {
  readonly updatedOn: string;
  readonly en: CashbackTermsText<L>;
  readonly ms?: CashbackTermsText<L> | undefined;
  readonly zh?: CashbackTermsText<L> | undefined;
}

/** A run of a line, plain or bold. */
export interface TextRun {
  readonly text: string;
  readonly bold: boolean;
}

/** A line split at each `**` into its plain and bold runs, empty runs dropped. */
export function boldRuns(line: string): readonly TextRun[] {
  return line
    .split(BOLD)
    .map((text, at) => ({ text, bold: at % 2 === 1 }))
    .filter((run) => run.text !== '');
}

/** Whether every bold run in the line closes: an even number of `**`. */
export const boldCloses = (line: string): boolean => (line.split(BOLD).length - 1) % 2 === 0;

/** The terms a page in `language` shows, with the date they were last updated: its own when the group set them, else the English; null when the group set none. */
export function cashbackTermsIn<L extends string>(terms: CashbackTermsSet<L> | null | undefined, language: Language): (CashbackTermsText<L> & { readonly updatedOn: string }) | null {
  if (terms == null) return null;
  const text = (language === 'en' ? undefined : terms[language]) ?? terms.en;
  return { updatedOn: terms.updatedOn, ...text };
}
