import { describe, expect, it } from 'vitest';
import { registry } from '@makan/domain';
import { manifests } from '../features.gen.ts';

/**
 * The registry is what the cloud runtime, the CLI and the tools read to
 * learn what exists, so it holds every generated manifest, and every kind
 * of each resolves to its feature.
 */
/** Station sync (fnb-pos docs/spec/station-sync.md 1.2): member data never goes down to a kiosk. */
describe('down kinds', () => {
  it('sends something down to stations: the settings, day orders and menu a kiosk sells from', () => {
    expect(registry.downKinds().length).toBeGreaterThan(0);
  });

  it('sends nothing down from a feature that holds member identities (a member pass)', () => {
    const holders = registry.features.filter((feature) => feature.memberPass !== undefined);
    expect(holders.length).toBeGreaterThan(0);
    for (const feature of holders) expect(feature.toStations ?? []).toEqual([]);
  });
});

/**
 * Media slots (kit/media.ts): a single slot is only of use when one feature
 * sets it. buildRegistry does not demand a setter, so a test registry of one
 * feature still builds; the composed registry the cloud serves must have one.
 */
describe('single media slots', () => {
  it('has single slots, every one set by the one feature that declares mediaSlots, with a command it owns that takes the slot', () => {
    expect(registry.singleSlots().length).toBeGreaterThan(0);
    const setter = registry.mediaSlots();
    expect(setter).toBeDefined();
    const owner = registry.commandKind(setter?.set.kind ?? '');
    expect(owner?.feature.mediaSlots).toBe(setter);
    for (const { feature, slot } of registry.singleSlots()) expect(owner?.command.schema.safeParse({ feature, slot, mediaId: null }).success, `${feature}/${slot}`).toBe(true);
  });
});

describe('registry', () => {
  it('holds every feature folder, in folder order', () => {
    expect(registry.features).toEqual(manifests);
    expect(registry.features.length).toBeGreaterThan(0);
  });

  it('resolves each command, event, projection and process kind to its feature, and lists each seam once', () => {
    for (const feature of registry.features) {
      for (const kind of Object.keys(feature.commands)) expect(registry.commandKind(kind)?.feature).toBe(feature);
      for (const event of Object.values(feature.events)) expect(registry.eventKind(event.kind, event.kindVersion)?.event).toBe(event);
      for (const projection of feature.projections) expect(registry.projection(feature.name, projection.name)).toBe(projection);
      for (const process of feature.processes) if (process.seam !== null) expect(registry.seams()).toContain(process.seam);
    }
    expect(new Set(registry.seams()).size).toBe(registry.seams().length);
  });

  it("every command has a handler in its feature's decider", () => {
    for (const feature of registry.features) expect(Object.keys(feature.decider).sort()).toEqual(Object.keys(feature.commands).sort());
  });
});
