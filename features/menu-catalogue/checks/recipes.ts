import { onClock, recipe } from '@makan/cli/kit';
import { cliName } from '@makan/contracts';
import { BusinessDayCloseOrdered, CloseBusinessDay, feature as businessDay } from '../../business-day/domain/index.ts';
import { BasePicked, DraftStarted, LineAdded, LineRemoved, PickBase, SetItemCount, StartDraft, drafts, feature as bill } from '../../bill-and-receipt/domain/index.ts';
import { CategoryLocalNamesSet, ItemCreated, ItemDeactivated, ItemLocalNamesSet, SetCategoryLocalNames, SetItemLocalNames, SetMenuItem, feature as menuItemList } from '../../menu-item-list/domain/index.ts';
import { MENU_ITEM_LIST } from '../../menu-item-list/domain/values.ts';
import { BindStation, OutletSet, SetBrand, SetOutlet, StationBound, feature as organisation } from '../../organisation/domain/index.ts';
import { feature as crm } from '../../crm/domain/index.ts';
import { AddStaff, StaffAdded, feature as staff } from '../../staff/domain/index.ts';
import { CabinetPlaceSet, ListingSet, MenuItemLookSet, OptionGroupSet, SetCabinetPlace, SetMenuItemLook, orderingSiteMenu } from '../domain/index.ts';
import { STATION_SOURCES } from '../domain/values.ts';

/** A bill-and-receipt line at station u1, its names read from that feature's entry (F04). */
const atKiosk = (command: { readonly kind: string }, args = '') => `${bill.name} ${cliName(command.kind)}${args} --station u1`;

const onList = (command: { readonly kind: string }, args = '') => `${MENU_ITEM_LIST.feature} ${cliName(command.kind)}${args}`;

const deactivateMenuItem = (() => {
  const entry = Object.values(menuItemList.commands).find((each) => (each.emits as readonly string[]).includes(ItemDeactivated.kind));
  if (entry === undefined) throw new Error(`${MENU_ITEM_LIST.feature} has no command that emits '${ItemDeactivated.kind}'`);
  return entry.command;
})();

const listingFile = (price: object, position: number, orderSources: readonly string[] = STATION_SOURCES) => JSON.stringify({ price, position, orderSources, optionGroups: [] });

const putOnMenu = <const Id extends string>(item: string, file: string, id: Id) =>
  [
    { line: onList(SetMenuItem, ` ${item}`), expect: 'accepted', events: [ItemCreated.kind], capture: { [id]: 'events.0.payload.itemId' } as { readonly [K in Id]: string } },
    { line: `menu-catalogue set-listing --item-id {${id}} --from ${file}`, expect: 'accepted', events: ['listing set'] },
  ] as const;

/**
 * Sample menu items' own listings, as `set listing --from` reads them: Kampong
 * Mala's bowl, a spice level, an add-on, a drink, and white rice's later price.
 * Each item joins the menu item list by name first (`sampleMenuSteps`). Sample
 * data the client replaces.
 */
export const sampleItemFiles = {
  'mala-soup.json': listingFile({ section: 'base', senPer100g: 700, fixedAmount: 0, spice: true }, 1),
  'dry-stir-fry.json': listingFile({ section: 'base', senPer100g: 700, fixedAmount: 300, spice: true }, 4),
  'medium-spice.json': listingFile({ section: 'spice', chillies: 2 }, 3),
  'white-rice.json': listingFile({ section: 'add-on', unitPrice: 150 }, 1),
  'white-rice-later.json': listingFile({ section: 'add-on', unitPrice: 160 }, 2),
  'iced-lemon-tea.json': listingFile({ section: 'drink', unitPrice: 350 }, 1),
};

/**
 * Steps another feature's recipe starts with: the sample menu's Signature mala
 * base, medium spice, white rice and iced lemon tea, each on the menu item
 * list and on sale, each id captured as baseId, spiceId, riceId and teaId. The
 * lines stay here, the feature that owns them (F04).
 */
export const sampleMenuSteps = [
  ...putOnMenu('--name "Signature mala"', 'mala-soup.json', 'baseId'),
  ...putOnMenu('--name Medium', 'medium-spice.json', 'spiceId'),
  ...putOnMenu('--name "White rice"', 'white-rice.json', 'riceId'),
  ...putOnMenu('--name "Iced lemon tea"', 'iced-lemon-tea.json', 'teaId'),
] as const;

const freeGroup = (name: string, max: number, mostOfOne: number, options: readonly (readonly [string, number])[]) =>
  JSON.stringify({ name, nameMs: null, nameZh: null, min: 0, max, mostOfOne, defaultOption: null, shownAs: 'chips', options: options.map(([option, price]) => ({ name: option, nameMs: null, nameZh: null, price, usesItem: null })) });

/**
 * The two option groups operations put on the sample Signature mala (Joel
 * 2026-12-15): Add-ons, scrambled egg and cheese at RM3.00 each, up to two
 * of each and both, and Lotus
 * root, boiled or fried at no charge, which the kiosk asks of every bowl as
 * "Lotus root (optional)".
 */
export const bowlOptionsMenuFiles = {
  'add-ons.json': freeGroup('Add-ons', 4, 2, [
    ['Scrambled egg', 300],
    ['Cheese', 300],
  ]),
  'lotus-root.json': freeGroup('Lotus root', 1, 1, [
    ['Boiled', 0],
    ['Fried', 0],
  ]),
  'mala-with-options.json': JSON.stringify({ price: { section: 'base', senPer100g: 700, fixedAmount: 0, spice: true }, position: 1, orderSources: STATION_SOURCES, optionGroups: ['{addOnsId}', '{lotusId}'] }),
};

