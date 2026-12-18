import { onClock, recipe } from '@makan/cli/kit';
import { kioskVoucherLines as kiosk, memberWithOpeningVoucher } from '../../crm/checks/index.ts';
import { sampleItemFiles, sampleMenuSteps } from '../../menu-catalogue/checks/index.ts';
import { demoShopSteps } from '../../organisation/checks/index.ts';

/**
 * Voucher rules at the kiosk (fnb-pos docs/spec/kiosk-vouchers.md sections 2,
 * 3, 5 and 6). Kiosks u1 and u2 of the demo shop (KM Test), every seam on its
 * emulator. A `--station` line is decided on that kiosk; the members
 * system's lines (kioskVoucherLines) run in the cloud as that kiosk, as the
 * kiosk's own cloud link sends them. What the kiosk tells CRM when an order ends, a voucher comes
 * off or a bill is issued, the station effect sends by itself after the
 * line's append (domain/tell-crm.ts): no line types it.
 */
const DAY = '2026-11-18';
const at = (time: string) => `${DAY}T${time}+08:00`;
const PASS_AINA = 'pass-kiosk-rules-aina-00000000000000000';
const aina = memberWithOpeningVoucher(PASS_AINA);

/** Aina's opening voucher as CRM's hold answers its terms: 100 g free, food only, either order type, with this minimum (none by default). `{voucherId}` and `{openingOffer}` are hers. */
const heldOpeningVoucher = (minSpendSen: number | null = null) => JSON.stringify({
  voucher: {
    voucherId: '{voucherId}',
    offer: { offerId: '{openingOffer}', revision: 1 },
    name: 'Opening voucher',
    benefit: { kind: 'free grams', grams: 100 },
    minSpendSen,
    minSpendGrams: null,
    foodOnly: true,
    orderTypes: ['dine in', 'takeaway'],
  },
});

/** The demo's two vouchers with a minimum, as a hold answers them; their ids are fixed, since no CRM hold runs in the minimum-spend recipe. */
const minimumFiles = {
  'rm10-off-600g.json': JSON.stringify({ voucher: { voucherId: '0192a1b2-0000-7000-8000-0000000a0c13', offer: { offerId: '0192a1b2-0000-7000-8000-0000000a0f13', revision: 1 }, name: 'RM10 off 600 g', benefit: { kind: 'amount off', sen: 1000 }, minSpendSen: null, minSpendGrams: 600, foodOnly: true } }),
  'rm10-off-dine-in.json': JSON.stringify({ voucher: { voucherId: '0192a1b2-0000-7000-8000-0000000a0c11', offer: { offerId: '0192a1b2-0000-7000-8000-0000000a0f11', revision: 1 }, name: 'RM10 off dine in', benefit: { kind: 'amount off', sen: 1000 }, minSpendSen: 3000, minSpendGrams: null, foodOnly: true, orderTypes: ['dine in'] } }),
};

const ruleFiles = { ...sampleItemFiles, ...aina.files, 'held-voucher.json': heldOpeningVoucher(), 'service.json': JSON.stringify({ service: { buzzer: 12, clips: [31], dining: 'dine in' } }) };

/** The demo shop, its menu, and Aina, a member holding her opening voucher. */
const setUp = [...demoShopSteps(at('09:00:00')), ...sampleMenuSteps, ...aina.steps] as const;

/** A new order on `station`, captured as `{draft}`. */
const startOn = (station: 'u1' | 'u2', draft: string) => ({ line: `bill-and-receipt start-draft --station ${station}`, expect: 'accepted', events: ['draft started'], capture: { [draft]: 'events.0.payload.draftId' } }) as const;

/** Aina scans her member QR for `{draft}` on that kiosk, and picks her opening voucher: CRM holds it for the order, and the order takes its terms. */
const pickOn = (station: 'u1' | 'u2', draft: string) =>
  [
    kiosk.scan(PASS_AINA, draft, station, `${draft}Scan`),
    kiosk.hold(draft, `${draft}Scan`, station),
    { line: `bill-and-receipt apply-voucher --draft-id {${draft}} --from held-voucher.json --station ${station}`, expect: 'accepted', events: ['voucher applied'] },
  ] as const;

