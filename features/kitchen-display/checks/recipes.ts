import { onClock, recipe } from '@makan/cli/kit';
import { cliName } from '@makan/contracts';
import { localNamesSteps, sampleItemFiles, sampleMenuSteps } from '../../menu-catalogue/checks/index.ts';
import { ItemMarkedAvailable, ItemMarkedSoldOut, MarkItemAvailable, MarkItemSoldOut, soldOutItems, feature as menu } from '../../menu-catalogue/domain/index.ts';
import { BasePicked, DraftStarted, PickBase, StartDraft, drafts, feature as bill } from '../../bill-and-receipt/domain/index.ts';
import { BindStation, OutletSet, SetBrand, SetOutlet, StationBound, StationUnbound, UnbindStation, feature as organisation } from '../../organisation/domain/index.ts';
import { demoShopSteps } from '../../organisation/checks/index.ts';
import { paidOptionsOrderFiles, paidOptionsOrderSteps, paidOrderFiles, paidOrderSteps } from '../../bill-and-receipt/checks/index.ts';
import { onlineOrderFiles, onlineOrderWrites, paidOnlineOrderSteps } from '../../ordering-site/checks/index.ts';
import { DEFAULT_KITCHEN_SETTINGS } from '../domain/values.ts';

/**
 * Every recipe runs at KM Test, the demo shop's test outlet
 * (packages/station/src/demo-shop.ts): kiosks u1 and u2 and the KDS kds-1.
 * `ticketOnPayment` pays on kiosk u1 and the kiosk sends the order by
 * itself; the other recipes hand an order to the kitchen with `send order to
 * kitchen` directly, to drive the kitchen from a known order. 18 Nov 2026
 * is a Wednesday.
 */
const at = (time: string) => `--at 2026-11-18T${time}+08:00`;
const demoOutlet = demoShopSteps('2026-11-18T08:00:00+08:00');

/** Order 12: two bowls on clips 31 and 32, the first with spice, a drink, dine in, paid at 12:05. */
const ORDER_12 = '0192a1b2-0000-7000-8000-00000000a012';
/** Order 13: one bowl on clip 33, takeaway, on the same buzzer 12, paid at 12:07 (a diner kept an old buzzer). */
const ORDER_13 = '0192a1b2-0000-7000-8000-00000000a013';
/** Order 14: one bowl on clip 31 again, buzzer 14, takeaway, paid at 12:06 on u2 while order 12 still holds clip 31. */
const ORDER_14 = '0192a1b2-0000-7000-8000-00000000a014';
const SOUP = '0192a1b2-0000-7000-8000-00000000b001';
const DRY = '0192a1b2-0000-7000-8000-00000000b002';
const SPICE = '0192a1b2-0000-7000-8000-00000000b011';
const FISH_BALL = '0192a1b2-0000-7000-8000-00000000b021';
const LEMON_TEA = '0192a1b2-0000-7000-8000-00000000b031';

const orderFiles = {
  'order-12.json': JSON.stringify({
    orderId: ORDER_12,
    callNumber: 12,
    dining: 'dine in',
    placedAt: '2026-11-18T12:05:00+08:00',
    receiptNumber: 41,
    bowls: [
      { position: 1, clip: 31, grams: 455, soup: SOUP, spice: SPICE, addOns: [{ item: FISH_BALL, count: 2 }], remarks: [] },
      { position: 2, clip: 32, grams: 310, soup: DRY, spice: null, addOns: [], remarks: [] },
    ],
    snacks: [],
    drinks: [{ position: 1, item: LEMON_TEA, count: 1 }],
  }),
  'order-13.json': JSON.stringify({
    orderId: ORDER_13,
    callNumber: 12,
    dining: 'takeaway',
    placedAt: '2026-11-18T12:07:00+08:00',
    receiptNumber: 42,
    bowls: [{ position: 1, clip: 33, grams: 380, soup: SOUP, spice: SPICE, addOns: [], remarks: [] }],
    snacks: [],
    drinks: [],
  }),
  'order-14.json': JSON.stringify({
    orderId: ORDER_14,
    callNumber: 14,
    dining: 'takeaway',
    placedAt: '2026-11-18T12:06:00+08:00',
    receiptNumber: 43,
    bowls: [{ position: 1, clip: 31, grams: 290, soup: DRY, spice: null, addOns: [], remarks: [] }],
    snacks: [],
    drinks: [],
  }),
};

const dispatch12 = { line: `kitchen-display send-order-to-kitchen --from order-12.json --station u1 ${at('12:05:00')}`, expect: 'accepted', events: ['order sent to kitchen'] } as const;
const dispatch13 = { line: `kitchen-display send-order-to-kitchen --from order-13.json --station u2 ${at('12:07:00')}`, expect: 'accepted', events: ['order sent to kitchen'] } as const;
const board = (time: string, row: Readonly<Record<string, unknown>>) => ({ line: `kitchen-display show kds-board --station kds-1 ${at(time)}`, expect: 'rows', row }) as const;
const queue = (time: string, row: Readonly<Record<string, unknown>>) => ({ line: `kitchen-display show kitchen-queue --station kds-1 ${at(time)}`, expect: 'rows', row }) as const;
const ticket = (time: string, row: Readonly<Record<string, unknown>>) => ({ line: `kitchen-display show kds-ticket --station kds-1 ${at(time)}`, expect: 'rows', row }) as const;
const bump = (time: string, part: 'bowl' | 'drink', position: number, events: readonly string[]) => ({ line: `kitchen-display bump-line --ticket-id ${ORDER_12} --part ${part} --position ${String(position)} --station kds-1 ${at(time)}`, expect: 'accepted', events }) as const;

export const ticketOnPayment = recipe('a paid order shows on the KDS as one ticket: buzzer, dine in, each bowl with its clip, spice only where the soup has it, then snacks and drinks, and no amount', {
  intent: 'A diner on kiosk u1 weighs 486 g of Signature mala with medium spice, adds two white rice and an iced lemon tea, then weighs 380 g of collagen soup, which offers no spice, picks buzzer 12, clips 31 and 32 and dine in, and pays by card at 12:05; the terminal approves. The kiosk sends the order to the kitchen by itself, and kds-1 shows it as one open ticket placed at 12:05 with the receipt number, the mala bowl on clip 31 with its spice, the collagen bowl on clip 32 with no spice, then the two rice as a snack line of the order, never on a bowl (K36), then the tea, and nothing priced on it.',
  journey: 'kitchen-display.ticket-on-payment',
  files: paidOrderFiles,
  steps: [
    ...paidOrderSteps,
    ticket('12:05:02', {
      kiosk: 'u1',
      callNumber: 12,
      dining: 'dine in',
      state: 'open',
      placedAt: '2026-11-18T12:05:00+08:00',
      receiptNumber: 1,
      bowls: [
        { position: 1, clip: 31, grams: 486, soup: '{baseId}', spice: '{spiceId}', addOns: [] },
        { position: 2, clip: 32, grams: 380, soup: '{collagenId}', spice: null, addOns: [] },
      ],
      snacks: [{ position: 1, item: '{riceId}', count: 2 }],
      drinks: [{ position: 1, item: '{teaId}', count: 1 }],
    }),
    { line: `kitchen-display show kitchen-queue --station kds-1 ${at('12:05:02')}`, expect: 'rows', row: { orders: [{ position: 1 }] } },
  ],
});

const bowlOptionsTicket = recipe('a kiosk bowl shows on the KDS with the options picked for it, under its soup and spice, each with its count', {
  intent: 'A diner on kiosk u1 weighs 486 g of Signature mala with medium spice, picks two scrambled eggs and fried lotus root, adds an iced lemon tea and pays by card at 12:05. The kiosk sends the order to the kitchen by itself, and kds-1 shows the bowl on clip 31 with its soup, its spice and both options, two eggs and one fried, by their menu ids so the KDS names them in its own language, then the tea, and no amount.',
  journey: 'kitchen-display.bowl-options-ticket',
  files: paidOptionsOrderFiles,
  steps: [
    ...paidOptionsOrderSteps,
    ticket('12:05:02', {
      kiosk: 'u1',
      callNumber: 12,
      state: 'open',
      bowls: [
        {
          position: 1,
          clip: 31,
          grams: 486,
          soup: '{baseId}',
          spice: '{spiceId}',
          addOns: [],
          choices: [
            { option: '{eggId}', count: 2 },
            { option: '{friedId}', count: 1 },
          ],
        },
      ],
      drinks: [{ position: 1, item: '{teaId}', count: 1 }],
    }),
  ],
});

export const lateTicketKeepsWait = recipe('a ticket delivered late shows the time since payment, not since it arrived', {
  intent: 'The LAN drops before order 12 is paid at 12:05 and comes back at 12:05:20. The KDS takes the ticket when the LAN is back: placed at 12:05, received 20 seconds later, so its clock already reads 20 seconds.',
  journey: 'kitchen-display.late-ticket-keeps-wait',
  files: orderFiles,
  steps: [
    ...demoOutlet,
    { line: `seam peer-transport arm peer-down ${at('12:04:00')}` },
    dispatch12,
    { line: `seam peer-transport arm connected ${at('12:05:20')}` },
    ticket('12:05:20', { ticketId: ORDER_12, placedAt: '2026-11-18T12:05:00+08:00', receivedAt: '2026-11-18T12:05:20+08:00' }),
  ],
});

