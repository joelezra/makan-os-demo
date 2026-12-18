import { defineStationPort } from '@makan/contracts';
import { stationEventStore, stationEventStoreTraits, type StationEventStoreAdapter } from './index.ts';

const refused = () => Promise.reject(new Error('this station has no event store: its adapter did not start'));

const offline: StationEventStoreAdapter = {
  open: () => Promise.resolve({ status: 'opened' }),
  owner: () => Promise.resolve(null),
  ownStreams: () => Promise.resolve([]),
  append: refused,
  row: () => Promise.resolve(undefined),
  rows: () => Promise.resolve(new Map()),
  projectionView: () => Promise.resolve(null),
  rebuildProjections: () => Promise.resolve(),
  read: () => Promise.resolve([]),
  byCommand: () => Promise.resolve([]),
  ingest: refused,
  readLocal: () => Promise.resolve([]),
  cursor: () => Promise.resolve(0),
  advance: refused,
  effectMarks: () => Promise.resolve(null),
  markEffect: refused,
  holdEffect: refused,
  floor: () => Promise.resolve(0),
  forgotten: () => Promise.resolve(0),
  forget: refused,
  holdCloud: refused,
  switchCloud: refused,
  readCloud: () => Promise.resolve([]),
  cloudCopies: () => Promise.resolve({ inUse: null, building: null }),
  binding: () => Promise.resolve(null),
  keepBinding: refused,
};

/**
 * The station event store on a station; offline, a store that holds nothing
 * and takes no write: the station boots on it to show why it is closed, and
 * sells nothing.
 */
export const stationPort = defineStationPort({
  seam: stationEventStore,
  traits: stationEventStoreTraits,
  offline,
});
