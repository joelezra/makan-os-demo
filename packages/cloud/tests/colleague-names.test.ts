import { describe, expect, it } from 'vitest';
import { RecordId, defineProjection, type RecordsReader } from '@makan/contracts';
import { z } from 'zod';
import { withIdentity } from '../src/http/queries.ts';
import { groupId, guestRecord } from './fixture-feature.ts';

const aina = RecordId.parse('0192a1b2-0000-7000-8000-0000000000c1');
const ben = RecordId.parse('0192a1b2-0000-7000-8000-0000000000c2');
const held = new Map<string, { phone: string; name: string }>([
  [aina, { phone: '+60123450201', name: 'Aina' }],
  [ben, { phone: '+60123450202', name: 'Ben' }],
]);
const records = { get: (_record, _group, id) => Promise.resolve(held.get(id) ?? null) } as RecordsReader;
const join = { record: guestRecord, rowField: 'crewMemberId' };
const rows = [{ crewMemberId: aina }, { crewMemberId: ben }];

describe("a crew member's colleagues", () => {
  it("gain each colleague's name and no phone, and the reader's own row their masked phone", async () => {
    expect(await withIdentity(rows, join, records, groupId, aina, true)).toEqual([
      { crewMemberId: aina, identity: { phone: '+6012****201', name: 'Aina' } },
      { crewMemberId: ben, identity: { phone: null, name: 'Ben' } },
    ]);
  });

  it('gain nothing beside the own row on any other crew read', async () => {
    expect(await withIdentity(rows, join, records, groupId, aina)).toEqual([{ crewMemberId: aina, identity: { phone: '+6012****201', name: 'Aina' } }, { crewMemberId: ben }]);
  });

  it('are refused beside crewField or crewReadsAll, or naming a field the row lacks', () => {
    const spec = { intent: 'who works where', consumes: [], row: z.object({ crewMemberId: z.string(), outletId: z.string().nullable() }), keyOf: () => null, apply: () => ({ crewMemberId: '', outletId: null }) };
    const colleagues = { crewField: 'crewMemberId', outletField: 'outletId' };
    expect(() => defineProjection({ ...spec, name: 'both', crewColleagues: colleagues, crewField: 'crewMemberId' })).toThrow(/no crewField or crewReadsAll/);
    expect(() => defineProjection({ ...spec, name: 'all', crewColleagues: colleagues, crewReadsAll: true })).toThrow(/no crewField or crewReadsAll/);
    expect(() => defineProjection({ ...spec, name: 'missing', crewColleagues: { crewField: 'crewMemberId', outletField: 'siteId' } })).toThrow(/'siteId', which its row does not have/);
  });
});
