import { declareFeature, defineFeature } from '@makan/contracts';
import { decider } from './decider.ts';

/**
 * Money is a library behind a domain entry, with no commands, events or
 * records (docs/design/2026-11-06-pos-architecture/RATIONALE.md 3.3, the `money` row; named money-engine because F04 reads a common word in every literal): one
 * owner of the money rules, read by the features that issue bills.
 */
export const declared = declareFeature([], [])({
  name: 'money-engine',
  pillar: 'POS',
  library: true,
  intent: 'The money rules of a bill (fnb-pos ADR 0002, docs/spec/money-engine.md): line amounts, discounts, service charge, tax, bill rounding, cashback and refunds, in integer sen.',
  commands: {},
  events: {},
});

export const manifest = defineFeature(declared, { decider, records: [], projections: [], processes: [], seams: [], consumes: [] });
