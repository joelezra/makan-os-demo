import { defineCopy } from '@makan/station/kit';

const en = {
  title: 'Tally',
  total: 'Total',
  loading: 'Reading the tally',
} as const;

/** Every word the station screens show, in each station language: English is the shape the others must match (defineCopy), so a missing word fails tsc. */
export const copy = defineCopy({ en, ms: { ...en }, zh: { ...en } });
