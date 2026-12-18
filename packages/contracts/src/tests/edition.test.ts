import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { GROUP_KIND, GROUP_ROW, accept, buildRegistry, declareFeature, deciderFor, defineCommand, defineEvent, defineFeature, defineProjection, runsIn, type AnyFeature, type EditionJoin } from '../index.ts';

const Pick = z.enum(['alone', 'all']);

const keeper = (name: string, by: 'ops' | 'staff' = 'ops', ownsRow = true): AnyFeature => {
  const set = by === 'ops' ? defineCommand({ kind: `${name} set pick`, intent: 'Set which pillars run (toy).', actorKinds: ['system'], ops: true, schema: z.object({ edition: Pick }) }) : defineCommand({ kind: `${name} set pick`, intent: 'Set which pillars run, by a manager (toy).', actorKinds: ['staff'], schema: z.object({ edition: Pick }) });
  const PickSet = defineEvent({ kind: `${name} pick set`, version: 1, intent: 'The pillars that run (toy).', payload: z.object({ edition: Pick }), traits: GROUP_KIND });
  const picks = defineProjection({ name: 'picks', intent: 'The pillars that run (toy).', consumes: [PickSet], row: z.object({ edition: Pick }), keyOf: () => GROUP_ROW, apply: (_row, event) => event.payload });
  const declared = declareFeature([set] as const, [PickSet] as const)({ name, pillar: 'none', intent: 'A fixture.', commands: { [set.kind]: { command: set, emits: [PickSet.kind], refuses: [] } } as never, events: { [PickSet.kind]: PickSet } as never });
  const { on, define } = deciderFor<typeof declared>();
  const edition: EditionJoin = { projection: picks, key: GROUP_ROW, editions: { alone: ['WMS'], all: ['WMS', 'POS'] }, pillarsOf: (row) => ((row as { edition: 'alone' | 'all' }).edition === 'alone' ? ['WMS'] : ['WMS', 'POS']), set };
  return defineFeature(declared, { decider: define({ [set.kind]: on(set.kind as never, { load: () => ({}), decide: () => accept([]) }) } as never), records: [], projections: ownsRow ? [picks] : [], processes: [], seams: [], consumes: [], edition });
};

describe('a group edition: the pillars it runs, kept by one feature and set only by our ops', () => {
  it('a kernel feature runs in every edition; a group with none set runs every pillar', () => {
    expect(runsIn('none', ['WMS'])).toBe(true);
    expect(runsIn('WMS', ['WMS'])).toBe(true);
    expect(runsIn('POS', ['WMS'])).toBe(false);
    expect(runsIn('CRM', null)).toBe(true);
  });

  it('a feature that needs several pillars runs only where every one of them is on, and in a group with none set', () => {
    expect(runsIn(['WMS', 'POS'], ['WMS', 'POS', 'KDS'])).toBe(true);
    expect(runsIn(['WMS', 'POS'], ['WMS'])).toBe(false);
    expect(runsIn(['WMS', 'POS'], ['POS', 'KDS', 'CRM'])).toBe(false);
    expect(runsIn(['WMS', 'POS'], null)).toBe(true);
  });

  it('the registry reads the edition from the one feature that keeps it', () => {
    const one = keeper('keeper');
    expect(buildRegistry([one]).edition()?.set.kind).toBe('keeper set pick');
    expect(buildRegistry([]).edition()).toBeUndefined();
  });

  it('refuses two keepers, a set our ops do not issue, and a row the keeper does not own', () => {
    expect(() => buildRegistry([keeper('first'), keeper('second')])).toThrow(/editions are kept by both first and second/);
    expect(() => buildRegistry([keeper('keeper', 'staff')])).toThrow(/only our ops issue it/);
    expect(() => buildRegistry([keeper('keeper', 'ops', false)])).toThrow(/a projection it does not own/);
  });
});
