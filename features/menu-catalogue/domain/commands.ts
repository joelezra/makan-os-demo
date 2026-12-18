import { z } from 'zod';
import { OPERATIONS_GATE, MediaId, MenuItemId, OUTLET_ID_GATE, OutletId, RecordId, defineCommand, type CommandOf } from '@makan/contracts';
import { ItemName } from '../../menu-item-list/domain/index.ts';
import { LOOK_SHAPES, MENU_SECTIONS, OPTION_GROUP_SHOWN_AS, ORDER_SOURCES } from './values.ts';

export { ItemName };

/** An amount in sen, a whole number (ADR 0002 rule 1). */
export const SenAmount = z.number().int().min(0).max(100_000_00);

/** Where a listing sits in its section, lowest first. */
export const Position = z.number().int().min(0).max(999);

/** A listing's id: the item's own listing takes the item's id, any other the id of the command that made it. A record id, so it travels as one. */
export const ListingId = RecordId.brand<'ListingId'>();
export type ListingId = z.infer<typeof ListingId>;

/** An option group's id, the id of the command that made it. */
export const OptionGroupId = RecordId.brand<'OptionGroupId'>();
export type OptionGroupId = z.infer<typeof OptionGroupId>;

/** An option's id within its group, minted with the group. */
export const OptionId = RecordId.brand<'OptionId'>();
export type OptionId = z.infer<typeof OptionId>;

const BasePrice = z.object({ section: z.literal('base'), senPer100g: SenAmount.min(1), fixedAmount: SenAmount, spice: z.boolean().optional() });
const SpicePrice = z.object({ section: z.literal('spice'), chillies: z.number().int().min(0).max(5) });
const AddOnPrice = z.object({ section: z.literal('add-on'), unitPrice: SenAmount });
const DrinkPrice = z.object({ section: z.literal('drink'), unitPrice: SenAmount });

/**
 * What a listing in a section the stations sell costs the diner (fnb-pos
 * mvp.md, unattended station rule 3):
 * - a base is weighed at its own tariff per 100 g, which halves to a whole
 *   sen because every customer sees it per 50 g (Joel 2026-12-12: RM3.50/50g
 *   everywhere a customer sees), charged by weight only,
 *   never a minimum (Joel 2026-11-06: Kampong Mala's 200 g is the kiosk asking
 *   for more), plus a fixed amount added to every bowl of it (the dry
 *   stir-fry's RM3.00), zero for most; `spice` is whether the kiosk asks for
 *   a spice level on a bowl of it (Joel 2026-11-17): `set listing` refuses
 *   a base without it (explicit config), and a base stored before the
 *   setting offers none until the manager says: read it with `offersSpice`
 *   (values.ts), never the field itself;
 * - a spice level is a zero-price modifier with its chilli count for the tile;
 * - an add-on or a drink is a counted line at its own price.
 */
export const ItemPrice = z.discriminatedUnion('section', [BasePrice, SpicePrice, AddOnPrice, DrinkPrice]);
export type ItemPrice = z.infer<typeof ItemPrice>;
export const MenuSection = z.enum(MENU_SECTIONS);

const Grams = z.number().int().min(1).max(10_000);

/** A portion's optional piece label, such as "about 3 pcs", shown beside its grams. */
export const PortionLabel = z.string().trim().min(1).max(20).brand<'PortionLabel'>();

/**
 * How an ingredient is sold on the ordering site (build chief, 2026-12-04):
 * by the portion, a fixed number of grams at a price per portion (Kampong
 * Mala: 50 g at RM3.50), or by the piece at a price each (the costing file's
 * noodles sold per 粒). Never zero: an ingredient with no price is not on sale.
 */
export const IngredientSold = z.discriminatedUnion('per', [
  z.object({ per: z.literal('portion'), grams: Grams, price: SenAmount.min(1), label: PortionLabel.nullable() }),
  z.object({ per: z.literal('piece'), price: SenAmount.min(1) }),
]);

/** A listing's price, by its menu section: the four the stations sell (`ItemPrice`), and an ingredient, sold on the ordering site by the portion or by the piece. */
export const ListingPrice = z.discriminatedUnion('section', [BasePrice, z.object({ section: z.literal('ingredient'), sold: IngredientSold }), SpicePrice, AddOnPrice, DrinkPrice]);
export type ListingPrice = z.infer<typeof ListingPrice>;

