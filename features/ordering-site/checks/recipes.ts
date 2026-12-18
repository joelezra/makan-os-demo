import { cliName } from '@makan/contracts';
import { onClock, recipe, type RecipeStep } from '@makan/cli/kit';
import { lunchPickupOfferFiles, publishLunchPickupStep, publishSmallPickupStep } from '../../crm/checks/index.ts';
import { sampleItemFiles, sampleMenuSteps } from '../../menu-catalogue/checks/index.ts';
import { ListingSet, MarkItemSoldOut, OptionGroupSet, feature as menu, menuItems, soldOutItems } from '../../menu-catalogue/domain/index.ts';
import { ORDER_SOURCES } from '../../menu-catalogue/domain/values.ts';
import { ItemCreated, SetMenuItem } from '../../menu-item-list/domain/index.ts';
import { MENU_ITEM_LIST } from '../../menu-item-list/domain/values.ts';
import { trxSteps } from '../../organisation/checks/index.ts';
import { feature as org } from '../../organisation/domain/index.ts';


const BOWL = '01a20000-0000-7000-8000-00000000b001';
const BOWL_2 = '01a20000-0000-7000-8000-00000000b002';
const TEA_LINE = '01a20000-0000-7000-8000-00000000d001';
const SNACK_LINE = '01a20000-0000-7000-8000-00000000d002';

const HOST_CODES = 'host.codes';
const asHost = `--code-from ${HOST_CODES} --serial host --as customer`;

const openSettings = { outletId: '{outletId}', settings: { open: true, pickup: true, delivery: false, groupOrders: false, payWindowMinutes: 10, lateShareMinutes: 5, cutOffMinutes: null, pickupSlots: { from: '11:00', until: '14:30', slotMinutes: 15, leadMinutes: 20, ordersPerSlot: 12 } } };
const closedSettings = { ...openSettings, settings: { ...openSettings.settings, open: false } };

const start = { outletId: '{outletId}', fulfilment: 'pickup', when: { kind: 'asap' }, displayName: 'Aisha', entry: { kind: 'direct', campaignId: null } };
const deliveryMoney = { outletId: '{outletId}', money: { deliveryFee: 500, deliveryMinimum: 2_000, deliveryArea: ['55100'], minimumShare: null } };
const openForDelivery = { outletId: '{outletId}', settings: { ...openSettings.settings, delivery: true } };

const oneBowl = {
  revision: 1,
  lines: {
    bowls: [{ bowlId: BOWL, base: '{baseId}', spice: '{spiceId}', fill: [{ ingredient: '{riceListingId}', portions: 6 }], choices: [] }],
    drinks: [{ lineId: TEA_LINE, listing: '{teaId}', choices: [], count: 1 }],
    snacks: [],
  },
};

const oneBowlWithOption = {
  ...oneBowl,
  lines: { ...oneBowl.lines, bowls: [{ ...oneBowl.lines.bowls[0], choices: [{ option: '{riceOptionId}', count: 1 }] }], drinks: [{ ...oneBowl.lines.drinks[0], count: 3 }] },
};

const twoBowlsOf = (revision: number, portions: number) => ({
  revision,
  lines: {
    ...oneBowl.lines,
    bowls: [...oneBowl.lines.bowls, { bowlId: BOWL_2, base: '{dryBaseId}', spice: '{spiceId}', fill: [{ ingredient: '{riceListingId}', portions }], choices: [{ option: '{riceOptionId}', count: 1 }] }],
    snacks: [{ lineId: SNACK_LINE, listing: '{teaId}', choices: [], count: 1 }],
  },
});

const dryBowlOf = (revision: number, portions: number) => ({
  revision,
  lines: { bowls: [{ ...oneBowl.lines.bowls[0], base: '{dryBaseId}', fill: [{ ingredient: '{riceListingId}', portions }] }], drinks: [], snacks: [] },
});

const ON_SITE = [...ORDER_SOURCES];

const siteListing = (price: object, position: number, optionGroups: readonly string[] = [], orderSources: readonly string[] = ON_SITE) => JSON.stringify({ price, position, orderSources, optionGroups });