/** No order holds Aina's voucher: it shows free. */
const voucherFree = kiosk.shown({ hold: null });

export const voucherMinSpend = recipe('a voucher with a minimum says how much more the order needs, applies once it is reached, and goes again when the order drops under it', {
  journey: 'bill-and-receipt.voucher-min-spend',
  intent:
    "At KM Test, kiosk u1. RM10 off 600 g: one bowl of 486 g counts 486 g of 600, so nothing comes off; a second bowl of 380 g makes 866 g and RM10.00 comes off; that bowl taken off again, the order is back at 486 g and nothing comes off, the voucher still on it. RM10 off dine in (RM 30.00 of food): a 400 g bowl (RM28.00) and an iced lemon tea (RM3.50) count RM28.00, since drinks don't count, so nothing comes off; two white rice (RM3.00) make RM31.00 of food and RM10.00 comes off. The kiosk's words for what is missing are the station's (station/voucher.tsx).",
  files: { ...sampleItemFiles, ...minimumFiles },
  steps: onClock(at('10:00:00'), [
    ...demoShopSteps(at('09:00:00')),
    ...sampleMenuSteps,
    startOn('u1', 'draftId'),
    { line: 'bill-and-receipt pick-base --draft-id {draftId} --item-id {baseId} --station u1', expect: 'accepted' },
    { line: 'bill-and-receipt pick-spice --draft-id {draftId} --item-id {spiceId} --station u1', expect: 'accepted' },
    { line: 'seam scale feed 486' },
    { line: 'bill-and-receipt weigh-bowl --draft-id {draftId} --station u1', expect: 'accepted', events: ['bowl added'], capture: { firstBowl: 'events.0.payload.bowlId' } },
    { line: 'seam scale feed 0' },
    { line: 'bill-and-receipt apply-voucher --draft-id {draftId} --from rm10-off-600g.json --station u1', expect: 'accepted', events: ['voucher applied'] },
    { line: 'bill-and-receipt show drafts --station u1', expect: 'rows', row: { status: 'open', subtotal: 3402, discount: { kind: 'voucher', voucher: { name: 'RM10 off 600 g' }, reached: false, amount: 0 } } },
    { line: 'bill-and-receipt pick-base --draft-id {draftId} --item-id {baseId} --station u1', expect: 'accepted' },
    { line: 'bill-and-receipt pick-spice --draft-id {draftId} --item-id {spiceId} --station u1', expect: 'accepted' },
    { line: 'seam scale feed 380' },
    { line: 'bill-and-receipt weigh-bowl --draft-id {draftId} --station u1', expect: 'accepted', events: ['bowl added'], capture: { secondBowl: 'events.0.payload.bowlId' } },
    { line: 'seam scale feed 0' },
    { line: 'bill-and-receipt show drafts --station u1', expect: 'rows', row: { status: 'open', subtotal: 6062, discount: { kind: 'voucher', reached: true, amount: 1000 } } },
    { line: 'bill-and-receipt remove-bowl --draft-id {draftId} --bowl-id {secondBowl} --station u1', expect: 'accepted', events: ['bowl removed'] },
    { line: 'bill-and-receipt show drafts --station u1', expect: 'rows', row: { status: 'open', subtotal: 3402, discount: { kind: 'voucher', voucher: { name: 'RM10 off 600 g' }, reached: false, amount: 0 } } },
    { line: 'bill-and-receipt end-draft --draft-id {draftId} --reason "started over" --station u1', expect: 'accepted', events: ['draft ended'] },
    startOn('u1', 'foodDraft'),
    { line: 'bill-and-receipt pick-base --draft-id {foodDraft} --item-id {baseId} --station u1', expect: 'accepted' },
    { line: 'bill-and-receipt pick-spice --draft-id {foodDraft} --item-id {spiceId} --station u1', expect: 'accepted' },
    { line: 'seam scale feed 400' },
    { line: 'bill-and-receipt weigh-bowl --draft-id {foodDraft} --station u1', expect: 'accepted', events: ['bowl added'] },
    { line: 'seam scale feed 0' },
    { line: 'bill-and-receipt set-item-count --draft-id {foodDraft} --item-id {teaId} --count 1 --station u1', expect: 'accepted', events: ['line added'] },
    { line: 'bill-and-receipt apply-voucher --draft-id {foodDraft} --from rm10-off-dine-in.json --station u1', expect: 'accepted', events: ['voucher applied'] },
    { line: 'bill-and-receipt show drafts --station u1', expect: 'rows', row: { status: 'open', subtotal: 3150, discount: { kind: 'voucher', voucher: { name: 'RM10 off dine in' }, reached: false, amount: 0 } } },
    { line: 'bill-and-receipt set-item-count --draft-id {foodDraft} --item-id {riceId} --count 2 --station u1', expect: 'accepted', events: ['line added'] },
    { line: 'bill-and-receipt show drafts --station u1', expect: 'rows', row: { status: 'open', subtotal: 3450, discount: { kind: 'voucher', reached: true, amount: 1000 } } },
  ]),
});