/** Which kind of station or surface takes an order for a listing (CONTEXT.md, order source). */
export const OrderSource = z.enum(ORDER_SOURCES);
export type OrderSource = z.infer<typeof OrderSource>;

/** What one unit or 100 g of an item costs the business: an owner or an operations manager sets and reads it; no outlet manager or station reads a row holding one. */
export const ItemCost = z.discriminatedUnion('per', [z.object({ per: z.literal('100 g'), sen: SenAmount }), z.object({ per: z.literal('unit'), sen: SenAmount })]);
export type ItemCost = z.infer<typeof ItemCost>;

/** A day on the calendar, `2026-12-04`: the day a cost applies from. */
export const CalendarDate = z.iso.date().brand<'CalendarDate'>();

export const SetItemCost = defineCommand({
  kind: 'set item cost',
  intent: "Record what an item costs the business from a given day on; every earlier cost is kept, so the margin of any past day uses that day's cost.",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ itemId: MenuItemId, cost: ItemCost, appliesFrom: CalendarDate }),
});

export const SetListing = defineCommand({
  kind: 'set listing',
  intent:
    "Put an item of the menu item list on sale: its first listing (no listingId) is its own, in any section, and once made its section never changes. Or list it in another section at that section's price, place, order sources and option groups, or change a listing: at most one listing per section. The stations sell the own listing of a base, spice level, add-on or drink, which names both stations; any other listing is an ingredient, sold on the ordering site only. A base always states whether it offers a spice level (refused without it).",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({
    itemId: MenuItemId,
    listingId: ListingId.optional(),
    price: ListingPrice,
    position: Position,
    orderSources: z
      .array(OrderSource)
      .min(1)
      .max(ORDER_SOURCES.length)
      .refine((sources) => new Set(sources).size === sources.length, 'each order source once'),
    optionGroups: z
      .array(OptionGroupId)
      .max(20)
      .refine((ids) => new Set(ids).size === ids.length, 'each option group once'),
  }),
});

export const RemoveListing = defineCommand({
  kind: 'remove listing',
  intent: "Take one of an item's listings off the menu. Its own listing stays: the item is taken off the menu item list (deactivate menu item).",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ itemId: MenuItemId, listingId: ListingId }),
});

/** An option group's or an option's name, like "Sweetness" or "Less sugar". */
export const OptionName = z.string().trim().min(1).max(40).brand<'OptionName'>();
export type OptionName = z.infer<typeof OptionName>;

/** One option as the owner sets it: its names, its price (zero allowed), and the menu item it uses up, or none. An option already in the group keeps its id. */
const OptionInput = z.object({ optionId: OptionId.optional(), name: OptionName, nameMs: OptionName.nullable(), nameZh: OptionName.nullable(), price: SenAmount, usesItem: MenuItemId.nullable() });

export const SetOptionGroup = defineCommand({
  kind: 'set option group',
  intent:
    'Make an option group, or change one, whole: its names, how few and how many options a diner chooses (min, max), how many of any one option (mostOfOne), its default option (an index into options) or none, how it is shown, each option with its price, and the item a bowl must hold for the group to apply (onlyWith, a menu item: Lotus root cooked only when the bowl has Lotus Root), or none for always. A site that knows the bowl asks only then; a station that weighs the bowl asks everyone, saying it applies only with that item. None exists until the owner makes one.',
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z
    .object({
      optionGroupId: OptionGroupId.optional(),
      name: OptionName,
      nameMs: OptionName.nullable(),
      nameZh: OptionName.nullable(),
      min: z.number().int().min(0).max(20),
      max: z.number().int().min(1).max(20),
      mostOfOne: z.number().int().min(1).max(20),
      defaultOption: z.number().int().min(0).nullable(),
      shownAs: z.enum(OPTION_GROUP_SHOWN_AS),
      onlyWith: MenuItemId.nullable().default(null),
      options: z.array(OptionInput).min(1).max(30),
    })
    .refine((group) => group.min <= group.max, { message: 'min is more than max', path: ['min'] })
    .refine((group) => group.mostOfOne <= group.max, { message: 'mostOfOne is more than max', path: ['mostOfOne'] })
    .refine((group) => group.min <= group.options.length * group.mostOfOne, { message: 'min is more than the options allow', path: ['min'] })
    .refine((group) => group.defaultOption === null || group.defaultOption < group.options.length, { message: 'defaultOption names no option', path: ['defaultOption'] })
    .refine(
      (group) => {
        const ids = group.options.flatMap((option) => (option.optionId === undefined ? [] : [option.optionId]));
        return new Set(ids).size === ids.length;
      },
      { message: 'each optionId once', path: ['options'] },
    ),
});

