import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { given } from '@makan/contracts/testing';
import { OutletSet, feature as organisation } from '../../../organisation/domain/index.ts';
import { feature } from '../index.ts';

/**
 * Exactly one department of an outlet takes the items no department names,
 * so a paid order is never dropped (kds.md, design 2026-11-18): giving the
 * role to a department takes it from the one that held it.
 */
const groupId = '0192a1b2-0000-7000-8000-00000000e001';
const outletId = '0192a1b2-0000-7000-8000-0000000de301';
const outlet = { outletId, businessDay: { date: '2026-11-18', timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 } };
const outletSet = { kind: OutletSet.kind, payload: { outletId, brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'KM Test', reportingHour: 0, trading: 'test' } };
const manager = { actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000ca5e2', role: 'owner' }, at: '2026-11-18T10:00:00+08:00' };

const soup = { department: 'soup', name: 'Soup', cooks: 2, cookSeconds: 240, takesUnnamed: true, dineInTargetMinutes: null, takeawayTargetMinutes: null };
const stirFry = { department: 'stir-fry', name: 'Stir-fry', cooks: 2, cookSeconds: 300, takesUnnamed: false, dineInTargetMinutes: null, takeawayTargetMinutes: null };
const departmentSet = (kitchenDepartment: object) => ({ kind: 'kitchen department set', payload: kitchenDepartment, outlet });
const kmKitchen = [outletSet, departmentSet(soup), departmentSet(stirFry)];

const setDepartment = (events: readonly object[], kitchenDepartment: object) =>
  given(feature, groupId, organisation).events(events as never).when({ kind: 'set kitchen department', body: { outletId, kitchenDepartment } }, manager);

describe('set kitchen department', () => {
  it('hands the unnamed items over: Stir-fry takes them and Soup is saved without them', () => {
    expect(setDepartment(kmKitchen, { ...stirFry, takesUnnamed: true })).toAccept([
      { kind: 'kitchen department set', payload: { ...stirFry, takesUnnamed: true } },
      { kind: 'kitchen department set', payload: { ...soup, takesUnnamed: false } },
    ]);
  });

  it('keeps the role where it is when its holder is saved again', () => {
    expect(setDepartment(kmKitchen, { ...soup, cooks: 3 })).toAccept([{ kind: 'kitchen department set', payload: { ...soup, cooks: 3 } }]);
  });

  it('refuses the holder giving the role up with nobody to take it', () => {
    expect(setDepartment(kmKitchen, { ...soup, takesUnnamed: false })).toRefuse('no department takes unnamed items');
  });

  it("refuses an outlet's first department that does not take unnamed items", () => {
    expect(setDepartment([outletSet], stirFry)).toRefuse('no department takes unnamed items');
  });

  // Twenty departments: the setup a KDS takes is bounded, so a twenty-first is refused and an existing one still changes.
  const twenty = [outletSet, departmentSet(soup), ...Array.from({ length: 19 }, (_, n) => departmentSet({ ...stirFry, department: `line-${String(n + 1)}`, name: `Line ${String(n + 1)}` }))];

  it('refuses a twenty-first department', () => {
    expect(setDepartment(twenty, stirFry)).toRefuse('too many departments');
  });

  it('still changes a department of a full kitchen', () => {
    expect(setDepartment(twenty, { ...soup, cooks: 3 })).toAccept([{ kind: 'kitchen department set', payload: { ...soup, cooks: 3 } }]);
  });
});