export const bumpServes = recipe('the cook starts a ticket and marks each bowl and drink done; the last one serves it to the Ready strip', {
  intent: 'At 12:06 the cook starts ticket 12, marks bowl 1, bowl 2 and the lemon tea done; the last one serves it and buzzer 12 shows on the Ready strip. The kiosks freeing buzzer 12 and clips 31 and 32 is the token register\'s fold, proven there.',
  journey: 'kitchen-display.bump-serves',
  files: orderFiles,
  steps: [
    ...demoOutlet,
    dispatch12,
    { line: `kitchen-display start-kds-ticket --ticket-id ${ORDER_12} --station kds-1 ${at('12:06:00')}`, expect: 'accepted', events: ['kds ticket started'] },
    bump('12:09:00', 'bowl', 1, ['line bumped']),
    bump('12:10:00', 'bowl', 2, ['line bumped']),
    { line: `kitchen-display bump-line --ticket-id ${ORDER_12} --part bowl --position 2 --station kds-1 ${at('12:10:05')}`, expect: { refused: 'already done' } },
    bump('12:10:30', 'drink', 1, ['line bumped', 'kds ticket ready']),
    board('12:10:31', { ready: [{ ticketId: ORDER_12, callNumber: 12 }] }),
    queue('12:10:31', { orders: [] }),
    ticket('12:10:31', { ticketId: ORDER_12, state: 'ready', startedAt: '2026-11-18T12:06:00+08:00', firstReadyAt: '2026-11-18T12:10:30+08:00' }),
  ],
});

export const recall = recipe('a ready ticket is recalled and made ready again; the first ready stays the one the wait figures use', {
  intent: 'Ticket 12 is served with Mark all done at 12:10, recalled from the Ready strip at 12:11 with every bowl and drink open, and served again at 12:13. Both serves are in the log, and its first serve time stays 12:10.',
  journey: 'kitchen-display.recall',
  files: orderFiles,
  steps: [
    ...demoOutlet,
    dispatch12,
    { line: `kitchen-display bump-kds-ticket --ticket-id ${ORDER_12} --station kds-1 ${at('12:10:00')}`, expect: 'accepted', events: ['kds ticket started', 'line bumped', 'kds ticket ready'] },
    { line: `kitchen-display recall-kds-ticket --ticket-id ${ORDER_12} --station kds-1 ${at('12:11:00')}`, expect: 'accepted', events: ['kds ticket recalled'] },
    ticket('12:11:01', { ticketId: ORDER_12, state: 'open', done: [], recalledAt: '2026-11-18T12:11:00+08:00' }),
    { line: `kitchen-display bump-kds-ticket --ticket-id ${ORDER_12} --station kds-1 ${at('12:13:00')}`, expect: 'accepted', events: ['kds ticket ready'] },
    ticket('12:13:01', { ticketId: ORDER_12, state: 'ready', firstReadyAt: '2026-11-18T12:10:00+08:00', readyAt: '2026-11-18T12:13:00+08:00' }),
    { line: `kitchen-display show kds-pulse --station kds-1 ${at('12:13:02')}`, expect: 'rows', row: { openCount: 0, readyToday: 1 } },
  ],
});

export const buzzerClash = recipe('two open orders on the same buzzer are both flagged, both can be served, and nothing is refused', {
  intent: 'Order 12 on u1 and order 13 on u2 both carry buzzer 12. The board flags buzzer 12 on two open orders; serving order 12 clears the flag, and order 13 is served as usual.',
  journey: 'kitchen-display.buzzer-clash-flagged',
  files: orderFiles,
  steps: [
    ...demoOutlet,
    dispatch12,
    dispatch13,
    board('12:07:02', { problems: [{ problem: 'buzzer twice', callNumber: 12, tickets: [ORDER_12, ORDER_13] }] }),
    { line: `kitchen-display bump-kds-ticket --ticket-id ${ORDER_12} --station kds-1 ${at('12:10:00')}`, expect: 'accepted', events: ['kds ticket ready'] },
    board('12:10:01', { problems: [] }),
    { line: `kitchen-display bump-kds-ticket --ticket-id ${ORDER_13} --station kds-1 ${at('12:12:00')}`, expect: 'accepted', events: ['kds ticket ready'] },
  ],
});

export const clipPerBowl = recipe('each bowl shows its clip, a clip on two open orders is flagged, and the served ticket reaches the other kiosk', {
  intent: "Order 12's two bowls show clips 31 and 32 on their rows. Order 14 on u2 puts clip 31 on another bowl while ticket 12 is open, and the board flags clip 31 on both. Once ticket 12 is ready the clash clears. The kiosks freeing the clips is the token register's fold, proven there.",
  journey: 'kitchen-display.clip-per-bowl',
  files: orderFiles,
  steps: [
    ...demoOutlet,
    dispatch12,
    ticket('12:05:02', { ticketId: ORDER_12, bowls: [{ position: 1, clip: 31 }, { position: 2, clip: 32 }] }),
    { line: `kitchen-display send-order-to-kitchen --from order-14.json --station u2 ${at('12:06:00')}`, expect: 'accepted', events: ['order sent to kitchen'] },
    board('12:06:02', { problems: [{ problem: 'clip twice', clip: 31, tickets: [ORDER_12, ORDER_14] }] }),
    { line: `kitchen-display bump-kds-ticket --ticket-id ${ORDER_12} --station kds-1 ${at('12:10:00')}`, expect: 'accepted', events: ['kds ticket ready'] },
    board('12:10:03', { problems: [] }),
  ],
});

export const restartKeepsTickets = recipe('a KDS that restarts shows the same open tickets with their bumps and their time since payment, and receives what it missed', {
  intent:
    'Every line here is a fresh process that boots each station from its own store, as a tablet does after a restart or a power cut. Ticket 12 has bowl 1 done at 12:07; at 12:08 the KDS boots again and shows it still open with bowl 1 done, placed at 12:05. The KDS is then unreachable while kiosk u2 sends order 13 (paid at 12:07) at 12:09; once the LAN is back at 12:09:30 the KDS receives it, its clock still from 12:07.',
  journey: 'kitchen-display.restart-keeps-tickets',
  files: orderFiles,
  steps: [
    ...demoOutlet,
    dispatch12,
    bump('12:07:00', 'bowl', 1, ['kds ticket started', 'line bumped']),
    ticket('12:08:00', { ticketId: ORDER_12, state: 'open', placedAt: '2026-11-18T12:05:00+08:00', done: [{ unit: { part: 'bowl', position: 1 } }] }),
    { line: `seam peer-transport arm peer-down ${at('12:08:30')}` },
    { line: `kitchen-display send-order-to-kitchen --from order-13.json --station u2 ${at('12:09:00')}`, expect: 'accepted', events: ['order sent to kitchen'] },
    { line: `seam peer-transport arm connected ${at('12:09:30')}` },
    ticket('12:09:30', { ticketId: ORDER_13, state: 'open', placedAt: '2026-11-18T12:07:00+08:00', receivedAt: '2026-11-18T12:09:30+08:00' }),
  ],
});

export const paperWhileUnreachable = recipe('with the KDS gone 30 seconds the kiosk prints a paper slip and keeps selling; back, the order is a paper count, never live', {
  intent: 'The KDS is gone from 12:04. Order 12 is paid at 12:05; once its 30 seconds are past, kiosk u1 prints its slip and records the outage (12:05:31 here); KM Test has no kitchen printer, so it prints on the kiosk as a KITCHEN COPY and staff are told to carry it. The KDS is back at 12:08: order 12 is on its paper count and not on the open list, and u1 records the outage ended.',
  journey: 'kitchen-display.paper-while-unreachable',
  files: orderFiles,
  steps: [
    ...demoOutlet,
    { line: `seam peer-transport arm peer-down ${at('12:04:00')}` },
    dispatch12,
    { line: `kitchen-display show kitchen-path --station u1 ${at('12:05:31')}`, expect: 'rows', row: { untaken: [], outageSince: '2026-11-18T12:05:31+08:00', paperToday: [ORDER_12], slipsDue: [ORDER_12], kitchenCopies: [ORDER_12] } },
    { line: `kitchen-display record-kitchen-slip-printed --order-id ${ORDER_12} --station u1 ${at('12:05:40')}`, expect: 'accepted', events: ['kitchen slip printed'] },
    { line: `seam peer-transport arm connected ${at('12:08:00')}` },
    board('12:08:05', { paper: [{ ticketId: ORDER_12, callNumber: 12, kiosk: 'u1', receiptNumber: 41 }] }),
    { line: `kitchen-display show kitchen-path --station u1 ${at('12:08:10')}`, expect: 'rows', row: { outageSince: null } },
  ],
});

export const thresholdsSetting = recipe('a manager changes the slow and late minutes; open tickets recolour and the change says who and when', {
  intent: 'At KM Test the manager sets slow at 4 minutes and late at 8; late before slow is refused. Every KDS of the outlet reads the new minutes; the board recolours open tickets with them (the screen slice).',
  journey: 'kitchen-display.thresholds-setting',
  files: {
    'faster.json': JSON.stringify({ settings: { ...DEFAULT_KITCHEN_SETTINGS, warnMinutes: 4, overdueMinutes: 8 } }),
    'backwards.json': JSON.stringify({ settings: { ...DEFAULT_KITCHEN_SETTINGS, warnMinutes: 8, overdueMinutes: 4 } }),
  },
  steps: [
    ...demoOutlet,
    { line: `kitchen-display set-kitchen-settings --outlet-id {outletId} --from backwards.json ${at('11:00:00')}`, expect: { refused: 'overdue not after warn' } },
    { line: `kitchen-display set-kitchen-settings --outlet-id {outletId} --from faster.json ${at('11:00:00')}`, expect: 'accepted', events: ['kitchen settings set'] },
    { line: `kitchen-display show kitchen-settings ${at('11:00:01')}`, expect: 'rows', row: { warnMinutes: 4, overdueMinutes: 8 } },
  ],
});