/** After sampleMenuSteps: both groups made and put on Signature mala (baseId), captured as addOnsId, eggId, cheeseId, lotusId and friedId. */
export const bowlOptionsMenuSteps = [
  { line: 'menu-catalogue set-option-group --from add-ons.json', expect: 'accepted', events: [OptionGroupSet.kind], capture: { addOnsId: 'events.0.payload.optionGroupId', eggId: 'events.0.payload.options.0.optionId', cheeseId: 'events.0.payload.options.1.optionId' } },
  { line: 'menu-catalogue set-option-group --from lotus-root.json', expect: 'accepted', events: [OptionGroupSet.kind], capture: { lotusId: 'events.0.payload.optionGroupId', friedId: 'events.0.payload.options.1.optionId' } },
  { line: 'menu-catalogue set-listing --item-id {baseId} --from mala-with-options.json', expect: 'accepted', events: [ListingSet.kind] },
] as const;

/** The step another feature's recipe gives the sample Signature mala (baseId) its Malay and Chinese names with, and the menu row that shows them (kds.md K33). */
export const localNamesSteps = [
  { line: onList(SetItemLocalNames, ' --item-id {baseId} --name-ms "Mala istimewa" --name-zh "招牌麻辣"'), expect: 'accepted', events: [ItemLocalNamesSet.kind] },
  { line: 'menu-catalogue show menu-items', expect: 'rows', row: { name: 'Signature mala', nameMs: 'Mala istimewa', nameZh: '招牌麻辣' } },
  { line: 'menu-catalogue show menu-items --station kds-1', expect: 'rows', row: { name: 'Signature mala', nameMs: 'Mala istimewa', nameZh: '招牌麻辣' } },
] as const;

/** A soup that offers no spice level, its own listing as `set listing --from` reads it. */
export const noSpiceBaseFiles = {
  'collagen-soup.json': listingFile({ section: 'base', senPer100g: 700, fixedAmount: 0, spice: false }, 2),
};

/** The steps (two, to spread) another feature's recipe puts the no-spice soup on the menu with, its id captured as collagenId. */
export const noSpiceBaseStep = putOnMenu('--name "Collagen soup"', 'collagen-soup.json', 'collagenId');

/** A base priced at RM3.85 per 100 g: no 50 g price in whole sen, so it never goes on sale (Joel 2026-12-12: RM3.50/50g everywhere a customer sees). */
export const basePricePer50g = recipe("a base whose price per 100 g does not halve to a whole sen is refused, so every customer sees a base's price per 50 g", {
  intent: 'Every customer sees a base priced per 50 g, RM3.50/50g at Kampong Mala. So a base priced RM3.85 per 100 g, which has no price per 50 g in whole sen, is refused and never goes on sale; at RM7.00 per 100 g it goes on sale.',
  files: { ...sampleItemFiles, 'odd-rate-base.json': listingFile({ section: 'base', senPer100g: 385, fixedAmount: 0, spice: true }, 1) },
  steps: [
    { line: onList(SetMenuItem, ' --name "House mala"'), expect: 'accepted', events: [ItemCreated.kind], capture: { soupId: 'events.0.payload.itemId' } },
    { line: 'menu-catalogue set-listing --item-id {soupId} --from odd-rate-base.json', expect: { refused: 'tariff not whole per 50 g', detail: { senPer100g: 385 } } },
    { line: 'menu-catalogue set-listing --item-id {soupId} --from mala-soup.json', expect: 'accepted', events: ['listing set'] },
    { line: 'menu-catalogue show menu-items', expect: 'rows', row: { name: 'House mala', price: { senPer100g: 700 } } },
  ],
});

export const soupSpiceChoice = recipe('a manager says for every soup whether it offers a spice level; a soup without the choice is refused', {
  journey: 'menu-catalogue.soup-spice-choice',
  intent: 'A soup put on sale saying nothing about spice is refused, so no soup reaches the kiosk with a guessed setting. Signature mala goes on sale offering a spice level; the manager switching it off is a change, and the menu shows it offers none; a collagen soup goes on sale offering none from the start.',
  files: {
    ...sampleItemFiles,
    ...noSpiceBaseFiles,
    'soup-spice-unsaid.json': listingFile({ section: 'base', senPer100g: 700, fixedAmount: 0 }, 1),
    'mala-soup-no-spice.json': listingFile({ section: 'base', senPer100g: 700, fixedAmount: 0, spice: false }, 1),
  },
  steps: [
    { line: onList(SetMenuItem, ' --name "Signature mala"'), expect: 'accepted', events: [ItemCreated.kind], capture: { soupId: 'events.0.payload.itemId' } },
    { line: 'menu-catalogue set-listing --item-id {soupId} --from soup-spice-unsaid.json', expect: { refused: 'spice not set' } },
    { line: 'menu-catalogue set-listing --item-id {soupId} --from mala-soup.json', expect: 'accepted', events: ['listing set'] },
    { line: 'menu-catalogue show menu-items', expect: 'rows', row: { name: 'Signature mala', price: { spice: true } } },
    { line: 'menu-catalogue set-listing --item-id {soupId} --from mala-soup-no-spice.json', expect: 'accepted', events: ['price or tariff changed'] },
    { line: 'menu-catalogue show menu-items', expect: 'rows', row: { name: 'Signature mala', price: { spice: false } } },
    ...noSpiceBaseStep,
    { line: 'menu-catalogue show menu-items', expect: 'rows', row: { name: 'Collagen soup', price: { spice: false } } },
  ],
});

export const setUpTheMenu = recipe('set up the sample menu, change an item, take it off', {
  intent:
    'Put a base at RM7.00 per 100 g and an add-on at RM1.50 on the menu item list: the add-on is on the menu with no price until its own listing puts it on sale at RM1.50. Move the add-on to second place and raise it to RM1.60; it stays an add-on. Then take it off the menu item list: it stays listed, no longer offered.',
  files: sampleItemFiles,
  steps: [
    ...putOnMenu('--name "Signature mala"', 'mala-soup.json', 'baseId'),
    { line: onList(SetMenuItem, ' --name "White rice"'), expect: 'accepted', events: [ItemCreated.kind], capture: { riceId: 'events.0.payload.itemId' } },
    { line: 'menu-catalogue show menu-items', expect: 'rows', row: { itemId: '{riceId}', name: 'White rice', price: null, position: null, listings: [], active: true } },
    { line: 'menu-catalogue set-listing --item-id {riceId} --from white-rice.json', expect: 'accepted', events: ['listing set'] },
    { line: 'menu-catalogue set-listing --item-id {riceId} --from white-rice-later.json', expect: 'accepted', events: ['price or tariff changed', 'listing set'] },
    { line: 'menu-catalogue set-listing --item-id {riceId} --from medium-spice.json', expect: { refused: 'section is fixed' } },
    { line: onList(deactivateMenuItem, ' --item-id {riceId}'), expect: 'accepted', events: [ItemDeactivated.kind] },
    { line: 'menu-catalogue show menu-items', expect: 'rows', row: { active: false, position: 2, price: { unitPrice: 160 } } },
  ],
});

