import { byLocale, type ShownRow } from '@makan/command-center/kit';
import type { feature } from '../domain/index.ts';
import { MOST_CHARS, MOST_READING_AGE_SECONDS, type BASE_UNITS, type COUNT_STATES, type SOURCE_SYSTEMS } from '../domain/values.ts';

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

type Commands = (typeof feature)['commands'];

/** Every refusal of WMS's commands (the manifest's `refuses`): each has its words, so a refusal added to the manifest fails tsc here until it is worded. */
export type Refusal = Commands[keyof Commands]['refuses'][number];

/** A refusal's detail as the cloud answers it: flat, each field naming the value that broke the rule (setup-decider.ts). */
export type Detail = Readonly<Record<string, string | number | boolean>>;

type BaseUnit = (typeof BASE_UNITS)[number];

type MovementKind = ShownRow<typeof feature, 'stock-movements'>['kind'];

type CountState = (typeof COUNT_STATES)[number];

/** Another system an item or supplier has an id in (decision D-041): each has its own field and column, so a system added to SOURCE_SYSTEMS fails tsc here until it is worded. */
export type SourceSystem = (typeof SOURCE_SYSTEMS)[number];
type BySystem<T> = Readonly<Record<SourceSystem, T>>;

/** Every word the WMS pages show, one object per locale of the same type. */
export interface WmsStrings {
  /** The Staff page's warehouse picker, which WMS fills: a warehouse manager's warehouses. */
  readonly staffWarehouses: string;
  readonly common: {
    readonly loading: string;
    readonly loadFailed: string;
    readonly retry: string;
    readonly save: string;
    readonly saving: string;
    readonly saved: string;
    readonly failed: string;
    readonly cancel: string;
    readonly none: string;
    readonly optional: string;
    readonly details: string;
    readonly pick: string;
    /** The unit an item is held in, as a column says it. */
    readonly units: Readonly<Record<BaseUnit, string>>;
    /** `count` units of `unit`, short, as a pack size says it: "10,000 g", "24 pieces". */
    readonly amount: (count: string, unit: BaseUnit, one: boolean) => string;
    /** One pack size: "carton = 10,000 g". */
    readonly pack: (name: string, amount: string) => string;
    /** `source id taken`, naming the item or supplier that holds the code: "Beef slices already has BEEF-SL as its id in AutoCount." */
    readonly sourceIdHeldBy: (holder: string, id: string, system: SourceSystem) => string;
    /** Each other system's name. */
    readonly systems: BySystem<string>;
  };
  readonly items: {
    readonly title: string;
    readonly lead: string;
    readonly add: string;
    readonly addTitle: string;
    readonly editTitle: (name: string) => string;
    readonly open: (name: string) => string;
    readonly empty: string;
    readonly offList: string;
    readonly offListOn: (date: string) => string;
    readonly columns: { readonly name: string; readonly code: string; readonly heldIn: string; readonly category: string; readonly packs: string; readonly lots: string; readonly codes: string };
    /** Whether lot and expiry are kept, as its column says it. */
    readonly lotsKept: string;
    readonly lotsNotKept: string;
    /** Beside an item's name on the list when its lot and expiry are kept. */
    readonly lotsChip: string;
    /** The box for it on the form, and what it is for. */
    readonly lots: string;
    readonly lotsHint: string;
    /** The column of its id in each other system. */
    readonly sourceIdColumns: BySystem<string>;
    readonly code: string;
    readonly codeHint: string;
    readonly codeFixed: string;
    readonly name: string;
    readonly unit: string;
    readonly unitHint: string;
    readonly category: string;
    /** The field of its id in each other system, and what it is for. */
    readonly sourceIdFields: BySystem<{ readonly label: string; readonly hint: string }>;
    readonly packs: {
      readonly legend: string;
      readonly hint: (unit: string) => string;
      readonly title: (n: number) => string;
      readonly name: string;
      /** `unit`: the unit's column word, "Grams". */
      readonly units: (unit: string) => string;
      readonly remove: (n: number) => string;
      readonly removeShort: string;
      readonly add: string;
    };
    readonly added: (name: string) => string;
    readonly changed: (name: string) => string;
    readonly end: string;
    readonly endLead: string;
    readonly endConfirm: string;
    readonly ending: string;
    readonly ended: (name: string) => string;
    readonly problems: {
      readonly code: string;
      readonly name: string;
      readonly category: string;
      readonly packName: string;
      readonly packUnits: string;
    };
  };
  readonly categories: {
    readonly title: string;
    readonly lead: string;
    readonly starting: string;
    readonly columns: { readonly name: string; readonly weighed: string; readonly items: string };
    readonly weighedYes: string;
    readonly weighedNo: string;
    readonly open: (name: string) => string;
    readonly addTitle: string;
    readonly drop: (name: string) => string;
    readonly dropLead: string;
    readonly dropConfirm: string;
    readonly dropped: (name: string) => string;
    readonly add: string;
    readonly name: string;
    readonly nameHint: string;
    readonly weighed: string;
    readonly weighedHint: string;
    readonly added: (name: string) => string;
    readonly nameProblem: string;
    readonly nameTaken: string;
    readonly endedItems: string;
    readonly renameTitle: string;
    readonly renameName: string;
    readonly renamed: (name: string) => string;
  };
  readonly imports: {
    readonly title: string;
    readonly lead: string;
    readonly columns: { readonly when: string; readonly system: string; readonly items: string; readonly suppliers: string; readonly unchanged: string };
    /** What an import did to one list: "2 added, 1 changed", the counts in the market's figures. */
    readonly counts: (added: string, changed: string) => string;
  };
  readonly suppliers: {
    readonly title: string;
    readonly lead: string;
    readonly add: string;
    readonly addTitle: string;
    readonly editTitle: (name: string) => string;
    readonly open: (name: string) => string;
    readonly empty: string;
    readonly noLongerUsed: string;
    readonly noLongerUsedOn: (date: string) => string;
    readonly columns: { readonly name: string; readonly code: string };
    readonly sourceIdColumns: BySystem<string>;
    readonly code: string;
    readonly codeHint: string;
    readonly codeFixed: string;
    readonly name: string;
    readonly sourceIdFields: BySystem<{ readonly label: string; readonly hint: string }>;
    readonly added: (name: string) => string;
    readonly changed: (name: string) => string;
    readonly end: string;
    readonly endLead: string;
    readonly endConfirm: string;
    readonly ending: string;
    readonly ended: (name: string) => string;
    readonly problems: { readonly code: string; readonly name: string };
  };
  readonly locations: {
    readonly title: string;
    readonly lead: string;
    readonly add: string;
    readonly addTitle: string;
    readonly addWarehouse: string;
    readonly addWarehouseTitle: string;
    readonly editTitle: (name: string) => string;
    readonly open: (name: string) => string;
    readonly empty: string;
    readonly everyOutletHasOne: string;
    readonly noOutlets: string;
    readonly noLegalEntities: string;
    readonly noLongerUsed: string;
    readonly noLongerUsedOn: (date: string) => string;
    readonly columns: { readonly name: string; readonly outlet: string; readonly address: string };
    readonly outlet: string;
    readonly outletHint: string;
    readonly outletFixed: string;
    readonly unknownOutlet: string;
    readonly legalEntity: string;
    readonly legalEntityHint: string;
    readonly unknownLegalEntity: string;
    readonly warehouse: string;
    readonly name: string;
    readonly nameHint: string;
    readonly warehouseNameHint: string;
    readonly address: string;
    readonly added: (name: string) => string;
    readonly changed: (name: string) => string;
    readonly end: string;
    readonly endLead: string;
    readonly endConfirm: string;
    readonly ending: string;
    readonly ended: (name: string) => string;
    readonly problems: { readonly name: string; readonly address: string };
  };
  readonly recipes: {
    readonly title: string;
    readonly lead: string;
    readonly empty: string;
    readonly open: (name: string) => string;
    readonly columns: { readonly item: string; readonly today: string; readonly next: string };
    readonly offList: string;
    readonly noRecipe: string;
    /** A version in words: "2 stock items, per sale", "1 stock item, per 100 g sold". */
    readonly summary: (lines: number, basis: string) => string;
    readonly perSale: string;
    readonly perGrams: (grams: string) => string;
    readonly startsOnDay: (day: string) => string;
    readonly stopsOnDay: (day: string) => string;
    readonly versions: string;
    readonly versionsLead: string;
    readonly setTitle: string;
    readonly set: string;
    readonly basis: string;
    readonly basisPerSale: string;
    readonly basisPerGrams: string;
    readonly grams: string;
    readonly gramsHint: string;
    readonly startsOn: string;
    readonly startsOnHint: (tomorrow: string) => string;
    readonly lines: { readonly legend: string; readonly hint: string; readonly title: (n: number) => string; readonly item: string; readonly quantity: (unit: string) => string; readonly add: string; readonly remove: (n: number) => string; readonly removeShort: string };
    readonly saved: (name: string, day: string) => string;
    readonly end: string;
    readonly endLead: string;
    readonly endConfirm: string;
    readonly ending: string;
    readonly ended: (name: string) => string;
    readonly problems: { readonly lines: string; readonly twice: string; readonly grams: string; readonly startsOn: string };
  };
  readonly waste: {
    readonly title: string;
    readonly lead: string;
    readonly location: string;
    readonly everyLocation: string;
    readonly empty: string;
    readonly open: (name: string) => string;
    readonly columns: { readonly day: string; readonly location: string; readonly item: string; readonly quantity: string; readonly cost: string; readonly reason: string };
    readonly keyedAt: string;
    readonly record: string;
    readonly recordTitle: string;
    readonly item: string;
    readonly quantity: (unit: string) => string;
    /** What the location holds of the item picked: "On hand there: 2,000 g". */
    readonly onHand: (amount: string) => string;
    /** The same, where the location holds less than nothing: "On hand there: -500 g, below zero". */
    readonly onHandBelowZero: (amount: string) => string;
    readonly reason: string;
    readonly day: string;
    readonly dayHint: string;
    readonly saved: (name: string) => string;
    readonly reasons: {
      readonly title: string;
      readonly lead: string;
      readonly name: (n: number) => string;
      readonly inUse: string;
      readonly add: string;
      readonly remove: (name: string) => string;
      readonly removeShort: string;
      readonly save: string;
      readonly saved: string;
    };
    readonly problems: { readonly location: string; readonly item: string; readonly quantity: string; readonly reason: string; readonly day: string; readonly reasons: string; readonly twice: string };
  };
  readonly wasteSignOff: {
    readonly title: string;
    readonly lead: string;
    readonly waiting: string;
    readonly noneWaiting: string;
    readonly lately: string;
    readonly empty: string;
    readonly night: (location: string, day: string) => string;
    readonly nightCount: (logged: number, signedOff: number) => string;
    readonly open: (location: string, day: string) => string;
    readonly showing: string;
    readonly entries: string;
    readonly cost: string;
    readonly stillWaiting: string;
    readonly signOffAll: (count: number) => string;
    readonly allSaved: (count: number) => string;
    readonly someFailed: (done: number, count: number) => string;
    readonly signOff: string;
    readonly correct: string;
    readonly cancel: string;
    readonly signedOff: string;
    readonly waitingChip: string;
    readonly reopenedChip: string;
    readonly testLocation: (name: string) => string;
    readonly corrected: string;
    readonly loggedAs: (amount: string) => string;
    readonly quantity: (unit: string) => string;
    readonly reasonForChange: string;
    readonly signOffCorrected: string;
    readonly saved: (name: string) => string;
    readonly savedCorrected: (name: string) => string;
    readonly by: string;
    readonly byPhone: string;
    readonly byStaff: string;
    readonly bySystem: string;
    readonly at: string;
    readonly reason: string;
    readonly photos: string;
    readonly photo: (n: number) => string;
    readonly noPhotos: string;
    readonly filed: string;
    readonly notFiled: string;
    readonly problems: { readonly quantity: string; readonly reason: string };
  };
  readonly counts: {
    readonly title: string;
    readonly lead: string;
    readonly location: string;
    readonly everyLocation: string;
    readonly empty: string;
    readonly open: (day: string, location: string) => string;
    readonly columns: { readonly day: string; readonly location: string; readonly scope: string; readonly state: string; readonly result: string };
    readonly states: Readonly<Record<CountState, string>>;
    /** A finished count's result: "3 items differ", "Every item as expected". */
    readonly differ: (items: number) => string;
    readonly keyedSoFar: (keyed: number, of: number) => string;
    readonly start: string;
    readonly startTitle: string;
    readonly scope: string;
    readonly started: string;
    readonly sheet: {
      readonly title: string;
      readonly lead: string;
      readonly counted: (name: string, unit: string) => string;
      readonly save: string;
      readonly saved: string;
      readonly nothing: string;
      readonly bad: string;
    };
    readonly result: { readonly title: string; readonly line: (name: string, expected: string, counted: string, difference: string, value: string) => string };
    readonly finish: string;
    readonly finishLead: string;
    readonly finishConfirm: string;
    readonly finishing: string;
    readonly finished: string;
    readonly withdraw: string;
    readonly withdrawLead: string;
    readonly withdrawReason: string;
    readonly withdrawConfirm: string;
    readonly withdrawn: string;
    readonly withdrawnBecause: (reason: string) => string;
    readonly scopes: {
      readonly title: string;
      readonly lead: string;
      readonly scopeTitle: (n: number) => string;
      readonly name: string;
      readonly covers: string;
      readonly coversKinds: { readonly every: string; readonly categories: string; readonly items: string };
      readonly categories: string;
      readonly items: string;
      readonly add: string;
      readonly remove: string;
      readonly save: string;
      readonly saved: string;
    };
    readonly problems: { readonly location: string; readonly scope: string; readonly reason: string; readonly scopes: string; readonly twice: string; readonly empty: string };
  };
  readonly onHand: {
    readonly title: string;
    readonly lead: string;
    readonly location: string;
    readonly noLocation: string;
    readonly empty: string;
    readonly openCount: string;
    readonly open: (name: string) => string;
    readonly columns: { readonly item: string; readonly quantity: string; readonly value: string; readonly counted: string };
    readonly belowZero: string;
    readonly belowZeroLead: string;
    readonly never: string;
    readonly movements: string;
    readonly movementsLead: string;
    readonly noMovements: string;
    /** Each kind of movement, as a line of an item's movements says it. */
    readonly kinds: Readonly<Record<MovementKind, string>>;
    /** A movement's line for one item: "Supplier delivery, 3 Feb 2027: +20,000 g, RM 640.00". */
    readonly line: (kind: string, day: string, change: string, cost: string) => string;
    readonly correctionOf: (reason: string) => string;
    readonly correct: string;
    readonly correctTitle: (kind: string, day: string) => string;
  };
  readonly correct: {
    readonly title: string;
    readonly submit: string;
    readonly leadStockIn: string;
    readonly leadWaste: string;
    readonly lineTitle: (n: number, name: string) => string;
    /** A line as it now stands: "Now 20,000 g at RM 640.00". */
    readonly now: (amount: string, cost: string) => string;
    readonly quantity: (unit: string) => string;
    readonly cost: string;
    readonly costHint: string;
    readonly reason: string;
    readonly reasonHint: string;
    readonly saved: string;
    readonly corrected: (times: number) => string;
    readonly problems: { readonly reason: string; readonly lines: string; readonly nothing: string };
  };
  readonly value: {
    readonly title: string;
    readonly lead: string;
    readonly method: (method: string) => string;
    readonly total: string;
    readonly atLocations: string;
    readonly inTransit: string;
    readonly empty: string;
    readonly open: (name: string) => string;
    readonly columns: { readonly location: string; readonly items: string; readonly value: string };
    readonly belowZero: string;
    readonly belowZeroCount: (count: number) => string;
    readonly belowZeroLead: string;
    readonly nothingHeld: string;
    readonly perUnit: (money: string, unit: string) => string;
    readonly itemColumns: { readonly item: string; readonly quantity: string; readonly value: string; readonly average: string };
    readonly thisMonth: string;
    readonly thisMonthLead: string;
    readonly noMovements: string;
    readonly kinds: Readonly<Record<'opening balance recorded' | 'supplier delivery recorded' | 'transfer sent' | 'transfer withdrawn' | 'transfer received' | 'waste recorded' | 'outlet sales recorded' | 'count finished' | 'stock movement corrected', string>>;
    readonly unknownItem: string;
  };
  readonly months: {
    readonly title: string;
    readonly lead: string;
    readonly name: (month: string) => string;
    readonly empty: string;
    readonly open: (name: string) => string;
    readonly columns: { readonly location: string; readonly closedThrough: string; readonly next: string; readonly value: string };
    readonly noneClosed: string;
    readonly nothingYet: string;
    readonly closed: string;
    readonly openNow: string;
    readonly notOver: (lastDay: string) => string;
    readonly close: (month: string) => string;
    readonly closing: string;
    readonly closeLead: (month: string) => string;
    readonly closedSaid: (month: string, location: string) => string;
    readonly ends: string;
    readonly endFacts: (items: string, value: string) => string;
    readonly belowZero: (count: number) => string;
    readonly belowZeroLead: string;
    readonly lockLead: string;
    readonly takePack: string;
    readonly takingPack: string;
    readonly packLead: string;
    readonly packRefused: Readonly<Record<string, (detail: Readonly<Record<string, unknown>>) => string>>;
    readonly packUnavailable: string;
  };
  readonly accounts: {
    readonly title: string;
    readonly lead: string;
    readonly costing: string;
    readonly costingHint: string;
    readonly methods: Readonly<Record<string, string>>;
    readonly saveMethod: string;
    readonly methodSaved: (method: string) => string;
    readonly codes: string;
    readonly codesLead: string;
    readonly noLegalEntities: string;
    readonly notRead: string;
    readonly open: (name: string) => string;
    readonly columns: { readonly legalEntity: string; readonly stock: string; readonly purchases: string; readonly waste: string; readonly lostInTransit: string };
    readonly notSet: string;
    readonly stock: string;
    readonly purchases: string;
    readonly waste: string;
    readonly lostInTransit: string;
    readonly codeHint: string;
    readonly saveCodes: string;
    readonly codesSaved: (name: string) => string;
    readonly problem: string;
  };
  readonly salesIn: {
    readonly title: string;
    readonly lead: string;
    readonly importTitle: string;
    readonly location: string;
    readonly noOutletLocations: string;
    readonly day: string;
    readonly dayHint: string;
    readonly source: string;
    readonly sources: { readonly feedme: string; readonly storehub: string };
    readonly pick: string;
    readonly picking: string;
    readonly pickHint: string;
    readonly picked: (file: string, lines: number) => string;
    readonly columns: { readonly id: string; readonly name: string; readonly quantity: string; readonly noName: string };
    readonly soldBy: string;
    readonly soldByCount: string;
    readonly soldByGrams: string;
    readonly ready: (items: number) => string;
    readonly import: string;
    readonly importing: string;
    readonly imported: (location: string, day: string) => string;
    readonly sheetProblems: { readonly empty: string; readonly 'unclosed quote': string; readonly unreadable: string };
    readonly lineProblems: { readonly 'no quantity': string; readonly 'not a number': string; readonly 'below zero': string; readonly 'not whole': string; readonly 'too much': string };
    readonly lineProblem: (line: number, problem: string) => string;
    readonly moreProblems: (more: number) => string;
    readonly problems: { readonly location: string; readonly day: string; readonly sheet: string; readonly columns: string; readonly lines: string; readonly nothing: string };
    readonly daysTitle: string;
    readonly noDays: string;
    readonly open: (location: string, day: string) => string;
    readonly daysColumns: { readonly location: string; readonly day: string; readonly from: string; readonly items: string; readonly unlinked: string; readonly recorded: string };
    readonly ourPos: string;
    readonly soldTitle: string;
    readonly unlinkedTitle: string;
    readonly usedTitle: string;
    readonly noneUsed: string;
    readonly sold: (amount: string, grams: boolean) => string;
    readonly short: (amount: string) => string;
    readonly unlinkedListTitle: string;
    readonly unlinkedLead: string;
    readonly noUnlinked: string;
    readonly unlinkedColumns: { readonly from: string; readonly id: string; readonly name: string; readonly lastDay: string; readonly days: string };
  };
  /** Each refusal in plain words, naming the value its detail gives. */
  /** The stock phone location check on the stock locations page, and each stock location's place on the map. */
  readonly locationCheck: {
    readonly title: string;
    readonly lead: string;
    readonly checks: Readonly<Record<'flag' | 'refuse', string>>;
    readonly checkHint: string;
    readonly distance: string;
    readonly distanceHint: (least: string, most: string) => string;
    readonly save: string;
    readonly saved: string;
    readonly mapPoint: string;
    readonly notOnMap: string;
    readonly useHere: string;
    readonly useHereHint: string;
    readonly reading: string;
    readonly noReading: string;
    readonly clear: string;
    readonly set: (name: string) => string;
    readonly cleared: (name: string) => string;
    readonly away: string;
  };
  readonly refused: Readonly<Record<Refusal, (detail: Detail) => string>>;
}