export const voucherReleased = recipe('a voucher picked on an order is usable again, at either kiosk, once the diner starts over, goes idle or pays without it', {
  journey: 'bill-and-receipt.voucher-released',
  intent:
    "Aina picks her opening voucher on kiosk u1 and taps Start over: u1 gives it back to CRM by itself, and kiosk u2 holds it for her next order. That order sits idle until the kiosk starts over: u2 gives it back too. On a third order, at u1, she taps Pay without voucher: it comes off the order and goes back to her account. A cash voucher card on the order goes back the same way, proven at the station (station/tests/vouchers-cloud.test.ts).",
  files: ruleFiles,
  steps: onClock(at('09:00:00'), [
    ...setUp,
    startOn('u1', 'firstOrder'),
    ...pickOn('u1', 'firstOrder'),
    { line: 'bill-and-receipt end-draft --draft-id {firstOrder} --reason "started over" --station u1', expect: 'accepted', events: ['draft ended'] },
    voucherFree,
    startOn('u2', 'secondOrder'),
    ...pickOn('u2', 'secondOrder'),
    { line: 'bill-and-receipt end-draft --draft-id {secondOrder} --reason idle --station u2', expect: 'accepted', events: ['draft ended'] },
    voucherFree,
    startOn('u1', 'thirdOrder'),
    ...pickOn('u1', 'thirdOrder'),
    { line: 'bill-and-receipt remove-voucher --draft-id {thirdOrder} --reason "diner removed" --station u1', expect: 'accepted', events: ['voucher removed'] },
    voucherFree,
  ]),
});

export const voucherHeldElsewhere = recipe('a voucher picked on one kiosk is refused on the other until the first order lets it go, its hold lapses, or its bill uses it', {
  journey: 'bill-and-receipt.voucher-held-elsewhere',
  intent:
    "Aina picks her opening voucher on kiosk u1 at 09:00; on kiosk u2 it is refused \"held on another order\". u1 then goes quiet: no keep-alive for 5.5 minutes, the group's hold window, and the 09:06 sweep lapses the hold, so u2 holds it. u2's order, 486 g of Signature mala with 100 g free, is paid by card at 09:08, two minutes into its hold: the issued bill, receipt B-20261118-0001, redeems the voucher by itself, naming the receipt and the RM7.00 the voucher took off, and u1 is refused it as used. A hold pinned by a payment under way never lapses, as the members system's own voucher-hold recipes prove.",
  files: ruleFiles,
  steps: onClock(at('09:00:00'), [
    ...setUp,
    startOn('u1', 'firstOrder'),
    ...pickOn('u1', 'firstOrder'),
    startOn('u2', 'secondOrder'),
    kiosk.scan(PASS_AINA, 'secondOrder', 'u2', 'secondScan'),
    kiosk.holdRefused('secondOrder', 'secondScan', 'u2', 'held on another order'),
    kiosk.lapse(at('09:06:00')),
    kiosk.hold('secondOrder', 'secondScan', 'u2'),
    { line: 'bill-and-receipt apply-voucher --draft-id {secondOrder} --from held-voucher.json --station u2', expect: 'accepted', events: ['voucher applied'] },
    { line: 'bill-and-receipt pick-base --draft-id {secondOrder} --item-id {baseId} --station u2', expect: 'accepted' },
    { line: 'bill-and-receipt pick-spice --draft-id {secondOrder} --item-id {spiceId} --station u2', expect: 'accepted' },
    { line: 'seam scale feed 486' },
    { line: 'bill-and-receipt weigh-bowl --draft-id {secondOrder} --station u2', expect: 'accepted', events: ['bowl added'] },
    { line: 'bill-and-receipt review-order --draft-id {secondOrder} --station u2', expect: 'accepted', events: ['order reviewed'] },
    kiosk.keepPaying('secondOrder', 'u2', at('09:08:00')),
    { line: 'seam card-terminal arm approve' },
    { line: 'bill-and-receipt start-tender-attempt --draft-id {secondOrder} --rail card --from service.json --station u2', expect: 'accepted', events: ['payment attempted'] },
    kiosk.shown({ hold: null, redeemed: { draftId: '{secondOrder}', receiptNumber: 'B-20261118-0001', discountSen: 700 } }),
    kiosk.holdRefused('firstOrder', 'firstOrderScan', 'u1', 'used'),
  ]),
});