/** A look at u1's menu that finds a row: what a station holds after it syncs (station sync). Other features' recipes check the kiosk's menu with it. */
export const menuAtKioskStep = (row: Readonly<Record<string, unknown>>) => ({ line: 'menu-catalogue show menu-items --station u1', expect: 'rows', row }) as const;

/** The white rice's new price (RM1.60) and place, recorded in the cloud: another feature's recipe changes the menu with it. */
export const riceLaterStep = { line: 'menu-catalogue set-listing --item-id {riceId} --from white-rice-later.json', expect: 'accepted', events: ['price or tariff changed'] } as const;

export const menuReachesKiosk = recipe("the menu the owner sets reaches the outlet's kiosk: a new item, a new price, an item taken off", {
  journey: 'menu-catalogue.menu-reaches-kiosk',
  intent: "Station u1 syncs with its cloud before each step it takes (station sync: the same pull the kiosk makes every 30 s). White rice put on sale at RM1.50 shows at the kiosk; raised to RM1.60 it shows the new price; taken off the menu item list, it shows as not offered. A bowl already on the bill keeps the rate it was started with: the draft's Signature mala stays RM7.00 per 100 g after the cloud raises it to RM8.00.",
  files: { ...sampleItemFiles, 'mala-soup-later.json': listingFile({ section: 'base', senPer100g: 800, fixedAmount: 0, spice: true }, 1) },
  steps: [
    ...putOnMenu('--name "Signature mala"', 'mala-soup.json', 'baseId'),
    ...putOnMenu('--name "White rice"', 'white-rice.json', 'riceId'),
    menuAtKioskStep({ name: 'White rice', price: { unitPrice: 150 }, active: true }),
    riceLaterStep,
    menuAtKioskStep({ name: 'White rice', price: { unitPrice: 160 } }),
    { line: onList(deactivateMenuItem, ' --item-id {riceId}'), expect: 'accepted', events: [ItemDeactivated.kind] },
    menuAtKioskStep({ name: 'White rice', active: false }),
    { line: atKiosk(StartDraft), expect: 'accepted', events: [DraftStarted.kind], capture: { draftId: 'events.0.payload.draftId' } },
    { line: atKiosk(PickBase, ' --draft-id {draftId} --item-id {baseId}'), expect: 'accepted', events: [BasePicked.kind] },
    { line: 'menu-catalogue set-listing --item-id {baseId} --from mala-soup-later.json', expect: 'accepted', events: ['price or tariff changed'] },
    menuAtKioskStep({ name: 'Signature mala', price: { senPer100g: 800 } }),
    { line: `${bill.name} show ${drafts.name} --station u1`, expect: 'rows', row: { base: { name: 'Signature mala', senPer100g: 700 } } },
  ],
});

/** KM Test's outlet manager: marking an item sold out at their own outlet is theirs to do too (staff-roles R6). */
const KM_MANAGER = '01a20000-0000-7000-8000-00000000a0b2';

/** The second outlet's manager: KM Test is not theirs. */
const KM_TWO_MANAGER = '01a20000-0000-7000-8000-00000000a0b3';

const SOLD_OUT_DAY = '2026-11-30T09:00:00+08:00';

/**
 * KM Test, captured as {outletId}, with kiosk u1 and kitchen display kds-1
 * bound, and its outlet manager; KM Two, captured as {otherOutletId}, with
 * kiosk u2 and its own manager: organisation's demo shop, written out here because
 * organisation's recipes import this file's sample menu, so importing theirs
 * back would be a cycle.
 */
const soldOutShopSteps = [
  { line: `${organisation.name} ${cliName(SetBrand.kind)} --name KampongMala`, expect: 'accepted', capture: { brandId: 'events.0.payload.brandId' } },
  { line: `${organisation.name} ${cliName(SetOutlet.kind)} --brand-id {brandId} --name "KM Test" --reporting-hour 0 --trading test`, expect: 'accepted', events: [OutletSet.kind], capture: { outletId: 'events.0.payload.outletId' } },
  { line: `${organisation.name} ${cliName(BindStation.kind)} --station-id u1 --outlet-id {outletId} --name "u1" --role unattended --token sold-out-recipe-station-token-u1`, expect: 'accepted', events: [StationBound.kind] },
  { line: `${organisation.name} ${cliName(BindStation.kind)} --station-id kds-1 --outlet-id {outletId} --name "Kitchen" --role kds --token sold-out-recipe-station-token-kds1`, expect: 'accepted', events: [StationBound.kind] },
  { line: `${staff.name} ${cliName(AddStaff.kind)} --staff-id ${KM_MANAGER} --role outlet-manager --outlet-ids {outletId}`, expect: 'accepted', events: [StaffAdded.kind] },
  { line: `${organisation.name} ${cliName(SetOutlet.kind)} --brand-id {brandId} --name "KM Two" --reporting-hour 0 --trading test`, expect: 'accepted', events: [OutletSet.kind], capture: { otherOutletId: 'events.0.payload.outletId' } },
  { line: `${organisation.name} ${cliName(BindStation.kind)} --station-id u2 --outlet-id {otherOutletId} --name "u2" --role unattended --token sold-out-recipe-station-token-u2`, expect: 'accepted', events: [StationBound.kind] },
  { line: `${staff.name} ${cliName(AddStaff.kind)} --staff-id ${KM_TWO_MANAGER} --role outlet-manager --outlet-ids {otherOutletId}`, expect: 'accepted', events: [StaffAdded.kind] },
] as const;