const extras = {
  name: 'Extras',
  nameMs: null,
  nameZh: null,
  min: 0,
  max: 3,
  mostOfOne: 2,
  defaultOption: null,
  shownAs: 'chips',
  options: [{ name: 'White rice', nameMs: null, nameZh: null, price: 150, usesItem: '{riceId}' }],
};

const legalEntity = {
  registeredName: 'KM Demo Sdn. Bhd.',
  ssmNumber: '202601000123',
  oldSsmNumber: '1478758-K',
  tin: 'C1000000000',
  sst: null,
  msicCode: '56101',
  businessActivity: 'Restaurant',
  address: { lines: ['Lot 1, Jalan Contoh 1'], postcode: '50000', city: 'Kuala Lumpur', state: '14', country: 'MY' },
  contactNumber: '+60123450100',
};

const files = {
  'km-legal-entity.json': JSON.stringify(legalEntity),
  ...sampleItemFiles,
  'extras.json': JSON.stringify(extras),
  'mala-soup-on-site.json': siteListing({ section: 'base', senPer100g: 700, fixedAmount: 0, spice: true }, 1, ['{extrasId}']),
  'dry-stir-fry-on-site.json': siteListing({ section: 'base', senPer100g: 700, fixedAmount: 300, spice: true }, 4, ['{extrasId}']),
  'medium-spice-on-site.json': siteListing({ section: 'spice', chillies: 2 }, 3),
  'iced-lemon-tea-on-site.json': siteListing({ section: 'drink', unitPrice: 350 }, 1),
  'rice-portion.json': siteListing({ section: 'ingredient', sold: { per: 'portion', grams: 50, price: 150, label: null } }, 1, [], ['ordering site']),
  ...lunchPickupOfferFiles,
  'open.json': JSON.stringify(openSettings),
  'closed.json': JSON.stringify(closedSettings),
  'start.json': JSON.stringify(start),
  'one-bowl.json': JSON.stringify(oneBowl),
  'one-bowl-with-option.json': JSON.stringify(oneBowlWithOption),
  'two-bowls.json': JSON.stringify(twoBowlsOf(2, 1)),
  'two-full-bowls.json': JSON.stringify(twoBowlsOf(3, 6)),
  'light-dry-bowl.json': JSON.stringify(dryBowlOf(1, 1)),
  'dry-bowl.json': JSON.stringify(dryBowlOf(2, 6)),
  'held.json': JSON.stringify({ paymentId: '{paymentId}', answer: { answer: 'held', railRef: '{railRef}', rail: 'emulator', family: 'card', scheme: 'visa', releaseIs: 'hold dropped', matchingKey: 'pay_emulated_1' } }),
};

const dryBaseSteps: readonly RecipeStep[] = [
  { line: `${MENU_ITEM_LIST.feature} ${cliName(SetMenuItem.kind)} --name "Kampong Mala Stir-Fry"`, expect: 'accepted', events: [ItemCreated.kind], capture: { dryBaseId: 'events.0.payload.itemId' } },
  { line: `${menu.name} set-listing --item-id {dryBaseId} --from dry-stir-fry.json`, expect: 'accepted', events: [ListingSet.kind] },
];

const onSiteSteps: readonly RecipeStep[] = [
  { line: `${menu.name} set-option-group --from extras.json`, expect: 'accepted', events: [OptionGroupSet.kind], capture: { extrasId: 'events.0.payload.optionGroupId', riceOptionId: 'events.0.payload.options.0.optionId' } },
  { line: `${menu.name} set-listing --item-id {baseId} --from mala-soup-on-site.json`, expect: 'accepted', events: [ListingSet.kind] },
  { line: `${menu.name} set-listing --item-id {dryBaseId} --from dry-stir-fry-on-site.json`, expect: 'accepted', events: [ListingSet.kind] },
  { line: `${menu.name} set-listing --item-id {spiceId} --from medium-spice-on-site.json`, expect: 'accepted', events: [ListingSet.kind] },
  { line: `${menu.name} set-listing --item-id {teaId} --from iced-lemon-tea-on-site.json`, expect: 'accepted', events: [ListingSet.kind] },
  { line: `${menu.name} set-listing --item-id {riceId} --from rice-portion.json`, expect: 'accepted', events: [ListingSet.kind], capture: { riceListingId: 'events.0.payload.listingId' } },
];

