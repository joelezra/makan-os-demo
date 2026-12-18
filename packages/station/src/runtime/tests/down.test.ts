import { describe, expect, it } from 'vitest';
import { Instant } from '@makan/contracts';
import { registry } from '@makan/domain';
import { DEMO_SHOP } from '../../demo-shop.ts';
import { bootStation } from '../boot.ts';

/**
 * Station sync (fnb-pos docs/spec/station-sync.md 1.2): the cloud sends a
 * station only the kinds features list as down, so a station never folds a
 * cloud kind that cannot arrive. A projection or a day step that would read
 * one fails loudly, naming the kind, instead of showing a kiosk that waits
 * for data forever.
 */
const u1 = DEMO_SHOP['u1'];
if (u1 === undefined) throw new Error('the demo shop has u1');
const at = () => Instant.parse('2026-11-07T12:00:00+08:00');
const down = new Set(registry.downKinds().map((sent) => sent.event.kind));

describe('what a station folds from the cloud', () => {
  it('refuses to read a projection that consumes a cloud kind no feature sends down, naming the kind', async () => {
    const stranded = registry.projections().find((projection) => projection.consumes.some((kind) => !kind.traits.stationRaised && !down.has(kind.kind)));
    if (stranded === undefined) throw new Error('every projection reads only down kinds: pick a fixture instead');
    const missing = stranded.consumes.find((kind) => !kind.traits.stationRaised && !down.has(kind.kind));
    const station = await bootStation(u1, { clock: at });
    await expect(station.executor.rows(stranded)).rejects.toThrow(`'${missing?.kind ?? ''}'`);
    await expect(station.executor.rows(stranded)).rejects.toThrow(/no feature sends down/);
  });

  it('refuses to boot when the day steps read orders of a kind no feature sends down', async () => {
    const order = registry.features.flatMap((feature) => Object.values(feature.events)).find((kind) => !kind.traits.stationRaised && !down.has(kind.kind));
    if (order === undefined) throw new Error('every cloud kind is down: pick a fixture instead');
    const boot = bootStation(u1, {
      clock: at,
      registry: (generated) => {
        const join = generated.stationDay();
        return join === undefined ? generated : { ...generated, stationDay: () => ({ ...join, orders: [...join.orders, order] }) };
      },
    });
    await expect(boot).rejects.toThrow(`'${order.kind}'`);
  });

  it("reads every projection the kiosk's sale and day need: they consume only down or station-raised kinds", async () => {
    const station = await bootStation(u1, { clock: at });
    const sells = registry.projections().filter((projection) => projection.consumes.every((kind) => kind.traits.stationRaised || down.has(kind.kind)));
    expect(sells.length).toBeGreaterThan(0);
    for (const projection of sells) await expect(station.executor.rows(projection)).resolves.toBeInstanceOf(Map);
  });
});