export const soldOut = recipe('a manager marks a drink and a base sold out at an outlet; every kiosk there shows it and refuses it; a draft that holds it keeps it; marked available, it sells again', {
  journey: 'menu-catalogue.sold-out',
  intent:
    "At KM Test a diner at station u1 has one iced lemon tea on the draft. At 10:00 the owner marks the tea sold out: kiosk u1 and kitchen display kds-1 there show it sold out, recorded with the owner and the time. The draft keeps its tea, but a second tea is refused \"sold out\". KM Two's kiosk u2 still sells the tea, and KM Two's manager may not mark anything at KM Test. Marking it again changes nothing. A spice level never sells out. KM Test's outlet manager marks Signature mala sold out: a new bowl of it is refused. The diner at u1 takes the held tea off. The manager marks the tea available again (twice: the second changes nothing): the kiosks show nothing sold out but the soup, and a tea goes back on the draft. The owner closes KM Test's day, and the soup stays sold out.",
  files: sampleItemFiles,
  steps: onClock(SOLD_OUT_DAY, [
    ...soldOutShopSteps,
    ...sampleMenuSteps,
    { line: atKiosk(StartDraft), expect: 'accepted', events: [DraftStarted.kind], capture: { draftId: 'events.0.payload.draftId' } },
    { line: atKiosk(SetItemCount, ' --draft-id {draftId} --item-id {teaId} --count 1'), expect: 'accepted', events: [LineAdded.kind] },
    { line: 'menu-catalogue mark-item-sold-out --outlet-id {outletId} --item-id {teaId} --at 2026-11-30T10:00:00+08:00', expect: 'accepted', events: ['item marked sold out'], capture: { ownerId: 'events.0.actor.staffId' } },
    { line: 'menu-catalogue show sold-out-items --station u1', expect: 'rows', row: { outletId: '{outletId}', items: [{ itemId: '{teaId}', staffId: '{ownerId}', stationId: null, at: '2026-11-30T02:00:00.000Z' }] } },
    { line: 'menu-catalogue show sold-out-items --station kds-1', expect: 'rows', row: { outletId: '{outletId}', items: [{ itemId: '{teaId}' }] } },
    { line: `${bill.name} show ${drafts.name} --station u1`, expect: 'rows', row: { lines: [{ itemId: '{teaId}', count: 1 }] } },
    { line: atKiosk(SetItemCount, ' --draft-id {draftId} --item-id {teaId} --count 2'), expect: { refused: 'sold out' } },
    { line: `${bill.name} ${cliName(StartDraft.kind)} --station u2`, expect: 'accepted', events: [DraftStarted.kind], capture: { twoDraftId: 'events.0.payload.draftId' } },
    { line: `${bill.name} ${cliName(SetItemCount.kind)} --draft-id {twoDraftId} --item-id {teaId} --count 1 --station u2`, expect: 'accepted', events: [LineAdded.kind] },
    { line: `menu-catalogue mark-item-sold-out --outlet-id {outletId} --item-id {riceId} --as staff:${KM_TWO_MANAGER}`, expect: { refused: 'outside your outlets' } },
    { line: 'menu-catalogue mark-item-sold-out --outlet-id {outletId} --item-id {teaId}', expect: 'accepted', events: [] },
    { line: 'menu-catalogue mark-item-sold-out --outlet-id {outletId} --item-id {spiceId}', expect: { refused: 'spice never sells out' } },
    { line: `menu-catalogue mark-item-sold-out --outlet-id {outletId} --item-id {baseId} --as staff:${KM_MANAGER}`, expect: 'accepted', events: ['item marked sold out'] },
    { line: atKiosk(PickBase, ' --draft-id {draftId} --item-id {baseId}'), expect: { refused: 'sold out' } },
    { line: atKiosk(SetItemCount, ' --draft-id {draftId} --item-id {teaId} --count 0'), expect: 'accepted', events: [LineRemoved.kind] },
    { line: `menu-catalogue mark-item-available --outlet-id {outletId} --item-id {teaId} --as staff:${KM_MANAGER}`, expect: 'accepted', events: ['item marked available'] },
    { line: `menu-catalogue mark-item-available --outlet-id {outletId} --item-id {teaId} --as staff:${KM_MANAGER}`, expect: 'accepted', events: [] },
    { line: 'menu-catalogue show sold-out-items --station u1', expect: 'rows', row: { outletId: '{outletId}', items: [{ itemId: '{baseId}', staffId: KM_MANAGER }] }, noRow: { items: [{ itemId: '{teaId}' }] } },
    { line: atKiosk(SetItemCount, ' --draft-id {draftId} --item-id {teaId} --count 1'), expect: 'accepted', events: [LineAdded.kind] },
    { line: `${businessDay.name} ${cliName(CloseBusinessDay.kind)} --outlet-id {outletId} --business-day 2026-11-30 --reason "Ran out of soup base" --at 2026-11-30T21:00:00+08:00`, expect: 'accepted', events: [BusinessDayCloseOrdered.kind] },
    { line: 'menu-catalogue show sold-out-items --station u1', expect: 'rows', row: { outletId: '{outletId}', items: [{ itemId: '{baseId}', staffId: KM_MANAGER }] } },
  ]),
});

const lotusFiles = {
  'fried-lotus.json': listingFile({ section: 'add-on', unitPrice: 600 }, 1),
  'fried-lotus-ingredient.json': JSON.stringify({ price: { section: 'ingredient', sold: { per: 'portion', grams: 50, price: 350, label: null } }, position: 1, orderSources: ['ordering site'], optionGroups: [] }),
  'fried-lotus-at-stations.json': JSON.stringify({ price: { section: 'ingredient', sold: { per: 'portion', grams: 50, price: 350, label: null } }, position: 1, orderSources: ['unattended', 'ordering site'], optionGroups: [] }),
  'fried-lotus-as-drink.json': JSON.stringify({ price: { section: 'drink', unitPrice: 600 }, position: 1, orderSources: ['unattended', 'cashier'], optionGroups: [] }),
};