export const languageSetting = recipe('the outlet chooses the KDS language', {
  intent: 'At KM Test the manager sets the KDS to 中文; the settings every KDS of the outlet reads say so. Item names on the tickets in that language come with the board screen.',
  journey: 'kitchen-display.language-setting',
  files: {
    'chinese.json': JSON.stringify({ settings: { ...DEFAULT_KITCHEN_SETTINGS, language: 'zh' } }),
  },
  steps: [
    ...demoOutlet,
    { line: `kitchen-display set-kitchen-settings --outlet-id {outletId} --from chinese.json ${at('11:00:00')}`, expect: 'accepted', events: ['kitchen settings set'] },
    { line: `kitchen-display show kitchen-settings ${at('11:00:01')}`, expect: 'rows', row: { language: 'zh' } },
  ],
});


/**
 * The kitchen queue at KM Test, as Kampong Mala runs it (Joel, 18 Nov):
 * Soup with 2 cooks (a bowl 4 min), Stir-fry with 2 (5 min), Drinks with 1
 * (1 min); targets 8 min dine in, 7 min takeaway (the defaults, Joel's
 * prototype call of 18 Nov). Soup takes any item no department names.
 */
const KM_SOUP = '0192a1b2-0000-7000-8000-00000000b041';
const KM_STIR_FRY = '0192a1b2-0000-7000-8000-00000000b042';
const KM_TEA = '0192a1b2-0000-7000-8000-00000000b043';
const ORDER_A = '0192a1b2-0000-7000-8000-00000000a021';
const ORDER_B = '0192a1b2-0000-7000-8000-00000000a022';
const ORDER_C = '0192a1b2-0000-7000-8000-00000000a023';
const ORDER_D = '0192a1b2-0000-7000-8000-00000000a024';
const ORDER_E = '0192a1b2-0000-7000-8000-00000000a025';

const kmOrder = (orderId: string, callNumber: number, dining: 'dine in' | 'takeaway', placedAt: string, receiptNumber: number, base: string, clip: number, drinks: boolean) =>
  JSON.stringify({
    orderId,
    callNumber,
    dining,
    placedAt: `2026-11-18T${placedAt}+08:00`,
    receiptNumber,
    bowls: [{ position: 1, clip, grams: 400, soup: base, spice: null, addOns: [], remarks: [] }],
    snacks: [],
    drinks: drinks ? [{ position: 1, item: KM_TEA, count: 1 }] : [],
  });

const kitchenFiles = {
  'soup.json': JSON.stringify({ kitchenDepartment: { department: 'soup', name: 'Soup', cooks: 2, cookSeconds: 240, takesUnnamed: true, dineInTargetMinutes: null, takeawayTargetMinutes: null } }),
  'stir-fry.json': JSON.stringify({ kitchenDepartment: { department: 'stir-fry', name: 'Stir-fry', cooks: 2, cookSeconds: 300, takesUnnamed: false, dineInTargetMinutes: null, takeawayTargetMinutes: null } }),
  'drinks.json': JSON.stringify({ kitchenDepartment: { department: 'drinks', name: 'Drinks', cooks: 1, cookSeconds: 60, takesUnnamed: false, dineInTargetMinutes: null, takeawayTargetMinutes: null } }),
  // Stir-fry's own takeaway target: a wok takeaway needs 9 min, not the outlet's 7.
  'stir-fry-takeaway-9.json': JSON.stringify({ kitchenDepartment: { department: 'stir-fry', name: 'Stir-fry', cooks: 2, cookSeconds: 300, takesUnnamed: false, dineInTargetMinutes: null, takeawayTargetMinutes: 9 } }),
  // A: dine in at 12:00, deadline 12:08: soup start-by 12:04, tea start-by 12:07.
  'order-a.json': kmOrder(ORDER_A, 21, 'dine in', '12:00:00', 51, KM_SOUP, 41, true),
  // B: takeaway at 12:00:30, deadline 12:07:30: soup start-by 12:03:30, tea start-by 12:06:30.
  'order-b.json': kmOrder(ORDER_B, 22, 'takeaway', '12:00:30', 52, KM_SOUP, 42, true),
  // C: takeaway at 12:01 of a stir-fry, deadline 12:10 (stir-fry's 9 min): start-by 12:05.
  'order-c.json': kmOrder(ORDER_C, 23, 'takeaway', '12:01:00', 53, KM_STIR_FRY, 43, false),
  // D: takeaway at 12:01:45, deadline 12:08:45: soup start-by 12:04:45, earlier than C's 12:05.
  'order-d.json': kmOrder(ORDER_D, 24, 'takeaway', '12:01:45', 54, KM_SOUP, 44, false),
  // E: takeaway at 12:01 of a soup, deadline 12:08: start-by 12:04 (12:03 once a bowl takes 5 min).
  'order-e.json': kmOrder(ORDER_E, 25, 'takeaway', '12:01:00', 55, KM_SOUP, 45, false),
};

const kitchenSetup = [
  { line: `kitchen-display set-kitchen-department --outlet-id {outletId} --from soup.json ${at('10:00:00')}`, expect: 'accepted', events: ['kitchen department set'] },
  { line: `kitchen-display set-kitchen-department --outlet-id {outletId} --from stir-fry.json ${at('10:00:00')}`, expect: 'accepted', events: ['kitchen department set'] },
  { line: `kitchen-display set-kitchen-department --outlet-id {outletId} --from drinks.json ${at('10:00:00')}`, expect: 'accepted', events: ['kitchen department set'] },
  { line: `kitchen-display set-item-cooking --outlet-id {outletId} --item-id ${KM_STIR_FRY} --department stir-fry --cook-seconds 300 ${at('10:00:00')}`, expect: 'accepted', events: ['item cooking set'] },
  { line: `kitchen-display set-item-cooking --outlet-id {outletId} --item-id ${KM_TEA} --department drinks --cook-seconds 60 ${at('10:00:00')}`, expect: 'accepted', events: ['item cooking set'] },
] as const;

const send = (file: string, station: 'u1' | 'u2', time: string) => ({ line: `kitchen-display send-order-to-kitchen --from ${file} --station ${station} ${at(time)}`, expect: 'accepted', events: ['order sent to kitchen'] }) as const;

export const queueOrder = recipe('the KDS orders the work by deadline in each department: takeaway placed later goes first, a slow department sets its own target, items of an order finish together, and a started order never moves', {
  intent:
    "Stir-fry sets its own takeaway target of 9 min. Dine in A at 12:00 (soup and tea, deadline 12:08), takeaway B at 12:00:30 (soup and tea, deadline 12:07:30) and takeaway C at 12:01 (a stir-fry, deadline 12:10). The queue is B, A, C: B was placed after A but must start first, and C waits for its longer target. Soup cooks B then A, both Cook now with 2 cooks; the one drinks cook makes B's tea first (start-by 12:06:30) and A's at 12:07, so each tea finishes with its bowl. The cook starts C at 12:01:30; takeaway D arrives at 12:01:45 with an earlier start-by than C, and still queues behind it: C has started and never moves.",
  journey: 'kitchen-display.queue-order',
  files: kitchenFiles,
  steps: [
    ...demoOutlet,
    ...kitchenSetup,
    { line: `kitchen-display set-kitchen-department --outlet-id {outletId} --from stir-fry-takeaway-9.json ${at('10:01:00')}`, expect: 'accepted', events: ['kitchen department set'] },
    send('order-a.json', 'u1', '12:00:00'),
    send('order-b.json', 'u2', '12:00:30'),
    send('order-c.json', 'u1', '12:01:00'),
    queue('12:01:01', {
      orders: [
        { ticketId: ORDER_B, position: 1, startBy: '2026-11-18T12:03:30.000+08:00', deadline: '2026-11-18T12:07:30.000+08:00' },
        { ticketId: ORDER_A, position: 2, startBy: '2026-11-18T12:04:00.000+08:00', deadline: '2026-11-18T12:08:00.000+08:00' },
        { ticketId: ORDER_C, position: 3, startBy: '2026-11-18T12:05:00.000+08:00', deadline: '2026-11-18T12:10:00.000+08:00' },
      ],
      departments: [
        { department: 'soup', cooks: 2, queue: [{ ticketId: ORDER_B, cookNow: true }, { ticketId: ORDER_A, cookNow: true }] },
        { department: 'stir-fry', cooks: 2, queue: [{ ticketId: ORDER_C, cookNow: true }] },
        { department: 'drinks', cooks: 1, queue: [{ ticketId: ORDER_B, startBy: '2026-11-18T12:06:30.000+08:00', cookNow: true }, { ticketId: ORDER_A, startBy: '2026-11-18T12:07:00.000+08:00', cookNow: false }] },
      ],
    }),
    { line: `kitchen-display start-kds-ticket --ticket-id ${ORDER_C} --station kds-1 ${at('12:01:30')}`, expect: 'accepted', events: ['kds ticket started'] },
    send('order-d.json', 'u2', '12:01:45'),
    queue('12:01:46', { orders: [{ ticketId: ORDER_C, position: 1, started: true }, { ticketId: ORDER_B, position: 2 }, { ticketId: ORDER_A, position: 3 }, { ticketId: ORDER_D, position: 4, startBy: '2026-11-18T12:04:45.000+08:00' }] }),
  ],
});

