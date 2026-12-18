/** The set-up values of fnb-pos docs/spec/wms.md 2.1 to 2.3 and 2.7: the base units and the bounds on a request. Zod-free (rule R20). */

import { BASE_UNITS, foldKey } from '@makan/contracts/client';

export { BASE_UNITS, foldKey };

/** The most pack sizes one stock item carries: a bound on what a request holds. */
export const MOST_PACK_SIZES = 10;

/** The most stock categories the list holds. */
export const MOST_STOCK_CATEGORIES = 50;

/** The most rows of each list one import file holds: the command's own bound, far past a group's stock list. */
export const MOST_IMPORT_ROWS = 5_000;

/**
 * The most bytes of one import file as sent: 2 MiB, past the cloud's 64 KB
 * for other commands. A typical AutoCount list of 5,000 items and 5,000
 * suppliers is about 1.4 MB (board evidence/372/measure.md), so the row
 * bound binds first and this is the backstop, with room for longer names
 * or names in a script of 3 bytes a character.
 */
export const MOST_IMPORT_FILE_BYTES = 2 * 1024 * 1024;

/** The most base units one pack holds: 10 tonnes in grams. */
export const MOST_PER_PACK = 10_000_000;

/**
 * The other systems a stock item or supplier may carry a source id of, one
 * id in each at most: the system it came from or is named in, beside that
 * system's id for it (fnb-pos CONTEXT.md "Source id"; decision D-041).
 * AutoCount: an item's id there is its stock item code, a supplier's its
 * creditor account, which the month-end pack names (fnb-pos
 * docs/spec/autocount.md). Store N Track: the client's inventory system
 * before WMS, whose product ids (some with a slash, `NG/FB-P0014`) its people
 * still look things up by during the takeover.
 */
export const SOURCE_SYSTEMS = ['autocount', 'storentrack'] as const;


/**
 * A text holding no hidden character: no control (a tab, a line break) and
 * no invisible formatting character (a zero-width space, a soft hyphen, a
 * right-to-left override). A name or a source id holds none, so one that
 * looks like another is another (decision D-050): the schemas refuse one,
 * the import calls its cell unreadable, and the pages drop one from what the
 * owner typed or pasted (typedText).
 */
export const NO_HIDDEN_CHARACTER = /^[^\p{Cc}\p{Cf}]*$/u;

/** What a page sends of a text box: a control character read as a space, an invisible one dropped, the ends trimmed, so a name pasted from a sheet or a web page lands as it reads. */
export const typedText = (text: string): string => text.replace(/\p{Cc}/gu, ' ').replace(/\p{Cf}/gu, '').trim();

/** A name as a duplicate is judged: case, and spaces at the ends and between words, aside ("Beef  slices" is "beef slices"), by the set-up's one fold (foldKey). */
export const nameKey = (name: string): string => foldKey(name.trim().replace(/\s+/g, ' '));

/** How many times longer a folded text may be than the text: what foldKey's keys are bounded by. */
export const FOLD_GROWTH = 3;

/** The two lists an import file holds. */
export const IMPORT_LISTS = ['items', 'suppliers'] as const;

/**
 * The most characters one import cell holds: a bound on the request, far past
 * any field (a pack sizes cell of ten packs is under 500). A cell longer than
 * its field but within this bound is a row refused as unreadable, never a
 * schema error of the whole file.
 */
export const MOST_CELL_CHARS = 1_000;