/** Aina, holding her opening voucher with a RM 30.00 minimum of food, as CRM's hold answers its terms. */
const ainaWithMinimum = memberWithOpeningVoucher(PASS_AINA, { minSpendSen: 3000 });

export const voucherUnusedGivenBack = recipe('a voucher whose minimum the paid order never reached is given back, not used, and is free at the other kiosk', {
  journey: 'bill-and-receipt.voucher-released',
  intent:
    "Aina's opening voucher here needs RM 30.00 of food. She picks it on kiosk u1 and orders one 300 g bowl, RM 21.00, short of it, and pays by card: the voucher took nothing off, so the bill names no discount and RM 21.00 is collected. CRM records no redemption; u1 gives the voucher back by itself once the bill is issued (`not used on the bill`), and the kiosk opened no paying keep, since the bill does not use it. Kiosk u2 then holds it for her next order.",
  files: { ...ruleFiles, ...ainaWithMinimum.files, 'held-voucher.json': heldOpeningVoucher(3000) },
  steps: onClock(at('09:00:00'), [
    ...demoShopSteps(at('09:00:00')),
    ...sampleMenuSteps,
    ...ainaWithMinimum.steps,
    startOn('u1', 'firstOrder'),
    ...pickOn('u1', 'firstOrder'),
    { line: 'bill-and-receipt pick-base --draft-id {firstOrder} --item-id {baseId} --station u1', expect: 'accepted' },
    { line: 'bill-and-receipt pick-spice --draft-id {firstOrder} --item-id {spiceId} --station u1', expect: 'accepted' },
    { line: 'seam scale feed 300' },
    { line: 'bill-and-receipt weigh-bowl --draft-id {firstOrder} --station u1', expect: 'accepted', events: ['bowl added'] },
    { line: 'bill-and-receipt review-order --draft-id {firstOrder} --station u1', expect: 'accepted', events: ['order reviewed'] },
    { line: 'bill-and-receipt show drafts --station u1', expect: 'rows', row: { status: 'locked', subtotal: 2100, discount: { kind: 'voucher', voucher: { minSpendSen: 3000 }, reached: false, amount: 0 } } },
    { line: 'seam card-terminal arm approve' },
    { line: 'bill-and-receipt start-tender-attempt --draft-id {firstOrder} --rail card --from service.json --station u1', expect: 'accepted', events: ['payment attempted'] },
    { line: 'bill-and-receipt show draft-payments --station u1', expect: 'rows', row: { draftId: '{firstOrder}', bill: { receiptNumber: 'A-20261118-0001', collected: 2100 } } },
    kiosk.shown({ hold: null, redeemed: null }),
    startOn('u2', 'secondOrder'),
    ...pickOn('u2', 'secondOrder'),
    kiosk.shown({ hold: { draftId: '{secondOrder}' }, redeemed: null }),
  ]),
});

export const voucherRecipes = [voucherMinSpend, voucherReleased, voucherHeldElsewhere, voucherUnusedGivenBack] as const;
