import { Instant } from '@makan/contracts';
import { heldEvents, type DemoHeld } from './kit/index.ts';
import type { Station } from './runtime/boot.ts';
import type { HeldReplica } from './runtime/executor.ts';

/**
 * Hold cloud events as if they came down from the cloud: on a station's
 * replica, or (`?cloud=emulated`) in the emulated cloud the kiosk syncs from,
 * at this station's outlet and open day when `atStationOutlet` (an
 * outlet setting): the demo panel's settings, and what a test says the cloud
 * already sent. Never a live outlet's: only the laptop app and tests hold one.
 */
export function holdOn(held: Pick<HeldReplica, 'hold' | 'last'>, station: Station) {
  return (specs: readonly DemoHeld[]): void => {
    const context = station.context();
    const day = context.businessDay ?? undefined;
    const at = Instant.parse(new Date().toISOString());
    held.hold(
      heldEvents(
        station.binding.groupId,
        at,
        2,
        specs.map((spec) => ({ event: spec.event, payload: spec.payload, ...(spec.atStationOutlet === true && day !== undefined && { outlet: { outletId: context.outletId, businessDay: day } }) })),
        held.last() + 1,
      ),
    );
  };
}