const legalEntitySteps: readonly RecipeStep[] = [
  { line: `${org.name} set-legal-entity --from km-legal-entity.json`, expect: 'accepted', capture: { legalEntityId: 'events.0.payload.legalEntityId' } },
  { line: `${org.name} set-outlet-legal-entity --outlet-id {outletId} --legal-entity-id {legalEntityId}`, expect: 'accepted' },
];

const draftStartedAt = (outletSteps: readonly RecipeStep[]): readonly RecipeStep[] => [
  ...outletSteps,
  ...legalEntitySteps,
  ...sampleMenuSteps,
  ...dryBaseSteps,
  ...onSiteSteps,
  { line: 'ordering-site set-ordering-site-settings --from open.json', expect: 'accepted', events: ['ordering site settings set'] },
  { line: `ordering-site start-online-draft --from start.json --codes-to ${HOST_CODES} --as customer`, expect: 'accepted', events: ['online draft started'], capture: { draftId: 'events.0.payload.draftId', dinerId: 'events.0.payload.hostDinerId' } },
];

const draftStarted = draftStartedAt(trxSteps);

const paidByCard = (seenTotal: number, host = asHost): readonly RecipeStep[] => [
  { line: 'seam online-payment arm held' },
  { line: `ordering-site start-share-payment --family card --seen-total ${String(seenTotal)} ${host}`, expect: 'accepted', events: ['online draft locked', 'share payment started'], capture: { paymentId: 'events.1.payload.paymentId' } },
  { line: 'ordering-site show online-orders --draft-id {draftId}', expect: 'rows', row: { draftId: '{draftId}', state: 'locked' }, capture: { railRef: 'rows.0.payments.0.railRef' } },
  { line: 'ordering-site record-payment-answer --from held.json --as system:online-payment', expect: 'accepted', events: ['share payment held', 'online bill issued', 'online order sent to kitchen'] },
];

/** The files and the code file a recipe of another feature needs to run `paidOnlineOrderSteps`. */
export const onlineOrderFiles = files;
export const onlineOrderWrites = [HOST_CODES];

/**
 * A guest's personal pickup order, paid by card at the outlet `outletSteps`
 * make and capture as `outletId`: one bowl of six rice portions (300 g) with
 * a spice and an iced lemon tea, RM24.50, W call number 1, sent to the
 * kitchen. What a recipe of another feature starts from.
 */
export const paidOnlineOrderSteps = (outletSteps: readonly RecipeStep[]): readonly RecipeStep[] => [
  ...draftStartedAt(outletSteps),
  { line: `ordering-site set-diner-lines --from one-bowl.json ${asHost}`, expect: 'accepted', events: ['diner lines set'] },
  ...paidByCard(2_450),
];

const personalPickup = recipe('a guest orders one bowl with an option and a drink for pickup, pays its one share, and gets the best automatic offer', {
  intent: 'At TRX on a Tuesday at 12:10, with "Lunch pickup 12%" given automatically to pickup orders on weekday lunches, and "Pickup 5%" on the same orders, a guest starts a personal order for pickup, fills a bowl with six portions (300 g at RM3.50/50g, RM21.00) with a spice and one option (white rice, RM1.50), adds three iced lemon teas (RM10.50), RM33.00 in all, and pays RM29.05 by card. The online bill is issued with "Lunch pickup 12%" alone, the best automatic offer for pickup (RM3.96 off), and the W call number 1; the order goes to the kitchen.',
  journey: 'ordering-site.personal-pickup',
  files,
  writes: [HOST_CODES],
  steps: onClock('2026-12-08T12:10:00+08:00', [
    ...draftStarted,
    publishLunchPickupStep,
    publishSmallPickupStep,
    { line: `ordering-site set-diner-lines --from one-bowl-with-option.json ${asHost}`, expect: 'accepted', events: ['diner lines set'] },
    ...paidByCard(2_905),
    {
      line: 'ordering-site show online-orders --draft-id {draftId}',
      expect: 'rows',
      row: {
        draftId: '{draftId}',
        state: 'paid',
        callNumber: { kind: 'online', number: 1 },
        total: 2_905,
        discounts: [{ source: { kind: 'offer', offer: { offerId: '{offerId}', revision: 1 } }, amount: 396 }],
        lines: [{ lineId: BOWL }, { parentLineId: BOWL, itemId: '{riceId}' }, { lineId: TEA_LINE, quantity: { kind: 'count', count: 3 } }],
      },
    },
    { line: 'ordering-site show diner-view --diner-id {dinerId}', expect: 'rows', noRow: { state: 'open' } },
  ]),
});

