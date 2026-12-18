// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { registry } from '@makan/domain';
import { DEMO_SHOP } from '../demo-shop.ts';
import { sampleData, sampleMedia } from '../sample.ts';
import { renderKiosk, type RenderedKiosk } from '../testing.tsx';

let kiosk: RenderedKiosk | undefined;
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
});

/** The kinds the cloud sends down to stations (station-sync.md 1.2): the only cloud kinds a station holds. */
const down = new Set(registry.downKinds().map((sent) => sent.event.kind));
/** The projections a station folds from the cloud's events (the menu, an outlet's settings): where the features' sample data shows. */
const cloudFed = registry.projections().filter((projection) => projection.consumes.some((kind) => !kind.traits.stationRaised) && projection.consumes.every((kind) => kind.traits.stationRaised || down.has(kind.kind)));

/** How many rows each cloud-fed projection shows on this kiosk, by projection name. */
async function rowCounts(shown: RenderedKiosk): Promise<Readonly<Record<string, number>>> {
  return Object.fromEntries(await Promise.all(cloudFed.map(async (projection) => [projection.name, (await shown.station.executor.rows(projection)).size] as const)));
}

/** The sample data (the sample menu at its sample tariffs) is a test outlet's only: a live kiosk prices from the client's menu, never from it. */
describe('the sample data', () => {
  it('holds only kinds the cloud sends down, so a synced kiosk shows what the sample showed', () => {
    const u1 = DEMO_SHOP['u1'];
    if (u1 === undefined) throw new Error('the demo shop has u1');
    const held = sampleData(u1);
    expect(held.length).toBeGreaterThan(0);
    for (const event of held) expect(down.has(event.kind), event.kind).toBe(true);
  });

  it('a kiosk bound to a test outlet shows the sample menu', async () => {
    kiosk = await renderKiosk();
    expect(cloudFed.length).toBeGreaterThan(0);
    expect(Object.values(await rowCounts(kiosk)).some((count) => count > 0)).toBe(true);
  });

  it('a kiosk bound to a live outlet shows no sample row in any view', async () => {
    const u1 = DEMO_SHOP['u1'];
    if (u1 === undefined) throw new Error('the demo shop has u1');
    kiosk = await renderKiosk({ ...u1, trading: { mode: 'live' } });
    expect(await rowCounts(kiosk)).toEqual(Object.fromEntries(cloudFed.map((projection) => [projection.name, 0])));
  });

  it("a kiosk bound to a test outlet shows the sample menu's photos on every soup, and the picked soup's photo in the bowl's sheet", async () => {
    kiosk = await renderKiosk();
    const shown = kiosk;
    await shown.press('start');
    await shown.press('dining-dine-in');
    // Every soup of the sample menu carries Kampong Mala's photo; nothing shows a placeholder.
    expect(shown.testIDs('photo-image')).toHaveLength(4);
    expect(shown.testIDs('photo-placeholder')).toHaveLength(0);
    const [mala] = shown.testIDs('base-');
    if (mala === undefined) throw new Error('the sample menu has no base');
    // The picked soup's photo heads the bowl's sheet.
    await shown.press(mala);
    expect(shown.testIDs('photo-image')).toHaveLength(5);
    expect(shown.testIDs('photo-placeholder')).toHaveLength(0);
    // So does every snack and every beverage, behind its category.
    await shown.press('rail-snacks');
    expect(shown.testIDs('photo-image')).toHaveLength(3);
    await shown.press('rail-drinks');
    expect(shown.testIDs('photo-image')).toHaveLength(5);
    expect(shown.testIDs('photo-placeholder')).toHaveLength(0);
  });

  it('a kiosk bound to a live outlet holds no sample photo', () => {
    const u1 = DEMO_SHOP['u1'];
    if (u1 === undefined) throw new Error('the demo shop has u1');
    expect(Object.keys(sampleMedia(u1)).length).toBe(10);
    expect(sampleMedia({ ...u1, trading: { mode: 'live' } })).toEqual({});
  });
});