export const SetItemImage = defineCommand({
  kind: 'set item image',
  intent: "Record the item's picture, uploaded to menu-catalogue's item-image media slot, or none (null); stations show the marked placeholder until station sync brings item media.",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ itemId: MenuItemId, image: MediaId.nullable() }),
});

export const MarkItemSoldOut = defineCommand({
  kind: 'mark item sold out',
  intent: "A manager, or a cook on a kitchen display of the outlet, marks a base, an ingredient, an add-on or a drink sold out at one outlet (fnb-pos mvp.md Menu rule 16): every station of the outlet shows it greyed and marked sold out and refuses it, in every section it is listed in, until it is marked available again. A draft that already holds it keeps it. Closing the day does not end it.",
  actorKinds: ['device', 'staff'],
  /** An owner, or an outlet manager of the outlet it names (staff-roles R6). */
  staff: OUTLET_ID_GATE,
  schema: z.object({ outletId: OutletId, itemId: MenuItemId }),
});

export const MarkItemAvailable = defineCommand({
  kind: 'mark item available',
  intent: 'A manager, or a cook on a kitchen display of the outlet, marks a sold-out item available again at one outlet: its stations sell it again.',
  actorKinds: ['device', 'staff'],
  /** An owner, or an outlet manager of the outlet it names (staff-roles R6). */
  staff: OUTLET_ID_GATE,
  schema: z.object({ outletId: OutletId, itemId: MenuItemId }),
});

const LookColour = z.string().regex(/^#[0-9a-f]{6}$/, 'a colour as #rrggbb, lowercase').brand<'LookColour'>();

/**
 * How the ordering site's cabinet draws a menu item (km-takeaway design 5.2):
 * one shape of the fixed list the site draws, and its colours, the first the
 * main one. The owner's data, so no ingredient waits for a picture.
 */
export const MenuItemLook = z.object({ shape: z.enum(LOOK_SHAPES), colours: z.array(LookColour).min(1).max(3) });
export type MenuItemLook = z.infer<typeof MenuItemLook>;

export const SetMenuItemLook = defineCommand({
  kind: 'set menu item look',
  intent: "Give a menu item its look in the ordering site's cabinet, a shape and its colours, given whole, or none (null): an item with none has no look of its own to draw.",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ itemId: MenuItemId, look: MenuItemLook.nullable() }),
});

/**
 * Where an ingredient's tray sits in the ordering site's cabinets (CONTEXT.md,
 * Cabinet): which cabinet, counted from 1, and the tray's position there,
 * lowest first. How many cabinets there are is the client's (km-takeaway
 * design 5.2 draws two). The page groups a cabinet's trays by category and
 * orders the categories by their trays, so a category's place is no fact of
 * its own. Always set whole.
 */
export const CabinetPlace = z.object({ cabinet: z.number().int().min(1).max(20), trayPosition: Position });
export type CabinetPlace = z.infer<typeof CabinetPlace>;

export const SetCabinetPlace = defineCommand({
  kind: 'set cabinet place',
  intent:
    "Put an ingredient listing's tray at a place in the ordering site's cabinets, whole: its cabinet and the tray's position there; or take it out of the cabinets (null). Only an ingredient listing sits in a cabinet. The ordering site shows a cabinet's trays by position, two at one position by listing id, orders its categories by each one's lowest tray, and shows an ingredient with no place after the placed ones, by its listing's position.",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ itemId: MenuItemId, listingId: ListingId, place: CabinetPlace.nullable() }),
});

export const commands = [SetItemImage, MarkItemSoldOut, MarkItemAvailable, SetItemCost, SetListing, RemoveListing, SetOptionGroup, SetMenuItemLook, SetCabinetPlace] as const;
export type MenuCommand = CommandOf<(typeof commands)[number]>;
