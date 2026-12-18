import { declareFeature, defineFeature } from '@makan/contracts';
import { decider } from './decider.ts';

/**
 * Nightly reconciliation (fnb-pos docs/spec/nightly-reconcile.md). A library
 * for now: the pure comparison `reconcileDay`, with no commands, events or
 * records. The `day tallied` and `day reconciled` events, the cloud run and the
 * repair arrive as their own shape PR once the business day close and station
 * sync land.
 */
export const declared = declareFeature([], [])({
  name: 'reconciliation',
  pillar: 'POS',
  library: true,
  intent: "Checks each station's business day against the cloud's copy, the KDS and the settlement file, and names the exact gaps (fnb-pos docs/spec/nightly-reconcile.md).",
  commands: {},
  events: {},
});

export const manifest = defineFeature(declared, { decider, records: [], projections: [], processes: [], seams: [], consumes: [] });
