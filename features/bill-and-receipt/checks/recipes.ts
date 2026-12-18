import { cliName } from '@makan/contracts';
import { onClock, recipe } from '@makan/cli/kit';
import { noSpiceBaseFiles, noSpiceBaseStep, sampleItemFiles, sampleMenuSteps } from '../../menu-catalogue/checks/index.ts';
import { demoShopSteps, outletManagerStep } from '../../organisation/checks/index.ts';
import { SetOutlet, feature as organisation } from '../../organisation/domain/index.ts';

/**
 * Both recipes drive station u1 of the demo shop (KM Test, a test outlet:
 * packages/station/src/demo-shop.ts) with every seam on its emulator. A line
 * with `--station u1` is decided on that station; `weigh-bowl` takes the
 * reading the station's scale gives (`seam scale feed`), never a typed weight.
 */
/** A diner starting an order on u1 at a given time (`--at <instant>`): accepted, or refused with `refusal`. Other features' recipes drive a sale with it. */
export const startDraftStep = (at: string, refusal?: string) =>
  refusal === undefined
    ? ({ line: `bill-and-receipt start-draft --station u1 --at ${at}`, expect: 'accepted', events: ['draft started'] } as const)
    : ({ line: `bill-and-receipt start-draft --station u1 --at ${at}`, expect: { refused: refusal } } as const);

/** A look at u1's drafts at `at` that finds one ended for `reason`: what a recipe of another feature checks an order ended by. */
export const draftEndedStep = (at: string, reason: 'started over' | 'idle' | 'day closed') => ({ line: `bill-and-receipt show drafts --station u1 --at ${at}`, expect: 'rows', row: { status: 'ended', ended: reason } }) as const;

export const minimumWeight = recipe('a bowl under the minimum is asked for more; at the minimum it is taken', {
  journey: 'bill-and-receipt.minimum-weight',
  intent: 'At KM Test (minimum 200 g, the default), a 150 g bowl of Signature mala at RM7.00 per 100 g (RM3.50 per 50 g) is refused with the 50 g still missing and no minimum charge; topped up to 200 g, a reading with a bad checksum is refused, and a good one is added at RM14.00.',
  files: sampleItemFiles,
  steps: [
    ...sampleMenuSteps,
    { line: 'bill-and-receipt start-draft --station u1', expect: 'accepted', events: ['draft started'], capture: { draftId: 'events.0.payload.draftId' } },
    { line: 'bill-and-receipt pick-base --draft-id {draftId} --item-id {baseId} --station u1', expect: 'accepted', events: ['base picked'] },
    { line: 'bill-and-receipt pick-spice --draft-id {draftId} --item-id {spiceId} --station u1', expect: 'accepted', events: ['spice picked'] },
    { line: 'seam scale feed 150' },
    { line: 'bill-and-receipt weigh-bowl --draft-id {draftId} --station u1', expect: { refused: 'bowl under minimum weight' } },
    { line: 'seam scale arm checksum-error' },
    { line: 'seam scale feed 200' },
    { line: 'bill-and-receipt weigh-bowl --draft-id {draftId} --station u1', expect: { refused: 'scale reading failed' } },
    { line: 'seam scale arm stable' },
    { line: 'bill-and-receipt weigh-bowl --draft-id {draftId} --station u1', expect: 'accepted', events: ['bowl added'] },
    { line: 'bill-and-receipt show drafts --station u1', expect: 'rows', row: { status: 'open', bowls: [{ netGrams: 200, minimumGrams: 200, menuAmount: 1400 }], subtotal: 1400 } },
  ],
});