export const itemTwoListings = recipe('one menu item listed as a snack and as a bowl ingredient: sold as a snack, sold out in both listings', {
  intent:
    "The owner adds Deep-Fried Lotus Root (item code 108, Fried Items) to the menu item list and puts it on sale as a snack at RM6.00, and lists the same item as an ingredient on the ordering site, 50 g at RM3.50. The menu holds one item with two listings, each at its own price and on its own order sources; an ingredient listing named for a station, or a second listing the stations would sell (a drink), is refused. Kiosk u1 at KM Test holds both listings and sells it as a snack. The owner marks the item sold out at KM Test: it is sold out in every section it is listed in, so the kiosk refuses another one. The snack listing is the item's own and cannot be removed; the ingredient listing can.",
  files: lotusFiles,
  steps: onClock(SOLD_OUT_DAY, [
    ...soldOutShopSteps,
    ...putOnMenu('--name "Deep-Fried Lotus Root" --code 108 --category "Fried Items"', 'fried-lotus.json', 'lotusId'),
    { line: 'menu-catalogue set-listing --item-id {lotusId} --from fried-lotus-ingredient.json', expect: 'accepted', events: ['listing set'], capture: { ingredientId: 'events.0.payload.listingId' } },
    { line: 'menu-catalogue set-listing --item-id {lotusId} --from fried-lotus-at-stations.json', expect: { refused: 'stations sell one listing', detail: { section: 'ingredient' } } },
    { line: 'menu-catalogue set-listing --item-id {lotusId} --from fried-lotus-as-drink.json', expect: { refused: 'section is fixed', detail: { section: 'add-on' } } },
    {
      line: 'menu-catalogue show menu-items',
      expect: 'rows',
      row: {
        itemId: '{lotusId}',
        code: '108',
        category: 'Fried Items',
        price: { section: 'add-on', unitPrice: 600 },
        listings: [
          { listingId: '{lotusId}', price: { section: 'add-on', unitPrice: 600 }, orderSources: ['unattended', 'cashier'] },
          { listingId: '{ingredientId}', price: { section: 'ingredient', sold: { per: 'portion', grams: 50, price: 350 } }, orderSources: ['ordering site'] },
        ],
      },
    },
    menuAtKioskStep({ itemId: '{lotusId}', price: { section: 'add-on', unitPrice: 600 }, listings: [{ listingId: '{lotusId}' }, { listingId: '{ingredientId}' }] }),
    { line: atKiosk(StartDraft), expect: 'accepted', events: [DraftStarted.kind], capture: { draftId: 'events.0.payload.draftId' } },
    { line: atKiosk(SetItemCount, ' --draft-id {draftId} --item-id {lotusId} --count 1'), expect: 'accepted', events: [LineAdded.kind] },
    { line: 'menu-catalogue mark-item-sold-out --outlet-id {outletId} --item-id {lotusId}', expect: 'accepted', events: ['item marked sold out'] },
    { line: 'menu-catalogue show sold-out-items --station u1', expect: 'rows', row: { outletId: '{outletId}', items: [{ itemId: '{lotusId}' }] } },
    { line: atKiosk(SetItemCount, ' --draft-id {draftId} --item-id {lotusId} --count 2'), expect: { refused: 'sold out' } },
    { line: 'menu-catalogue remove-listing --item-id {lotusId} --listing-id {lotusId}', expect: { refused: 'section is fixed', detail: { section: 'add-on' } } },
    { line: 'menu-catalogue remove-listing --item-id {lotusId} --listing-id {ingredientId}', expect: 'accepted', events: ['listing removed'] },
    { line: 'menu-catalogue show menu-items', expect: 'rows', row: { itemId: '{lotusId}', listings: [{ listingId: '{lotusId}' }] } },
  ]),
});

const onMenu = (command: { readonly kind: string }, args: string) => `menu-catalogue ${cliName(command.kind)} ${args}`;

const everywhere = [...STATION_SOURCES, 'ordering site'];

const siteMenuFiles = {
  'lotus-root.json': JSON.stringify({ price: { section: 'ingredient', sold: { per: 'portion', grams: 50, price: 350, label: null } }, position: 1, orderSources: ['ordering site'], optionGroups: [] }),
  'lotus-root-look.json': JSON.stringify({ look: { shape: 'ring', colours: ['#e9dcc3', '#b8946a'] } }),
  'lotus-root-place.json': JSON.stringify({ place: { cabinet: 1, trayPosition: 3 } }),
  'lotus-root-moved.json': JSON.stringify({ place: { cabinet: 1, trayPosition: 5 } }),
  'no-place.json': JSON.stringify({ place: null }),
  'lotus-root-cost.json': JSON.stringify({ cost: { per: '100 g', sen: 180 }, appliesFrom: '2026-11-01' }),
  'mala-soup-site.json': listingFile({ section: 'base', senPer100g: 700, fixedAmount: 0, spice: true }, 1, everywhere),
  'medium-spice-site.json': listingFile({ section: 'spice', chillies: 2 }, 3, everywhere),
  'white-rice.json': sampleItemFiles['white-rice.json'],
  'sweetness.json': JSON.stringify({
    name: 'Sweetness',
    nameMs: 'Kemanisan',
    nameZh: '甜度',
    min: 1,
    max: 1,
    mostOfOne: 1,
    defaultOption: 0,
    shownAs: 'chips',
    options: [
      { name: 'Normal', nameMs: 'Biasa', nameZh: '正常', price: 0, usesItem: null },
      { name: 'Less sugar', nameMs: 'Kurang manis', nameZh: '少糖', price: 0, usesItem: null },
    ],
  }),
  'tea-site.json': JSON.stringify({ price: { section: 'drink', unitPrice: 700 }, position: 1, orderSources: everywhere, optionGroups: ['{sweetnessId}'] }),
  'tea-place.json': JSON.stringify({ place: { cabinet: 1, trayPosition: 4 } }),
  'fried-lotus-site.json': listingFile({ section: 'add-on', unitPrice: 600 }, 1, everywhere),
};

