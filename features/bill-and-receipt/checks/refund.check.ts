import type { StationId } from '@makan/contracts';
import { defineChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { DEFAULT_REFUND_REASONS } from '../domain/values.ts';

const kiosk = { kind: 'device', stationId: 'u1' as StationId } as const;
const refund = {
  outletId: '0192a1b2-0000-7000-8000-00000000dead',
  billId: '0192a1b2-0000-7000-8000-00000000b111',
  lines: [{ lineId: '0192a1b2-0000-7000-8000-00000000b112', quantity: 1 }],
  reason: 'Other',
  madeAt: { at: 'terminal' as const, terminalInvoice: '000123' },
};

/** A refund is recorded by staff in the cloud, never by a kiosk, and only against a bill of an outlet the group has; setting the refund reason list to what it holds records nothing. */
export const refundChecks = defineChecks(feature, (check) => [
  check("a refund for an outlet the group does not have is refused, a kiosk may not record one, and the bills' refunds show", { writes: true }, async (t) => {
    t.expect(await t.run('record refund', refund)).toMatchObject({ outcome: 'refused', refusal: 'unknown outlet' });
    t.expect((await t.run('record refund', refund, kiosk)).outcome).toBe('not allowed');
    t.expect(Array.isArray(await t.show('bill-refunds'))).toBe(true);
  }),
  check('the refund reason list set to what it already holds records nothing', { writes: true }, async (t) => {
    const [held] = await t.show('refund-reasons');
    const kept = held?.['reasons'];
    const reasons = Array.isArray(kept) ? kept.map(String) : [...DEFAULT_REFUND_REASONS];
    t.expect(await t.run('set refund reasons', { reasons })).toMatchObject({ outcome: 'accepted', events: [] });
  }),
]);
