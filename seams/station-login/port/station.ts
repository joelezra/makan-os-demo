import { defineStationPort } from '@makan/contracts';
import { stationLogin, stationLoginTraits, type StationLoginAdapter } from './index.ts';

const offline: StationLoginAdapter = { read: () => Promise.resolve(null), keep: () => Promise.reject(new Error('this station keeps no login: its adapter did not start')) };

/** Where a station keeps its login; offline, none is kept and none can be. */
export const stationPort = defineStationPort({
  seam: stationLogin,
  traits: stationLoginTraits,
  offline,
});