export const priorityOverride = recipe('a manager prioritises an order with a reason: it goes to the front behind started orders, says Priority with who and when, and goes back when unprioritised', {
  intent: 'C (a stir-fry takeaway), B and A are queued in that order. The manager prioritises A at 12:01:30, picking Rider waiting; Other with no note is refused. A goes to the front and its ticket says Priority with the manager and the time; the cloud keeps the reason with who and when. At 12:03 the manager takes it off and A goes back to third by its deadline.',
  journey: 'kitchen-display.priority-override',
  files: kitchenFiles,
  steps: [
    ...demoOutlet,
    ...kitchenSetup,
    send('order-a.json', 'u1', '12:00:00'),
    send('order-b.json', 'u2', '12:00:30'),
    send('order-c.json', 'u1', '12:01:00'),
    queue('12:01:01', { orders: [{ ticketId: ORDER_C, position: 1 }, { ticketId: ORDER_B, position: 2 }, { ticketId: ORDER_A, position: 3 }] }),
    { line: `kitchen-display prioritise-order --outlet-id {outletId} --ticket-id ${ORDER_A} --reason other --note " " ${at('12:01:20')}`, expect: { refused: 'note required' } },
    { line: `kitchen-display prioritise-order --outlet-id {outletId} --ticket-id ${ORDER_A} --reason "rider waiting" ${at('12:01:30')}`, expect: 'accepted', events: ['order prioritised'] },
    { line: `kitchen-display prioritise-order --outlet-id {outletId} --ticket-id ${ORDER_A} --reason "large group" ${at('12:01:32')}`, expect: { refused: 'already prioritised' } },
    { line: `kitchen-display show order-priorities ${at('12:01:33')}`, expect: 'rows', row: { ticketId: ORDER_A, prioritised: true, reason: { reason: 'rider waiting', note: null }, at: '2026-11-18T04:01:30.000Z' } },
    queue('12:01:35', { orders: [{ ticketId: ORDER_A, position: 1, prioritised: true }, { ticketId: ORDER_C, position: 2 }, { ticketId: ORDER_B, position: 3 }] }),
    ticket('12:01:35', { ticketId: ORDER_A, priority: { at: '2026-11-18T04:01:30.000Z' } }),
    { line: `kitchen-display unprioritise-order --outlet-id {outletId} --ticket-id ${ORDER_A} ${at('12:03:00')}`, expect: 'accepted', events: ['order unprioritised'] },
    queue('12:03:05', { orders: [{ ticketId: ORDER_C, position: 1 }, { ticketId: ORDER_B, position: 2 }, { ticketId: ORDER_A, position: 3, prioritised: false }] }),
    ticket('12:03:05', { ticketId: ORDER_A, priority: null }),
  ],
});

/** The lunch rush: twelve dine-in soup orders in two minutes, 48 cook minutes for 2 soup cooks against 8-minute targets. */
const RUSH = Array.from({ length: 12 }, (_, n) => ({ file: `rush-${String(n + 1)}.json`, orderId: `0192a1b2-0000-7000-8000-0000000c${String(n + 1).padStart(4, '0')}`, time: `12:${String(Math.floor(n / 6)).padStart(2, '0')}:${String((n % 6) * 10).padStart(2, '0')}` }));
const rushFiles = Object.fromEntries(RUSH.map((o, n) => [o.file, kmOrder(o.orderId, 60 + n, 'dine in', o.time, 70 + n, KM_SOUP, 60 + n, false)]));

export const kitchenPressure = recipe('in a rush the KDS records one kitchen under pressure naming the bottleneck, and one pressure eased once the queue holds clear', {
  intent:
    'Twelve dine-in soup orders land between 12:00 and 12:01:50: 48 minutes of soup work for 2 cooks against 8-minute targets, so most are predicted to miss. Each level change is one event naming soup, its waiting cook minutes and 2 cooks, and orders coming in against bowls going out. No event is recorded per late order. The fifth order at 12:00:40 puts the kitchen under pressure (20% predicted late); by 12:04 it is critical (most predicted late). Once fewer than 5 orders are open the kitchen is normal again, whatever their lateness. The cooks clear the queue by 12:26. The day strip reads green, yellow from 12:00:40, red from 12:04 and green again from 12:18.',
  journey: 'kitchen-display.kitchen-pressure',
  files: { ...kitchenFiles, ...rushFiles },
  steps: [
    ...demoOutlet,
    ...kitchenSetup,
    ...RUSH.map((o, n) => send(o.file, n % 2 === 0 ? 'u1' : 'u2', o.time)),
    { line: `kitchen-display show kds-pulse --station kds-1 ${at('12:02:00')}`, expect: 'rows', row: { openCount: 12, pressure: { why: { bottleneck: { department: 'soup', cooks: 2 } } } } },
    ...RUSH.map((o, n) => ({ line: `kitchen-display bump-kds-ticket --ticket-id ${o.orderId} --station kds-1 ${at(`12:${String(4 + 2 * n).padStart(2, '0')}:00`)}`, expect: 'accepted', events: ['kds ticket ready'] }) as const),
    { line: `kitchen-display show kds-pulse --station kds-1 ${at('12:30:00')}`, expect: 'rows', row: { openCount: 0, pressure: null } },
    { line: `kitchen-display show kitchen-pressure-business-day --station kds-1 ${at('12:30:01')}`, expect: 'rows', row: { stationId: 'kds-1', day: '2026-11-18', changes: [{ at: '2026-11-18T12:00:40+08:00', level: 'under pressure', bottleneck: 'soup' }, { at: '2026-11-18T12:04:00+08:00', level: 'critical', bottleneck: 'soup' }, { at: '2026-11-18T12:18:00+08:00', level: 'normal' }] } },
    { line: `kitchen-display show kitchen-orders-business-day --station kds-1 ${at('12:30:02')}`, expect: 'rows', row: { day: '2026-11-18', orders: RUSH.map((o) => ({ ticketId: o.orderId })) } },
  ],
});

export const departmentsSetting = recipe('a manager sets the departments and each item\'s department and cook time; the queue uses them from then, and tickets on the board keep theirs', {
  intent: 'KM Test sets Soup (2 cooks, 4 min), Stir-fry (2 cooks, 5 min) and Drinks (1 cook, 1 min). Order A lands with its soup in Soup at 4 minutes and its tea in Drinks. The manager then sets the soup bowl to 5 minutes: A keeps 4, and order E, after the change, queues its soup at 5. Before the orders, Stir-fry takes unnamed items over from Soup (both rows say so), and Soup takes them back.',
  journey: 'kitchen-display.departments-setting',
  files: { ...kitchenFiles, 'stir-fry-unnamed.json': JSON.stringify({ kitchenDepartment: { department: 'stir-fry', name: 'Stir-fry', cooks: 2, cookSeconds: 300, takesUnnamed: true, dineInTargetMinutes: null, takeawayTargetMinutes: null } }) },
  steps: [
    ...demoOutlet,
    ...kitchenSetup,
    { line: `kitchen-display set-kitchen-department --outlet-id {outletId} --from stir-fry-unnamed.json ${at('10:05:00')}`, expect: 'accepted', events: ['kitchen department set', 'kitchen department set'] },
    { line: `kitchen-display show kitchen-departments ${at('10:05:01')}`, expect: 'rows', row: { departments: [{ department: 'drinks', takesUnnamed: false }, { department: 'stir-fry', takesUnnamed: true }, { department: 'soup', takesUnnamed: false }] } },
    { line: `kitchen-display set-kitchen-department --outlet-id {outletId} --from soup.json ${at('10:06:00')}`, expect: 'accepted', events: ['kitchen department set', 'kitchen department set'] },
    send('order-a.json', 'u1', '12:00:00'),
    ticket('12:00:01', { ticketId: ORDER_A, units: [{ unit: { part: 'bowl', position: 1 }, department: 'soup', cookSeconds: 240 }, { unit: { part: 'drink', position: 1 }, department: 'drinks', cookSeconds: 60 }] }),
    { line: `kitchen-display set-item-cooking --outlet-id {outletId} --item-id ${KM_SOUP} --department soup --cook-seconds 300 ${at('12:00:30')}`, expect: 'accepted', events: ['item cooking set'] },
    send('order-e.json', 'u1', '12:01:00'),
    ticket('12:01:01', { ticketId: ORDER_A, units: [{ department: 'soup', cookSeconds: 240 }, { department: 'drinks', cookSeconds: 60 }] }),
    ticket('12:01:01', { ticketId: ORDER_E, units: [{ department: 'soup', cookSeconds: 300 }] }),
  ],
});