export const siteMenu = recipe("the owner lists ingredients, a bowl, a spice level, a drink and a snack on the ordering site, and anyone reads the ordering site's menu with sold-out items marked and no cost", {
  intent:
    "The owner makes a Sweetness group and puts Lotus Root (item code 119, Vegetables & Mushrooms) on the ordering site as an ingredient, 50 g at RM3.50, with its Malay and Chinese names, its category's Malay and Chinese names, a ring look and its tray third in the first cabinet, and records its cost. A name for a category no item holds is refused. The tray moves to fifth, which the menu shows, is taken out of the cabinets and put back; setting the same look again changes nothing. Signature mala and its medium spice go on the ordering site too, so a bowl can be built there; Thai Milk Tea with Sweetness; Deep-Fried Lotus Root as a snack at RM6.00. White rice stays on the stations only. Only an ingredient listing takes a cabinet place. KM Test's manager marks Lotus Root sold out there. Anyone reading the ordering site's menu, with no sign-in, sees each menu item with its names in three languages, its category, look and its listings on the site with their prices, option groups and cabinet places, the category's names, the Sweetness group, and Lotus Root sold out at KM Test, still on the menu; white rice has no listing there, so the site shows it nowhere; no row holds a cost or an item code.",
  files: siteMenuFiles,
  steps: onClock(SOLD_OUT_DAY, [
    ...soldOutShopSteps,
    { line: 'menu-catalogue set-option-group --from sweetness.json', expect: 'accepted', events: [OptionGroupSet.kind], capture: { sweetnessId: 'events.0.payload.optionGroupId' } },
    ...putOnMenu('--name "Lotus Root" --code 119 --category "Vegetables & Mushrooms"', 'lotus-root.json', 'rootId'),
    { line: onList(SetItemLocalNames, ' --item-id {rootId} --name-ms "Akar Teratai" --name-zh 莲藕'), expect: 'accepted', events: [ItemLocalNamesSet.kind] },
    { line: onList(SetCategoryLocalNames, ' --category "Vegetables & Mushrooms" --name-ms "Sayur & Cendawan" --name-zh 蔬菜菌菇'), expect: 'accepted', events: [CategoryLocalNamesSet.kind] },
    { line: onList(SetCategoryLocalNames, ' --category Desserts --name-ms "Pencuci mulut" --name-zh 甜品'), expect: { refused: 'unknown category' } },
    { line: onMenu(SetMenuItemLook, '--item-id {rootId} --from lotus-root-look.json'), expect: 'accepted', events: [MenuItemLookSet.kind] },
    { line: onMenu(SetMenuItemLook, '--item-id {rootId} --from lotus-root-look.json'), expect: 'accepted', events: [] },
    { line: onMenu(SetCabinetPlace, '--item-id {rootId} --listing-id {rootId} --from lotus-root-place.json'), expect: 'accepted', events: [CabinetPlaceSet.kind] },
    { line: onMenu(SetCabinetPlace, '--item-id {rootId} --listing-id {rootId} --from lotus-root-moved.json'), expect: 'accepted', events: [CabinetPlaceSet.kind] },
    { line: 'menu-catalogue show menu-items', expect: 'rows', row: { itemId: '{rootId}', look: { shape: 'ring' }, listings: [{ listingId: '{rootId}', cabinetPlace: { cabinet: 1, trayPosition: 5 } }] } },
    { line: onMenu(SetCabinetPlace, '--item-id {rootId} --listing-id {rootId} --from no-place.json'), expect: 'accepted', events: [CabinetPlaceSet.kind] },
    { line: onMenu(SetCabinetPlace, '--item-id {rootId} --listing-id {rootId} --from lotus-root-place.json'), expect: 'accepted', events: [CabinetPlaceSet.kind] },
    { line: 'menu-catalogue set-item-cost --item-id {rootId} --from lotus-root-cost.json', expect: 'accepted', events: ['item cost set'] },
    ...putOnMenu('--name "Signature mala"', 'mala-soup-site.json', 'baseId'),
    { line: onList(SetItemLocalNames, ' --item-id {baseId} --name-ms "Mala Istimewa" --name-zh 招牌麻辣'), expect: 'accepted', events: [ItemLocalNamesSet.kind] },
    ...putOnMenu('--name Medium', 'medium-spice-site.json', 'spiceId'),
    { line: onList(SetMenuItem, ' --name "Thai Milk Tea"'), expect: 'accepted', events: [ItemCreated.kind], capture: { teaId: 'events.0.payload.itemId' } },
    { line: 'menu-catalogue set-listing --item-id {teaId} --from tea-site.json', expect: 'accepted', events: [ListingSet.kind] },
    { line: onMenu(SetCabinetPlace, '--item-id {teaId} --listing-id {teaId} --from tea-place.json'), expect: { refused: 'not an ingredient listing', detail: { section: 'drink' } } },
    ...putOnMenu('--name "Deep-Fried Lotus Root" --category "Fried Items"', 'fried-lotus-site.json', 'lotusId'),
    ...putOnMenu('--name "White rice"', 'white-rice.json', 'riceId'),
    { line: `menu-catalogue mark-item-sold-out --outlet-id {outletId} --item-id {rootId} --as staff:${KM_MANAGER}`, expect: 'accepted', events: ['item marked sold out'] },
    {
      line: `menu-catalogue show ${orderingSiteMenu.name} --as customer`,
      expect: 'rows',
      row: {
        menuItems: [
          {
            itemId: '{rootId}',
            name: 'Lotus Root',
            nameMs: 'Akar Teratai',
            nameZh: '莲藕',
            category: 'Vegetables & Mushrooms',
            look: { shape: 'ring', colours: ['#e9dcc3', '#b8946a'] },
            listings: [{ listingId: '{rootId}', price: { section: 'ingredient', sold: { per: 'portion', grams: 50, price: 350 } }, cabinetPlace: { cabinet: 1, trayPosition: 3 } }],
            code: undefined,
            cost: undefined,
            costs: undefined,
          },
          { itemId: '{baseId}', name: 'Signature mala', nameMs: 'Mala Istimewa', nameZh: '招牌麻辣', listings: [{ listingId: '{baseId}', price: { section: 'base', senPer100g: 700, fixedAmount: 0, spice: true }, cabinetPlace: null }], code: undefined },
          { itemId: '{spiceId}', name: 'Medium', listings: [{ listingId: '{spiceId}', price: { section: 'spice', chillies: 2 }, cabinetPlace: null }] },
          { itemId: '{teaId}', name: 'Thai Milk Tea', look: null, listings: [{ listingId: '{teaId}', price: { section: 'drink', unitPrice: 700 }, optionGroups: ['{sweetnessId}'], cabinetPlace: null }] },
          { itemId: '{lotusId}', name: 'Deep-Fried Lotus Root', category: 'Fried Items', listings: [{ listingId: '{lotusId}', price: { section: 'add-on', unitPrice: 600 } }] },
          { itemId: '{riceId}', name: 'White rice', listings: [] },
        ],
        categories: [{ category: 'Vegetables & Mushrooms', nameMs: 'Sayur & Cendawan', nameZh: '蔬菜菌菇' }],
        optionGroups: [{ optionGroupId: '{sweetnessId}', name: 'Sweetness', nameMs: 'Kemanisan', nameZh: '甜度', options: [{ name: 'Normal', nameMs: 'Biasa', nameZh: '正常', price: 0 }, { name: 'Less sugar', price: 0 }] }],
        soldOut: [{ outletId: '{outletId}', items: ['{rootId}'] }],
      },
    },
  ]),
});