const SALES_FROM: Readonly<Record<string, string>> = { feedme: 'FeedMe', storehub: 'StoreHub' };

/** A detail field as text, or `fallback` when the refusal gave none. */

const field = (detail: Detail, name: string, fallback = ''): string => {
  const value = detail[name];
  return value === undefined ? fallback : String(value);
};

const UNIT_WORDS: Readonly<Record<string, string | undefined>> = { gram: 'grams', millilitre: 'millilitres', piece: 'pieces' } satisfies Record<BaseUnit, string>;
const SYSTEM_WORDS: Readonly<Record<string, string | undefined>> = { autocount: 'AutoCount', storentrack: 'Store N Track' } satisfies Record<SourceSystem, string>;

const en: WmsStrings = {
  staffWarehouses: 'Warehouses',
  common: {
    loading: 'Loading',
    loadFailed: 'This list could not be loaded. Check the connection and try again.',
    retry: 'Try again',
    save: 'Save',
    saving: 'Saving',
    saved: 'Saved.',
    failed: 'That did not save. Check the connection and try again.',
    cancel: 'Keep it',
    none: 'None',
    optional: 'optional',
    details: 'Details',
    pick: 'Pick one',
    units: { gram: 'Grams', millilitre: 'Millilitres', piece: 'Pieces' },
    amount: (count, unit, one) => (unit === 'gram' ? `${count} g` : unit === 'millilitre' ? `${count} ml` : `${count} ${one ? 'piece' : 'pieces'}`),
    pack: (name, amount) => `${name} = ${amount}`,
    sourceIdHeldBy: (holder, id, system) => `${holder} already has ${id} as its id in ${SYSTEM_WORDS[system] ?? system}.`,
    systems: { autocount: 'AutoCount', storentrack: 'Store N Track' },
  },
  items: {
    title: 'Stock items',
    lead: 'What the group stocks, each item with the unit it is held and counted in. An item taken off the list stays here for its past records.',
    add: 'Add stock item',
    addTitle: 'Add a stock item',
    editTitle: (name) => `Change ${name}`,
    open: (name) => `Open ${name}`,
    empty: 'No stock items yet. Add the first one, or ask us to import your list from a file.',
    offList: 'Off the list',
    offListOn: (date) => `Taken off the list on ${date}. It stays here for its past records, and is not offered for new stock movements.`,
    columns: { name: 'Stock item', code: 'Item code', heldIn: 'Held in', category: 'Stock category', packs: 'Pack sizes', lots: 'Lot and expiry', codes: 'Ids in other systems' },
    lotsKept: 'Kept',
    lotsNotKept: 'Not kept',
    lotsChip: 'Lot and expiry kept',
    lots: 'Keep its lot and expiry when it is received',
    lotsHint: 'For meat, seafood and frozen items: receiving then asks for the lot number and the expiry date.',
    sourceIdColumns: { autocount: 'AutoCount id', storentrack: 'Store N Track id' },
    code: 'Item code',
    codeHint: 'Your own code for it, like 119 or S1: the same as on the menu when it is the same thing. It is the item\'s for good and never changes.',
    codeFixed: 'The item code never changes.',
    name: 'Name',
    unit: 'Held and counted in',
    unitHint: 'Every quantity of the item is a whole number of this unit: a kilogram is 1,000 grams, a can is a piece.',
    category: 'Stock category',
    sourceIdFields: {
      autocount: { label: 'AutoCount id', hint: 'Its stock item code in AutoCount, so the month-end file names it there.' },
      storentrack: { label: 'Store N Track id', hint: 'Its id in Store N Track, like NG/FB-P0014, so your team can still find it by the old one.' },
    },
    packs: {
      legend: 'Pack sizes',
      hint: (unit) => `How the supplier packs it, such as a carton or a tray, and how many ${unit} one pack holds.`,
      title: (n) => `Pack ${String(n)}`,
      name: 'Pack name',
      units: (unit) => `${unit} in one pack`,
      remove: (n) => `Remove pack ${String(n)}`,
      removeShort: 'Remove',
      add: 'Add a pack size',
    },
    added: (name) => `${name} is on the list.`,
    changed: (name) => `${name} is saved.`,
    end: 'Take off the list',
    endLead: 'It stays on every past record and on this list, marked off the list, and is not offered for new stock movements. This cannot be undone.',
    endConfirm: 'Take it off the list',
    ending: 'Taking it off',
    ended: (name) => `${name} is off the list.`,
    problems: {
      code: `Give an item code of letters and digits (dots, dashes and underscores between them), up to ${String(MOST_CHARS.code)} characters.`,
      name: 'Give the item a name.',
      category: 'Pick its stock category.',
      packName: 'Give each pack size a name.',
      packUnits: 'Give how many units each pack holds, a whole number above zero.',
    },
  },
  categories: {
    title: 'Stock categories',
    lead: 'How the stock items are grouped. A weighed category holds only items in grams, as the self-serve counter does.',
    starting: 'These are the starting categories. Add one or drop an unused one to make the list your own.',
    columns: { name: 'Stock category', weighed: 'Weighed', items: 'Items on the list' },
    weighedYes: 'Weighed',
    weighedNo: 'Not weighed',
    open: (name) => `Open ${name}`,
    addTitle: 'Add a stock category',
    drop: (name) => `Drop ${name}`,
    dropLead: 'No item is in it, on the list or taken off it. Dropping it takes it off the list of stock categories.',
    dropConfirm: 'Drop it',
    dropped: (name) => `${name} is dropped.`,
    add: 'Add category',
    name: 'New stock category',
    nameHint: 'Like Frozen or Dry goods.',
    weighed: 'Its items are weighed, so held in grams',
    weighedHint: 'Only an item held in grams can be in it.',
    added: (name) => `${name} is added.`,
    nameProblem: `Give the category a name, up to ${String(MOST_CHARS.categoryName)} characters.`,
    nameTaken: 'There is a stock category with this name already.',
    endedItems: 'Items taken off the list',
    renameTitle: 'Rename the stock category',
    renameName: 'Name',
    renamed: (name) => `${name} is the new name.`,
  },
  imports: {
    title: 'Imports from a file',
    lead: 'Each file of stock items and suppliers our team imported for you, and what it added and changed. A file with a mistake in any row is not imported at all, so it is not listed here.',
    columns: { when: 'Imported', system: 'Ids from', items: 'Stock items', suppliers: 'Suppliers', unchanged: 'Rows unchanged' },
    counts: (added, changed) => `${added} added, ${changed} changed`,
  },
  suppliers: {
    title: 'Suppliers',
    lead: 'Who the group buys from. A supplier no longer used stays here for its past deliveries.',
    add: 'Add supplier',
    addTitle: 'Add a supplier',
    editTitle: (name) => `Change ${name}`,
    open: (name) => `Open ${name}`,
    empty: 'No suppliers yet. Add the first one, or ask us to import your list from a file.',
    noLongerUsed: 'No longer used',
    noLongerUsedOn: (date) => `No longer used since ${date}. It stays here for its past deliveries, and is not offered on a new delivery.`,
    columns: { name: 'Supplier', code: 'Supplier code' },
    sourceIdColumns: { autocount: 'AutoCount id', storentrack: 'Store N Track id' },
    code: 'Supplier code',
    codeHint: 'Your own code for the supplier, like AS01. It is the supplier\'s for good and never changes.',
    codeFixed: 'The supplier code never changes.',
    name: 'Name',
    sourceIdFields: {
      autocount: { label: 'AutoCount id', hint: 'Its creditor account in AutoCount, like 400-A001, so the month-end file names it there.' },
      storentrack: { label: 'Store N Track id', hint: 'Its id in Store N Track, so your team can still find it by the old one.' },
    },
    added: (name) => `${name} is on the list.`,
    changed: (name) => `${name} is saved.`,
    end: 'Stop using',
    endLead: 'It stays on every past delivery and on this list, marked no longer used, and is not offered on a new delivery. This cannot be undone.',
    endConfirm: 'Stop using it',
    ending: 'Stopping',
    ended: (name) => `${name} is no longer used.`,
    problems: {
      code: `Give a supplier code of letters and digits (dots, dashes and underscores between them), up to ${String(MOST_CHARS.code)} characters.`,
      name: 'Give the supplier a name.',
    },
  },
  locations: {
    title: 'Stock locations',
    lead: 'Where stock is kept: each outlet\'s stock location and each warehouse, with its name and address. One no longer used stays here for its past records.',
    add: 'Add stock location',
    addTitle: 'Add a stock location',
    addWarehouse: 'Add warehouse',
    addWarehouseTitle: 'Add a warehouse',
    editTitle: (name) => `Change ${name}`,
    open: (name) => `Open ${name}`,
    empty: 'No stock locations yet. Add one for each outlet and each warehouse.',
    everyOutletHasOne: 'Every outlet has its stock location.',
    noOutlets: 'The group has no outlet yet. Add an outlet first.',
    noLegalEntities: 'A warehouse names the legal entity that owns its stock. Add the group\'s legal entities first to add a warehouse.',
    noLongerUsed: 'No longer used',
    noLongerUsedOn: (date) => `No longer used since ${date}. It stays here for its past records, and is not offered for new stock movements.`,
    columns: { name: 'Stock location', outlet: 'Outlet', address: 'Address' },
    outlet: 'Outlet',
    outletHint: 'An outlet has one stock location in use at a time.',
    outletFixed: 'Its outlet never changes.',
    unknownOutlet: 'Outlet not found',
    legalEntity: 'Legal entity',
    legalEntityHint: 'The company of the group that owns the stock kept here.',
    unknownLegalEntity: 'Legal entity not found',
    warehouse: 'Warehouse',
    name: 'Name',
    nameHint: 'Like KM TRX.',
    warehouseNameHint: 'Like KM warehouse.',
    address: 'Address',
    added: (name) => `${name} is added.`,
    changed: (name) => `${name} is saved.`,
    end: 'Stop using',
    endLead: 'It stays on every past record and on this list, marked no longer used, and is not offered for new stock movements. This cannot be undone.',
    endConfirm: 'Stop using it',
    ending: 'Stopping',
    ended: (name) => `${name} is no longer used.`,
    problems: { name: `Give the stock location a name, up to ${String(MOST_CHARS.locationName)} characters.`, address: 'Give its address.' },
  },
  recipes: {
    title: 'Recipes',
    lead: 'What one sale of each menu item uses of stock items. Imported sales take stock off by these. A change starts tomorrow at the earliest, so no day is counted under two recipes.',
    empty: 'No menu items yet. Add them on the menu item list first.',
    open: (name) => `Open ${name}`,
    columns: { item: 'Menu item', today: 'Recipe today', next: 'Next change' },
    offList: 'Off the menu item list',
    noRecipe: 'No recipe',
    summary: (lines, basis) => `${lines === 1 ? '1 stock item' : `${String(lines)} stock items`}, ${basis}`,
    perSale: 'per sale',
    perGrams: (grams) => `per ${grams} g sold`,
    startsOnDay: (day) => `New recipe from ${day}`,
    stopsOnDay: (day) => `No recipe from ${day}`,
    versions: 'Versions',
    versionsLead: 'Each version counts sales from the day it starts on until the next one.',
    setTitle: 'Set a recipe',
    set: 'Save recipe',
    basis: 'Counted',
    basisPerSale: 'Per sale',
    basisPerGrams: 'Per grams sold, for an item sold by weight',
    grams: 'Grams sold',
    gramsHint: 'Each line is what this many grams sold uses, such as 100.',
    startsOn: 'Starts on',
    startsOnHint: (tomorrow) => `Tomorrow, ${tomorrow}, at the earliest. A later day keeps the current recipe until then.`,
    lines: { legend: 'Stock items it uses', hint: "Each quantity is in the stock item's own unit.", title: (n) => `Line ${String(n)}`, item: 'Stock item', quantity: (unit) => `Quantity in ${unit}`, add: 'Add a stock item', remove: (n) => `Remove line ${String(n)}`, removeShort: 'Remove' },
    saved: (name, day) => `${name}'s recipe is set from ${day}.`,
    end: 'End recipe',
    endLead: 'From tomorrow, sales of this menu item take no stock. Earlier days keep the recipe they were counted under, and you can set a recipe again later.',
    endConfirm: 'End it from tomorrow',
    ending: 'Ending',
    ended: (name) => `${name}'s recipe ends tomorrow.`,
    problems: { lines: 'Pick a stock item and a whole quantity of 1 or more on every line.', twice: 'Each stock item goes on one line only.', grams: 'Give the grams sold as a whole number from 1 to 10,000.', startsOn: 'Pick tomorrow or a later day.' },
  },
  waste: {
    title: 'Waste',
    lead: "What was thrown away at each stock location, newest first, at its cost there. Waste keyed wrong is corrected from its record, and the original stays on record.",
    location: 'Stock location',
    everyLocation: 'Every stock location',
    empty: 'No waste recorded yet.',
    open: (name) => `Open the waste of ${name}`,
    columns: { day: 'Day', location: 'Stock location', item: 'Stock item', quantity: 'Quantity', cost: 'Cost', reason: 'Reason' },
    keyedAt: 'Keyed',
    record: 'Record waste',
    recordTitle: 'Record waste',
    item: 'Stock item',
    quantity: (unit) => `Quantity in ${unit}`,
    onHand: (amount) => `On hand there: ${amount}`,
    onHandBelowZero: (amount) => `On hand there: ${amount}, below zero. Waste can be recorded once a delivery or a count puts it right.`,
    reason: 'Reason',
    day: 'Thrown away on',
    dayHint: 'Today, or an earlier day in a stock month still open.',
    saved: (name) => `Waste of ${name} recorded.`,
    reasons: {
      title: 'Waste reasons',
      lead: 'The reasons staff pick from when they record waste. A reason used on any waste stays on the list, and can be renamed.',
      name: (n) => `Reason ${String(n)}`,
      inUse: 'Used on waste',
      add: 'Add a reason',
      remove: (name) => `Remove ${name}`,
      removeShort: 'Remove',
      save: 'Save waste reasons',
      saved: 'Waste reasons saved.',
    },
    problems: {
      location: 'Pick a stock location.',
      item: 'Pick a stock item.',
      quantity: 'Give a whole quantity of 1 or more.',
      reason: 'Pick a reason.',
      day: 'Pick today or an earlier day.',
      reasons: 'Give every reason a name, and keep at least one.',
      twice: 'Two reasons have the same name. Give each its own.',
    },
  },
  wasteSignOff: {
    title: 'Waste sign-off',
    lead: "Each night's waste at your stock locations, with the photos taken on the scale. Sign off what is right, and correct what is not; the original stays on record.",
    waiting: 'Waiting for sign-off',
    noneWaiting: 'Every night is signed off.',
    lately: 'Signed off lately',
    empty: 'No waste logged yet.',
    night: (location, day) => `${location}, ${day}`,
    nightCount: (logged, signedOff) => (signedOff === 0 ? `${String(logged)} logged` : `${String(signedOff)} of ${String(logged)} signed off`),
    open: (location, day) => `Open the waste at ${location} on ${day}`,
    showing: 'Showing',
    entries: 'Waste logged',
    cost: 'Cost',
    stillWaiting: 'Waiting',
    signOffAll: (count) => (count === 1 ? 'Sign off the one waiting, as logged' : `Sign off all ${String(count)} waiting, as logged`),
    allSaved: (count) => (count === 1 ? 'Signed off.' : `${String(count)} signed off.`),
    someFailed: (done, count) => `${String(done)} of ${String(count)} signed off. Open the rest one by one.`,
    signOff: 'Sign off',
    correct: 'Correct',
    cancel: 'Cancel',
    signedOff: 'Signed off',
    waitingChip: 'Waiting',
    reopenedChip: 'Waiting again: corrected after sign-off',
    testLocation: (name) => `${name} (test location)`,
    corrected: 'Corrected',
    loggedAs: (amount) => `Logged as ${amount}`,
    quantity: (unit) => `Quantity it should say, in ${unit}`,
    reasonForChange: 'Why it changes',
    signOffCorrected: 'Correct and sign off',
    saved: (name) => `${name} signed off.`,
    savedCorrected: (name) => `${name} corrected and signed off.`,
    by: 'Logged by',
    byPhone: 'Stock phone',
    byStaff: 'Staff, on the command centre',
    bySystem: 'The system',
    at: 'Logged at',
    reason: 'Reason',
    photos: 'Photos on the scale',
    photo: (n) => `Photo ${String(n)} on the scale`,
    noPhotos: 'No photos: logged on the command centre.',
    filed: 'Filed with its photos',
    notFiled: 'Not filed yet',
    problems: { quantity: 'Give a whole quantity of 0 or more.', reason: 'Say why it changes.' },
  },
  counts: {
    title: 'Counts',
    lead: 'Each count at a stock location, newest first. Start one from a count scope, key what you count on its sheet, then finish it: what was counted becomes the stock on hand, and each difference is kept.',
    location: 'Stock location',
    everyLocation: 'Every stock location',
    empty: 'No counts yet.',
    open: (day, location) => `Open the count of ${day} at ${location}`,
    columns: { day: 'Day', location: 'Stock location', scope: 'Count scope', state: 'State', result: 'Result' },
    states: { started: 'Open', finished: 'Finished', withdrawn: 'Withdrawn' },
    differ: (items) => (items === 0 ? 'Every item as expected' : items === 1 ? '1 item differs' : `${String(items)} items differ`),
    keyedSoFar: (keyed, of) => `${String(keyed)} of ${String(of)} keyed`,
    start: 'Start a count',
    startTitle: 'Start a count',
    scope: 'Count scope',
    started: 'Count started. Its sheet is ready to key.',
    sheet: {
      title: 'Count sheet',
      lead: 'In shelf order. Key what you counted in each item\'s own unit, zero where there is none. Keying an item again replaces its figure.',
      counted: (name, unit) => `${name}, in ${unit}`,
      save: 'Save counted figures',
      saved: 'Counted figures saved.',
      nothing: 'Key at least one figure, or change one.',
      bad: 'Give each figure as a whole number, zero or more.',
    },
    result: { title: 'What was counted', line: (name, expected, counted, difference, value) => `${name}: expected ${expected}, counted ${counted}, difference ${difference} (${value})` },
    finish: 'Finish count',
    finishLead: 'What was counted becomes the stock on hand today, and each difference is kept. Every item on the sheet needs a figure first.',
    finishConfirm: 'Finish it now',
    finishing: 'Finishing',
    finished: 'Count finished. Stock on hand is now what was counted.',
    withdraw: 'Withdraw count',
    withdrawLead: 'It changes nothing, and the withdrawal stays on record with its reason.',
    withdrawReason: 'Why it is withdrawn',
    withdrawConfirm: 'Withdraw it',
    withdrawn: 'Count withdrawn.',
    withdrawnBecause: (reason) => `Withdrawn: ${reason}`,
    scopes: {
      title: 'Count scopes',
      lead: 'What a count covers: every item, the items in some stock categories, or a list of items. A count started from a scope keeps its sheet as it was.',
      scopeTitle: (n) => `Scope ${String(n)}`,
      name: 'Name',
      covers: 'Covers',
      coversKinds: { every: 'Every stock item', categories: 'Items in some stock categories', items: 'A list of stock items' },
      categories: 'Stock categories',
      items: 'Stock items',
      add: 'Add a count scope',
      remove: 'Remove this scope',
      save: 'Save count scopes',
      saved: 'Count scopes saved.',
    },
    problems: {
      location: 'Pick a stock location.',
      scope: 'Pick a count scope.',
      reason: 'Say why it is withdrawn.',
      scopes: 'Give every scope a name, and keep at least one.',
      twice: 'Two scopes have the same name. Give each its own.',
      empty: 'Pick at least one stock category or stock item for each scope that names them.',
    },
  },
  onHand: {
    title: 'Stock on hand',
    lead: "Each stock location's stock now: every item's quantity and its value at cost. Open an item for the movements behind its figure.",
    location: 'Stock location',
    noLocation: 'No stock location yet. Add one on the stock locations page first.',
    empty: 'Nothing is held here yet.',
    openCount: 'A count is open here. Its figures become the stock on hand when it is finished.',
    open: (name) => `Open ${name}`,
    columns: { item: 'Stock item', quantity: 'On hand', value: 'Value at cost', counted: 'Last counted' },
    belowZero: 'Below zero',
    belowZeroLead: 'Some items show less than nothing on hand: more was recorded going out than coming in, often sales before a delivery was keyed. Keying the delivery, or a count, puts it right.',
    never: 'Never',
    movements: 'Movements',
    movementsLead: 'Newest first. An opening balance, a delivery or waste keyed wrong can be corrected here, and the original stays as it was keyed.',
    noMovements: 'No movement of this item here yet.',
    kinds: {
      'opening balance': 'Opening balance',
      'supplier delivery': 'Supplier delivery',
      'transfer sent': 'Transfer sent',
      'transfer withdrawn': 'Transfer withdrawn',
      'transfer received': 'Transfer received',
      waste: 'Waste',
      'transfer difference': 'Transfer difference',
      'outlet sales': 'Outlet sales',
      count: 'Count',
      correction: 'Correction',
    },
    line: (kind, day, change, cost) => `${kind}, ${day}: ${change}, ${cost}`,
    correctionOf: (reason) => `Why: ${reason}`,
    correct: 'Correct',
    correctTitle: (kind, day) => `Correct the ${kind.toLowerCase()} of ${day}`,
  },
  correct: {
    title: 'Correct it',
    submit: 'Save correction',
    leadStockIn: "Give each line's quantity as it should have been. Leave the cost empty and it follows the quantity at the line's own unit cost.",
    leadWaste: "Give the quantity as it should have been. Waste's cost follows its quantity.",
    lineTitle: (n, name) => `Line ${String(n)}: ${name}`,
    now: (amount, cost) => `Now ${amount} at ${cost}`,
    quantity: (unit) => `Quantity in ${unit}`,
    cost: 'Cost',
    costHint: "Leave it empty for the line's own unit cost.",
    reason: 'Why it was wrong',
    reasonHint: 'Kept with the correction, for anyone who reads it later.',
    saved: 'Corrected. The original stays on record as it was keyed.',
    corrected: (times) => (times === 1 ? 'Corrected once' : `Corrected ${String(times)} times`),
    problems: { reason: 'Say why it was wrong.', lines: 'Give each quantity as a whole number, and a cost like 12.50.', nothing: 'Change a quantity or a cost to correct it.' },
  },
  value: {
    title: 'Stock value',
    lead: 'What the stock is worth at cost before tax: at each stock location, on the way between them, and in total.',
    method: (method) => `Valued by ${method}`,
    total: 'Total',
    atLocations: 'At stock locations',
    inTransit: 'In transit',
    empty: 'No stock locations yet. Add them on the stock locations page first.',
    open: (name) => `Open ${name}`,
    columns: { location: 'Stock location', items: 'Items held', value: 'Value' },
    belowZero: 'Below zero',
    belowZeroCount: (count) => (count === 1 ? '1 item below zero' : `${String(count)} items below zero`),
    belowZeroLead: 'Some items show less than nothing on hand: more was recorded going out than coming in. A delivery not yet keyed, or a count, puts it right.',
    nothingHeld: 'Nothing on hand here.',
    perUnit: (money, unit) => `${money} per ${unit}`,
    itemColumns: { item: 'Stock item', quantity: 'On hand', value: 'Value', average: 'Average cost' },
    thisMonth: 'This month',
    thisMonthLead: "Each movement this month and what it did to the items' cost. Stock in adds its quantity and cost; stock out takes them away.",
    noMovements: 'No movements this month.',
    kinds: { 'opening balance recorded': 'Opening balance', 'supplier delivery recorded': 'Supplier delivery', 'transfer sent': 'Transfer sent', 'transfer withdrawn': 'Transfer cancelled', 'transfer received': 'Transfer received', 'waste recorded': 'Waste', 'outlet sales recorded': 'Outlet sales', 'count finished': 'Stock count', 'stock movement corrected': 'Correction' },
    unknownItem: 'An item not on the list',
  },
  months: {
    title: 'Stock months',
    lead: "Each stock location's stock months. Closing a stock month fixes its closing stock for the month-end pack; after that, a movement dated in it is refused and its correction is recorded in the open stock month.",
    name: (month) => {
      const [year = '', at = '1'] = month.split('-');
      return `${MONTH_NAMES[Number(at) - 1] ?? month} ${year}`;
    },
    empty: 'No stock locations with stock yet. A stock month starts with a location\'s opening balance.',
    open: (name) => `Open ${name}`,
    columns: { location: 'Stock location', closedThrough: 'Closed through', next: 'Next to close', value: 'Closing stock' },
    noneClosed: 'None closed yet',
    nothingYet: 'Nothing to close yet',
    closed: 'Closed',
    openNow: 'Open',
    notOver: (lastDay) => `Can close after ${lastDay}`,
    close: (month) => `Close the ${month} stock month`,
    closing: 'Closing',
    closeLead: (month) => `Closing the ${month} stock month fixes its closing stock below, and closes every earlier stock month here that is still open. It cannot be reopened.`,
    closedSaid: (month, location) => `The ${month} stock month is closed at ${location}.`,
    ends: 'Stock at the end of each stock month',
    endFacts: (items, value) => `${items} items, ${value}`,
    belowZero: (count) => (count === 1 ? '1 item below zero' : `${String(count)} items below zero`),
    belowZeroLead: 'Some items end a stock month below zero: more was recorded going out than coming in. Closing is still allowed; the month-end pack shows them flagged.',
    lockLead: 'WMS closes its own stock months. AutoCount\'s period lock is set by your accountant in AutoCount, and neither changes the other.',
    takePack: 'Take the month-end pack',
    takingPack: 'Making the file…',
    packLead: "A closed stock month's purchases by supplier and its stock journal, as one file for AutoCount's Excel import.",
    packRefused: {
      'stock month open': () => 'This stock month is not closed yet, so it has no month-end pack.',
      'no ledger accounts': () => "This company has no AutoCount account numbers yet. Set them on the Accounts page, then take the pack again.",
      'supplier has no AutoCount source id': (detail) => `Give these suppliers their AutoCount id on the Suppliers page first: ${typeof detail['missing'] === 'string' ? detail['missing'] : ''}.`,
    },
    packUnavailable: 'The month-end pack cannot be made right now. Try again in a few minutes.',
  },
  accounts: {
    title: 'Stock accounts',
    lead: "How the group values its stock, and the AutoCount accounts each company's month-end pack posts to. Your accountant gives you these.",
    costing: 'Costing method',
    costingHint: 'Weighted average is the only method for now, until your accountant confirms it.',
    methods: { 'weighted average': 'weighted average cost' },
    saveMethod: 'Save method',
    methodSaved: (method) => `Stock is valued by ${method}.`,
    codes: 'AutoCount accounts',
    codesLead: "Each company's account numbers in AutoCount, from its chart of accounts. A month-end pack needs all four.",
    noLegalEntities: 'No companies yet. Add the first one where the group sets up its companies.',
    notRead: 'You cannot see the companies, so their accounts are not shown.',
    open: (name) => `Open ${name}`,
    columns: { legalEntity: 'Company', stock: 'Stock', purchases: 'Purchases', waste: 'Waste', lostInTransit: 'Lost in transit' },
    notSet: 'Not set',
    stock: 'Stock account',
    purchases: 'Purchases account',
    waste: 'Waste account',
    lostInTransit: 'Stock lost in transit account',
    codeHint: 'As in AutoCount, such as 330-000.',
    saveCodes: 'Save accounts',
    codesSaved: (name) => `${name}'s accounts are saved.`,
    problem: 'Give each account number: up to 12 letters, digits, dots, slashes or dashes.',
  },
  salesIn: {
    title: 'Sales in',
    lead: "Each outlet's sales, one day at a time: from our own POS each time a station closes the business day, or imported from FeedMe or StoreHub. The recipes take what each sale used off the outlet's stock, and a day recorded again replaces it. Our POS counts a bowl as grams of its soup base, so give each soup base a recipe per grams sold.",
    importTitle: "Import a day's sales",
    location: "Outlet's stock location",
    noOutletLocations: "No outlet has a stock location yet. Add one on the stock locations page first.",
    day: 'Day',
    dayHint: 'The business day the export covers.',
    source: 'Exported from',
    sources: { feedme: 'FeedMe', storehub: 'StoreHub' },
    pick: 'Choose export file',
    picking: 'Reading',
    pickHint: "Save the day's item sales report as CSV and choose it here.",
    picked: (file, lines) => `${file}: ${lines === 1 ? '1 line' : `${String(lines)} lines`} under its header.`,
    columns: { id: "Column with each item's id", name: "Column with each item's name", quantity: 'Column with how much sold', noName: 'No name column' },
    soldBy: 'How much sold is',
    soldByCount: 'A count',
    soldByGrams: 'Grams',
    ready: (items) => (items === 1 ? '1 item to import.' : `${String(items)} items to import.`),
    import: 'Import sales',
    importing: 'Importing',
    imported: (location, day) => `Sales for ${location} on ${day} imported.`,
    sheetProblems: { empty: 'This file has no lines under its header.', 'unclosed quote': 'This file has a quote that is never closed. Save it again as CSV and try again.', unreadable: 'This file could not be read. Save it as CSV and try again.' },
    lineProblems: { 'no quantity': 'no quantity', 'not a number': 'the quantity is not a number', 'below zero': 'the quantity is below zero', 'not whole': 'the count is not a whole number', 'too much': 'more than a day can hold' },
    lineProblem: (line, problem) => `Line ${String(line)}: ${problem}.`,
    moreProblems: (more) => `And ${String(more)} more.`,
    problems: { location: 'Pick a stock location.', day: 'Pick a day, today or earlier.', sheet: 'Choose an export file first.', columns: 'The id and quantity columns must be two different columns.', lines: 'Some lines of this file could not be read, so nothing was imported. Fix them in the export, or pick the right quantity column, and try again.', nothing: 'No item in this file sold anything.' },
    daysTitle: 'Days recorded',
    noDays: 'No sales recorded yet.',
    open: (location, day) => `Open ${location} on ${day}`,
    daysColumns: { location: 'Stock location', day: 'Day', from: 'From', items: 'Menu items sold', unlinked: 'Not linked yet', recorded: 'Last recorded' },
    ourPos: 'Our POS',
    soldTitle: 'Sold',
    unlinkedTitle: 'Not linked to a menu item',
    usedTitle: 'Stock used',
    noneUsed: 'No recipe took stock for this day.',
    sold: (amount, grams) => (grams ? `${amount} g` : `${amount} sold`),
    short: (amount) => `${amount} more than was on hand`,
    unlinkedListTitle: 'Items not linked yet',
    unlinkedLead: 'Items an export sold that no menu item holds. Their sales take no stock. Add the id to the menu item on the menu item list, then import those days again.',
    noUnlinked: 'Every item sold is linked to a menu item.',
    unlinkedColumns: { from: 'From', id: 'Id there', name: 'Name there', lastDay: 'Last sold', days: 'Days sold' },
  },
  locationCheck: {
    title: 'Stock phone location check',
    lead: `What a stock phone does with a record it makes away from its stock location. Away is farther than the distance below from the stock location's place on the map, after allowing for how sure the phone is of where it is. A phone that cannot tell where it is to within that distance counts as away too, and so does a location the phone read more than ${String(MOST_READING_AGE_SECONDS / 60)} minutes before the record. A stock location with no place on the map is never checked.`,
    checks: { flag: 'Flag records made away from the stock location', refuse: 'Refuse records made away from the stock location' },
    checkHint: 'Flagging keeps every delivery and transfer and shows how many were made away. Refusing stops a stock phone recording away from its stock location, or when it cannot read where it is.',
    distance: 'Distance (m)',
    distanceHint: (least, most) => `From ${least} m to ${most} m.`,
    save: 'Save location check',
    saved: 'Location check saved.',
    mapPoint: 'Place on the map',
    notOnMap: 'Not set, so its stock phone is never checked',
    useHere: 'Use where I am',
    useHereHint: "Stand at this stock location's receiving door with this device and tap. Its stock phone is measured from here.",
    reading: 'Reading where you are',
    noReading: 'This device could not read where it is. Allow location for this page and try again.',
    clear: 'Clear',
    set: (name) => `${name}'s place on the map saved.`,
    cleared: (name) => `${name}'s place on the map cleared.`,
    away: 'Stock phone records made away from here',
  },
  refused: {
    'unknown outlet': () => 'The group has no such outlet. Reload the page and pick it again.',
    'outlet has a stock location': () => 'This outlet already has a stock location in use. Stop using that one first to give the outlet a new one.',
    'unknown legal entity': () => 'The group has no such company. Reload the page and pick it again.',
    'stock location name taken': (detail) => `Another stock location is called "${field(detail, 'name')}" already.`,
    'unknown stock location': () => 'This stock location is not on the list. Reload the page.',
    'stock location ended': () => 'This stock location is no longer used, so it cannot change.',
    'no stock categories': () => 'Keep at least one stock category.',
    'stock category named twice': (detail) => `Two stock categories would share the name of "${field(detail, 'category')}". Give each its own name.`,
    'stock category in use': () => 'Items are in this category, counting items taken off the list, whose records keep it: move the items on the list to another category, or rename this one.',
    'weighed category holds other units': () => 'Items held in millilitres or pieces are in this category, so it cannot be weighed.',
    'unknown stock category': (detail) => `No stock category is called "${field(detail, 'category')}". Reload the page and pick it again.`,
    'pack size of zero': (detail) => `A pack cannot hold zero: give how many units the ${field(detail, 'pack', 'pack')} holds.`,
    'pack named twice': (detail) => `"${field(detail, 'pack')}" is named twice: give each pack size its own name.`,
    'stock item id taken': () => 'This stock item could not be added. Try again.',
    'stock item code taken': (detail) => `Item code ${field(detail, 'code')} is taken by another stock item. A code is never given twice, even after its item is taken off the list.`,
    'stock item name taken': (detail) => `Another stock item is called "${field(detail, 'name')}" already.`,
    'source id taken': (detail) => `Another one on this list already has ${field(detail, 'sourceId.id')} as its id in ${SYSTEM_WORDS[field(detail, 'sourceId.system')] ?? 'the other system'}.`,
    'weighed category takes grams': () => 'A weighed category holds only items in grams: hold it in grams, or pick another category.',
    'unknown stock item': () => 'This stock item is not on the list. Reload the page.',
    'stock item ended': () => 'This stock item was taken off the list, so it cannot change.',
    'base unit in use': () => 'Stock of this item has already been received, moved or counted, so its unit can no longer change.',
    'pack sizes needed for new unit': (detail) => `The unit changes, so give its pack sizes again in ${UNIT_WORDS[field(detail, 'baseUnit')] ?? 'the new unit'}.`,
    'supplier id taken': () => 'This supplier could not be added. Try again.',
    'supplier code taken': (detail) => `Supplier code ${field(detail, 'code')} is taken by another supplier. A code is never given twice, even after its supplier is no longer used.`,
    'supplier name taken': (detail) => `Another supplier is called "${field(detail, 'name')}" already.`,
    'unknown supplier': () => 'This supplier is not on the list. Reload the page.',
    'supplier ended': () => 'This supplier is no longer used, so it cannot change.',
    'nothing to import': () => 'The file has no rows to import.',
    'rows refused': () => 'Some rows of the file were refused, so nothing of it landed.',
    'opening balance already recorded': () => 'This stock location has its opening balance already, and it takes only one.',
    'stock already moved': () => 'Stock has already moved at this stock location, so it can no longer take an opening balance.',
    'day in the future': () => 'That day has not come yet. Pick today or an earlier day.',
    'day before opening balance': () => 'That day is before this stock location\'s opening balance, which already counted what was on the shelves then.',
    'quantity of zero': () => 'A line cannot hold zero: give the quantity, or take the line out.',
    'cost or pack on nothing taken in': () => 'Nothing on this line joined stock: leave its cost at RM 0.00 and its pack empty.',
    'unknown pack': (detail) => `The item has no pack called "${field(detail, 'pack')}". Pick one of its packs, or key the quantity in its unit.`,
    'document number already recorded': (detail) => `A delivery from this supplier under ${field(detail, 'documentNumber')} is recorded already.`,
    'supplier document needed': () => "Give the supplier's document: its kind and number.",
    'unit price does not match cost': () => "The price as printed does not come to the line's cost. Check both against the document.",
    'lot and expiry needed': () => 'This item keeps its lot and expiry: give both from the label.',
    'lot and expiry not kept': () => 'This item does not keep a lot or expiry: leave them empty.',
    "not an outlet's stock location": () => "Only an outlet's stock location orders from the warehouse.",
    'same stock location': () => 'Stock cannot go from a stock location to itself. Pick another location.',
    'more than on hand': (detail) =>
      Number(field(detail, 'onHand', '0')) <= 0
        ? 'None of this item is on hand here, so nothing can go out yet. Key a count, or the delivery that brought it in, first.'
        : `Only ${field(detail, 'onHand')} of this item, in its base unit, is on hand here. Use a smaller quantity, or key a count, or the delivery that brought it in, first.`,
    'unknown outlet order': () => 'This outlet order is not on the list. Reload the page.',
    'outlet order already sent': () => 'A transfer has already been sent for this outlet order.',
    'outlet order withdrawn': () => 'This outlet order was cancelled.',
    'unknown transfer': () => 'This transfer is not on the list. Reload the page.',
    'transfer already received': () => 'This transfer has already been received.',
    'transfer withdrawn': () => 'This transfer was cancelled, and its stock is back where it was sent from.',
    'not the receiving stock location': () => 'This transfer is going to another stock location: it is received there.',
    'another stock location': () => 'This phone records stock only at its own stock location.',
    'no legal entity': () => 'This outlet has no company set for that day, so its stock has no owner. Set the outlet\'s company first.',
    'outlet order between other stock locations': () => 'This outlet order is between two other stock locations. Pick the order this transfer answers.',
    'stock item not on that order line': () => 'That line of the outlet order is for another item. Pick the line that orders this one.',
    'not a line of the transfer': () => 'The transfer has no such line. Reload the page.',
    'unknown menu item': () => 'This menu item is not on the menu item list. Reload the page.',
    'outlet sales from another source': (detail) => `This outlet's sales for that day came from ${SALES_FROM[field(detail, 'sourceSystem')] ?? 'our own POS'}. A day takes its sales from one place only.`,
    'outlet sales unchanged': () => 'These sales are already recorded for that day, so nothing changed.',
    'outlet has no stock location': () => 'This outlet has no stock location in use, so its sales cannot take stock. Give it one on the stock locations page.',
    'menu item ended': () => 'This menu item was taken off the menu item list, so it has no recipe.',
    'recipe starts before tomorrow': () => 'A recipe change starts tomorrow at the earliest, so no day is worked out under two recipes.',
    'stock item named twice': () => 'A stock item is on two lines. Put its quantity on one line.',
    'no recipe': () => 'This menu item has no recipe to stop.',
    'stock month closed': () => 'That day is in a closed stock month. Record the correction today instead.',
    'stock month not over': () => 'This month is not over yet. Close it once its last day has passed.',
    'stock month already closed': () => 'This stock month is already closed.',
    'earlier stock month open': () => 'An earlier month is still open here. Close the months in order.',
    'no transfer difference on the line': () => 'What was received on this line matches what was sent, so there is nothing to resolve.',
    'transfer difference already resolved': () => 'This difference has already been resolved. A wrong outcome is fixed with a correction.',
    'transfer difference awaits agreement': () => 'An outcome is already named for this difference and waits to be agreed.',
    'outcome does not fit the transfer difference': () => 'That outcome is for the other way round: pick one for less received than sent, or for more.',
    'no transfer difference awaiting agreement': () => 'No outcome waits to be agreed on this line. Reload the page.',
    'no waste reasons': () => 'Keep at least one waste reason.',
    'waste reason named twice': () => 'Two waste reasons have the same name. Give each its own.',
    'waste reason in use': () => 'Waste has been recorded with this reason, so it stays on the list.',
    'unknown waste reason': () => 'This waste reason is not on the list. Reload the page.',
    'unknown waste': () => 'This waste is not recorded at this stock location. Reload the page.',
    'waste signed off already': () => 'Someone signed this waste off already. Reload the page.',
    'waste changed since reviewed': () => 'This waste changed since you opened it. Reload the page and look at it again.',
    'no count scopes': () => 'Keep at least one count scope.',
    'count scope named twice': () => 'Two count scopes have the same name. Give each its own.',
    'unknown count scope': () => 'This count scope is not on the list. Reload the page.',
    'count already open': () => 'A count is already open here. Finish or withdraw it first.',
    'no items to count': () => 'This count scope covers no item on the list.',
    'unknown count': () => 'This count is not on the list. Reload the page.',
    'count withdrawn': () => 'This count was withdrawn, so it changes nothing.',
    'count already finished': () => 'This count is already finished. The next count puts a wrong figure right.',
    'not on the count sheet': () => 'This item is not on the count sheet.',
    'unknown stock movement': () => 'This movement is not on the list. Reload the page.',
    'stock movement cannot be corrected': (detail) =>
      field(detail, 'field') === 'costSen' ? "Waste's cost follows its quantity. Give the quantity only." : 'Only an opening balance, a delivery or waste can be corrected. A count, a transfer and its difference stand as they are.',
    'not a line of the stock movement': (detail) => `The movement has no line ${field(detail, 'lineNumber')}. Reload the page.`,
    'correction changes nothing': () => 'Every line already says this. Change a quantity or a cost to correct it.',
    'items not counted': (detail) => `${field(detail, 'items')} item(s) on the sheet have no counted figure yet. Key zero for an item there is none of.`,
    'costing method not offered': () => 'Weighted average is the only costing method for now.',
    'distance out of range': (detail) => `Pick a distance from ${field(detail, 'least')} m to ${field(detail, 'most')} m.`,
    'no gps reading': () => 'The phone sent no location, and this group refuses records without one.',
    'away from stock location': (detail) =>
      Number(field(detail, 'readingAgeSeconds', '0')) > Number(field(detail, 'mostReadingAgeSeconds', '0'))
        ? `The phone read its location ${field(detail, 'readingAgeSeconds')} seconds before the record, more than the ${field(detail, 'mostReadingAgeSeconds')} seconds allowed.`
        : Number(field(detail, 'accuracyMetres', '0')) > Number(field(detail, 'withinMetres', '0'))
        ? `The phone's location was only good to within ${field(detail, 'accuracyMetres')} m, too rough to show it within the ${field(detail, 'withinMetres')} m allowed.`
        : `The phone was ${field(detail, 'distanceMetres')} m from this stock location, more than the ${field(detail, 'withinMetres')} m allowed.`,
  },
};

/** English only for now: the other languages read it until the WMS words are translated. */
export const t: WmsStrings = byLocale({ en, zh: en, ms: en });
