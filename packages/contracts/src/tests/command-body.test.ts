import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { GROUP_KIND, MOST_COMMAND_BODY_BYTES, OutletId, RecordId, accept, buildRegistry, declareFeature, deciderFor, defineCommand, defineEvent, defineFeature, type ActorKind } from '../index.ts';
import { COUNTER_GATE, OUTLET_ID_GATE, SHARED_GATE } from '../staff-access.ts';

/**
 * `maxBodyBytes`: a command that takes a whole import file in one request
 * declares the most bytes its body holds, past the cloud's 64 KB for every
 * other route. Only a command no public caller may issue declares one (staff,
 * supervised, system: never a customer, a member or a device), its caller is
 * authorised without its body (its outlet is not in it), and no command goes
 * past the kit's ceiling. The registry holds a command that reached it past
 * defineCommand to the same.
 */
const KB = 1024;

/** defineCommand as a cast that got past the types would call it. */
const declare = defineCommand as unknown as (spec: object) => { readonly maxBodyBytes?: number };
const importSpec = (actorKinds: readonly string[], maxBodyBytes: number, more: object = {}) => ({ kind: 'sample big command', intent: 'x', actorKinds, maxBodyBytes, schema: z.object({ outletId: OutletId.optional() }), ...more });

describe('a command that declares the most bytes its body holds', () => {
  it('is refused at declaration when a public caller may issue it: a customer, a member or a device', () => {
    for (const kind of ['customer', 'member', 'device']) {
      expect(() => declare(importSpec([kind], 256 * KB)), kind).toThrow(new RegExp(`sample big command.*${kind}`));
      expect(() => declare(importSpec(['staff', kind], 256 * KB)), `staff and ${kind}`).toThrow(new RegExp(`sample big command.*${kind}`));
    }
  });

  it('is declared by a command only staff, a supervised agent or the system issue', () => {
    for (const actorKinds of [['staff'], ['supervised'], ['system'], ['staff', 'supervised', 'system']]) {
      expect(declare(importSpec(actorKinds, 256 * KB)).maxBodyBytes, actorKinds.join()).toBe(256 * KB);
    }
  });

  it('is refused at declaration when its outlet is in its body, which no gate can read before the body is', () => {
    expect(() => declare(importSpec(['staff'], 256 * KB, { staff: OUTLET_ID_GATE }))).toThrow(/sample big command.*outlet.*body/);
    expect(declare(importSpec(['staff'], 256 * KB, { staff: COUNTER_GATE })).maxBodyBytes).toBe(256 * KB);
    expect(declare(importSpec(['staff'], 256 * KB, { staff: SHARED_GATE })).maxBodyBytes).toBe(256 * KB);
  });

  it('is refused past the kit ceiling, and for a size that is not a positive whole number of bytes', () => {
    for (const size of [MOST_COMMAND_BODY_BYTES + 1, 0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => declare(importSpec(['staff'], size)), String(size)).toThrow(/sample big command.*maxBodyBytes/);
    }
  });

  it('keeps a declared size from 1 byte to the ceiling on the kind, and a kind that declares none carries none', () => {
    expect(defineCommand({ kind: 'sample big command', intent: 'x', actorKinds: ['staff'], maxBodyBytes: 256 * KB, schema: z.object({}) }).maxBodyBytes).toBe(256 * KB);
    expect(declare(importSpec(['staff'], 1)).maxBodyBytes).toBe(1);
    expect(declare(importSpec(['staff'], MOST_COMMAND_BODY_BYTES)).maxBodyBytes).toBe(MOST_COMMAND_BODY_BYTES);
    expect(Object.keys(defineCommand({ kind: 'count', intent: 'x', actorKinds: ['staff'], schema: z.object({}) }))).not.toContain('maxBodyBytes');
  });
});

const Imported = defineEvent({ kind: 'imported', version: 1, intent: 'x', payload: z.object({ importId: RecordId }), traits: GROUP_KIND });
const Import = defineCommand({ kind: 'import', intent: 'x', actorKinds: ['staff'], maxBodyBytes: 256 * KB, schema: z.object({ importId: RecordId, outletId: OutletId }) });
/** `Import` as a spread may change it: any actor kinds. */
type ImportKind = Omit<typeof Import, 'actorKinds'> & { readonly actorKinds: readonly ActorKind[] };

/** A feature whose one command is `command`, as a manifest spread from a valid one would hand it to the registry. */
function featureImporting(command: ImportKind) {
  const declared = declareFeature([command] as const, [Imported] as const)({ name: 'importer', pillar: 'none', intent: 'x', commands: { import: { command, emits: ['imported'], refuses: [] } }, events: { imported: Imported } });
  const { on, define } = deciderFor<typeof declared>();
  return defineFeature(declared, {
    decider: define({ import: on('import', { load: () => ({}), decide: (_state, issued) => accept([Imported.emit({ importId: issued.body.importId }, {})]) }) }),
    records: [],
    projections: [],
    processes: [],
    seams: [],
    consumes: [],
  });
}

describe('the registry, holding a declared body size that reached it past defineCommand', () => {
  it('builds on a command that declares a size defineCommand took', () => {
    expect(buildRegistry([featureImporting(Import)]).commandKind('import')?.command.maxBodyBytes).toBe(256 * KB);
  });

  it('refuses a spread command whose size is past the ceiling or no whole number of bytes', () => {
    for (const maxBodyBytes of [Number.POSITIVE_INFINITY, MOST_COMMAND_BODY_BYTES + 1, 0]) {
      expect(() => buildRegistry([featureImporting({ ...Import, maxBodyBytes })]), String(maxBodyBytes)).toThrow(/importer: 'import' declares maxBodyBytes/);
    }
  });

  it('refuses a spread command a public caller may issue, and one whose outlet is in its body', () => {
    expect(() => buildRegistry([featureImporting({ ...Import, actorKinds: ['staff', 'member'] })])).toThrow(/importer: 'import' declares maxBodyBytes.*member/);
    expect(() => buildRegistry([featureImporting({ ...Import, staff: OUTLET_ID_GATE })])).toThrow(/importer: 'import' declares maxBodyBytes.*outlet.*body/);
  });
});