export const viewsSetting = recipe('a manager gives each KDS its view; the soup screen shows soup items in queue order with an all-day count', {
  intent: 'KM Test assigns kds-1 the Soup view, recorded with who and when, and kds-1 holds it to boot into; the board holds A, B and C. The Soup view lists B then A (queue order), both Cook now with their 4-minute estimate, and an all-day count of Kampong Mala Soup x2; C, a stir-fry, is not in it; the order view counts 1 dine in and 2 takeaway. A view naming a department the outlet does not have is refused.',
  journey: 'kitchen-display.views-setting',
  files: { ...kitchenFiles, 'soup-view.json': JSON.stringify({ view: { show: 'department', department: 'soup' } }), 'noodle-view.json': JSON.stringify({ view: { show: 'department', department: 'noodle' } }) },
  steps: [
    ...demoOutlet,
    ...kitchenSetup,
    { line: `kitchen-display set-kds-view --outlet-id {outletId} --station-id kds-1 --from noodle-view.json ${at('10:10:00')}`, expect: { refused: 'unknown department' } },
    { line: `kitchen-display set-kds-view --outlet-id {outletId} --station-id kds-1 --from soup-view.json ${at('10:10:00')}`, expect: 'accepted', events: ['kds view set'] },
    { line: `kitchen-display show kds-views ${at('10:10:01')}`, expect: 'rows', row: { outletId: '{outletId}', stationId: 'kds-1', view: { show: 'department', department: 'soup' } } },
    { line: `kitchen-display show kds-views --station kds-1 ${at('10:10:02')}`, expect: 'rows', row: { stationId: 'kds-1', view: { show: 'department', department: 'soup' } } },
    send('order-a.json', 'u1', '12:00:00'),
    send('order-b.json', 'u2', '12:00:30'),
    send('order-c.json', 'u1', '12:01:00'),
    queue('12:01:01', {
      openByDining: [{ dining: 'dine in', count: 1 }, { dining: 'takeaway', count: 2 }],
      departments: [{ department: 'soup', queue: [{ ticketId: ORDER_B, item: KM_SOUP, cookNow: true, cookSeconds: 240 }, { ticketId: ORDER_A, item: KM_SOUP, cookNow: true }], allDay: [{ item: KM_SOUP, role: 'bowl', count: 2 }] }, { department: 'stir-fry', queue: [{ ticketId: ORDER_C }] }, { department: 'drinks' }],
    }),
  ],
});

/** KM Test with a pass and a soup team: kds-1 shows the whole order, kds-2 the soup department; the tea is made in Drinks, the bowls in Soup. */
const passAndSoupTeam = [
  ...kitchenSetup,
  { line: `kitchen-display set-item-cooking --outlet-id {outletId} --item-id ${LEMON_TEA} --department drinks --cook-seconds 60 ${at('10:00:00')}`, expect: 'accepted', events: ['item cooking set'] },
  { line: `kitchen-display set-kds-view --outlet-id {outletId} --station-id kds-1 --from whole-view.json ${at('10:10:00')}`, expect: 'accepted', events: ['kds view set'] },
  { line: `kitchen-display set-kds-view --outlet-id {outletId} --station-id kds-2 --from soup-view.json ${at('10:10:00')}`, expect: 'accepted', events: ['kds view set'] },
] as const;
const passFiles = { ...orderFiles, ...kitchenFiles, 'whole-view.json': JSON.stringify({ view: { show: 'whole order' } }), 'soup-view.json': JSON.stringify({ view: { show: 'department', department: 'soup' } }) };
const onKds = (station: 'kds-1' | 'kds-2', what: string, time: string, events: readonly string[]) => ({ line: `kitchen-display ${what} --ticket-id ${ORDER_12} --station ${station} ${at(time)}`, expect: 'accepted', events }) as const;
const show = (projection: 'kds-ticket' | 'kds-board', station: 'kds-1' | 'kds-2', time: string, row: Readonly<Record<string, unknown>>) => ({ line: `kitchen-display show ${projection} --station ${station} ${at(time)}`, expect: 'rows', row }) as const;

/** Kampong Mala's snacks (Joel, 29 Nov): Potato Chips names the Snacks department. */
const KM_CHIPS = '0192a1b2-0000-7000-8000-00000000b044';
const ORDER_S = '0192a1b2-0000-7000-8000-00000000a026';
const ORDER_S2 = '0192a1b2-0000-7000-8000-00000000a027';
const snackFiles = {
  ...kitchenFiles,
  'snacks.json': JSON.stringify({ kitchenDepartment: { department: 'snacks', name: 'Snacks', cooks: 1, cookSeconds: 60, takesUnnamed: false, dineInTargetMinutes: null, takeawayTargetMinutes: null } }),
  // S: buzzer 26, dine in at 12:00, one soup on clip 46, two potato chips and a tea.
  'order-s.json': JSON.stringify({
    orderId: ORDER_S,
    callNumber: 26,
    dining: 'dine in',
    placedAt: '2026-11-18T12:00:00+08:00',
    receiptNumber: 56,
    bowls: [{ position: 1, clip: 46, grams: 420, soup: KM_SOUP, spice: null, addOns: [], remarks: [] }],
    snacks: [{ position: 1, item: KM_CHIPS, count: 2 }],
    drinks: [{ position: 1, item: KM_TEA, count: 1 }],
  }),
  // S2: buzzer 27 at 12:10 while the KDS is gone, one soup on clip 47 and two potato chips.
  'order-s2.json': JSON.stringify({
    orderId: ORDER_S2,
    callNumber: 27,
    dining: 'dine in',
    placedAt: '2026-11-18T12:10:00+08:00',
    receiptNumber: 57,
    bowls: [{ position: 1, clip: 47, grams: 410, soup: KM_SOUP, spice: null, addOns: [], remarks: [] }],
    snacks: [{ position: 1, item: KM_CHIPS, count: 2 }],
    drinks: [],
  }),
};
const bumpS = (time: string, part: 'bowl' | 'snack' | 'drink', events: readonly string[]) => ({ line: `kitchen-display bump-line --ticket-id ${ORDER_S} --part ${part} --position 1 --station kds-1 ${at(time)}`, expect: 'accepted', events }) as const;

export const snacksStation = recipe('a snack is its own item at the Snacks department, with the buzzer and the clip, never on the bowl, and the order is ready only once the bowl, the snack and the drink are done', {
  intent:
    "KM Test adds a Snacks department and names Potato Chips to it. Buzzer 26 pays a soup on clip 46, two potato chips and a tea. On kds-1 the chips are their own item, snack 1, in Snacks; the soup's all-day count has no chips, and Snacks counts Potato Chips x2 as a snack. The bowl and the tea done leave 26 open; the chips done make it ready. The KDS gone at 12:09, buzzer 27 (a soup and two chips) goes to paper: the paper order holds the chips as its own snack line; back at 12:12, the KDS counts 27 on paper.",
  journey: 'kitchen-display.snacks-station',
  files: snackFiles,
  steps: [
    ...demoOutlet,
    ...kitchenSetup,
    { line: `kitchen-display set-kitchen-department --outlet-id {outletId} --from snacks.json ${at('10:00:00')}`, expect: 'accepted', events: ['kitchen department set'] },
    { line: `kitchen-display set-item-cooking --outlet-id {outletId} --item-id ${KM_CHIPS} --department snacks --cook-seconds 60 ${at('10:00:00')}`, expect: 'accepted', events: ['item cooking set'] },
    send('order-s.json', 'u1', '12:00:00'),
    ticket('12:00:01', { ticketId: ORDER_S, snacks: [{ position: 1, item: KM_CHIPS, count: 2 }], units: [{ unit: { part: 'bowl', position: 1 }, department: 'soup' }, { unit: { part: 'snack', position: 1 }, department: 'snacks', cookSeconds: 60 }, { unit: { part: 'drink', position: 1 }, department: 'drinks' }] }),
    queue('12:00:01', {
      departments: [
        { department: 'soup', queue: [{ ticketId: ORDER_S, callNumber: 26, unit: { part: 'bowl', position: 1 } }], allDay: [{ item: KM_SOUP, role: 'bowl', count: 1 }] },
        { department: 'stir-fry', queue: [] },
        { department: 'drinks', queue: [{ ticketId: ORDER_S, unit: { part: 'drink', position: 1 } }] },
        { department: 'snacks', queue: [{ ticketId: ORDER_S, callNumber: 26, unit: { part: 'snack', position: 1 }, item: KM_CHIPS }], allDay: [{ item: KM_CHIPS, role: 'snack', count: 2 }] },
      ],
    }),
    // The soup's all-day holds the bowl alone: no chips first or second.
    { line: `kitchen-display show kitchen-queue --station kds-1 ${at('12:00:02')}`, expect: 'rows', noRow: { departments: [{ department: 'soup', allDay: [{ item: KM_CHIPS }] }] } },
    { line: `kitchen-display show kitchen-queue --station kds-1 ${at('12:00:02')}`, expect: 'rows', noRow: { departments: [{ department: 'soup', allDay: [{ item: KM_SOUP }, { item: KM_CHIPS }] }] } },
    bumpS('12:05:00', 'bowl', ['line bumped']),
    bumpS('12:06:00', 'drink', ['line bumped']),
    ticket('12:06:01', { ticketId: ORDER_S, state: 'open' }),
    bumpS('12:07:00', 'snack', ['line bumped', 'kds ticket ready']),
    board('12:07:01', { ready: [{ ticketId: ORDER_S, callNumber: 26 }] }),
    // The KDS is gone: buzzer 27 goes to a paper slip, its chips an order line of the slip, never on the bowl.
    { line: `seam peer-transport arm peer-down ${at('12:09:00')}` },
    send('order-s2.json', 'u1', '12:10:00'),
    { line: `kitchen-display hand-order-to-paper --order-id ${ORDER_S2} --station u1 ${at('12:10:05')}`, expect: 'accepted', events: ['order handled on paper'], capture: { paperSnack: 'events.0.payload.order.snacks.0.item' } },
    { line: `seam peer-transport arm connected ${at('12:12:00')}` },
    board('12:12:05', { paper: [{ ticketId: ORDER_S2, callNumber: 27, kiosk: 'u1', receiptNumber: 57 }] }),
  ],
});