export const itemCostHistory = recipe("an item's cost changes and the earlier cost is kept; only the owner reads costs", {
  journey: 'menu-catalogue.cost-history',
  intent:
    "The owner records Deep-Fried Lotus Root's cost as RM2.10 per 100 g from 1 Dec, then RM2.40 from 10 Dec: both are kept, each with the day it applies from. KM Test's outlet manager reads the menu, whose rows hold no cost, but not the costs.",
  files: {
    ...lotusFiles,
    'lotus-cost.json': JSON.stringify({ cost: { per: '100 g', sen: 210 }, appliesFrom: '2026-12-01' }),
    'lotus-cost-later.json': JSON.stringify({ cost: { per: '100 g', sen: 240 }, appliesFrom: '2026-12-10' }),
  },
  steps: onClock(SOLD_OUT_DAY, [
    ...soldOutShopSteps,
    ...putOnMenu('--name "Deep-Fried Lotus Root" --code 108 --category "Fried Items"', 'fried-lotus.json', 'lotusId'),
    { line: 'menu-catalogue set-item-cost --item-id {lotusId} --from lotus-cost.json', expect: 'accepted', events: ['item cost set'] },
    { line: 'menu-catalogue set-item-cost --item-id {lotusId} --from lotus-cost-later.json', expect: 'accepted', events: ['item cost set'] },
    {
      line: 'menu-catalogue show item-costs',
      expect: 'rows',
      row: {
        itemId: '{lotusId}',
        costs: [
          { cost: { per: '100 g', sen: 210 }, appliesFrom: '2026-12-01' },
          { cost: { per: '100 g', sen: 240 }, appliesFrom: '2026-12-10' },
        ],
      },
    },
    { line: `menu-catalogue show item-costs --as staff:${KM_MANAGER}`, expect: 'not allowed' },
    { line: `menu-catalogue show menu-items --as staff:${KM_MANAGER}`, expect: 'rows', row: { itemId: '{lotusId}', code: '108', cost: undefined, costs: undefined } },
  ]),
});

export const noOptionsUntilMade = recipe('a new menu holds no item, price, option group or offer until the owner makes one, and a listing on the ordering site takes an option group', {
  journey: 'menu-catalogue.no-default-options',
  intent:
    "A new group's menu holds no item, so no price, no option group, and its offer catalogue no offer: nothing is seeded. The owner makes a Sweetness group (choose exactly one, Normal by default, or Less sugar), puts Thai Milk Tea on sale as a drink at RM7.00, then puts the tea's own listing on the ordering site too, with Sweetness; a group no one made is refused.",
  files: {
    'sweetness.json': JSON.stringify({
      name: 'Sweetness',
      nameMs: 'Kemanisan',
      nameZh: '甜度',
      min: 1,
      max: 1,
      mostOfOne: 1,
      defaultOption: 0,
      shownAs: 'chips',
      options: [
        { name: 'Normal', nameMs: 'Biasa', nameZh: '正常', price: 0, usesItem: null },
        { name: 'Less sugar', nameMs: 'Kurang manis', nameZh: '少糖', price: 0, usesItem: null },
      ],
    }),
    'thai-milk-tea.json': listingFile({ section: 'drink', unitPrice: 700 }, 1),
    'tea-online.json': JSON.stringify({ price: { section: 'drink', unitPrice: 700 }, position: 1, orderSources: ['unattended', 'cashier', 'ordering site'], optionGroups: ['{sweetnessId}'] }),
    'tea-online-unmade.json': JSON.stringify({ price: { section: 'drink', unitPrice: 700 }, position: 1, orderSources: ['unattended', 'cashier', 'ordering site'], optionGroups: ['{teaId}'] }),
  },
  steps: [
    { line: 'menu-catalogue show option-groups', expect: 'rows', noRow: {} },
    { line: 'menu-catalogue show menu-items', expect: 'rows', noRow: {} },
    { line: `${crm.name} show offers`, expect: 'rows', noRow: {} },
    { line: 'menu-catalogue set-option-group --from sweetness.json', expect: 'accepted', events: ['option group set'], capture: { sweetnessId: 'events.0.payload.optionGroupId', normalId: 'events.0.payload.options.0.optionId' } },
    { line: 'menu-catalogue show option-groups', expect: 'rows', row: { optionGroupId: '{sweetnessId}', name: 'Sweetness', min: 1, max: 1, defaultOption: '{normalId}', options: [{ name: 'Normal', price: 0 }, { name: 'Less sugar', price: 0 }] } },
    ...putOnMenu('--name "Thai Milk Tea"', 'thai-milk-tea.json', 'teaId'),
    { line: 'menu-catalogue set-listing --item-id {teaId} --from tea-online-unmade.json', expect: { refused: 'unknown option group' } },
    { line: 'menu-catalogue set-listing --item-id {teaId} --from tea-online.json', expect: 'accepted', events: ['listing set'] },
    { line: 'menu-catalogue show menu-items', expect: 'rows', row: { itemId: '{teaId}', listings: [{ listingId: '{teaId}', orderSources: ['unattended', 'cashier', 'ordering site'], optionGroups: ['{sweetnessId}'] }] } },
  ],
});

