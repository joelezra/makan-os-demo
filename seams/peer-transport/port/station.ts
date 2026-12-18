import { defineStationPort } from '@makan/contracts';
import { peerTransport, peerTransportTraits, type PeerTransportAdapter } from './index.ts';

const offline: PeerTransportAdapter = { deliver: () => Promise.resolve({ status: 'unreachable' }), listen: () => () => undefined };

/** The shop LAN on a station; offline, no peer is reachable and none is heard. */
export const stationPort = defineStationPort({
  seam: peerTransport,
  traits: peerTransportTraits,
  offline,
});
