import { Instant, type StationId } from '@makan/contracts';
import { emulators } from '@makan/emulators';
import { DEMO_SHOP } from './demo-shop.ts';
import { bootStation, type Station } from './runtime/boot.ts';
import type { Replica, StationAnswer } from './runtime/executor.ts';
import { keepPeersRunning, linkPeers, type PeerLink } from './runtime/peers.ts';

/** How many delivery rounds settle the emulated LAN: each round every station sends to every peer; a LAN that never settles is a bug. */
const SETTLE_ROUNDS = 20;

/**
 * The demo shop's shop LAN inside one page (the laptop browser, a test): this
 * station and the demo shop stations named in `peers`, each booted on its own
 * emulated event store, every one on this station's emulated peer transport,
 * linked and delivering every second as the outlet's tablets do. A screen
 * that needs another station's events (the KDS takes the orders a kiosk
 * sends) gets them through the same peer delivery and ingest as at the
 * outlet, never a short cut. Test outlets only: the caller boots it only
 * when every seam runs on its emulator.
 */
export interface DemoLan {
  /** Run a command on a peer station as its own device, then settle the LAN so every station holds what it made. */
  readonly run: (station: string, kind: string, body: unknown) => Promise<StationAnswer>;
  /** Deliver until no station has anything new for a peer. */
  readonly settle: () => Promise<void>;
  readonly stop: () => void;
}

export async function joinDemoLan(self: Station, peers: readonly string[], start: { readonly replica?: Replica } = {}): Promise<DemoLan> {
  const transport = self.devices['peer transport'];
  const clock = () => Instant.parse(new Date().toISOString());
  const booted = new Map<string, Station>();
  for (const id of peers) {
    const binding = DEMO_SHOP[id];
    if (binding === undefined) throw new Error(`the demo shop has no station ${id}`);
    if (binding.trading.mode !== 'test') throw new Error(`the demo LAN runs on a test outlet only, and ${id} is not one`);
    booted.set(id, await bootStation(binding, { devices: { ...emulators(), 'peer transport': transport }, ...(start.replica !== undefined && { replica: start.replica }) }));
  }
  const everyone: readonly Station[] = [self, ...booted.values()];
  const ids = everyone.map((station) => station.binding.stationId);
  const links: readonly { readonly station: Station; readonly link: PeerLink }[] = everyone.map((station) => ({
    station,
    link: linkPeers({
      self: station.binding.stationId,
      peers: () => ids.filter((id): id is StationId => id !== station.binding.stationId),
      store: station.store,
      transport,
      executor: station.executor,
      clock,
    }),
  }));
  const settle = async () => {
    for (let round = 0; round < SETTLE_ROUNDS; round += 1) {
      let moved = false;
      for (const { link } of links) if ((await link.deliverOnce()).some((status) => status.moved)) moved = true;
      if (!moved) return;
    }
    throw new Error(`the demo LAN did not settle in ${String(SETTLE_ROUNDS)} rounds`);
  };
  const stops = links.map(({ station, link }) => keepPeersRunning({ link, executor: station.executor }));
  return {
    run: async (id, kind, body) => {
      const station = booted.get(id);
      if (station === undefined) throw new Error(`the demo LAN has no station ${id}`);
      const answer = await station.executor.execute(kind, body, { kind: 'device', stationId: station.binding.stationId });
      await settle();
      return answer;
    },
    settle,
    stop: () => {
      for (const stop of stops) stop();
      for (const { link } of links) link.stop();
    },
  };
}