export const buildTheBill = recipe('a diner weighs a bowl, picks base and spice, adds an add-on and a drink, and sees the bill', {
  journey: 'bill-and-receipt.build-the-bill',
  intent: 'At KM Test: 486 g of Signature mala at RM7.00 per 100 g (RM3.50 per 50 g) is RM34.02, medium spice is free, two white rice are RM3.00 and an iced lemon tea RM3.50, so the subtotal is RM40.52, every amount from the money engine. Start over ends the draft with no bill.',
  files: sampleItemFiles,
  steps: [
    ...sampleMenuSteps,
    { line: 'bill-and-receipt start-draft --station u1', expect: 'accepted', capture: { draftId: 'events.0.payload.draftId' } },
    { line: 'bill-and-receipt pick-base --draft-id {draftId} --item-id {baseId} --station u1', expect: 'accepted', events: ['base picked'] },
    { line: 'bill-and-receipt pick-spice --draft-id {draftId} --item-id {spiceId} --station u1', expect: 'accepted', events: ['spice picked'] },
    { line: 'bill-and-receipt set-item-count --draft-id {draftId} --item-id {riceId} --count 1 --station u1', expect: 'accepted', events: ['line added'] },
    { line: 'bill-and-receipt set-item-count --draft-id {draftId} --item-id {riceId} --count 2 --station u1', expect: 'accepted', events: ['line quantity changed'] },
    { line: 'bill-and-receipt set-item-count --draft-id {draftId} --item-id {teaId} --count 1 --station u1', expect: 'accepted', events: ['line added'] },
    { line: 'seam scale feed 486' },
    { line: 'bill-and-receipt weigh-bowl --draft-id {draftId} --station u1', expect: 'accepted', events: ['bowl added'] },
    { line: 'bill-and-receipt review-order --draft-id {draftId} --station u1', expect: 'accepted', events: ['order reviewed'] },
    { line: 'bill-and-receipt show drafts --station u1', expect: 'rows', row: { status: 'locked', bowls: [{ netGrams: 486, menuAmount: 3402 }], subtotal: 4052 } },
    { line: 'bill-and-receipt lift-weight-lock --draft-id {draftId} --station u1', expect: 'accepted', events: ['weight lock lifted'] },
    { line: 'bill-and-receipt end-draft --draft-id {draftId} --reason "started over" --station u1', expect: 'accepted', events: ['draft ended'] },
  ],
});

export const spiceWhereOffered = recipe('a soup that offers no spice level reaches the bill with none; a soup that offers one is held until a level is picked', {
  journey: 'bill-and-receipt.spice-where-offered',
  intent: 'At KM Test: a 486 g bowl of collagen soup, which offers no spice level, takes none (a level sent anyway is refused) and is added at RM34.02 with no spice. The next diner picks Signature mala, which offers one: the bowl is refused until Medium is picked, then is added at the same RM34.02.',
  files: { ...sampleItemFiles, ...noSpiceBaseFiles },
  steps: [
    ...sampleMenuSteps,
    ...noSpiceBaseStep,
    { line: 'bill-and-receipt start-draft --station u1', expect: 'accepted', events: ['draft started'], capture: { draftId: 'events.0.payload.draftId' } },
    { line: 'bill-and-receipt pick-base --draft-id {draftId} --item-id {collagenId} --station u1', expect: 'accepted', events: ['base picked'] },
    { line: 'bill-and-receipt pick-spice --draft-id {draftId} --item-id {spiceId} --station u1', expect: { refused: 'base offers no spice' } },
    { line: 'seam scale feed 486' },
    { line: 'bill-and-receipt weigh-bowl --draft-id {draftId} --station u1', expect: 'accepted', events: ['bowl added'] },
    { line: 'bill-and-receipt show drafts --station u1', expect: 'rows', row: { status: 'open', bowls: [{ spice: null, netGrams: 486, menuAmount: 3402 }], subtotal: 3402 } },
    { line: 'bill-and-receipt end-draft --draft-id {draftId} --reason "started over" --station u1', expect: 'accepted', events: ['draft ended'] },
    { line: 'bill-and-receipt start-draft --station u1', expect: 'accepted', events: ['draft started'], capture: { nextId: 'events.0.payload.draftId' } },
    { line: 'bill-and-receipt pick-base --draft-id {nextId} --item-id {baseId} --station u1', expect: 'accepted', events: ['base picked'] },
    { line: 'bill-and-receipt weigh-bowl --draft-id {nextId} --station u1', expect: { refused: 'no spice picked' } },
    { line: 'bill-and-receipt pick-spice --draft-id {nextId} --item-id {spiceId} --station u1', expect: 'accepted', events: ['spice picked'] },
    { line: 'bill-and-receipt weigh-bowl --draft-id {nextId} --station u1', expect: 'accepted', events: ['bowl added'] },
  ],
});

