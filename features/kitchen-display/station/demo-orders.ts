/**
 * Kampong Mala's sample kitchen, as a test outlet's KDS holds it before
 * station sync (features/menu-catalogue/station holds the sample menu with
 * these ids: its sampleId(n), the n-th item of SAMPLE_MENU), and the paid
 * orders the demo panel's kiosk sends. Test data only: the client sets the
 * real departments, cook times and views in the command center.
 */
const menuId = (n: number) => `0192a1b2-0000-7000-8000-0000000017${n.toString(16).padStart(2, '0')}`;

export const SAMPLE_ITEMS = {
  malaSoup: menuId(1),
  collagenSoup: menuId(2),
  cameronSoup: menuId(3),
  malaStirFry: menuId(4),
  mild: menuId(5),
  medium: menuId(6),
  hot: menuId(7),
  lotusRoot: menuId(8),
  potatoChips: menuId(9),
  thaiMilkTea: menuId(10),
  thaiMilkTeaCheese: menuId(11),
  greenMilkTea: menuId(12),
  greenMilkTeaCheese: menuId(13),
} as const;

/** The sample items' names, as the menu sample writes them: a test holds the ids to these. */
export const SAMPLE_ITEM_NAMES: Readonly<Record<keyof typeof SAMPLE_ITEMS, string>> = {
  malaSoup: 'Kampong Mala Soup',
  collagenSoup: 'Kampong Collagen Soup',
  cameronSoup: 'Cameron Highlands Collagen Soup',
  malaStirFry: 'Kampong Mala Stir-Fry',
  mild: 'Mild',
  medium: 'Medium',
  hot: 'Hot',
  lotusRoot: 'Lotus Root',
  potatoChips: 'Potato Chips',
  thaiMilkTea: 'Thai Milk Tea',
  thaiMilkTeaCheese: 'Thai Milk Tea with Cheese',
  greenMilkTea: 'Thai Green Milk Tea',
  greenMilkTeaCheese: 'Thai Green Milk Tea with Cheese',
};

/** Kampong Mala's kitchen (Joel, 18 Nov 2026): Soup 2 cooks at 4 min, Stir-fry 2 at 5 min, Drinks 1 at 1 min, and Snacks 1 at 1 min (Joel, 29 Nov); Soup takes what no department names. */
export const SAMPLE_DEPARTMENTS = [
  { department: 'soup', name: 'Soup', cooks: 2, cookSeconds: 240, takesUnnamed: true, dineInTargetMinutes: null, takeawayTargetMinutes: null },
  { department: 'stir-fry', name: 'Stir-fry', cooks: 2, cookSeconds: 300, takesUnnamed: false, dineInTargetMinutes: null, takeawayTargetMinutes: null },
  { department: 'drinks', name: 'Drinks', cooks: 1, cookSeconds: 60, takesUnnamed: false, dineInTargetMinutes: null, takeawayTargetMinutes: null },
  { department: 'snacks', name: 'Snacks', cooks: 1, cookSeconds: 60, takesUnnamed: false, dineInTargetMinutes: null, takeawayTargetMinutes: null },
] as const;

/** Each base, snack and drink of the sample menu with the department that makes it; none names its own cook time. */
export const SAMPLE_ITEM_COOKING = [
  { itemId: SAMPLE_ITEMS.malaSoup, department: 'soup' },
  { itemId: SAMPLE_ITEMS.collagenSoup, department: 'soup' },
  { itemId: SAMPLE_ITEMS.cameronSoup, department: 'soup' },
  { itemId: SAMPLE_ITEMS.malaStirFry, department: 'stir-fry' },
  { itemId: SAMPLE_ITEMS.lotusRoot, department: 'snacks' },
  { itemId: SAMPLE_ITEMS.potatoChips, department: 'snacks' },
  { itemId: SAMPLE_ITEMS.thaiMilkTea, department: 'drinks' },
  { itemId: SAMPLE_ITEMS.thaiMilkTeaCheese, department: 'drinks' },
  { itemId: SAMPLE_ITEMS.greenMilkTea, department: 'drinks' },
  { itemId: SAMPLE_ITEMS.greenMilkTeaCheese, department: 'drinks' },
] as const;

/** The demo shop's second KDS is the soup team's screen; the first is the pass, the whole order, which serves (K10). */
export const SAMPLE_VIEWS = [
  { stationId: 'kds-1', view: { show: 'whole order' } },
  { stationId: 'kds-2', view: { show: 'department', department: 'soup' } },
] as const;

