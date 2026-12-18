import { defineStationPort } from '@makan/contracts';
import { printer, printerTraits, type PrinterAdapter } from './index.ts';

const offline: PrinterAdapter = { answers: ['offline'], print: () => Promise.resolve('offline'), probe: () => Promise.resolve('offline') };

/** The printer on a station; offline, a printer that prints nothing and says it is offline. */
export const stationPort = defineStationPort({
  seam: printer,
  traits: printerTraits,
  offline,
});