export const twoKitchenDisplays = recipe('with a pass and a team screen, the team bumps its own items, the pass sees them done and serves the order, and the team ticket closes with the buzzer rung once', {
  intent:
    "KM Test runs two KDSes: kds-1 is the pass (the whole order), kds-2 the soup team. Kiosk u1 sends order 12, two bowls and an iced lemon tea: both take it. The pass makes the tea at 12:08; the soup team bumps both bowls at 12:09, and its last bump does not serve, since the outlet has a pass. The pass sees all three done, and serves at 12:10: its Ready strip shows 12, the buzzer is due. kds-2 closes its ticket as made ready on the pass, with nothing on its own strip.",
  files: passFiles,
  steps: [
    ...demoOutlet,
    ...passAndSoupTeam,
    dispatch12,
    show('kds-board', 'kds-2', '12:05:02', { stationId: 'kds-2', waiting: [], problems: [] }),
    onKds('kds-1', 'bump-line --part drink --position 1', '12:08:00', ['kds ticket started', 'line bumped']),
    onKds('kds-2', 'bump-line --part bowl --position 1', '12:09:00', ['line bumped']),
    onKds('kds-2', 'bump-line --part bowl --position 2', '12:09:10', ['line bumped']),
    show('kds-ticket', 'kds-1', '12:09:30', { ticketId: ORDER_12, state: 'open', done: [{ unit: { part: 'drink', position: 1 }, on: 'kds-1' }, { unit: { part: 'bowl', position: 1 }, on: 'kds-2' }, { unit: { part: 'bowl', position: 2 }, on: 'kds-2' }] }),
    show('kds-ticket', 'kds-2', '12:09:30', { ticketId: ORDER_12, state: 'open' }),
    onKds('kds-1', 'bump-kds-ticket', '12:10:00', ['kds ticket ready']),
    show('kds-board', 'kds-1', '12:10:01', { ready: [{ ticketId: ORDER_12, callNumber: 12 }] }),
    show('kds-ticket', 'kds-2', '12:10:01', { ticketId: ORDER_12, state: 'ready', alreadyServed: true }),
    show('kds-board', 'kds-2', '12:10:01', { ready: [] }),
  ],
});

export const passThroughLanSplit = recipe('when the LAN splits, the pass serves the order by hand, and the team ticket catches up once the link is back without ringing the buzzer twice', {
  intent:
    "The same pass and soup team. Order 12 reaches both; at 12:06 the LAN drops. The soup team bumps both bowls at 12:07, which never reach the pass. The pass serves the whole order by hand at 12:08: the bowls and the tea marked done on the pass, its Ready strip shows 12. The link is back at 12:09: kds-2 takes the pass's tea and closes its ticket as made ready on the pass, with nothing on its strip; the bowls kds-2 bumped find the pass's ticket already ready and change nothing. 12 shows once, on the pass.",
  files: passFiles,
  steps: [
    ...demoOutlet,
    ...passAndSoupTeam,
    dispatch12,
    show('kds-board', 'kds-2', '12:05:02', { stationId: 'kds-2', waiting: [] }),
    { line: `seam peer-transport arm peer-down ${at('12:06:00')}` },
    onKds('kds-2', 'bump-line --part bowl --position 1', '12:07:00', ['kds ticket started', 'line bumped']),
    onKds('kds-2', 'bump-line --part bowl --position 2', '12:07:10', ['line bumped']),
    onKds('kds-1', 'bump-kds-ticket', '12:08:00', ['kds ticket started', 'line bumped', 'line bumped', 'line bumped', 'kds ticket ready']),
    show('kds-ticket', 'kds-2', '12:08:30', { ticketId: ORDER_12, state: 'open' }),
    { line: `seam peer-transport arm connected ${at('12:09:00')}` },
    show('kds-ticket', 'kds-2', '12:09:30', { ticketId: ORDER_12, state: 'ready', alreadyServed: true }),
    show('kds-board', 'kds-1', '12:09:30', { ready: [{ ticketId: ORDER_12, callNumber: 12 }] }),
    show('kds-board', 'kds-2', '12:09:30', { ready: [] }),
  ],
});

export const localItemNames = recipe('a KDS set to Chinese shows an item by the Chinese name the menu gives it, else its English name', {
  intent: 'The sample menu has Signature mala. The manager gives it the Malay name Mala istimewa and the Chinese name 招牌麻辣, and sets the kitchen screen to Chinese: the menu rows kds-1 holds carry both names beside English, and the KDS language is zh, so kds-1 has 招牌麻辣 to show; an item with no Chinese name keeps its English one.',
  journey: 'kitchen-display.local-item-names',
  files: { ...sampleItemFiles, 'chinese.json': JSON.stringify({ settings: { ...DEFAULT_KITCHEN_SETTINGS, language: 'zh' } }) },
  steps: onClock('2026-11-18T08:00:00+08:00', [
    ...demoOutlet,
    ...sampleMenuSteps,
    ...localNamesSteps,
    { line: `kitchen-display set-kitchen-settings --outlet-id {outletId} --from chinese.json ${at('11:00:00')}`, expect: 'accepted', events: ['kitchen settings set'] },
    { line: `kitchen-display show kitchen-settings ${at('11:00:01')}`, expect: 'rows', row: { language: 'zh' } },
  ]),
});

export const cantMakeIt = recipe("a cook marks a paid item Can't make it: the order is made ready without it, the kiosk staff and the command center are alerted, and a manager settles it", {
  intent:
    "Order 12 has two bowls and an iced lemon tea. At 12:06 the cook marks bowl 2 Can't make it, out of stock (the KDS shows presets: Out of stock, Equipment, Quality problem, Other; staff choosing Other off the KDS must say why). Kiosk u1's staff screen shows the alert with buzzer 12 and the bowl. The cook also marks the tea Other (no note on the KDS) and takes the mark back: the tea is open again and its alert withdrawn. The cook bumps bowl 1 and the tea: the order is ready without bowl 2, and the kiosk's alert stays for the day so the cashier can swap or refund it. The command center's alert stays open until the manager marks it refunded at 12:10; settling it twice is refused.",
  journey: 'kitchen-display.cant-make-it',
  files: orderFiles,
  steps: [
    ...demoOutlet,
    dispatch12,
    { line: `kitchen-display mark-item-not-coming --ticket-id ${ORDER_12} --part drink --position 1 --reason other --note "" --as staff --station kds-1 ${at('12:05:50')}`, expect: { refused: 'note required' } },
    { line: `kitchen-display mark-item-not-coming --ticket-id ${ORDER_12} --part bowl --position 2 --reason "out of stock" --station kds-1 ${at('12:06:00')}`, expect: 'accepted', events: ['kds ticket started', 'line bumped', 'kds item not coming'] },
    { line: `kitchen-display mark-item-not-coming --ticket-id ${ORDER_12} --part drink --position 1 --reason other --station kds-1 ${at('12:06:10')}`, expect: 'accepted', events: ['line bumped', 'kds item not coming'] },
    { line: `kitchen-display take-back-bump --ticket-id ${ORDER_12} --station kds-1 ${at('12:06:20')}`, expect: 'accepted', events: ['bump taken back'] },
    { line: `kitchen-display show unattended-station-kitchen-alerts --station u1 ${at('12:06:30')}`, expect: 'rows', row: { stationId: 'u1', alerts: [{ ticketId: ORDER_12, callNumber: 12, unit: { part: 'bowl', position: 2 }, why: { reason: 'out of stock' } }] } },
    bump('12:07:00', 'bowl', 1, ['line bumped']),
    bump('12:08:00', 'drink', 1, ['line bumped', 'kds ticket ready']),
    ticket('12:08:01', { ticketId: ORDER_12, state: 'ready', done: [{ unit: { part: 'bowl', position: 2 }, notComing: { reason: 'out of stock', note: null } }, { unit: { part: 'bowl', position: 1 }, notComing: null }, { unit: { part: 'drink', position: 1 }, notComing: null }] }),
    { line: `kitchen-display show unattended-station-kitchen-alerts --station u1 ${at('12:08:30')}`, expect: 'rows', row: { stationId: 'u1', alerts: [{ ticketId: ORDER_12, unit: { part: 'bowl', position: 2 }, day: '2026-11-18' }] } },
    { line: `kitchen-display show kitchen-alerts --station kds-1 ${at('12:09:00')}`, expect: 'rows', row: { ticketId: ORDER_12, unit: { part: 'bowl', position: 2 }, raised: { callNumber: 12, why: { reason: 'out of stock' }, on: 'kds-1' }, closed: null } },
    { line: `kitchen-display close-kitchen-alert --outlet-id {outletId} --ticket-id ${ORDER_12} --part bowl --position 2 --outcome refunded ${at('12:10:00')}`, expect: 'accepted', events: ['kitchen alert closed'] },
    { line: `kitchen-display close-kitchen-alert --outlet-id {outletId} --ticket-id ${ORDER_12} --part bowl --position 2 --outcome swapped ${at('12:10:05')}`, expect: { refused: 'alert closed' } },
    { line: `kitchen-display show kitchen-alerts --station kds-1 ${at('12:10:30')}`, expect: 'rows', row: { ticketId: ORDER_12, raised: { callNumber: 12 }, closed: { outcome: 'refunded' } } },
  ],
});

