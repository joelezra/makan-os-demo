import { declareFeature, defineFeature } from '@makan/contracts';
import { decider } from './decider.ts';

/**
 * Offline sync (fnb-pos docs/spec/mvp.md, the offline guarantee): a station
 * sells on what it holds without internet, and its sales reach the cloud
 * exactly once when it is back. The upload itself is kind-neutral and lives
 * in the station runtime, the cloud-link seam and the cloud's ingest; this
 * feature holds the station sync journeys (`offline-sync.*`) and the recipes
 * that prove them. It owns no command or event yet.
 */
export const declared = declareFeature([], [])({
  name: 'offline-sync',
  pillar: 'none',
  intent: "A station keeps selling on what it holds without internet, and its sales reach the office exactly once when it is back.",
  commands: {},
  events: {},
});

export const manifest = defineFeature(declared, { decider, records: [], projections: [], processes: [], seams: [], consumes: [] });
