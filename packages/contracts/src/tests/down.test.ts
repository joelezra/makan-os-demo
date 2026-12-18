import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { GROUP_KIND, MediaId, OUTLET_KIND, OutletId, RecordId, STATION_KIND, accept, buildRegistry, declareFeature, defineCommand, defineEvent, defineFeature, deciderFor, down, type AnyFeature } from '../index.ts';
import { storedEvent } from '@makan/contracts/testing';

/**
 * Station sync (fnb-pos docs/spec/station-sync.md 1.2): a feature lists the
 * kinds the cloud sends down to stations; nothing else ever leaves the cloud
 * for a station, and an outlet's kiosk gets only what is its outlet's.
 */

const groupId = '0192a1b2-0000-7000-8000-000000000001';
const here = OutletId.parse('0192a1b2-0000-7000-8000-0000000de301');
const there = OutletId.parse('0192a1b2-0000-7000-8000-0000000de302');
const day = { date: '2026-11-17', timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 };

const PriceSet = defineEvent({ kind: 'price set', version: 1, intent: 'The menu price, for every outlet.', payload: z.object({ itemId: RecordId }), traits: GROUP_KIND });
const ShopNamed = defineEvent({ kind: 'shop named', version: 1, intent: 'One outlet named, a group kind.', payload: z.object({ outletId: OutletId }), traits: GROUP_KIND });
const PictureSet = defineEvent({ kind: 'picture set', version: 1, intent: 'A public picture, or none.', payload: z.object({ itemId: RecordId, image: MediaId.nullable() }), traits: GROUP_KIND });
const UnitSet = defineEvent({ kind: 'unit set', version: 1, intent: "An outlet's setting.", payload: z.object({ grams: z.number() }), traits: OUTLET_KIND });
const Secret = defineEvent({ kind: 'secret kept', version: 1, intent: 'Never for a station.', payload: z.object({ itemId: RecordId }), traits: GROUP_KIND });
const Sold = defineEvent({ kind: 'sold here', version: 1, intent: 'A station raised it.', payload: z.object({ itemId: RecordId }), traits: STATION_KIND });
const Touch = defineCommand({ kind: 'touch', intent: 'Nothing.', actorKinds: ['staff'], schema: z.object({}) });

const declared = declareFeature([Touch] as const, [PriceSet, ShopNamed, UnitSet, Secret, Sold, PictureSet] as const)({
  name: 'shop',
  pillar: 'none',
  intent: 'A fixture.',
  commands: { touch: { command: Touch, emits: [], refuses: [] } },
  events: { 'price set': PriceSet, 'shop named': ShopNamed, 'unit set': UnitSet, 'secret kept': Secret, 'sold here': Sold, 'picture set': PictureSet },
});
const { on, define } = deciderFor<typeof declared>();
const parts = { decider: define({ touch: on('touch', { load: () => ({}), decide: () => accept([]) }) }), records: [], projections: [], processes: [], seams: [], consumes: [] } as const;
const shop = defineFeature(declared, { ...parts, toStations: [down(PriceSet), down(ShopNamed, { outletOf: (payload) => payload.outletId }), down(UnitSet), down(PictureSet, { photo: (payload) => (payload.image === null ? null : { slot: 'pictures', mediaId: payload.image }) })] });

const item = '0192a1b2-0000-7000-8000-00000000a001';
const at = (kind: Parameters<typeof storedEvent>[0], payload: unknown, outlet?: OutletId) => storedEvent(kind, payload, { groupId, sequence: 1, ...(outlet !== undefined && { outlet: { outletId: outlet, businessDay: day } }) });

describe('down kinds: what the cloud sends to stations', () => {
  const registry = buildRegistry([shop]);

  it('lists the kinds every feature sends down, and no other', () => {
    expect(registry.downKinds().map((kind) => kind.event.kind)).toEqual(['price set', 'shop named', 'unit set', 'picture set']);
  });

  it("sends a group kind to every outlet, a group kind about one outlet only to that outlet, and an outlet kind only to its own outlet", () => {
    expect(registry.goesDown(at(PriceSet, { itemId: item }), here)).toBe(true);
    expect(registry.goesDown(at(ShopNamed, { outletId: here }), here)).toBe(true);
    expect(registry.goesDown(at(ShopNamed, { outletId: there }), here)).toBe(false);
    expect(registry.goesDown(at(UnitSet, { grams: 50 }, here), here)).toBe(true);
    expect(registry.goesDown(at(UnitSet, { grams: 50 }, there), here)).toBe(false);
  });

  it('names the photo a down event points at, so a kiosk can keep it: the feature, its public slot and the media id, or none', () => {
    const image = MediaId.parse('0192a1b2-0000-7000-8000-000000001801.jpg');
    expect(registry.photoOf(at(PictureSet, { itemId: item, image }))).toEqual({ feature: 'shop', slot: 'pictures', mediaId: image });
    expect(registry.photoOf(at(PictureSet, { itemId: item, image: null }))).toBeNull();
    expect(registry.photoOf(at(PriceSet, { itemId: item }))).toBeNull();
  });

  it('never sends a kind no feature lists', () => {
    expect(registry.goesDown(at(Secret, { itemId: item }), here)).toBe(false);
  });

  it("refuses to build when a feature sends down a kind it does not own, a kind a station raises, or names an outlet field on an outlet kind", () => {
    const borrowed: AnyFeature = { ...shop, name: 'other', commands: {}, events: {}, decider: {}, toStations: [down(PriceSet)] };
    expect(() => buildRegistry([shop, borrowed])).toThrow(/other: sends down 'price set', a kind it does not own/);
    expect(() => buildRegistry([{ ...shop, toStations: [down(Sold)] }])).toThrow(/shop: sends down 'sold here', a kind a station raises/);
    expect(() => buildRegistry([{ ...shop, toStations: [down(UnitSet, { outletOf: () => here })] }])).toThrow(/shop: 'unit set' is outlet-scoped: its envelope names the outlet/);
  });
});