export const dayCloseNotServed = recipe('a ticket still open at the close stays on the board; still open when the next business day starts, it is not served, listed in that day, and the new board starts without it', {
  intent:
    "Order 12 reaches kds-1 at 12:05 on 18 Nov and nobody bumps it. At the close the KDS keeps it, and the day's orders list it with no ready time: open at close. When the KDS starts 19 Nov's business day at 08:00, the ticket is not served: 18 Nov's orders mark it so, its ticket says not served, and the 19 Nov board holds nothing open.",
  journey: 'kitchen-display.day-close-not-served',
  files: orderFiles,
  steps: [
    ...demoOutlet,
    dispatch12,
    { line: `kitchen-display show kitchen-orders-business-day --station kds-1 ${at('23:30:00')}`, expect: 'rows', row: { day: '2026-11-18', orders: [{ ticketId: ORDER_12, readyAt: null, notServed: false }] } },
    { line: `kitchen-display show kds-board --station kds-1 --at 2026-11-19T08:00:00+08:00`, expect: 'rows', row: { stationId: 'kds-1', open: [] } },
    { line: `kitchen-display show kds-ticket --station kds-1 --at 2026-11-19T08:00:01+08:00`, expect: 'rows', row: { ticketId: ORDER_12, state: 'not served', day: '2026-11-18' } },
    { line: `kitchen-display show kitchen-orders-business-day --station kds-1 --at 2026-11-19T08:00:02+08:00`, expect: 'rows', row: { day: '2026-11-18', orders: [{ ticketId: ORDER_12, readyAt: null, notServed: true }] } },
  ],
});

const asStation = (station: string) => `--as customer --at-station demo-shop-recipe-station-token-${station}`;
const markSoldOut = (item: string, station: string, outlet = 'outletId') => `${menu.name} ${cliName(MarkItemSoldOut.kind)} --outlet-id {${outlet}} --item-id {${item}} ${asStation(station)}`;
const markAvailable = (item: string, station: string, outlet = 'outletId') => `${menu.name} ${cliName(MarkItemAvailable.kind)} --outlet-id {${outlet}} --item-id {${item}} ${asStation(station)}`;
const soldOutAt = (station: string) => `${menu.name} show ${soldOutItems.name} --station ${station}`;
const atKiosk = (station: string, command: { readonly kind: string }, args = '') => `${bill.name} ${cliName(command.kind)}${args} --station ${station}`;

const markSoldOutOnKds = recipe('a cook marks a base sold out on the KDS: every kiosk of the outlet shows it, recorded with the KDS and the time; a bowl already on a draft keeps it; marked available on the KDS, it sells again', {
  intent:
    "At KM Test a diner at kiosk u1 has a Signature mala bowl on the draft. At 12:00 the cook taps Signature mala sold out on kitchen display kds-1, which has no staff sign-in: the KDS itself is who marked it. Kiosks u1 and u2 show it sold out, marked on kds-1 at 12:00, by no staff member. The u1 draft keeps its bowl; a new draft at u2 is refused the base, sold out. Neither kiosk u1 nor KM Two's KDS may mark an item sold out or available at KM Test: neither is a kitchen display of the outlet. Nor may kds-1 mark one at KM Two, which it is not a kitchen display of. KM Test's second KDS, kds-2, is bound again (a reset): its old login is cut off, so it signs in as nothing; then the manager unbinds kds-2, and its new login signs in as nothing too. At 12:30 the cook marks it available on kds-1, and u1 shows nothing sold out.",
  files: sampleItemFiles,
  steps: onClock('2026-11-18T08:00:00+08:00', [
    ...demoOutlet,
    ...sampleMenuSteps,
    { line: `${organisation.name} ${cliName(SetOutlet.kind)} --brand-id {brandId} --name "KM Two" --reporting-hour 0 --trading test`, expect: 'accepted', events: [OutletSet.kind], capture: { otherOutletId: 'events.0.payload.outletId' } },
    { line: `${organisation.name} ${cliName(BindStation.kind)} --station-id kds-9 --outlet-id {otherOutletId} --name "KM Two kitchen" --role kds --token demo-shop-recipe-station-token-kds-9`, expect: 'accepted', events: [StationBound.kind] },
    { line: atKiosk('u1', StartDraft, ` ${at('11:58:00')}`), expect: 'accepted', events: [DraftStarted.kind], capture: { draftId: 'events.0.payload.draftId' } },
    { line: atKiosk('u1', PickBase, ' --draft-id {draftId} --item-id {baseId}'), expect: 'accepted', events: [BasePicked.kind] },
    { line: `${markSoldOut('baseId', 'kds-1')} ${at('12:00:00')}`, expect: 'accepted', events: [ItemMarkedSoldOut.kind] },
    { line: soldOutAt('u1'), expect: 'rows', row: { outletId: '{outletId}', items: [{ itemId: '{baseId}', staffId: null, stationId: 'kds-1', at: '2026-11-18T04:00:00.000Z' }] } },
    { line: soldOutAt('u2'), expect: 'rows', row: { outletId: '{outletId}', items: [{ itemId: '{baseId}', stationId: 'kds-1' }] } },
    { line: `${bill.name} show ${drafts.name} --station u1`, expect: 'rows', row: { base: { name: 'Signature mala' } } },
    { line: atKiosk('u2', StartDraft), expect: 'accepted', events: [DraftStarted.kind], capture: { twoDraftId: 'events.0.payload.draftId' } },
    { line: atKiosk('u2', PickBase, ' --draft-id {twoDraftId} --item-id {baseId}'), expect: { refused: 'sold out' } },
    { line: markSoldOut('teaId', 'u1'), expect: { refused: 'not a kds of the outlet' } },
    { line: markSoldOut('teaId', 'kds-9'), expect: { refused: 'not a kds of the outlet' } },
    { line: markAvailable('baseId', 'u1'), expect: { refused: 'not a kds of the outlet' } },
    { line: markAvailable('baseId', 'kds-9'), expect: { refused: 'not a kds of the outlet' } },
    { line: markSoldOut('teaId', 'kds-1', 'otherOutletId'), expect: { refused: 'not a kds of the outlet' } },
    { line: markAvailable('baseId', 'kds-1', 'otherOutletId'), expect: { refused: 'not a kds of the outlet' } },
    { line: `${organisation.name} ${cliName(BindStation.kind)} --station-id kds-2 --outlet-id {outletId} --name "kds-2" --role kds --token demo-shop-recipe-station-token-kds-2-reset`, expect: 'accepted', events: [StationBound.kind] },
    { line: markSoldOut('teaId', 'kds-2'), expect: { unauthenticated: 'unknown station' } },
    { line: `${organisation.name} ${cliName(UnbindStation.kind)} --station-id kds-2 --outlet-id {outletId} --reason "The soup KDS was taken away"`, expect: 'accepted', events: [StationUnbound.kind] },
    { line: markSoldOut('teaId', 'kds-2-reset'), expect: { unauthenticated: 'unknown station' } },
    { line: markAvailable('baseId', 'kds-2-reset'), expect: { unauthenticated: 'unknown station' } },
    { line: `${markAvailable('baseId', 'kds-1')} ${at('12:30:00')}`, expect: 'accepted', events: [ItemMarkedAvailable.kind] },
    { line: soldOutAt('u1'), expect: 'rows', row: { outletId: '{outletId}' }, noRow: { items: [{ itemId: '{baseId}' }] } },
  ]),
});

const onlineOrderOnBoard = recipe('a paid online order shows on the KDS as one ticket: its W call number, online pickup and its ready-by time, each bowl its own unit with its ingredients, no clip and no receipt number', {
  intent:
    "At KM Test on 8 Dec at 12:10 a guest orders on the outlet's ordering site for pickup, as soon as the kitchen can: one Signature mala bowl of six rice portions (300 g) with medium spice and an iced lemon tea, and pays RM24.50 by card. The order goes to the kitchen once paid, and kds-1 shows it as one open takeaway ticket marked online pickup with W call number 1 and the time it is due, placed when it was paid, with no clip and no receipt number: the bowl as its own unit with its rice portions, then the tea. It goes straight to the board: no kiosk, no paper slip.",
  journey: 'kitchen-display.online-order-on-board',
  files: onlineOrderFiles,
  writes: onlineOrderWrites,
  steps: onClock('2026-12-08T12:10:00+08:00', [
    ...paidOnlineOrderSteps(demoShopSteps('2026-12-08T09:00:00+08:00')),
    {
      line: 'kitchen-display show kds-ticket --station kds-1',
      expect: 'rows',
      row: {
        ticketId: '{draftId}',
        kiosk: null,
        callNumber: 1,
        dining: 'takeaway',
        state: 'open',
        receiptNumber: null,
        online: { fulfilment: 'pickup' },
        bowls: [{ position: 1, clip: null, grams: 300, soup: '{baseId}', spice: '{spiceId}', addOns: [], ingredients: [{ menuItemId: '{riceId}', portions: 6, grams: 300 }] }],
        snacks: [],
        drinks: [{ position: 1, item: '{teaId}', count: 1 }],
      },
    },
    { line: 'kitchen-display show kitchen-queue --station kds-1', expect: 'rows', row: { orders: [{ ticketId: '{draftId}', online: true, callNumber: 1, dining: 'takeaway' }] } },
    { line: 'kitchen-display show kds-board --station kds-1', expect: 'rows', row: { waiting: [], problems: [], paper: [], open: [{ ticketId: '{draftId}', online: true, clips: [] }] } },
    { line: 'kitchen-display show kds-online-orders --station kds-1', expect: 'rows', row: { stationId: 'kds-1', day: '2026-12-08', waiting: [], taken: ['{draftId}'] } },
  ]),
});

