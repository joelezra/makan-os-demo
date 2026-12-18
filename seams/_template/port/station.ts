import { defineStationPort } from '@makan/contracts';
import { template, templateTraits, type TemplateAdapter } from './index.ts';

const offline: TemplateAdapter = { send: () => Promise.resolve('offline'), probe: () => Promise.resolve('disconnected') };

/** This seam on a station (packages/station composes it, ports.gen.ts); offline, what the station holds when the adapter its binding picks cannot start: hardware that is not there, never hardware that works. */
export const stationPort = defineStationPort({
  seam: template,
  traits: templateTraits,
  offline,
});
