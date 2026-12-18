import { describe, expect, it } from 'vitest';
import type { ProjectionsReader } from '@makan/contracts';
import { SupplierEnded } from '../../../wms/domain/index.ts';
import { removeEndedSupplierContacts } from '../contacts-process.ts';

const groupId = '0192a1b2-0000-7000-8000-000000000001';
const supplierId = '0192a1b2-0000-7000-8000-00000000b001';
const meiLing = '0192a1b2-0000-7000-8000-00000000f0a1';
const raju = '0192a1b2-0000-7000-8000-00000000f0a2';
const siti = '0192a1b2-0000-7000-8000-00000000f0a3';

const ended = { kind: SupplierEnded.kind, groupId, eventId: '0192a1b2-0000-7000-8000-00000000e001', payload: { supplierId } } as never;

const deps = (removed: readonly string[]) => {
  const rows = [meiLing, raju, siti].map((supplierContactId) => ({ supplierContactId, supplierId, removed: removed.includes(supplierContactId) }));
  const projections = { list: (_projection: unknown, _group: unknown, page: { after?: string }) => Promise.resolve(page.after === undefined ? rows : []) } as unknown as ProjectionsReader;
  return { projections } as never;
};

describe('remove-ended-supplier-contacts', () => {
  it("keys each removal by its contact, so a repeat after a crash that removed some names the rest by the same command ids, and none keeps the portal", async () => {
    const first = await removeEndedSupplierContacts.react(ended, deps([]));
    expect(first.map((command) => [command.body.supplierContactId, command.key])).toEqual([
      [meiLing, meiLing],
      [raju, raju],
      [siti, siti],
    ]);
    const repeat = await removeEndedSupplierContacts.react(ended, deps([meiLing]));
    expect(repeat.map((command) => [command.body.supplierContactId, command.key])).toEqual([
      [raju, raju],
      [siti, siti],
    ]);
  });
});
