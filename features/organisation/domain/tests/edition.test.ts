import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { given } from '@makan/contracts/testing';
import { runsIn, type Pillar } from '@makan/contracts';
import { feature } from '../index.ts';
import { EDITION_PILLARS } from '../commands.ts';
import { edition } from '../projections.ts';
import { EDITIONS } from '../values.ts';

const groupId = '0192a1b2-0000-7000-8000-000000000001';
const ops = { actor: { kind: 'system', process: 'ops' }, at: '2026-12-12T10:00:00+08:00' };
const owner = { actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000aa', role: 'owner' }, at: '2026-12-12T10:00:00+08:00' };
const wmsAlone = { kind: 'edition set', payload: { edition: 'WMS alone' } };

describe('organisation edition', () => {
  it('our ops set the edition; setting the one the group has records nothing, another is a change', () => {
    expect(given(feature, groupId).events([]).when({ kind: 'set edition', body: { edition: 'WMS alone' } }, ops)).toAccept([wmsAlone]);
    expect(given(feature, groupId).events([wmsAlone]).when({ kind: 'set edition', body: { edition: 'WMS alone' } }, ops)).toAccept([]);
    expect(given(feature, groupId).events([wmsAlone]).when({ kind: 'set edition', body: { edition: 'suite' } }, ops)).toAccept([{ kind: 'edition set', payload: { edition: 'suite' } }]);
  });

  it('only our ops set it: a manager is not allowed, and an edition that is not one of the three is invalid', () => {
    expect(() => given(feature, groupId).events([]).when({ kind: 'set edition', body: { edition: 'suite' } }, owner)).toThrow(/may not be issued by a staff actor/);
    expect(() => given(feature, groupId).events([]).when({ kind: 'set edition', body: { edition: 'KDS alone' } }, ops)).toThrow(/edition/);
  });

  it('the edition row keeps the latest edition and when it was set', () => {
    const at = '2026-12-12T02:00:00.000Z';
    const before: ReturnType<typeof edition.apply> | undefined = undefined;
    const folded = edition.apply(before, { ...wmsAlone, eventTime: at } as Parameters<typeof edition.apply>[1]);
    expect(folded).toEqual({ edition: 'WMS alone', setAt: at });
  });

  it('WMS alone runs WMS; POS with KDS and CRM runs those three; the suite runs all; the kernel runs in each, and a group with none set runs all', () => {
    const pillars: readonly Pillar[] = ['WMS', 'POS', 'KDS', 'CRM'];
    const on = (name: (typeof EDITIONS)[number]) => pillars.filter((pillar) => runsIn(pillar, EDITION_PILLARS[name]));
    expect(on('WMS alone')).toEqual(['WMS']);
    expect(on('POS with KDS and CRM')).toEqual(['POS', 'KDS', 'CRM']);
    expect(on('suite')).toEqual(pillars);
    for (const name of EDITIONS) expect(runsIn('none', EDITION_PILLARS[name])).toBe(true);
    expect(pillars.every((pillar) => runsIn(pillar, null))).toBe(true);
  });

  it('the manifest names the edition row and the command our ops set it with', () => {
    expect(feature.edition?.projection).toBe(edition);
    expect(feature.edition?.set.kind).toBe('set edition');
    expect(feature.edition?.pillarsOf({ edition: 'WMS alone', setAt: '2026-12-12T02:00:00.000Z' })).toEqual(['WMS']);
  });
});
