import { byLocale } from '@makan/command-center/kit';
import { WMS_SET_UP } from '../../wms/domain/values.ts';
import type { NOTICE_CHANNELS, PURCHASE_ORDER_STATES, SUPPLIER_MESSAGES } from '../domain/values.ts';

type OrderState = (typeof PURCHASE_ORDER_STATES)[number];

type SupplierMessage = (typeof SUPPLIER_MESSAGES)[number];

type MessageFailure = 'service down' | 'address rejected' | 'not configured' | 'no contact on record' | 'timed out';

type Act = 'sign off' | 'send portal' | 'send outside' | 'confirm' | 'agree' | 'turn down' | 'withdraw' | 'close';

interface ProcurementStrings {
  readonly portal: string;
  readonly loading: string;
  readonly retry: string;
  readonly loadFailed: string;
  readonly signIn: {
    readonly title: string;
    readonly lead: string;
    readonly email: string;
    readonly send: string;
    readonly sending: string;
    readonly badEmail: string;
    readonly sentTitle: string;
    readonly sentLead: (email: string) => string;
    readonly again: string;
    readonly opening: string;
    readonly linkFailedTitle: string;
    readonly linkFailed: string;
    readonly rateLimited: string;
  };
  readonly orders: {
    readonly title: string;
    readonly lead: string;
    readonly empty: string;
    readonly signOut: string;
    readonly signedOut: string;
    readonly signInAgain: string;
    readonly open: (number: string) => string;
    readonly columns: { readonly number: string; readonly deliverTo: string; readonly wantedBy: string; readonly state: string; readonly total: string };
    readonly states: Readonly<Record<OrderState, string>>;
    readonly hidden: string;
  };
  readonly staff: {
    readonly title: string;
    readonly lead: string;
    readonly loadFailed: string;
    readonly empty: string;
    readonly raise: string;
    readonly raiseTitle: string;
    readonly raised: string;
    readonly change: string;
    readonly saveChange: string;
    readonly changeLead: string;
    readonly changeLeadSent: string;
    readonly changed: (number: string) => string;
    readonly failed: string;
    readonly working: string;
    readonly cancel: string;
    readonly choose: string;
    readonly needsSignOff: string;
    readonly signOffNeeded: string;
    readonly status: string;
    readonly way: string;
    readonly raisedAt: string;
    readonly proposal: string;
    readonly actions: string;
    readonly reason: (reason: string) => string;
    readonly needReason: string;
    readonly line: (number: number) => string;
    readonly quantityIn: (unit: string) => string;
    readonly costIn: (currency: string) => string;
    readonly costHint: string;
    readonly addLine: string;
    readonly removeLine: string;
    readonly columns: { readonly supplier: string; readonly warehouse: string };
    readonly states: Readonly<Record<OrderState, string>>;
    readonly ways: { readonly portal: string; readonly 'outside portal': string };
    readonly pick: { readonly warehouse: string; readonly supplier: string; readonly item: string; readonly quantity: string; readonly quantityWhole: Readonly<Record<'gram' | 'millilitre' | 'piece', string>>; readonly cost: string };
    readonly acts: Readonly<Record<Act, string>>;
    readonly done: Readonly<Record<Act, (number: string) => string>>;
    readonly reasonLabel: { readonly 'turn down': string; readonly withdraw: string; readonly close: string };
    readonly refused: Readonly<Record<string, string | undefined>>;
    readonly refusedChange: Readonly<Record<string, string | undefined>>;
    readonly refusedAgree: Readonly<Record<string, string | undefined>>;
  };
  readonly settings: {
    readonly title: string;
    readonly lead: string;
    readonly loadFailed: string;
    readonly notAllowed: string;
    readonly none: string;
    readonly signOffAbove: (currency: string) => string;
    readonly signOffHint: string;
    readonly pricesShown: string;
    readonly pricesShownHint: string;
    readonly reminderHours: string;
    readonly reminderHint: string;
    readonly badAmount: string;
    readonly badHours: (least: number, most: number) => string;
    readonly save: string;
    readonly saving: string;
    readonly saved: string;
  };
  readonly messages: {
    readonly title: string;
    readonly lead: string;
    readonly settingsTitle: string;
    readonly settingsLead: string;
    readonly settingsFailed: string;
    readonly notAllowed: string;
    readonly names: Readonly<Record<SupplierMessage, string>>;
    readonly when: Readonly<Record<SupplierMessage, string>>;
    readonly byEmail: (message: string) => string;
    readonly byWhatsApp: (message: string) => string;
    readonly whatsAppNote: string;
    readonly save: string;
    readonly saving: string;
    readonly saved: string;
    readonly logTitle: string;
    readonly logLead: string;
    readonly logFailed: string;
    readonly empty: string;
    readonly columns: { readonly when: string; readonly order: string; readonly message: string; readonly to: string; readonly channel: string; readonly result: string };
    readonly channels: Readonly<Record<(typeof NOTICE_CHANNELS)[number], string>>;
    readonly noOne: string;
    readonly noChannel: string;
    readonly erased: string;
    readonly unknownOrder: string;
    readonly sent: string;
    readonly unanswered: string;
    readonly reasons: Readonly<Record<MessageFailure, string>>;
  };
  readonly order: {
    readonly details: string;
    readonly deliverTo: string;
    readonly wantedBy: string;
    readonly sent: string;
    readonly total: string;
    readonly lines: string;
    readonly columns: { readonly code: string; readonly item: string; readonly quantity: string; readonly price: string };
    readonly answer: string;
    readonly answerLead: string;
    readonly confirm: string;
    readonly confirming: string;
    readonly confirmed: (number: string) => string;
    readonly propose: string;
    readonly proposeLead: string;
    readonly proposeDay: string;
    readonly proposeQuantity: (item: string, unit: string) => string;
    readonly send: string;
    readonly sending: string;
    readonly proposed: (number: string) => string;
    readonly waiting: string;
    readonly turnedDown: (reason: string) => string;
    readonly stopped: (reason: string) => string;
    readonly badDay: string;
    readonly badQuantity: string;
    readonly refused: Readonly<Record<string, string | undefined>>;
  };
  readonly contacts: {
    readonly title: string;
    readonly lead: string;
    readonly loadFailed: string;
    readonly empty: string;
    readonly add: string;
    readonly addTitle: string;
    readonly details: string;
    readonly addLead: string;
    readonly adding: string;
    readonly added: string;
    readonly open: (who: string) => string;
    readonly columns: { readonly name: string; readonly supplier: string; readonly added: string; readonly lastSignedIn: string; readonly state: string };
    readonly erased: string;
    readonly reach: string;
    readonly show: string;
    readonly showing: string;
    readonly hide: string;
    readonly showFailed: string;
    readonly noWhatsapp: string;
    readonly whatsappShown: string;
    readonly never: string;
    readonly active: string;
    readonly removedState: string;
    readonly supplier: string;
    readonly choose: string;
    readonly name: string;
    readonly email: string;
    readonly whatsapp: string;
    readonly whatsappHint: string;
    readonly pick: { readonly supplier: string; readonly name: string; readonly email: string; readonly whatsapp: string };
    readonly privacy: string;
    readonly remove: string;
    readonly removeLead: string;
    readonly removeSure: string;
    readonly removing: string;
    readonly removed: string;
    readonly keep: string;
    readonly refused: Readonly<Record<string, string | undefined>>;
  };
}

