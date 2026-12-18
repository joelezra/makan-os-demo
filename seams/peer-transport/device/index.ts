import { defineAdapters, realAdapter, unavailable, type Unavailable } from '@makan/contracts';
import { peerTransport, type PeerTransportAdapter } from '../port/index.ts';
import { LanSettings } from './settings.ts';

/**
 * The shop LAN on a station: `lan`, a binding's pick for the peer transport
 * on a live outlet (F16), so no station there runs the emulated LAN.
 * packages/station composes this part (its generated src/seams.gen.ts). It
 * reads its peers, its port and the outlet's LAN key from the binding
 * (settings.ts) and runs over a PeerLine (line.ts). Neither the line nor the
 * adapter over it is built yet (#282), so every build answers a problem and
 * the station opens no sales on it.
 */
export const device = defineAdapters(peerTransport, {
  lan: realAdapter({ env: LanSettings, build: (): PeerTransportAdapter | Unavailable => unavailable(`the ${peerTransport.name} runs lan, which needs the station Android build and its LAN module (#282)`) }),
});