/** A bowl as the demo builds it: its soup, its spice (Joel, 15 Nov 2026: only the Mala items take one, Kampong Mala Soup and Kampong Mala Stir-Fry; the two Collagen soups never do) and its weight. */
interface DemoBowl {
  readonly soup: string;
  readonly spice?: string;
  readonly grams: number;
  readonly choices?: readonly { readonly option: string; readonly count: number }[];
}

/** An order the demo kiosk sends: dine in or takeaway, its bowls, its snacks and drinks with counts (each an order line of its own, K36). */
export interface DemoOrder {
  readonly label: string;
  readonly dining: 'dine in' | 'takeaway';
  readonly bowls: readonly DemoBowl[];
  readonly snacks: readonly (readonly [string, number])[];
  readonly drinks: readonly (readonly [string, number])[];
}

const I = SAMPLE_ITEMS;

const SAMPLE_ADD_ONS = { scrambledEgg: '0192a1b2-0000-7000-8000-000000001a11', cheese: '0192a1b2-0000-7000-8000-000000001a12' } as const;

/** The orders the demo panel's buttons pay at kiosk u1, in the shapes Kampong Mala sells. */
export const DEMO_ORDERS: readonly DemoOrder[] = [
  { label: 'Dine in: two soups and a tea', dining: 'dine in', bowls: [{ soup: I.malaSoup, spice: I.hot, grams: 420 }, { soup: I.collagenSoup, grams: 365 }], snacks: [], drinks: [[I.thaiMilkTea, 1]] },
  { label: 'Takeaway: Mala Stir-Fry', dining: 'takeaway', bowls: [{ soup: I.malaStirFry, spice: I.medium, grams: 510 }], snacks: [], drinks: [] },
  { label: 'Dine in: Cameron soup, two green teas', dining: 'dine in', bowls: [{ soup: I.cameronSoup, grams: 330 }], snacks: [], drinks: [[I.greenMilkTea, 2]] },
  { label: 'Takeaway: Mala Soup and a cheese tea', dining: 'takeaway', bowls: [{ soup: I.malaSoup, spice: I.mild, grams: 445 }], snacks: [], drinks: [[I.thaiMilkTeaCheese, 1]] },
  { label: 'Dine in: family of three, with snacks', dining: 'dine in', bowls: [{ soup: I.malaSoup, spice: I.medium, grams: 400 }, { soup: I.malaStirFry, spice: I.hot, grams: 480 }, { soup: I.collagenSoup, grams: 290 }], snacks: [[I.potatoChips, 2], [I.lotusRoot, 1]], drinks: [[I.thaiMilkTea, 1], [I.greenMilkTeaCheese, 1]] },
  { label: 'Dine in: Mala Soup, potato chips and a tea', dining: 'dine in', bowls: [{ soup: I.malaSoup, spice: I.medium, grams: 430 }], snacks: [[I.potatoChips, 2]], drinks: [[I.thaiMilkTea, 1]] },
  { label: 'Dine in: Mala Soup with two eggs and cheese', dining: 'dine in', bowls: [{ soup: I.malaSoup, spice: I.mild, grams: 410, choices: [{ option: SAMPLE_ADD_ONS.scrambledEgg, count: 2 }, { option: SAMPLE_ADD_ONS.cheese, count: 1 }] }], snacks: [], drinks: [] },
];

/** A UUID v7 for a demo order's id (the order record's id shape), from the time now and a random tail. */
function demoOrderId(at: number = Date.now()): string {
  const hex = at.toString(16).padStart(12, '0');
  const random = Array.from({ length: 20 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  const variant = ((Math.floor(Math.random() * 4) + 8).toString(16));
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-7${random.slice(0, 3)}-${variant}${random.slice(3, 6)}-${random.slice(6, 18)}`;
}

/**
 * The kitchen's copy of a paid order (KitchenOrder, the `send order to
 * kitchen` body) for a demo order: placed now, on `buzzer`, each bowl on the
 * next clip from `firstClip`, no amount.
 */
export function kitchenOrderOf(order: DemoOrder, buzzer: number, firstClip: number, receipt: number, placedAt: Date = new Date()) {
  return {
    orderId: demoOrderId(placedAt.getTime()),
    callNumber: buzzer,
    dining: order.dining,
    placedAt: placedAt.toISOString(),
    receiptNumber: receipt,
    bowls: order.bowls.map((bowl, index) => ({ position: index + 1, clip: firstClip + index, grams: bowl.grams, soup: bowl.soup, spice: bowl.spice ?? null, addOns: [], remarks: [], ...(bowl.choices !== undefined && { choices: bowl.choices }) })),
    snacks: order.snacks.map(([item, count], index) => ({ position: index + 1, item, count })),
    drinks: order.drinks.map(([item, count], index) => ({ position: index + 1, item, count })),
  };
}