const en: ProcurementStrings = {
  portal: 'Supplier portal',
  loading: 'Loading',
  retry: 'Try again',
  loadFailed: 'Your orders could not be read. Try again in a moment.',
  signIn: {
    title: 'Sign in to the supplier portal',
    lead: 'Type the email your customer added for you. We send a sign-in link to it.',
    email: 'Email',
    send: 'Email me a link',
    sending: 'Sending',
    badEmail: 'Type an email address, like orders@example.com.',
    sentTitle: 'Check your email',
    sentLead: (email) => `If ${email} is on the portal, a sign-in link is on its way. It works once, for 15 minutes.`,
    again: 'Use another email',
    opening: 'Signing you in',
    linkFailedTitle: 'This link no longer works',
    linkFailed: 'A sign-in link works once, for 15 minutes. Ask for a new one below.',
    rateLimited: 'Too many tries. Wait a minute, then try again.',
  },
  orders: {
    title: 'Your purchase orders',
    lead: 'Confirm each order, or propose another day or quantity.',
    empty: 'No purchase orders yet. New ones show here and in your email.',
    signOut: 'Sign out',
    signedOut: 'You are signed out on this browser.',
    signInAgain: 'Sign in',
    open: (number) => `Open ${number}`,
    columns: { number: 'Order', deliverTo: 'Deliver to', wantedBy: 'Wanted by', state: 'Status', total: 'Total' },
    states: { raised: 'Not sent', sent: 'Waiting on you', 'change proposed': 'Change proposed', confirmed: 'Confirmed', withdrawn: 'Withdrawn', closed: 'Closed' },
    hidden: 'Not shown',
  },
  staff: {
    title: 'Purchase orders',
    lead: 'Raise an order at a warehouse, send it to the supplier, and act on what comes back.',
    loadFailed: 'The purchase orders could not be read. Try again in a moment.',
    empty: 'No purchase orders yet.',
    raise: 'Raise order',
    raiseTitle: 'Raise a purchase order',
    raised: 'Purchase order raised.',
    change: 'Change order',
    saveChange: 'Save changes',
    changeLead: 'Change the day or the lines. A line you remove is dropped, and a sign-off the order had is cleared.',
    changeLeadSent: 'Change the day or the lines. The supplier is told and answers the changed order again.',
    changed: (number) => `${number} changed.`,
    failed: 'That did not go through. Try again.',
    working: 'Working',
    cancel: 'Cancel',
    choose: 'Choose',
    needsSignOff: 'Needs sign-off',
    signOffNeeded: 'This order is above the sign-off amount. An owner or operations manager signs it off before it can be sent.',
    status: 'Status',
    way: 'Sent',
    raisedAt: 'Raised',
    proposal: "Supplier's proposed change",
    actions: 'Actions',
    reason: (reason) => `Reason given: ${reason}`,
    needReason: 'Type a reason.',
    line: (number) => `Item ${String(number)}`,
    quantityIn: (unit) => (unit === '' ? 'Quantity' : `Quantity (${unit})`),
    costIn: (currency) => `Expected cost (${currency})`,
    costHint: 'For the whole line, before tax.',
    addLine: 'Add item',
    removeLine: 'Remove item',
    columns: { supplier: 'Supplier', warehouse: 'Warehouse' },
    states: { raised: 'Raised', sent: 'Waiting on supplier', 'change proposed': 'Change proposed', confirmed: 'Confirmed', withdrawn: 'Withdrawn', closed: 'Closed' },
    ways: { portal: 'On the supplier portal', 'outside portal': 'Outside the portal' },
    pick: { warehouse: 'Pick a warehouse.', supplier: 'Pick a supplier.', item: 'Pick an item.', quantity: 'Type a quantity above zero.', quantityWhole: { gram: 'Type the weight to the gram, at most 3 decimal places.', millilitre: 'Type the volume to the millilitre, at most 3 decimal places.', piece: 'Type a whole number of pieces.' }, cost: 'Type an amount, like 120.50.' },
    acts: { 'sign off': 'Sign off', 'send portal': 'Send on the portal', 'send outside': 'Mark sent outside the portal', confirm: 'Confirm for the supplier', agree: 'Agree to the change', 'turn down': 'Turn down the change', withdraw: 'Withdraw', close: 'Close' },
    done: {
      'sign off': (number) => `${number} signed off`,
      'send portal': (number) => `${number} sent on the portal`,
      'send outside': (number) => `${number} marked sent`,
      confirm: (number) => `${number} confirmed`,
      agree: (number) => `${number} confirmed with the supplier's change`,
      'turn down': (number) => `Change to ${number} turned down`,
      withdraw: (number) => `${number} withdrawn`,
      close: (number) => `${number} closed`,
    },
    reasonLabel: { 'turn down': 'Why the change is turned down (the supplier sees this)', withdraw: 'Why the order is withdrawn (the supplier sees this)', close: 'Why the order is closed' },
    refused: {
      'no supplier contact': 'This supplier has no contact on the portal yet. Add one, or mark the order sent outside the portal.',
      'test order on the portal': 'This is a test warehouse order, so it does not go to a real supplier on the portal. Mark it sent outside the portal.',
      'line cost past the limit': 'With this change a line would cost more than one line may. Turn the change down.',
      'sign-off needed': 'This order needs sign-off before it can be sent.',
      'sign-off not needed': 'This order is below the sign-off amount.',
      'purchase order already sent': 'This order was sent already.',
      'purchase order already signed off': 'This order is signed off already.',
      'purchase order already confirmed': 'This order is confirmed already.',
      'purchase order withdrawn': 'This order was withdrawn.',
      'purchase order closed': 'This order is closed.',
      'purchase order not sent': 'This order has not been sent.',
      'no proposed change': 'No change is waiting on this order.',
      'delivery already recorded': 'Part of this order has arrived, so close it instead.',
      'day in the past': 'Pick today or a later day.',
      'not a warehouse': 'Orders are raised at a warehouse.',
      'unknown supplier': 'This supplier is not on the list.',
      'proposed change waiting': 'The supplier proposed a change to this order. Agree to it or turn it down first.',
    },
    refusedChange: {
      'sign-off needed': 'This change takes a sent order above the sign-off amount, so it is not made. Withdraw the order and raise a new one for sign-off.',
    },
    refusedAgree: {
      'sign-off needed': 'This change takes the order above the sign-off amount, so it is not agreed. Turn it down, or withdraw the order and raise a new one for sign-off.',
    },
  },
  settings: {
    title: 'Purchasing settings',
    lead: 'How purchase orders are signed off, what suppliers see, and when an unanswered order is chased.',
    loadFailed: 'The settings could not be read. Try again in a moment.',
    notAllowed: 'Only the owner or an operations manager changes these.',
    none: 'leave empty for none',
    signOffAbove: (currency) => `Sign-off needed above (${currency})`,
    signOffHint: 'An order with a larger expected total waits for an owner or operations manager to sign it off before it can be sent.',
    pricesShown: 'Suppliers see expected prices on the portal',
    pricesShownHint: 'Applies to orders sent from now on. Orders already sent keep what they showed.',
    reminderHours: 'Remind the supplier after (hours)',
    reminderHint: 'If an order is still unanswered this many hours after it was sent, its supplier is reminded once.',
    badAmount: 'Type an amount above zero, like 500, or leave it empty.',
    badHours: (least, most) => `Type a whole number of hours from ${String(least)} to ${String(most)}, or leave it empty.`,
    save: 'Save settings',
    saving: 'Saving',
    saved: 'Settings saved.',
  },
  messages: {
    title: 'Messages to suppliers',
    lead: "How each supplier's people hear about their orders, and every message sent.",
    settingsTitle: 'How messages go',
    settingsLead: 'Each message holds the order number and a link to the portal, nothing else.',
    settingsFailed: 'The message settings could not be read. Try again in a moment.',
    notAllowed: 'Only the owner or an operations manager changes these.',
    names: { 'new order': 'New order', 'order changed': 'Order changed', 'change answered': 'Change answered', reminder: 'Reminder', 'invoice disputed': 'Invoice disputed', 'invoice signed off': 'Invoice signed off' },
    when: {
      'new order': 'An order is sent on the portal.',
      'order changed': 'An order on the portal is changed or withdrawn.',
      'change answered': "The supplier's proposed change is agreed or turned down.",
      reminder: 'An order is still unanswered after the hours set in purchasing settings.',
      'invoice disputed': "The supplier's invoice does not match and needs their answer.",
      'invoice signed off': "The supplier's invoice is signed off.",
    },
    byEmail: (message) => `${message} by email`,
    byWhatsApp: (message) => `${message} on WhatsApp`,
    whatsAppNote: 'WhatsApp goes only to contacts who gave a number, and only for messages that ask the supplier to act.',
    save: 'Save message settings',
    saving: 'Saving',
    saved: 'Message settings saved.',
    logTitle: 'Messages sent',
    logLead: 'Newest first. Contacts show by name; their email and number stay on the contacts page.',
    logFailed: 'The messages could not be read. Try again in a moment.',
    empty: 'No message has gone to a supplier yet.',
    columns: { when: 'When', order: 'Order', message: 'Message', to: 'To', channel: 'By', result: 'Result' },
    channels: { email: 'Email', whatsapp: 'WhatsApp' },
    noOne: 'No one',
    noChannel: 'None',
    erased: 'Removed contact',
    unknownOrder: 'Unknown order',
    sent: 'Sent',
    unanswered: 'No answer in time: it may have gone',
    reasons: {
      'service down': 'Not sent: the service was down',
      'address rejected': 'Not sent: the address was refused',
      'not configured': 'Not sent: no email or WhatsApp service set up yet',
      'no contact on record': 'Not sent: the supplier has no contact',
      'timed out': 'Not sent: it took too long',
    },
  },
  order: {
    details: 'Order',
    deliverTo: 'Deliver to',
    wantedBy: 'Wanted by',
    sent: 'Sent',
    total: 'Total',
    lines: 'Items',
    columns: { code: 'Code', item: 'Item', quantity: 'Quantity', price: 'Price' },
    answer: 'Your answer',
    answerLead: 'Confirm the order as it stands, or propose a change.',
    confirm: 'Confirm order',
    confirming: 'Confirming',
    confirmed: (number) => `${number} confirmed`,
    propose: 'Propose a change',
    proposeLead: 'Change the day or any quantity. Type 0 for an item you cannot supply.',
    proposeDay: 'Delivery day',
    proposeQuantity: (item, unit) => `${item} (${unit})`,
    send: 'Send proposal',
    sending: 'Sending',
    proposed: (number) => `Change to ${number} sent`,
    waiting: 'Your proposed change is waiting on your customer.',
    turnedDown: (reason) => `Your customer turned down your change: ${reason}`,
    stopped: (reason) => `Your customer stopped this order: ${reason}`,
    badDay: 'Pick a day.',
    badQuantity: 'Type a quantity of 0 or more.',
    refused: {
      'unknown purchase order': 'This order is no longer on the portal.',
      'purchase order not sent': 'This order has not been sent to you.',
      'purchase order already confirmed': 'This order is confirmed already.',
      'purchase order withdrawn': 'Your customer withdrew this order.',
      'purchase order closed': 'Your customer closed this order.',
      'proposed change waiting': 'A change to this order is waiting on your customer.',
      'day in the past': 'Pick today or a later day.',
      'proposal changes nothing': 'Change the day or a quantity first.',
      'proposal leaves no line': 'To turn the whole order down, call or message your customer.',
    },
  },
  contacts: {
    title: 'Supplier contacts',
    lead: 'The people at each supplier who sign in to the supplier portal. Each signs in with a link sent to their email; there is no password.',
    loadFailed: 'Supplier contacts could not be read. Try again in a moment.',
    empty: 'No supplier contacts yet. Add one so purchase orders can go on the portal.',
    add: 'Add contact',
    addTitle: 'Add a supplier contact',
    details: 'Contact',
    addLead: 'We email them an invitation to the supplier portal.',
    adding: 'Adding',
    added: 'Contact added. Their invitation is on its way.',
    open: (who) => `Open ${who}`,
    columns: { name: 'Name', supplier: 'Supplier', added: 'Added', lastSignedIn: 'Last signed in', state: 'Status' },
    erased: 'Erased',
    reach: 'Email and WhatsApp',
    show: 'Show email and number',
    showing: 'Showing',
    hide: 'Hide',
    showFailed: 'The email and number could not be shown. Try again in a moment.',
    noWhatsapp: 'None given',
    whatsappShown: 'WhatsApp',
    never: 'Not yet',
    active: 'Can sign in',
    removedState: 'Removed',
    supplier: 'Supplier',
    choose: 'Choose',
    name: 'Name',
    email: 'Email',
    whatsapp: 'WhatsApp number (optional)',
    whatsappHint: 'For messages about orders that need them.',
    pick: { supplier: 'Pick a supplier.', name: 'Type their name.', email: 'Type an email, like orders@example.com.', whatsapp: 'Type a mobile number, like 012-345 6789, or leave it empty.' },
    privacy: 'Emails and WhatsApp numbers show only when an owner or operations manager asks, and each look is recorded. A removed contact\'s details are erased.',
    remove: 'Remove contact',
    removeLead: 'They can no longer open the supplier portal, on any browser. Their name and email are erased.',
    removeSure: 'Yes, remove',
    removing: 'Removing',
    removed: 'Contact removed.',
    keep: 'Keep',
    refused: {
      'unknown supplier': 'That supplier is not on the list.',
      [WMS_SET_UP.supplierEnded]: 'That supplier is no longer used.',
      'already a supplier contact': 'That email is a supplier contact already.',
      'unknown supplier contact': 'That contact is removed already.',
      'not allowed': 'Only the owner or an operations manager can change supplier contacts.',
    },
  },
};

export const t: ProcurementStrings = byLocale({ en, zh: en, ms: en });

/** What a row of the messages log reads as in its result column: a message addressed to a contact whose provider gave no answer in time may still have gone, so it is not read as not sent. */
export const noticeResult = (row: { readonly channel: string | null; readonly reason: MessageFailure | null }): { readonly sent: boolean; readonly words: string } => {
  if (row.reason === null) return { sent: true, words: t.messages.sent };
  if (row.reason === 'timed out' && row.channel !== null) return { sent: false, words: t.messages.unanswered };
  return { sent: false, words: t.messages.reasons[row.reason] };
};
