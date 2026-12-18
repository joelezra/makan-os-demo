import { byLocale } from '@makan/command-center/kit';
import { type ALERT_OUTCOMES, type CLOCK_FORMATS, DEPARTMENTS_MOST, type DINING, type KDS_LANGUAGES, type KDS_TEXT_SIZES, type KDS_THEMES, type NOT_COMING_REASONS, type PRESSURE_LEVELS, type PRIORITY_REASONS, REASON_MOST } from '../domain/values.ts';

type Of<T extends readonly string[]> = T[number];

/** The refusals of the kitchen's manager commands a page puts in words (manifest.ts). */
export type Refusal =
  | 'unknown outlet'
  | 'overdue not after warn'
  | 'eased not below pressure'
  | 'critical not above pressure'
  | 'critical eased not below critical'
  | 'name taken'
  | 'too many departments'
  | 'no department takes unnamed items'
  | 'unknown item'
  | 'unknown department'
  | 'note required'
  | 'note only with other'
  | 'note too long'
  | 'already prioritised'
  | 'not prioritised'
  | 'not a kds of the outlet'
  | 'alert closed';

/** A number field of the kitchen settings form: its label and the line under it. */
interface NumberWords {
  readonly label: string;
  readonly hint: string;
}

/** Every word the kitchen pages show, one object per locale of the same type. */
export interface KitchenStrings {
  readonly nav: string;
  readonly tabs: { readonly label: string; readonly orders: string; readonly pressure: string; readonly settings: string; readonly departments: string; readonly items: string; readonly screens: string; readonly alerts: string };
  readonly common: {
    readonly outlet: string;
    readonly testOutlet: (name: string) => string;
    readonly noOutlet: string;
    readonly loading: string;
    readonly loadFailed: string;
    readonly saveFailed: string;
    readonly saving: string;
    readonly save: string;
    readonly saved: string;
    readonly cancel: string;
    readonly minutes: (value: number) => string;
    readonly seconds: (value: number) => string;
    readonly wholeNumber: (min: number, max: number) => string;
    readonly outletsOwn: string;
    readonly yes: string;
    readonly no: string;
  };
  readonly dining: Readonly<Record<Of<typeof DINING>, string>>;
  readonly levels: Readonly<Record<Of<typeof PRESSURE_LEVELS>, string>>;
  readonly reasons: Readonly<Record<Of<typeof PRIORITY_REASONS>, string>>;
  readonly refused: Readonly<Record<Refusal, string>>;
  readonly orders: {
    readonly title: string;
    readonly lead: string;
    readonly empty: string;
    /** The order's title: its buzzer, or an online order's W call number. */
    readonly buzzer: (callNumber: number, online?: boolean) => string;
    readonly line: (dining: string, due: string) => string;
    readonly cooking: string;
    readonly waiting: string;
    readonly late: string;
    readonly prioritised: (reason: string | null) => string;
    readonly prioritise: string;
    readonly prioritiseOf: (callNumber: number, online: boolean) => string;
    readonly unprioritise: string;
    readonly unprioritiseOf: (callNumber: number, online: boolean) => string;
    readonly sheetTitle: (callNumber: number, online: boolean) => string;
    readonly reason: string;
    readonly note: string;
    readonly noteHint: string;
    readonly noteNeeded: string;
    readonly putFirst: string;
    readonly putting: string;
  };
  readonly pressure: {
    readonly title: string;
    readonly lead: string;
    readonly day: string;
    readonly noScreens: string;
    readonly empty: string;
    readonly stripLabel: (screen: string, day: string) => string;
    readonly part: (from: string, to: string, level: string) => string;
    readonly at: string;
    readonly level: string;
    readonly miss: string;
    readonly missValue: (percent: number) => string;
    readonly bottleneck: string;
    readonly noChanges: string;
    readonly changes: (count: number) => string;
    readonly busiest: {
      readonly title: string;
      readonly lead: string;
      readonly label: string;
      readonly hint: string;
      readonly empty: string;
      readonly none: string;
      readonly onTime: string;
      readonly someLate: string;
      readonly manyLate: string;
      readonly cell: (day: string, from: string, to: string, orders: number, late: number) => string;
      readonly emptyCell: (day: string, from: string, to: string) => string;
      /** The map's peak in a sentence: "Busiest: 12:00-13:00 on weekends, 2 in 5 orders late." `when` is from onDays, or null when it holds every day. */
      readonly peak: (from: string, to: string, when: string | null, late: { readonly of: number; readonly in: number } | 'none' | 'all') => string;
      readonly weekdays: string;
      readonly weekends: string;
      /** By the day of the week, Sunday first: "on Fridays". */
      readonly onDays: readonly [string, string, string, string, string, string, string];
    };
  };
  readonly settings: {
    readonly title: string;
    readonly lead: string;
    readonly targets: { readonly title: string; readonly lead: string };
    readonly othersSet: string;
    readonly colours: { readonly title: string; readonly lead: string };
    readonly rush: { readonly title: string; readonly lead: string };
    readonly screen: { readonly title: string; readonly lead: string };
    readonly fineTune: { readonly title: string; readonly lead: string; readonly show: string };
    readonly units: { readonly minutes: string; readonly percent: string; readonly seconds: string; readonly orders: string };
    readonly unsaved: string;
    readonly deliveryKept: string;
    readonly delivery: { readonly title: string; readonly lead: string; readonly save: string };
    readonly fields: {
      readonly dineInTargetMinutes: NumberWords;
      readonly takeawayTargetMinutes: NumberWords;
      readonly deliveryTargetMinutes: NumberWords;
      readonly warnMinutes: NumberWords;
      readonly overdueMinutes: NumberWords;
      readonly pressurePercent: NumberWords;
      readonly easedPercent: NumberWords;
      readonly criticalPercent: NumberWords;
      readonly criticalEasedPercent: NumberWords;
      readonly pressureHoldMinutes: NumberWords;
      readonly lateGraceMinutes: NumberWords;
      readonly pressureMinOpenOrders: NumberWords;
      readonly readyStripMinutes: NumberWords;
      readonly paperAfterSeconds: NumberWords;
      readonly restoredCutoffMinutes: NumberWords;
    };
    readonly chime: string;
    readonly kitchenPrinter: string;
    readonly kitchenPrinterHint: string;
    readonly language: string;
    readonly languages: Readonly<Record<Of<typeof KDS_LANGUAGES>, string>>;
    readonly clock: string;
    readonly clocks: Readonly<Record<Of<typeof CLOCK_FORMATS>, string>>;
    readonly theme: string;
    readonly themes: Readonly<Record<Of<typeof KDS_THEMES>, string>>;
    readonly textSize: string;
    readonly textSizes: Readonly<Record<Of<typeof KDS_TEXT_SIZES>, string>>;
    readonly unchanged: string;
  };
  readonly departments: {
    readonly title: string;
    readonly lead: string;
    readonly starter: string;
    readonly name: string;
    readonly cooks: string;
    readonly cookTime: string;
    readonly takesUnnamed: string;
    readonly targets: string;
    readonly targetsValue: (dineIn: string, takeaway: string) => string;
    readonly targetsOutlets: string;
    readonly edit: string;
    readonly add: string;
    readonly addTitle: string;
    readonly editTitle: (name: string) => string;
    readonly key: NumberWords;
    readonly keyProblem: string;
    readonly nameHint: string;
    readonly cooksHint: string;
    readonly cookSecondsLabel: string;
    readonly cookSecondsHint: string;
    readonly takesUnnamedLabel: string;
    readonly dineInTarget: NumberWords;
    readonly takeawayTarget: NumberWords;
    readonly nameNeeded: string;
  };
  readonly items: {
    readonly title: string;
    readonly lead: string;
    readonly empty: string;
    readonly item: string;
    readonly department: string;
    readonly cookTime: string;
    readonly unnamed: (department: string) => string;
    readonly own: string;
    readonly usual: (time: string) => string;
    readonly inactive: string;
    readonly edit: string;
    readonly sheetTitle: (item: string) => string;
    readonly cookSecondsLabel: string;
    readonly cookSecondsHint: string;
  };
  /** Kitchen alerts: the items the kitchen can't make (K31), each closed as swapped or refunded (`close kitchen alert`). */
  readonly alerts: {
    readonly title: string;
    readonly lead: string;
    readonly empty: string;
    /** An item the menu no longer lists. */
    readonly anItem: string;
    /** Why the cook can't make it, as they picked it on the KDS. */
    readonly why: Readonly<Record<Of<typeof NOT_COMING_REASONS>, string>>;
    /** Other, with the note the cook or the manager added. */
    readonly whyNoted: (why: string, note: string) => string;
    readonly since: (time: string) => string;
    readonly close: string;
    readonly closeOf: (callNumber: number, online: boolean) => string;
    readonly sheetTitle: (callNumber: number, online: boolean, item: string) => string;
    readonly outcome: string;
    readonly outcomes: Readonly<Record<Of<typeof ALERT_OUTCOMES>, string>>;
    readonly note: string;
    readonly optional: string;
    readonly noteHint: string;
    /** The cook picked Other on the KDS, which has no keyboard: the manager says what it was. */
    readonly noteNeeded: string;
    readonly submit: string;
    readonly closing: string;
  };
  /** Home's Kitchen section (the needs-attention slot): each open kitchen alert as one line, linking to Kitchen alerts. */
  readonly home: {
    /** The section's name, said when it could not be read. */
    readonly label: string;
    readonly title: string;
    readonly line: (item: string, callNumber: number, online: boolean, why: string) => string;
    /** The line of a group with more than one outlet: which outlet first. */
    readonly atOutlet: (outlet: string, line: string) => string;
    readonly open: string;
  };
  readonly screens: {
    readonly title: string;
    readonly lead: string;
    readonly empty: string;
    readonly screen: string;
    readonly shows: string;
    readonly wholeOrder: string;
    readonly department: (name: string) => string;
    readonly unset: string;
    readonly unsetHint: string;
    readonly pick: string;
    readonly pass: string;
    readonly saveFor: (screen: string) => string;
    readonly saved: string;
  };
}