/**
 * Why an import row is refused (`rows refused`): one reason per failing row,
 * worded for the owner in checks/words.ts. A row with more than one fault
 * gives the first in this order, and the next one shows when the fixed file
 * is tried again. A row whose every cell is blank (a spacer line of the
 * sheet) is skipped, never refused, so the rows keep their sheet lines.
 *
 * A blank cell on a row whose code is new is refused (`no name`, `no base
 * unit`, `no stock category`); on a row whose code is known it leaves that field
 * as it is. A cell that does not fit its field (a code, name or source
 * id too long or holding other characters, a pack name too long) is
 * refused as unreadable, with the cell. "Twice" is a value an earlier row of
 * the same list in the file holds; "taken" is one an existing item or
 * supplier holds, so a repeat inside the file never reads "taken". A changed
 * base unit needs its pack sizes given anew (`pack sizes needed for new
 * unit`), since a pack counts base units: "carton = 10000" grams is not
 * 10,000 pieces. A lot tracking cell reads yes or no (true or false), case
 * aside; anything else is `unreadable lot tracking`.
 */
export const IMPORT_ROW_REFUSALS = [
  'no code',
  'unreadable code',
  'code twice',
  'stock item ended',
  'supplier ended',
  'no name',
  'unreadable name',
  'name twice',
  'name taken',
  'no base unit',
  'unknown base unit',
  'base unit in use',
  'no stock category',
  'unknown stock category',
  'weighed category takes grams',
  'unreadable pack sizes',
  'too many pack sizes',
  'pack size too big',
  'pack size of zero',
  'pack named twice',
  'pack sizes needed for new unit',
  'unreadable lot tracking',
  'unreadable source id',
  'source id twice',
  'source id taken',
] as const;

/**
 * The group's stock categories until the owner sets them (wms.md 9): the
 * self-serve counter, weighed, so it holds only items in grams; soup base; drinks and add-ons; and other.
 */
export const STARTING_STOCK_CATEGORIES = [
  { category: 'self-serve-counter', name: 'Self-serve counter', weighed: true },
  { category: 'soup-base', name: 'Soup base', weighed: false },
  { category: 'drinks-and-add-ons', name: 'Drinks and add-ons', weighed: false },
  { category: 'other', name: 'Other', weighed: false },
] as const;

/**
 * The set-up's pages in the command center (wms.md 2.1 to 2.3, 2.7): the
 * owner manages each list on a WMS page of its own. values.ts gathers them
 * into the feature's routes.
 */
export const SET_UP_ROUTES = {
  stockItems: { path: '/stock/items', access: 'staff', intent: "What the group stocks: each item with its item code, its base unit, its stock category, its pack sizes and its ids in other systems (AutoCount, Store N Track); the owner adds, changes and takes items off the list (an item off the list stays listed), keeps the stock categories, and sees each import of our ops that landed." },
  suppliers: { path: '/stock/suppliers', access: 'staff', intent: 'Who the group buys from: each supplier with its supplier code and its ids in other systems (AutoCount, Store N Track); the owner adds and changes suppliers and stops using one, which stays listed.' },
  stockLocations: { path: '/stock/locations', access: 'staff', intent: "Each outlet's stock location and each warehouse, with its name and address; the owner adds one for an outlet that has none, or a warehouse picking the legal entity that owns its stock, renames or readdresses one, and stops using one, which stays listed (board task #368)." },
} as const;

/**
 * The longest each set-up field takes, in characters: the schemas of
 * setup.ts bound their fields by it, and the pages stop the typing there.
 * `code` is a supplier code's; an item code is the menu's ItemCode, whose
 * bound is the same 20 (features/menu-catalogue/domain/commands.ts).
 */
export const MOST_CHARS = { code: 20, itemName: 80, supplierName: 120, packName: 30, sourceId: 30, locationName: 60, address: 300, categoryName: 40 } as const;

/** The names a page of another feature reads the stock locations by: organisation's stations page lists them, as the places a stock phone is set at, when the group runs WMS. */
export const WMS_STOCK_LOCATIONS = { feature: 'wms', projection: 'stock-locations' } as const;

/** The names a page of another feature reads the set-up by: procurement's pages pick a warehouse, a supplier and items from the lists, and word the refusal of a supplier no longer used. */
export const WMS_SET_UP = { feature: 'wms', stockLocations: 'stock-locations', stockItems: 'stock-items', suppliers: 'suppliers', supplierEnded: 'supplier ended' } as const;