export const severalBowls = recipe('friends put several bowls on one bill, each weighed as it is added, the next once the scale is back at 0 g', {
  journey: 'bill-and-receipt.several-bowls',
  intent: 'At KM Test: 486 g of Signature mala with Medium spice is added at RM34.02; a next bowl is refused until the plate has read 0 g, so one bowl is never added twice; the next bowl starts with no soup, so a bowl with none picked is refused; 380 g of collagen soup, which offers no spice, is added at RM26.60; the order is reviewed with nothing on the scale at RM60.62, two bowls on one bill.',
  files: { ...sampleItemFiles, ...noSpiceBaseFiles },
  steps: [
    ...sampleMenuSteps,
    ...noSpiceBaseStep,
    { line: 'bill-and-receipt start-draft --station u1', expect: 'accepted', events: ['draft started'], capture: { draftId: 'events.0.payload.draftId' } },
    { line: 'bill-and-receipt pick-base --draft-id {draftId} --item-id {baseId} --station u1', expect: 'accepted', events: ['base picked'] },
    { line: 'bill-and-receipt pick-spice --draft-id {draftId} --item-id {spiceId} --station u1', expect: 'accepted', events: ['spice picked'] },
    { line: 'seam scale feed 486' },
    { line: 'bill-and-receipt weigh-bowl --draft-id {draftId} --station u1', expect: 'accepted', events: ['bowl added'] },
    { line: 'seam scale feed 380' },
    { line: 'bill-and-receipt weigh-bowl --draft-id {draftId} --station u1', expect: { refused: 'last bowl still on the scale' } },
    { line: 'seam scale feed 0' },
    { line: 'seam scale feed 380' },
    { line: 'bill-and-receipt weigh-bowl --draft-id {draftId} --station u1', expect: { refused: 'no base picked' } },
    { line: 'bill-and-receipt pick-base --draft-id {draftId} --item-id {collagenId} --station u1', expect: 'accepted', events: ['base picked'] },
    { line: 'bill-and-receipt weigh-bowl --draft-id {draftId} --station u1', expect: 'accepted', events: ['bowl added'] },
    { line: 'seam scale feed 0' },
    { line: 'bill-and-receipt review-order --draft-id {draftId} --station u1', expect: 'accepted', events: ['order reviewed'] },
    { line: 'bill-and-receipt show drafts --station u1', expect: 'rows', row: { status: 'locked', bowls: [{ netGrams: 486, menuAmount: 3402 }, { spice: null, netGrams: 380, menuAmount: 2660 }], subtotal: 6062 } },
  ],
});

