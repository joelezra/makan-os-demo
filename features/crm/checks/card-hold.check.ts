import { defineChecks, kindsOf, payloadOf } from '@makan/cli/kit';
import { feature as organisation } from '../../organisation/domain/index.ts';
import { anUnattendedStation } from '../../organisation/checks/index.ts';
import { feature as crm } from '../domain/index.ts';

const customer = { kind: 'customer' } as const;
const rm50 = { benefit: { kind: 'amount off', sen: 5000 }, window: null, minSpendSen: null, foodOnly: false, validity: { kind: 'no end' }, startsOn: null, orderTypes: ['dine in', 'takeaway'] } as const;

/**
 * A cash voucher card at two kiosks of one outlet. The codes are the check's
 * own run's, minted by the target and read from the answer that made them.
 * It runs the sweep for stale holds, so it runs where a schedule can be run
 * on demand: the emulator. It never mints cards on a real cloud.
 */
export const cardHoldChecks = defineChecks(crm, (check) => [
  check('a kiosk holds a cash voucher card by its scanned code, the other kiosk is refused it, a release frees it, a confirmed order uses it up, and an unknown code holds nothing', { writes: true, schedules: true }, async (t) => {
    const tag = t.freshPhone().slice(-8);
    // The station's id comes from the token's last characters: the two differ there.
    const kiosk1 = `check-kiosk-000000000000-${tag}-1`;
    const kiosk2 = `check-kiosk-000000000000-${tag}-2`;
    const { outletId, stationId } = await anUnattendedStation(t.alongside(organisation), kiosk1);
    await anUnattendedStation(t.alongside(organisation), kiosk2, outletId);
    const at1 = { station: kiosk1, actor: customer };
    const at2 = { station: kiosk2, actor: customer };

    const offerId = String(payloadOf(await t.run('publish offer', { name: `Check RM50 ${tag}`, terms: rm50 }), 'offer published')['offerId']);
    const campaign = { name: `Check cash cards ${tag}`, distribution: { kind: 'by card' }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } as const;
    const campaignId = String(payloadOf(await t.run('set campaign', { offerIds: [offerId], campaign }), 'campaign set')['campaignId']);
    // The first day is set well back: a business day starts at 04:00, and the check runs at any hour.
    const made = await t.run('print cards', { campaignId, prefix: `CK${tag.slice(-4)}-`, digits: 3, ranges: [{ count: 3, offerId }], kind: 'cash voucher card', firstDay: '2026-01-01', lastDay: '2099-12-31', orderTypes: ['dine in'] });
    const printRunId = String(payloadOf(made, 'cards printed')['printRunId']);
    const codes = (made.outcome === 'accepted' ? made.minted : undefined) ?? [];
    t.expect(codes.length).toBe(3);
    // The station sends the code as scanned; the body's type names only what the cloud leaves in it.
    const scan = (serial: number, draftId: string, orderType: 'dine in' | 'takeaway', at: typeof at1) => t.run('hold card', { draftId, orderType, code: codes[serial - 1] } as never, at);
    const draft = (n: number) => `01a20000-0000-7000-8000-${tag.padStart(11, '0')}${String(n)}`;
    const card = (serial: number) => ({ printRunId, serial });

    // The wrong order type takes no hold; the right one holds, and the other kiosk is refused.
    t.expect(await scan(1, draft(1), 'takeaway', at1)).toBeRefused('another dining mode');
    t.expect(payloadOf(await scan(1, draft(1), 'dine in', at1), 'card held')).toMatchObject({ printRunId, serial: 1, faceSen: 5000, holdSeconds: 330 });
    t.expect(kindsOf(await scan(1, draft(1), 'dine in', at1))).toEqual([]);
    t.expect(await scan(1, draft(2), 'dine in', at2)).toBeRefused('held on another order');
    t.expect((await t.show('card-states', { printRunId }))[0]).toMatchObject({ serial: 1, hold: { draftId: draft(1) }, redeemed: null });
    t.expect((await t.show('open-card-holds'))[0]).toMatchObject({ holds: { [`${printRunId}:1`]: { draftId: draft(1) } } });
    t.expect(await t.show('card-history', { printRunId, serial: 1 })).toMatchObject([{ printRunId, serial: 1, steps: [{ kind: 'held', draftId: draft(1) }] }]);
    t.expect((await t.show('print-runs', { printRunId }))[0]).toMatchObject({ heldSerials: [1] });

    // A hold just taken is not past its time: the sweep leaves it.
    await t.tick('lapse-card-holds');
    t.expect((await t.show('print-runs', { printRunId }))[0]).toMatchObject({ heldSerials: [1] });

    // Released, the card goes to the other kiosk; a release sent again changes nothing.
    t.expect(kindsOf(await t.run('give card back', { card: card(1), draftId: draft(1), reason: 'started over' }, at1))).toEqual(['card released']);
    t.expect(kindsOf(await t.run('give card back', { card: card(1), draftId: draft(1), reason: 'started over' }, at1))).toEqual([]);
    t.expect(kindsOf(await scan(1, draft(2), 'dine in', at2))).toEqual(['card held']);

    // A confirmed order uses the card up, once: the same receipt again changes nothing, and the next scan is refused.
    const paid = { card: card(1), draftId: draft(2), receiptNumber: `U2-20261118-${tag.slice(-6)}`, discountSen: 1610 };
    t.expect(payloadOf(await t.run('redeem card at payment', paid, at2), 'card redeemed')).toMatchObject({ printRunId, serial: 1, discountSen: 1610, faceSen: 5000, again: false, campaignId, range: { from: 1, to: 3 } });
    t.expect(kindsOf(await t.run('redeem card at payment', paid, at2))).toEqual([]);
    // One card per order: the draft that paid with card 1 gets no second card, and a draft that holds nothing redeems nothing.
    t.expect(await t.run('redeem card at payment', { ...paid, card: card(2) }, at2)).toBeRefused('second card');
    t.expect(await scan(2, draft(2), 'dine in', at2)).toBeRefused('second card');
    t.expect(await t.run('redeem card at payment', { ...paid, draftId: draft(4), card: card(2), receiptNumber: `U4-20261118-${tag.slice(-6)}` }, at2)).toBeRefused('not held');
    t.expect((await t.show('draft-vouchers', { draftId: draft(2) }))[0]).toMatchObject({ card: { held: null, redeemed: { printRunId, serial: 1 } }, voucher: { held: null, redeemed: null } });
    // One card per receipt: another draft naming the same receipt for a second card is refused.
    t.expect(kindsOf(await scan(3, draft(5), 'dine in', at2))).toEqual(['card held']);
    t.expect(await t.run('redeem card at payment', { ...paid, draftId: draft(5), card: card(3) }, at2)).toBeRefused('second card');
    t.expect((await t.show('receipt-vouchers')).find((one) => one['receiptNumber'] === paid.receiptNumber)).toMatchObject({ card: { printRunId, serial: 1 } });
    t.expect(kindsOf(await t.run('give card back', { card: card(3), draftId: draft(5), reason: 'started over' }, at2))).toEqual(['card released']);
    t.expect(await scan(1, draft(3), 'dine in', at1)).toBeRefused('used');
    t.expect((await t.show('print-runs', { printRunId }))[0]).toMatchObject({ heldSerials: [], ranges: [{ redeemed: 1 }] });

    // A code no card has holds nothing, and is counted for that kiosk alone.
    const unknown = await t.run('hold card', { draftId: draft(3), orderType: 'dine in', code: 'ZZZZZZZZZZ' } as never, at1);
    t.expect(payloadOf(unknown, 'unrecognised card scanned')).toMatchObject({ count: 1 });
    t.expect((await t.show('card-scan-guard', { stationId }))[0]).toMatchObject({ stationId, count: 1 });

    // Stock gone missing is voided: its cards are refused.
    await t.run('void cards', { printRunId, firstSerial: 2, lastSerial: 3 });
    t.expect(await scan(2, draft(3), 'dine in', at1)).toBeRefused('voided');
    await t.run('end campaign', { campaignId });
    await t.run('archive offer', { offerId });
  }),
]);
