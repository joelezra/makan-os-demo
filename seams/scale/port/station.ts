import { defineStationPort } from '@makan/contracts';
import { scale, scaleTraits, type ScaleAdapter } from './index.ts';

const offline: ScaleAdapter = { watch: () => () => undefined, reading: () => undefined, probe: () => Promise.resolve('disconnected'), emptiedSinceTaken: () => false, taken: () => undefined };

/** The scale on a station; offline, a scale that reads nothing, as one unplugged. */
export const stationPort = defineStationPort({
  seam: scale,
  traits: scaleTraits,
  offline,
});