export const removeBowl = recipe('a diner takes a bowl off the order before paying, and weighs it again to change it', {
  journey: 'bill-and-receipt.remove-bowl',
  intent: 'At KM Test: two bowls of collagen soup, 486 g and 380 g, are RM60.62; on the bill the diner goes back and removes the 380 g bowl, leaving RM34.02; weighed again at 420 g it is added at RM29.40, the order RM63.42.',
  files: { ...sampleItemFiles, ...noSpiceBaseFiles },
  steps: [
    ...sampleMenuSteps,
    ...noSpiceBaseStep,
    { line: 'bill-and-receipt start-draft --station u1', expect: 'accepted', events: ['draft started'], capture: { draftId: 'events.0.payload.draftId' } },
    { line: 'bill-and-receipt pick-base --draft-id {draftId} --item-id {collagenId} --station u1', expect: 'accepted', events: ['base picked'] },
    { line: 'seam scale feed 486' },
    { line: 'bill-and-receipt weigh-bowl --draft-id {draftId} --station u1', expect: 'accepted', events: ['bowl added'] },
    { line: 'bill-and-receipt pick-base --draft-id {draftId} --item-id {collagenId} --station u1', expect: 'accepted', events: ['base picked'] },
    { line: 'seam scale feed 0' },
    { line: 'seam scale feed 380' },
    { line: 'bill-and-receipt weigh-bowl --draft-id {draftId} --station u1', expect: 'accepted', events: ['bowl added'], capture: { secondBowl: 'events.0.payload.bowlId' } },
    { line: 'bill-and-receipt review-order --draft-id {draftId} --station u1', expect: 'accepted', events: ['order reviewed'] },
    { line: 'bill-and-receipt remove-bowl --draft-id {draftId} --bowl-id {secondBowl} --station u1', expect: { refused: 'weight is locked' } },
    { line: 'bill-and-receipt lift-weight-lock --draft-id {draftId} --station u1', expect: 'accepted', events: ['weight lock lifted'] },
    { line: 'bill-and-receipt remove-bowl --draft-id {draftId} --bowl-id {secondBowl} --station u1', expect: 'accepted', events: ['bowl removed'] },
    { line: 'bill-and-receipt show drafts --station u1', expect: 'rows', row: { status: 'open', bowls: [{ netGrams: 486, menuAmount: 3402 }], subtotal: 3402 } },
    { line: 'bill-and-receipt pick-base --draft-id {draftId} --item-id {collagenId} --station u1', expect: 'accepted', events: ['base picked'] },
    { line: 'seam scale feed 0' },
    { line: 'seam scale feed 420' },
    { line: 'bill-and-receipt weigh-bowl --draft-id {draftId} --station u1', expect: 'accepted', events: ['bowl added'] },
    { line: 'bill-and-receipt show drafts --station u1', expect: 'rows', row: { status: 'open', bowls: [{ netGrams: 486 }, { netGrams: 420, menuAmount: 2940 }], subtotal: 6342 } },
  ],
});

const KM_MANAGER = '01a20000-0000-7000-8000-00000000f002';
const asKmManager = `--as staff:${KM_MANAGER}`;

export const settingsByOwner = recipe("the owner sets any outlet's minimum weight and the outlet's kiosk shows it; an outlet manager reads their own outlet's and cannot set it", {
  journey: 'bill-and-receipt.settings-reach-kiosk',
  intent: "KM Test's outlet manager sets a minimum bowl of 250 g at KM Test: not allowed, no event (D-086: the operations manager's, and the owner's, until that role exists). The owner sets it at KM Test and 300 g at Outlet B, a second outlet of the group; station u1, bound to KM Test, syncs and shows KM Test's. Reading the list the outlet manager sees KM Test's row only, never Outlet B's, nor does station u1; the owner sees Outlet B's.",
  files: sampleItemFiles,
  steps: onClock('2026-11-18T09:00:00+08:00', [
    ...demoShopSteps('2026-11-18T09:00:00+08:00'),
    ...sampleMenuSteps,
    { line: `${organisation.name} ${cliName(SetOutlet.kind)} --brand-id {brandId} --name "Outlet B" --reporting-hour 0 --trading test`, expect: 'accepted', capture: { outletB: 'events.0.payload.outletId' } },
    outletManagerStep(KM_MANAGER),
    { line: `bill-and-receipt set-minimum-weight --outlet-id {outletId} --grams 250 ${asKmManager}`, expect: 'not allowed' },
    { line: 'bill-and-receipt set-minimum-weight --outlet-id {outletId} --grams 250', expect: 'accepted', events: ['minimum weight set'] },
    { line: 'bill-and-receipt show minimum-weights --station u1', expect: 'rows', row: { outletId: '{outletId}', grams: 250 } },
    { line: 'bill-and-receipt set-minimum-weight --outlet-id {outletB} --grams 300', expect: 'accepted', events: ['minimum weight set'] },
    { line: `bill-and-receipt show minimum-weights ${asKmManager}`, expect: 'rows', row: { outletId: '{outletId}', grams: 250 }, noRow: { outletId: '{outletB}' } },
    { line: 'bill-and-receipt show minimum-weights --station u1', expect: 'rows', row: { outletId: '{outletId}', grams: 250 }, noRow: { outletId: '{outletB}' } },
    { line: 'bill-and-receipt show minimum-weights', expect: 'rows', row: { outletId: '{outletB}', grams: 300 } },
  ]),
});

