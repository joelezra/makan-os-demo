import { defineStationPort } from '@makan/contracts';
import { scanner, scannerTraits, type ScannerAdapter } from './index.ts';

const offline: ScannerAdapter = { watch: () => () => undefined, probe: () => Promise.resolve('disconnected') };

/** The scanner on a station; offline, a scanner that reads no code. */
export const stationPort = defineStationPort({
  seam: scanner,
  traits: scannerTraits,
  offline,
});