const multipleBowls = recipe('a personal order holds two bowls, each its own priced line, and one under the minimum weight is refused on its own', {
  intent: 'A guest fills two bowls, each with its own base, spice, ingredients and sauce, and a drink and a side on the order. Paying is refused while the second bowl, one portion, is under the minimum weight on its own though the order is over it. Filled to six portions, it pays RM53.50: the bill holds each bowl as its own line priced by its grams at its base\'s tariff, and the kitchen gets each as its own unit.',
  journey: 'ordering-site.multiple-bowls',
  files,
  writes: [HOST_CODES],
  steps: [
    ...draftStarted,
    { line: `ordering-site set-diner-lines --from two-bowls.json ${asHost}`, expect: 'accepted', events: ['diner lines set'] },
    { line: `ordering-site start-share-payment --family card --seen-total 2200 ${asHost}`, expect: { refused: 'bowl under minimum weight', detail: { bowlId: BOWL_2 } } },
    { line: `ordering-site set-diner-lines --from two-full-bowls.json ${asHost}`, expect: 'accepted', events: ['diner lines set'] },
    ...paidByCard(5_350),
    {
      line: 'ordering-site show online-orders --draft-id {draftId}',
      expect: 'rows',
      row: {
        draftId: '{draftId}',
        state: 'paid',
        lines: [
          { lineId: BOWL, quantity: { kind: 'portions' } },
          { lineId: BOWL_2, quantity: { kind: 'portions' } },
          { parentLineId: BOWL_2, itemId: '{riceId}' },
          { lineId: TEA_LINE, quantity: { kind: 'count', count: 1 } },
          { lineId: SNACK_LINE, quantity: { kind: 'count', count: 1 } },
        ],
        kitchenBowls: [BOWL, BOWL_2],
      },
    },
  ],
});

const portionPrice = recipe("a bowl's price is its grams at its base's tariff plus its base's fixed amount, as at the kiosk, and its weight its portions' grams", {
  intent: "A guest's bowl of six 50 g portions on the dry stir-fry base, RM3.50/50g with a fixed amount of RM3.00, is one line: its grams the portions' grams (300 g), its price those grams at the base's tariff (RM21.00) plus the base's RM3.00, as the kiosk prices a weighed bowl (conflict C1). The bill's line holds both, and its fill each ingredient's portions, grams and amount at the tariff. The same bowl of one portion, 50 g, is refused under the minimum weight first.",
  journey: 'ordering-site.portion-price',
  files,
  writes: [HOST_CODES],
  steps: [
    ...draftStarted,
    { line: `ordering-site set-diner-lines --from light-dry-bowl.json ${asHost}`, expect: 'accepted', events: ['diner lines set'] },
    { line: `ordering-site start-share-payment --family card --seen-total 450 ${asHost}`, expect: { refused: 'bowl under minimum weight', detail: { bowlId: BOWL } } },
    { line: `ordering-site set-diner-lines --from dry-bowl.json ${asHost}`, expect: 'accepted', events: ['diner lines set'] },
    ...paidByCard(2_400),
    {
      line: 'ordering-site show online-orders --draft-id {draftId}',
      expect: 'rows',
      row: { draftId: '{draftId}', lines: [{ lineId: BOWL, menuAmount: 2_400, quantity: { kind: 'portions', grams: 300, fixedAmount: 300, fill: [{ itemId: '{riceId}', portions: 6, grams: 300, amount: 2_100 }] } }] },
    },
  ],
});