/** The live RM10 Cash Voucher as CRM's hold answers it (no minimum spend, not food only); its ids are fixed, since no CRM hold runs in this recipe. */
const rm10VoucherFiles = {
  'rm10-voucher.json': JSON.stringify({
    voucher: {
      voucherId: '0192a1b2-0000-7000-8000-0000000a0c10',
      offer: { offerId: '0192a1b2-0000-7000-8000-0000000a0f10', revision: 1 },
      name: 'RM10 Cash Voucher',
      benefit: { kind: 'amount off', sen: 1000 },
      minSpendSen: null,
      minSpendGrams: null,
      foodOnly: false,
    },
  }),
};

export const pickVoucher = recipe('a member puts their RM10 voucher on the bill and takes it off again', {
  journey: 'bill-and-receipt.pick-voucher',
  intent: "At KM Test: 486 g of Signature mala at RM7.00 per 100 g is RM34.02; the member's RM10 Cash Voucher, held for this draft by CRM, comes off as RM10.00 with nothing unused, the subtotal staying RM34.02 before it; taken off, the bill has no discount.",
  files: { ...sampleItemFiles, ...rm10VoucherFiles },
  steps: [
    ...sampleMenuSteps,
    { line: 'bill-and-receipt start-draft --station u1', expect: 'accepted', capture: { draftId: 'events.0.payload.draftId' } },
    { line: 'bill-and-receipt pick-base --draft-id {draftId} --item-id {baseId} --station u1', expect: 'accepted', events: ['base picked'] },
    { line: 'bill-and-receipt pick-spice --draft-id {draftId} --item-id {spiceId} --station u1', expect: 'accepted', events: ['spice picked'] },
    { line: 'seam scale feed 486' },
    { line: 'bill-and-receipt weigh-bowl --draft-id {draftId} --station u1', expect: 'accepted', events: ['bowl added'] },
    { line: 'bill-and-receipt review-order --draft-id {draftId} --station u1', expect: 'accepted', events: ['order reviewed'] },
    { line: 'bill-and-receipt apply-voucher --draft-id {draftId} --from rm10-voucher.json --station u1', expect: 'accepted', events: ['voucher applied'] },
    { line: 'bill-and-receipt show drafts --station u1', expect: 'rows', row: { status: 'locked', subtotal: 3402, discount: { kind: 'voucher', voucher: { name: 'RM10 Cash Voucher' }, reached: true, amount: 1000, unused: 0 } } },
    { line: 'bill-and-receipt remove-voucher --draft-id {draftId} --reason "diner removed" --station u1', expect: 'accepted', events: ['voucher removed'] },
    { line: 'bill-and-receipt show drafts --station u1', expect: 'rows', row: { status: 'locked', subtotal: 3402, discount: null } },
  ],
});

export const settingsReachKiosk = recipe("an outlet's minimum weight and station idle times set in the cloud reach its kiosk", {
  journey: 'bill-and-receipt.settings-reach-kiosk',
  intent: "At KM Test, a manager sets a minimum bowl of 250 g in the cloud, and kiosk idle times of 30 s before the kiosk asks to continue and a 10 s countdown; station u1, bound to KM Test, syncs (station sync) and shows both. Another outlet's settings never reach it: the cloud sends a station only its own outlet's (proven in packages/cloud/tests/station-sync-route.test.ts).",
  files: sampleItemFiles,
  steps: onClock('2026-11-18T09:00:00+08:00', [
    ...demoShopSteps('2026-11-18T09:00:00+08:00'),
    ...sampleMenuSteps,
    { line: 'bill-and-receipt set-minimum-weight --outlet-id {outletId} --grams 250', expect: 'accepted', events: ['minimum weight set'] },
    { line: 'bill-and-receipt show minimum-weights --station u1', expect: 'rows', row: { grams: 250 } },
    { line: 'bill-and-receipt set-station-idle-times --outlet-id {outletId} --ask-after-seconds 30 --countdown-seconds 10', expect: 'accepted', events: ['station idle times set'] },
    { line: 'bill-and-receipt show station-idle-times --station u1', expect: 'rows', row: { outletId: '{outletId}', askAfterSeconds: 30, countdownSeconds: 10 } },
  ]),
});