export const ingredientByThePiece = recipe('an ingredient sold by the piece, on the ordering site only, is marked sold out and available at one outlet, with who and when', {
  intent:
    "The owner adds Japanese Ramen (item code 50, Noodles) to the menu item list with a piece weight of 60 g, so it counts toward a bowl's minimum weight: not on sale yet, it has nothing to mark sold out. Its own listing puts it on sale as an ingredient by the piece at RM7.00; the kiosk sells no ingredient, so the listing is on the ordering site only. At 10:00 KM Test's outlet manager marks it sold out there: recorded with the manager and the time, and KM Two is untouched. At 11:30 the manager marks it available again: the event pair gives the stock-out period.",
  files: { 'ramen.json': listingFile({ section: 'ingredient', sold: { per: 'piece', price: 700 } }, 1, ['ordering site']) },
  steps: onClock(SOLD_OUT_DAY, [
    ...soldOutShopSteps,
    { line: onList(SetMenuItem, ' --name "Japanese Ramen" --code 50 --category Noodles --piece-grams 60'), expect: 'accepted', events: [ItemCreated.kind], capture: { ramenId: 'events.0.payload.itemId' } },
    { line: 'menu-catalogue mark-item-sold-out --outlet-id {outletId} --item-id {ramenId}', expect: { refused: 'unknown listing' } },
    { line: 'menu-catalogue set-listing --item-id {ramenId} --from ramen.json', expect: 'accepted', events: ['listing set'] },
    { line: 'menu-catalogue show menu-items', expect: 'rows', row: { itemId: '{ramenId}', pieceGrams: 60, listings: [{ price: { section: 'ingredient', sold: { per: 'piece', price: 700 } }, orderSources: ['ordering site'] }] } },
    { line: `menu-catalogue mark-item-sold-out --outlet-id {outletId} --item-id {ramenId} --as staff:${KM_MANAGER} --at 2026-11-30T10:00:00+08:00`, expect: 'accepted', events: ['item marked sold out'] },
    { line: 'menu-catalogue show sold-out-items', expect: 'rows', row: { outletId: '{outletId}', items: [{ itemId: '{ramenId}', staffId: KM_MANAGER, at: '2026-11-30T02:00:00.000Z' }] }, noRow: { outletId: '{otherOutletId}' } },
    { line: `menu-catalogue mark-item-available --outlet-id {outletId} --item-id {ramenId} --as staff:${KM_MANAGER} --at 2026-11-30T11:30:00+08:00`, expect: 'accepted', events: ['item marked available'] },
    { line: 'menu-catalogue show sold-out-items', expect: 'rows', noRow: { items: [{ itemId: '{ramenId}' }] } },
  ]),
});

export const optionGroupOnlyWith = recipe('operations name an option group and set the ingredient a bowl must hold for it to apply; a group naming an item not on the list is refused', {
  journey: 'menu-catalogue.option-group-only-with',
  intent:
    'Operations add Lotus Root to the menu item list and make an option group they name Lotus root, boiled or fried at no charge, that applies only when the bowl holds Lotus Root. Naming an item that is not on the list is refused; naming Lotus Root is taken, and the group shows it. The ordering site then asks the group only of a bowl with lotus root in it.',
  files: {
    'lotus-unknown.json': JSON.stringify({ name: 'Lotus root', nameMs: null, nameZh: null, min: 0, max: 1, mostOfOne: 1, defaultOption: null, shownAs: 'chips', onlyWith: '0192a1b2-0000-7000-8000-00000000c0ff', options: [{ name: 'Boiled', nameMs: null, nameZh: null, price: 0, usesItem: null }, { name: 'Fried', nameMs: null, nameZh: null, price: 0, usesItem: null }] }),
    'lotus-only-with.json': JSON.stringify({ name: 'Lotus root', nameMs: null, nameZh: null, min: 0, max: 1, mostOfOne: 1, defaultOption: null, shownAs: 'chips', onlyWith: '{rootId}', options: [{ name: 'Boiled', nameMs: null, nameZh: null, price: 0, usesItem: null }, { name: 'Fried', nameMs: null, nameZh: null, price: 0, usesItem: null }] }),
  },
  steps: [
    { line: onList(SetMenuItem, ' --name "Lotus Root" --code 119 --category "Vegetables & Mushrooms"'), expect: 'accepted', events: [ItemCreated.kind], capture: { rootId: 'events.0.payload.itemId' } },
    { line: 'menu-catalogue set-option-group --from lotus-unknown.json', expect: { refused: 'unknown item' } },
    { line: 'menu-catalogue set-option-group --from lotus-only-with.json', expect: 'accepted', events: [OptionGroupSet.kind], capture: { lotusId: 'events.0.payload.optionGroupId' } },
    { line: 'menu-catalogue show option-groups', expect: 'rows', row: { optionGroupId: '{lotusId}', name: 'Lotus root', min: 0, onlyWith: '{rootId}', options: [{ name: 'Boiled', price: 0 }, { name: 'Fried', price: 0 }] } },
  ],
});