const en: KitchenStrings = {
  nav: 'Kitchen',
  tabs: { label: 'Kitchen pages', orders: 'Orders', pressure: 'Pressure', settings: 'Settings', departments: 'Departments', items: 'Items', screens: 'Screens', alerts: 'Alerts' },
  common: {
    outlet: 'Outlet',
    testOutlet: (name) => `${name} (test)`,
    noOutlet: 'This group has no outlet yet. Add one in the group settings first.',
    loading: 'Loading the kitchen…',
    loadFailed: 'Could not load the kitchen. Reload the page to try again.',
    saveFailed: 'Could not save. Try again.',
    saving: 'Saving…',
    save: 'Save',
    saved: 'Saved. Every kitchen screen of the outlet shows it now.',
    cancel: 'Cancel',
    minutes: (value) => (value === 1 ? '1 minute' : `${String(value)} minutes`),
    seconds: (value) => (value === 1 ? '1 second' : `${String(value)} seconds`),
    wholeNumber: (min, max) => `Type a whole number from ${String(min)} to ${String(max)}.`,
    outletsOwn: "the outlet's",
    yes: 'Yes',
    no: 'No',
  },
  dining: { 'dine in': 'Dine in', takeaway: 'Takeaway' },
  levels: { normal: 'Normal', 'under pressure': 'Under pressure', critical: 'Critical' },
  reasons: {
    'remake after a complaint': 'Remake after a complaint',
    'waited too long': 'Waited too long',
    'large group': 'Large group',
    'rider waiting': 'Rider waiting',
    other: 'Other',
  },
  refused: {
    'unknown outlet': 'This outlet is no longer in the group. Reload the page.',
    'overdue not after warn': 'Overdue must come later than the warning.',
    'eased not below pressure': '"Back to normal" must be lower than "under pressure".',
    'critical not above pressure': '"Critical" must be higher than "under pressure".',
    'critical eased not below critical': '"Back from critical" must be lower than "critical".',
    'name taken': 'Another department already has this name.',
    'too many departments': `A kitchen has at most ${String(DEPARTMENTS_MOST)} departments. Change one instead of adding another.`,
    'no department takes unnamed items': 'One department must take the items no department names.',
    'unknown item': 'This item is no longer on the menu.',
    'unknown department': 'This department is no longer in the kitchen. Reload the page.',
    'note required': 'Write a short note for Other.',
    'note only with other': 'A note goes only with Other.',
    'note too long': `Keep the note to ${String(REASON_MOST)} characters.`,
    'already prioritised': 'This order is already first.',
    'not prioritised': 'This order has no priority to take off.',
    'not a kds of the outlet': 'This screen is not a kitchen screen of this outlet any more. Reload the page.',
    'alert closed': 'Another manager closed this item already.',
  },
  orders: {
    title: 'Kitchen orders',
    lead: 'The orders the kitchen is making now. Put one first when it cannot wait: it goes to the front, behind orders already started.',
    empty: 'No open orders in the kitchen.',
    buzzer: (callNumber, online) => (online ? `Online W${String(callNumber)}` : `Buzzer ${String(callNumber)}`),
    line: (dining, due) => `${dining} · due ${due}`,
    cooking: 'Cooking',
    waiting: 'Waiting',
    late: 'Will be late',
    prioritised: (reason) => (reason === null ? 'First' : `First: ${reason}`),
    prioritise: 'Put first',
    prioritiseOf: (callNumber, online) => `Put ${online ? `online W${String(callNumber)}` : `buzzer ${String(callNumber)}`} first`,
    unprioritise: 'Remove first',
    unprioritiseOf: (callNumber, online) => `Remove first from ${online ? `online W${String(callNumber)}` : `buzzer ${String(callNumber)}`}`,
    sheetTitle: (callNumber, online) => `Put ${online ? `online W${String(callNumber)}` : `buzzer ${String(callNumber)}`} first`,
    reason: 'Why',
    note: 'Note',
    noteHint: `A few words on why, up to ${String(REASON_MOST)} characters.`,
    noteNeeded: 'Write a short note for Other.',
    putFirst: 'Put first',
    putting: 'Putting first…',
  },
  pressure: {
    title: 'Kitchen pressure',
    lead: 'How the kitchen kept up: each kitchen screen through the day, then the busiest hours of the last two weeks.',
    day: 'Business day',
    noScreens: 'This outlet has no kitchen screen yet.',
    empty: 'Nothing recorded on this day.',
    stripLabel: (screen, day) => `${screen} on ${day}`,
    part: (from, to, level) => `${from} to ${to}: ${level}`,
    at: 'Time',
    level: 'Level',
    miss: 'Orders that would be late',
    missValue: (percent) => `${String(percent)}%`,
    bottleneck: 'Held up by',
    noChanges: 'Normal all day.',
    changes: (count) => (count === 1 ? 'When it changed: 1 time' : `When it changed: ${String(count)} times`),
    busiest: {
      title: 'Busiest hours',
      lead: 'Each square is 15 minutes of a business day, newest day on top. Green when fewer than 1 in 5 orders were late, yellow from 1 in 5, red from 2 in 5.',
      label: 'Orders and late orders by 15 minutes, day by day',
      hint: 'Tap a square to see its orders.',
      empty: 'No orders recorded yet. The map fills in as the kitchen screens serve orders.',
      none: 'No orders',
      onTime: 'Under 20% late',
      someLate: '20% or more late',
      manyLate: '40% or more late',
      cell: (day, from, to, orders, late) => `${day}, ${from} to ${to}: ${String(orders)} ${orders === 1 ? 'order' : 'orders'} in, ${String(late)} late`,
      emptyCell: (day, from, to) => `${day}, ${from} to ${to}: no orders`,
      peak: (from, to, when, late) => `Busiest: ${from}-${to}${when === null ? '' : ` ${when}`}, ${late === 'none' ? 'no orders late' : late === 'all' ? 'every order late' : `${String(late.of)} in ${String(late.in)} orders late`}.`,
      weekdays: 'on weekdays',
      weekends: 'on weekends',
      onDays: ['on Sundays', 'on Mondays', 'on Tuesdays', 'on Wednesdays', 'on Thursdays', 'on Fridays', 'on Saturdays'],
    },
  },
  settings: {
    title: 'Kitchen settings',
    lead: 'How the kitchen screens of this outlet time, colour and sound. Every field is saved together.',
    targets: { title: 'Target times', lead: 'How long an order should take from payment to ready. A department can set its own.' },
    othersSet: 'Your operations manager or the owner sets the kitchen screens\' targets, colours and sound.',
    colours: { title: 'Ticket colours', lead: 'When a ticket on the screen turns yellow, then red.' },
    rush: { title: 'Rush', lead: 'When the kitchen counts as under pressure or critical: the share of open orders that would be late.' },
    screen: { title: 'The screen', lead: 'What the kitchen screens show and how they sound.' },
    fineTune: { title: 'Fine-tune', lead: 'Most kitchens leave these as they are.', show: 'Show the fine-tune settings' },
    units: { minutes: 'min', percent: '%', seconds: 'sec', orders: 'orders' },
    unsaved: 'Unsaved changes',
    deliveryKept: 'Once set, the delivery target can be changed but not left empty.',
    delivery: { title: 'Delivery target', lead: 'How long a delivery order should take from payment to ready for the rider. Saved on its own, apart from the kitchen settings below.', save: 'Save delivery target' },
    fields: {
      dineInTargetMinutes: { label: 'Dine in target, minutes', hint: 'From payment to ready.' },
      takeawayTargetMinutes: { label: 'Takeaway target, minutes', hint: 'From payment to ready.' },
      deliveryTargetMinutes: { label: 'Delivery target, minutes', hint: 'From payment to ready for the rider. The delivery page quotes this time. Empty: the earliest pickup time.' },
      warnMinutes: { label: 'Yellow after, minutes', hint: 'A ticket waiting this long turns yellow.' },
      overdueMinutes: { label: 'Red after, minutes', hint: 'Later than yellow.' },
      pressurePercent: { label: 'Under pressure at, %', hint: 'When this share of open orders would be late.' },
      easedPercent: { label: 'Back to normal below, %', hint: 'Lower than "under pressure", so it does not flicker.' },
      criticalPercent: { label: 'Critical at, %', hint: 'Higher than "under pressure".' },
      criticalEasedPercent: { label: 'Back from critical below, %', hint: 'Lower than "critical".' },
      pressureHoldMinutes: { label: 'Hold each level at least, minutes', hint: 'So the level does not change back and forth.' },
      lateGraceMinutes: { label: 'Late counts after, minutes past due', hint: 'A minute late is not a rush.' },
      pressureMinOpenOrders: { label: 'Fewest open orders for a rush', hint: 'Two late orders out of three is not a rush.' },
      readyStripMinutes: { label: 'Ready numbers stay, minutes', hint: 'How long a ready number shows on the Ready strip.' },
      paperAfterSeconds: { label: 'Paper slip after, seconds', hint: 'A kiosk prints a slip if the kitchen screen is silent this long.' },
      restoredCutoffMinutes: { label: 'Restart cut-off, minutes', hint: 'After a screen restart, tickets older than this come back as served.' },
    },
    chime: 'Chime on each new order',
    kitchenPrinter: 'The kitchen has its own printer',
    kitchenPrinterHint: 'When off, the kiosk prints the slip marked KITCHEN COPY and staff carry it to the kitchen.',
    language: 'Language',
    languages: { en: 'English', ms: 'Malay', zh: 'Chinese' },
    clock: 'Clock',
    clocks: { '24h': '24 hours (14:05)', '12h': '12 hours (2:05 pm)' },
    theme: 'Look',
    themes: { dark: 'Dark', light: 'Light' },
    textSize: 'Text size on the kitchen screens',
    textSizes: { standard: 'Standard', large: 'Large' },
    unchanged: 'Nothing changed.',
  },
  departments: {
    title: 'Kitchen departments',
    lead: 'The places in the kitchen that make the items, each with its cooks. The queue gives each department its next item to cook.',
    starter: 'This outlet runs one department, Kitchen, until you add your own. The first one you add replaces it.',
    name: 'Department',
    cooks: 'Cooks at once',
    cookTime: 'Usual cook time',
    takesUnnamed: 'Takes other items',
    targets: 'Own targets',
    targetsValue: (dineIn, takeaway) => `Dine in ${dineIn}, takeaway ${takeaway}`,
    targetsOutlets: "The outlet's",
    edit: 'Change',
    add: 'Add a department',
    addTitle: 'Add a department',
    editTitle: (name) => `Change ${name}`,
    key: { label: 'Short code', hint: 'Lower-case letters, digits and dashes, starting with a letter: soup, stir-fry. It cannot be changed later.' },
    keyProblem: 'Use lower-case letters, digits and dashes, starting with a letter, up to 24.',
    nameHint: 'As the screen shows it: Soup, Stir-fry, Drinks.',
    cooksHint: 'How many cooks work here at the same time.',
    cookSecondsLabel: 'Usual cook time, seconds',
    cookSecondsHint: "For an item that has no cook time of its own.",
    takesUnnamedLabel: 'Takes the items no department names',
    dineInTarget: { label: 'Own dine in target, minutes', hint: "Leave empty to use the outlet's." },
    takeawayTarget: { label: 'Own takeaway target, minutes', hint: "Leave empty to use the outlet's." },
    nameNeeded: 'Type a name, up to 24 characters.',
  },
  items: {
    title: 'Item cooking',
    lead: 'The department that makes each menu item, and its cook time when it differs from the department\'s usual.',
    empty: 'The menu has no items yet.',
    item: 'Item',
    department: 'Department',
    cookTime: 'Cook time',
    unnamed: (department) => `${department} (takes other items)`,
    own: 'Own',
    usual: (time) => `Usual (${time})`,
    inactive: 'Off the menu',
    edit: 'Change',
    sheetTitle: (item) => `Cooking ${item}`,
    cookSecondsLabel: 'Own cook time, seconds',
    cookSecondsHint: "Leave empty to use the department's usual.",
  },
  screens: {
    title: 'Kitchen screens',
    lead: 'What each kitchen screen of the outlet opens with. The screen that shows the whole order is the pass: it serves the order and rings the buzzer. A department screen shows only its own items.',
    empty: 'This outlet has no kitchen screen yet. Set one up on the device first.',
    screen: 'Screen',
    shows: 'Shows',
    wholeOrder: 'The whole order (the pass)',
    department: (name) => `${name} only`,
    unset: 'Not set',
    unsetHint: 'Shows the whole order. With team screens, set one screen to the whole order to make it the pass, which serves the order and rings the buzzer. If none is set, the last team to finish serves.',
    pick: 'Pick what this screen shows.',
    pass: 'Pass',
    saveFor: (screen) => `Save ${screen}`,
    saved: 'Saved',
  },
  alerts: {
    title: 'Kitchen alerts',
    lead: "The items the kitchen can't make. Tell the diner, swap the item or refund it at the counter, then close it here: every kitchen screen clears it.",
    empty: "No item the kitchen can't make needs you.",
    anItem: 'An item',
    why: { 'out of stock': 'Out of stock', equipment: 'Equipment', 'quality problem': 'Quality problem', other: 'Other' },
    whyNoted: (why, note) => `${why}: ${note}`,
    since: (time) => `Since ${time}`,
    close: 'Close',
    closeOf: (callNumber, online) => `Close ${online ? `online W${String(callNumber)}` : `buzzer ${String(callNumber)}`}`,
    sheetTitle: (callNumber, online, item) => `Close ${online ? `online W${String(callNumber)}` : `buzzer ${String(callNumber)}`}: ${item}`,
    outcome: 'What you did',
    outcomes: { swapped: 'Swapped for another item', refunded: 'Refunded at the counter' },
    note: 'Note',
    optional: 'optional',
    noteHint: `What you found, up to ${String(REASON_MOST)} characters.`,
    noteNeeded: 'The cook picked Other: say what it was.',
    submit: 'Close item',
    closing: 'Closing…',
  },
  home: {
    label: 'Kitchen',
    title: "Can't make it",
    line: (item, callNumber, online, why) => `${item} · ${online ? `online\u00a0W${String(callNumber)}` : `buzzer\u00a0${String(callNumber)}`} · ${why}`,
    atOutlet: (outlet, line) => `${outlet} · ${line}`,
    open: 'Open',
  },
};

/** English everywhere until the kitchen pages' Malay and Chinese copy pass. */
export const t: KitchenStrings = byLocale({ en, zh: en, ms: en });
