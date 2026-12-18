/**
 * @makan/station/runtime: the station runtime with no UI, for a host that
 * runs a station in its own process (the CLI's emulator target, RATIONALE 2):
 * boot a station from its binding, and the demo shop's bindings.
 */
export { bootStation, type Station, type StationStart } from './boot.ts';
export { ORDER_POLL_MS, keepDayRunning } from './keep-day.ts';
export { DEMO_SHOP } from '../demo-shop.ts';
export type { StationBinding } from './binding.ts';
export { STATION_UNAVAILABLE, heldReplica, type HeldReplica, type Replica, type StationAnswer, type StationEvent, type StationExecutor } from './executor.ts';
export { PEER_BATCH, PEER_TICK_MS, keepPeersRunning, linkPeers, type PeerLink, type PeerStatus } from './peers.ts';