const liveOutlet = [
  { line: `${organisation.name} ${cliName(SetBrand.kind)} --name KampongMala ${at('08:00:00')}`, expect: 'accepted', capture: { brandId: 'events.0.payload.brandId' } },
  { line: `${organisation.name} ${cliName(SetOutlet.kind)} --brand-id {brandId} --name "KM Live" --reporting-hour 0 ${at('08:00:00')}`, expect: 'accepted', events: [OutletSet.kind], capture: { outletId: 'events.0.payload.outletId' } },
  ...([['u1', 'A'], ['u2', 'B'], ['kds-1', null], ['kds-2', null]] as const).map(([station, letters]) => ({
    line: `${organisation.name} ${cliName(BindStation.kind)} --station-id ${station} --outlet-id {outletId} --name "${station}" --role ${letters === null ? 'kds' : 'unattended'}${letters === null ? '' : ` --station-code ${letters}`} --token wait-times-recipe-station-token-${station} ${at('08:00:00')}`,
    expect: 'accepted' as const,
    events: [StationBound.kind],
  })),
] as const;

const TIMED_21 = '0192a1b2-0000-7000-8000-00000000a031';
const PAPER_22 = '0192a1b2-0000-7000-8000-00000000a032';
const TIMED_23 = '0192a1b2-0000-7000-8000-00000000a033';
const UNSTARTED_24 = '0192a1b2-0000-7000-8000-00000000a034';
const PAPER_25 = '0192a1b2-0000-7000-8000-00000000a035';
const OPEN_26 = '0192a1b2-0000-7000-8000-00000000a036';
const MOVED_27 = '0192a1b2-0000-7000-8000-00000000a037';
const timesOrder = (orderId: string, callNumber: number, placedAt: string, clip: number) =>
  JSON.stringify({ orderId, callNumber, dining: 'dine in', placedAt: `2026-11-18T${placedAt}+08:00`, receiptNumber: 60 + callNumber, bowls: [{ position: 1, clip, grams: 400, soup: SOUP, spice: SPICE, addOns: [], remarks: [] }], snacks: [], drinks: [] });
const timesFiles = {
  'order-21.json': timesOrder(TIMED_21, 21, '12:05:00', 41),
  'order-22.json': timesOrder(PAPER_22, 22, '12:21:00', 42),
  'order-23.json': timesOrder(TIMED_23, 23, '12:40:00', 43),
  'order-24.json': timesOrder(UNSTARTED_24, 24, '13:05:00', 44),
  'order-25.json': timesOrder(PAPER_25, 25, '12:25:00', 45),
  'order-26.json': timesOrder(OPEN_26, 26, '13:20:00', 46),
  'order-27.json': timesOrder(MOVED_27, 27, '13:15:00', 47),
};
const pay = (n: 21 | 22 | 23 | 24 | 25 | 26 | 27, station: 'u1' | 'u2', time: string) => ({ line: `kitchen-display send-order-to-kitchen --from order-${String(n)}.json --station ${station} ${at(time)}`, expect: 'accepted', events: ['order sent to kitchen'] }) as const;
const arrives = (station: 'kds-1' | 'kds-2', orderId: string, time: string) => ({ line: `kitchen-display show kds-ticket --station ${station} ${at(time)}`, expect: 'rows', row: { ticketId: orderId, state: 'open' } }) as const;
const start = (station: 'kds-1' | 'kds-2', orderId: string, time: string) => ({ line: `kitchen-display start-kds-ticket --ticket-id ${orderId} --station ${station} ${at(time)}`, expect: 'accepted', events: ['kds ticket started'] }) as const;
const serve = (orderId: string, time: string, events: readonly string[]) => ({ line: `kitchen-display bump-kds-ticket --ticket-id ${orderId} --station kds-1 ${at(time)}`, expect: 'accepted', events }) as const;
const onPaper = (station: 'u1' | 'u2', orderId: string, since: string) => ({ line: `kitchen-display show kitchen-path --station ${station} ${at(since)}`, expect: 'rows', row: { paperToday: [orderId], outageSince: `2026-11-18T${since}+08:00` } }) as const;
const offPaper = (station: 'u1' | 'u2', time: string) => ({ line: `kitchen-display show kitchen-path --station ${station} ${at(time)}`, expect: 'rows', row: { outageSince: null } }) as const;

const waitTimes = recipe("a business day's kitchen times per hour: wait, queue and cook, median and 90th percentile, with paper orders and the time kiosks were on paper counted apart and out of the times", {
  journey: 'kitchen-display.wait-times',
  intent:
    "At KM Live, a live outlet with two KDSs, on 18 Nov. Order 21 is paid at 12:05 on u1, reaches kds-1 at once, is started at 12:07 and ready at 12:15: wait 10 min, queue 2, cook 8. The KDS is out of reach from 12:20 to 12:31:31: order 22, paid at 12:21 on u2, falls due on paper at 12:21:31, and order 25, paid at 12:25 on u1, at 12:25:31; both kiosks are back at 12:31:31, so the outlet was on paper 10 min (the union of u2's 10 min and u1's 6, not their sum). Order 23 is paid at 12:40 on u1 and reaches kds-1 at 12:40 and kds-2 at 12:41; kds-2 starts it at 12:44 and kds-1 serves it at 12:52 (kds-1's bump adds its own start then, which is not the earliest): wait 12 min, queue 4 (from the earliest arrival), cook 8 (from the earliest start). Order 24 is paid at 13:05 on u2 and bumped ready at 13:11 with nobody tapping Start: wait 6 min, no queue or cook. Order 27 is paid at 13:15 on u1, reaches kds-1 at once, is started at 13:16 and moved off the KDS to paper at 13:18: it counts on paper, not received, and its 1 min queue is in none of the times. Order 26 is paid at 13:20 and still open at 13:30. The 12:00 hour: two received, two ready, wait 10 and 12 min (median and 90th percentile by nearest rank), queue 2 and 4, cook 8 and 8, two on paper, 600 seconds on paper; the paper orders are in none of the times. The 13:00 hour: two received, one ready and not started, wait 6 min, queue and cook empty, one on paper.",
  files: timesFiles,
  steps: [
    ...liveOutlet,
    pay(21, 'u1', '12:05:00'),
    arrives('kds-1', TIMED_21, '12:05:00'),
    start('kds-1', TIMED_21, '12:07:00'),
    serve(TIMED_21, '12:15:00', ['kds ticket ready']),
    { line: `seam peer-transport arm peer-down ${at('12:20:00')}` },
    pay(22, 'u2', '12:21:00'),
    onPaper('u2', PAPER_22, '12:21:31'),
    pay(25, 'u1', '12:25:00'),
    onPaper('u1', PAPER_25, '12:25:31'),
    { line: `seam peer-transport arm connected ${at('12:31:31')}` },
    offPaper('u2', '12:31:31'),
    offPaper('u1', '12:31:31'),
    pay(23, 'u1', '12:40:00'),
    arrives('kds-1', TIMED_23, '12:40:00'),
    arrives('kds-2', TIMED_23, '12:41:00'),
    start('kds-2', TIMED_23, '12:44:00'),
    serve(TIMED_23, '12:52:00', ['kds ticket ready']),
    pay(24, 'u2', '13:05:00'),
    arrives('kds-1', UNSTARTED_24, '13:05:00'),
    serve(UNSTARTED_24, '13:11:00', ['kds ticket started', 'kds ticket ready']),
    pay(27, 'u1', '13:15:00'),
    arrives('kds-1', MOVED_27, '13:15:00'),
    start('kds-1', MOVED_27, '13:16:00'),
    { line: `kitchen-display move-kds-ticket-to-paper --order-id ${MOVED_27} --kiosk u1 --station kds-1 ${at('13:18:00')}`, expect: 'accepted', events: ['kds ticket handled on paper'] },
    pay(26, 'u1', '13:20:00'),
    arrives('kds-1', OPEN_26, '13:20:00'),
    {
      line: `kitchen-display show kitchen-times-business-day --outlet-id {outletId} ${at('13:30:00')}`,
      expect: 'rows',
      row: {
        outletId: '{outletId}',
        day: '2026-11-18',
        hours: [
          { hour: 12, received: 2, ready: 2, notStarted: 0, notServed: 0, waitSeconds: { median: 600, p90: 720 }, queueSeconds: { median: 120, p90: 240 }, cookSeconds: { median: 480, p90: 480 }, paper: 2, outageSeconds: 600 },
          { hour: 13, received: 2, ready: 1, notStarted: 1, notServed: 0, waitSeconds: { median: 360, p90: 360 }, queueSeconds: null, cookSeconds: null, paper: 1, outageSeconds: 0 },
        ],
      },
    },
  ],
});

export const recipes = [ticketOnPayment, lateTicketKeepsWait, bumpServes, recall, buzzerClash, clipPerBowl, restartKeepsTickets, paperWhileUnreachable, thresholdsSetting, languageSetting, queueOrder, priorityOverride, kitchenPressure, departmentsSetting, viewsSetting, twoKitchenDisplays, passThroughLanSplit, localItemNames, cantMakeIt, dayCloseNotServed, snacksStation, markSoldOutOnKds, onlineOrderOnBoard, waitTimes, bowlOptionsTicket];