const draftSurvivesReload = recipe("a diner's lines are still in the draft after a reload, and the same revision written again changes nothing", {
  intent: "The page writes a guest's lines at revision 1, reloads and reads them back from the diner view; writing revision 1 again records nothing, and an older revision is refused.",
  journey: 'ordering-site.draft-survives-reload',
  files,
  writes: [HOST_CODES],
  steps: [
    ...draftStarted,
    { line: `ordering-site set-diner-lines --from one-bowl.json ${asHost}`, expect: 'accepted', events: ['diner lines set'] },
    { line: 'ordering-site show diner-view --diner-id {dinerId}', expect: 'rows', row: { draftId: '{draftId}', revision: 1, lines: { bowls: [{ bowlId: BOWL }] } } },
    { line: `ordering-site set-diner-lines --from one-bowl.json ${asHost}`, expect: 'accepted', events: [] },
    { line: `ordering-site set-diner-lines --from two-bowls.json ${asHost}`, expect: 'accepted', events: ['diner lines set'] },
    { line: `ordering-site set-diner-lines --from one-bowl.json ${asHost}`, expect: { refused: 'stale lines' } },
  ],
});

const billLines = recipe('an online bill holds every line in the shape of a kiosk bill, with when it was placed, its fulfilment and when it is due', {
  intent: "A paid personal order's bill lists the bowl with each ingredient and its portions, the tea, the time it was placed, pickup, and the due time quoted from the kitchen's load.",
  journey: 'ordering-site.bill-lines',
  files,
  writes: [HOST_CODES],
  steps: onClock('2026-12-08T12:10:00+08:00', [
    ...draftStarted,
    { line: `ordering-site set-diner-lines --from one-bowl.json ${asHost}`, expect: 'accepted' },
    ...paidByCard(2_450),
    {
      line: 'ordering-site show online-orders --draft-id {draftId}',
      expect: 'rows',
      row: { fulfilment: 'pickup', placedAt: '2026-12-08T12:10:00+08:00', due: { basis: 'kitchen load' }, lines: [{ lineId: BOWL, quantity: { kind: 'portions', fill: [{ itemId: '{riceId}', portions: 6 }] } }, { lineId: TEA_LINE, quantity: { kind: 'count', count: 1 } }] },
    },
  ]),
});

const soldOutTap = recipe('a sold-out item stays on the menu, marked, and a tap on it is recorded once per draft', {
  intent: 'The rice is marked sold out at TRX and stays on the cabinet, marked: still on the menu, and among the outlet\'s sold-out items. A guest taps it: the tap is recorded. A second tap in the same draft records nothing.',
  journey: 'ordering-site.sold-out-tap',
  files,
  writes: [HOST_CODES],
  steps: [
    ...draftStarted,
    { line: `${menu.name} ${cliName(MarkItemSoldOut.kind)} --outlet-id {outletId} --item-id {riceId}`, expect: 'accepted' },
    { line: `${menu.name} show ${menuItems.name}`, expect: 'rows', row: { itemId: '{riceId}', active: true } },
    { line: `${menu.name} show ${soldOutItems.name}`, expect: 'rows', row: { outletId: '{outletId}', items: [{ itemId: '{riceId}' }] } },
    { line: `ordering-site tap-sold-out-menu-item --item-id {riceId} ${asHost}`, expect: 'accepted', events: ['sold-out menu item tapped'] },
    { line: `ordering-site tap-sold-out-menu-item --item-id {riceId} ${asHost}`, expect: 'accepted', events: [] },
    { line: 'ordering-site show diner-view --diner-id {dinerId}', expect: 'rows', row: { dinerId: '{dinerId}', soldOutTaps: ['{riceId}'] } },
  ],
});

const orderingClosed = recipe('an outlet whose ordering site is off refuses a new online draft, saying so', {
  intent: "TRX's manager switches its ordering site off: a guest's new draft is refused `ordering closed`. The cut-off and trading-hours clauses wait for trading hours (#98).",
  journey: 'ordering-site.closed',
  files,
  writes: [HOST_CODES],
  steps: [
    ...trxSteps,
    { line: 'ordering-site set-ordering-site-settings --from closed.json', expect: 'accepted', events: ['ordering site settings set'] },
    { line: `ordering-site start-online-draft --from start.json --codes-to ${HOST_CODES} --as customer`, expect: { refused: 'ordering closed' } },
    { line: 'ordering-site show ordering-site-settings --outlet-id {outletId} --as customer', expect: 'rows', row: { outletId: '{outletId}', settings: { open: false } } },
  ],
});

const LATER_CODES = ['later-delivery.codes', 'pickup.codes'] as const;

const orderPaid = (startFile: string, codes: string): readonly RecipeStep[] => [
  { line: `ordering-site start-online-draft --from ${startFile} --codes-to ${codes} --as customer`, expect: 'accepted', events: ['online draft started'], capture: { draftId: 'events.0.payload.draftId', dinerId: 'events.0.payload.hostDinerId' } },
  { line: `ordering-site set-diner-lines --from one-bowl.json --code-from ${codes} --serial host --as customer`, expect: 'accepted' },
  ...paidByCard(2_450, `--code-from ${codes} --serial host --as customer`),
];

const deliveryTarget = recipe("a delivery order paid as soon as possible is due its outlet's delivery target after payment, not the pickup lead time", {
  intent: "At TRX, before any delivery target is set, a guest's delivery order paid at 12:10 is quoted the pickup lead time, 20 minutes. Targets of 61 and 0 minutes are refused. TRX's manager sets the delivery target to 25 minutes in the kitchen settings; the pickup lead time stays 20. The next delivery order paid at 12:10 is due at 12:35, quoted 25 minutes from the kitchen's load, the ready time the guest sees and the deadline the KDS queues it by; a pickup order paid then keeps the pickup lead time, due at 12:30.",
  journey: 'ordering-site.delivery-target',
  files: {
    ...files,
    'start-delivery.json': JSON.stringify({ ...start, fulfilment: 'delivery' }),
    'delivery-money.json': JSON.stringify(deliveryMoney),
    'open-for-delivery.json': JSON.stringify(openForDelivery),
  },
  writes: [HOST_CODES, ...LATER_CODES],
  steps: onClock('2026-12-08T12:10:00+08:00', [
    ...trxSteps,
    ...legalEntitySteps,
    ...sampleMenuSteps,
    ...dryBaseSteps,
    ...onSiteSteps,
    { line: 'ordering-site set-ordering-site-money-settings --from delivery-money.json', expect: 'accepted', events: ['ordering site money settings set'] },
    { line: 'ordering-site set-ordering-site-settings --from open-for-delivery.json', expect: 'accepted', events: ['ordering site settings set'] },
    ...orderPaid('start-delivery.json', HOST_CODES),
    {
      line: 'ordering-site show online-orders --draft-id {draftId}',
      expect: 'rows',
      row: { fulfilment: 'delivery', placedAt: '2026-12-08T12:10:00+08:00', due: { basis: 'kitchen load', at: '2026-12-08T12:30:00.000+08:00', quotedMinutes: 20, queueDepth: 0 } },
    },
    { line: 'ordering-site set-delivery-target --outlet-id {outletId} --minutes 61', expect: { invalid: 'Too big: expected number to be <=60' } },
    { line: 'ordering-site set-delivery-target --outlet-id {outletId} --minutes 0', expect: { invalid: 'Too small: expected number to be >=1' } },
    { line: 'ordering-site show ordering-site-settings --outlet-id {outletId} --as customer', expect: 'rows', row: { outletId: '{outletId}', deliveryTargetMinutes: null } },
    { line: 'ordering-site set-delivery-target --outlet-id {outletId} --minutes 25', expect: 'accepted', events: ['delivery target set'] },
    { line: 'ordering-site show ordering-site-settings --outlet-id {outletId} --as customer', expect: 'rows', row: { outletId: '{outletId}', deliveryTargetMinutes: 25 } },
    ...orderPaid('start-delivery.json', LATER_CODES[0]),
    {
      line: 'ordering-site show online-orders --draft-id {draftId}',
      expect: 'rows',
      row: { fulfilment: 'delivery', placedAt: '2026-12-08T12:10:00+08:00', due: { basis: 'kitchen load', at: '2026-12-08T12:35:00.000+08:00', quotedMinutes: 25, queueDepth: 1 } },
    },
    ...orderPaid('start.json', LATER_CODES[1]),
    {
      line: 'ordering-site show online-orders --draft-id {draftId}',
      expect: 'rows',
      row: { fulfilment: 'pickup', placedAt: '2026-12-08T12:10:00+08:00', due: { basis: 'kitchen load', at: '2026-12-08T12:30:00.000+08:00', quotedMinutes: 20, queueDepth: 2 } },
    },
  ]),
});

export const recipes = [personalPickup, multipleBowls, portionPrice, draftSurvivesReload, billLines, soldOutTap, orderingClosed, deliveryTarget];
