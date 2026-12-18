import { cliName } from '@makan/contracts';
import { onClock, recipe } from '@makan/cli/kit';
import { noSpiceBaseFiles, noSpiceBaseStep, sampleItemFiles, sampleMenuSteps } from '../../menu-catalogue/checks/index.ts';
import { demoShopSteps, outletManagerStep } from '../../organisation/checks/index.ts';
import { BindStation, SetOutlet, StationBound, feature as organisation } from '../../organisation/domain/index.ts';
import { feature as kitchen, kdsTicket } from '../../kitchen-display/domain/index.ts';

/**
 * Paying at the kiosk (fnb-pos docs/spec/payments.md). Card and QR both run
 * on the card terminal: QR is its Show QR, paid by a wallet (18 Nov).
 * Every recipe runs at KM Test, the demo shop's test outlet, on kiosk u1
 * with the card terminal on its emulator (`seam card-terminal arm
 * <scenario>`): no recipe ever reaches a real terminal. The rail is driven by the station's card charge (domain/card-charge.ts,
 * a station effect the booted station runs after each append), not by a
 * reaction or a cloud process: after `start tender attempt` appends `payment
 * attempted` it charges the terminal and issues `record rail answer`; its own
 * reactions and effects (domain/after-the-terminal.ts) abandon a parked attempt at
 * its window's end and send and record voids, as the system. A later `--at` moves
 * its clock past the park window. So the
 * Pay line expects only `payment attempted`, every outcome is read from rows
 * once the runner has run, and no line types an answer. Bill A below is 486 g of Signature mala
 * (RM34.02) and an iced lemon tea (RM3.50), RM37.52 before tax.
 */
const DAY = '2026-11-18';
export const at = (time: string) => `${DAY}T${time}+08:00`;

/** Kiosk u1 builds and locks bill A, then the diner pays by card with buzzer 12 and clip 31, dine in. */
export const billA = [
  ...demoShopSteps(at('09:00:00')),
  ...sampleMenuSteps,
  { line: 'bill-and-receipt start-draft --station u1', expect: 'accepted', capture: { draftId: 'events.0.payload.draftId' } },
  { line: 'bill-and-receipt pick-base --draft-id {draftId} --item-id {baseId} --station u1', expect: 'accepted' },
  { line: 'bill-and-receipt pick-spice --draft-id {draftId} --item-id {spiceId} --station u1', expect: 'accepted' },
  { line: 'bill-and-receipt set-item-count --draft-id {draftId} --item-id {teaId} --count 1 --station u1', expect: 'accepted' },
  { line: 'seam scale feed 486' },
  { line: 'bill-and-receipt weigh-bowl --draft-id {draftId} --station u1', expect: 'accepted', events: ['bowl added'] },
  { line: 'bill-and-receipt review-order --draft-id {draftId} --station u1', expect: 'accepted', events: ['order reviewed'] },
] as const;

/** Buzzer 12, clip 31, dine in: the `service` of every Pay line (`--from service.json`). */
export const tenderFiles = {
  ...sampleItemFiles,
  'service.json': JSON.stringify({ service: { buzzer: 12, clips: [31], dining: 'dine in' } }),
  /** The host's decline (code 05) arriving again for an attempt that already has its answer: a duplicate or stale answer (`--from stale-answer.json`). */
  'stale-answer.json': JSON.stringify({ answer: { outcome: 'declined', decline: { kind: 'host', code: '05' } } }),
};

/** A step run at `time` on the recipe's day: onClock runs the steps after it then too. */
const atTime = <S extends { readonly line: string }>(step: S, time: string): S => ({ ...step, line: `${step.line} --at ${at(time)}` });

/** Pay at 12:05 (bill A's set-up runs at 09:00): the park window and the late answer count from here. */
export const payByCard = atTime({ line: 'bill-and-receipt start-tender-attempt --draft-id {draftId} --rail card --from service.json --station u1', expect: 'accepted', events: ['payment attempted'], capture: { attemptId: 'events.0.payload.attemptId' } } as const, '12:05:00');

export const attempts = (row: Readonly<Record<string, unknown>>) => ({ line: 'bill-and-receipt show tender-attempts --station u1', expect: 'rows', row }) as const;
export const payments = (row: Readonly<Record<string, unknown>>) => ({ line: 'bill-and-receipt show draft-payments --station u1', expect: 'rows', row }) as const;

/** A step 10 minutes and 30 s after the Pay line, past its park window (12:15:00). */
export const afterTheWindow = <S extends { readonly line: string }>(step: S): S => atTime(step, '12:15:30');

export const cardApproved = recipe('a diner pays by card and the bill is issued with the terminal references, buzzer 12 on it', {
  intent: 'At KM Test, kiosk u1: bill A, buzzer 12, card; the terminal emulator approves exactly what was asked. The attempt is written before the charge, the approval confirms it, and the bill is issued in the same append with receipt A-20261118-0001, the card type and last 4 only. It proves the payment: the printed receipt and the kitchen ticket are not checked here.',
  journey: 'bill-and-receipt.card-approved',
  files: tenderFiles,
  steps: onClock(at('12:05:00'), [
    ...billA,
    { line: 'seam card-terminal arm approve' },
    payByCard,
    attempts({ attemptId: '{attemptId}', rail: 'card', state: 'confirmed' }),
    payments({ draftId: '{draftId}', holding: null, attempts: 1, bill: { receiptNumber: 'A-20261118-0001' } }),
  ]),
});

const payByQr = { line: 'bill-and-receipt start-tender-attempt --draft-id {draftId} --rail qr --from service.json --station u1', expect: 'accepted', events: ['payment attempted'], capture: { attemptId: 'events.0.payload.attemptId' } } as const;

export const qrPaid = recipe("a diner pays by the terminal's QR with their wallet and the bill is issued naming the wallet", {
  intent: "At KM Test, kiosk u1: bill A, buzzer 12, QR. The terminal shows its QR and a Touch 'n Go wallet pays it: the answer names the wallet and its reference, with no approval code, and the bill is issued as for card, paid by a wallet.",
  journey: 'bill-and-receipt.qr-paid',
  files: tenderFiles,
  steps: onClock(at('12:05:00'), [
    ...billA,
    { line: 'seam card-terminal arm wallet-approve' },
    payByQr,
    attempts({ attemptId: '{attemptId}', rail: 'qr', state: 'confirmed', payer: { kind: 'wallet', walletName: 'TNGWALLET' } }),
    payments({ draftId: '{draftId}', holding: null, attempts: 1, bill: { receiptNumber: 'A-20261118-0001' } }),
  ]),
});

export const cardDeclined = recipe('a declined card leaves the order open with its buzzer; the diner tries again and pays', {
  intent: 'Bill A on u1: the host declines (code 05), so the draft stays open, weight locked, buzzer 12 held and no bill; nothing presented at the terminal is a second failed payment that leaves it open too; the third attempt on the same draft is approved and makes the one bill.',
  journey: 'bill-and-receipt.card-declined',
  files: tenderFiles,
  steps: onClock(at('12:05:00'), [
    ...billA,
    { line: 'seam card-terminal arm decline' },
    payByCard,
    attempts({ attemptId: '{attemptId}', state: 'declined' }),
    payments({ draftId: '{draftId}', holding: null, failedPayments: 1, bill: null }),
    { line: 'seam card-terminal arm card-not-presented' },
    payByCard,
    attempts({ attemptId: '{attemptId}', state: 'declined' }),
    payments({ draftId: '{draftId}', holding: null, failedPayments: 2, attempts: 2, bill: null }),
    { line: 'seam card-terminal arm approve' },
    payByCard,
    attempts({ attemptId: '{attemptId}', state: 'confirmed' }),
    payments({ draftId: '{draftId}', holding: null, attempts: 3, bill: { receiptNumber: 'A-20261118-0001' } }),
  ]),
});

export const failedPaymentsEndOrder = recipe('three failed payments end the order with no bill, and the manager is alerted', {
  intent: "Bill A on u1, buzzer 12: the host declines a card, the terminal ends a QR sale with nothing presented, then the host declines a card again. The first two leave the draft open with one and two failed payments; the third is the draft's last (endsOrder), so the same append ends the draft payment not completed with no bill, the attempt reads as the order it ended (the manager's payment alert), and a fourth Pay is refused draft ended.",
  journey: 'bill-and-receipt.failed-payments-end-order',
  files: tenderFiles,
  steps: onClock(at('12:05:00'), [
    ...billA,
    { line: 'seam card-terminal arm decline' },
    payByCard,
    attempts({ attemptId: '{attemptId}', state: 'declined', orderEndedAt: null }),
    payments({ draftId: '{draftId}', holding: null, failedPayments: 1, bill: null }),
    { line: 'seam card-terminal arm card-not-presented' },
    payByQr,
    attempts({ attemptId: '{attemptId}', state: 'declined', declined: 'nothing presented', orderEndedAt: null }),
    payments({ draftId: '{draftId}', holding: null, failedPayments: 2, attempts: 2, bill: null }),
    { line: 'seam card-terminal arm decline' },
    payByCard,
    attempts({ attemptId: '{attemptId}', state: 'declined', orderEndedAt: at('12:05:00'), orderEndedAfter: 3 }),
    payments({ draftId: '{draftId}', holding: null, failedPayments: 3, attempts: 3, bill: null }),
    { line: 'bill-and-receipt show drafts --station u1', expect: 'rows', row: { status: 'ended', ended: 'payment not completed' } },
    { line: 'bill-and-receipt start-tender-attempt --draft-id {draftId} --rail card --from service.json --station u1', expect: { refused: 'draft ended' } },
  ]),
});

export const failedPaymentLimit = recipe("an outlet's failed payment limit set in the cloud reaches its kiosk, and the order ends at it", {
  intent: "At KM Test a manager sets the failed payment limit to 2 in the cloud; kiosk u1 syncs and shows it, and each attempt carries the limit in force. Bill A on u1: the host declines a card, then the terminal ends a QR sale with nothing presented. The second failed payment is the draft's last: the same append ends the draft payment not completed with no bill.",
  journey: 'bill-and-receipt.failed-payments-end-order',
  files: tenderFiles,
  steps: onClock(at('12:05:00'), [
    ...billA,
    { line: 'bill-and-receipt set-failed-payment-limit --outlet-id {outletId} --limit 2', expect: 'accepted', events: ['failed payment limit set'] },
    { line: 'bill-and-receipt show failed-payment-limits --station u1', expect: 'rows', row: { limit: 2 } },
    { line: 'seam card-terminal arm decline' },
    payByCard,
    attempts({ attemptId: '{attemptId}', state: 'declined', failedPaymentLimit: 2, orderEndedAt: null }),
    payments({ draftId: '{draftId}', holding: null, failedPayments: 1, bill: null }),
    { line: 'seam card-terminal arm card-not-presented' },
    payByQr,
    attempts({ attemptId: '{attemptId}', state: 'declined', declined: 'nothing presented', failedPaymentLimit: 2, orderEndedAt: at('12:05:00'), orderEndedAfter: 2 }),
    { line: 'bill-and-receipt show drafts --station u1', expect: 'rows', row: { status: 'ended', ended: 'payment not completed' } },
  ]),
});

/** KM Test's outlet manager, and a second outlet of the group that is not theirs. */
const KM_MANAGER = '01a20000-0000-7000-8000-00000000f001';
const asKmManager = `--as staff:${KM_MANAGER}`;

export const failedPaymentLimitByOutlet = recipe("an outlet manager sets their own outlet's failed payment limit, never another outlet's", {
  intent: "KM Test's outlet manager sets KM Test's failed payment limit to 4 (staff-roles: the owner or the outlet's manager). Setting Outlet B's, an outlet of the same group that is not theirs, is refused outside your outlets with no event. Reading the limits they see KM Test's row only, and still none of Outlet B's once the owner sets it; the owner sees it.",
  journey: 'bill-and-receipt.failed-payments-end-order',
  steps: onClock(at('12:05:00'), [
    ...demoShopSteps(at('12:00:00')),
    { line: `${organisation.name} ${cliName(SetOutlet.kind)} --brand-id {brandId} --name "Outlet B" --reporting-hour 0 --trading test`, expect: 'accepted', capture: { outletB: 'events.0.payload.outletId' } },
    outletManagerStep(KM_MANAGER),
    { line: `bill-and-receipt set-failed-payment-limit --outlet-id {outletId} --limit 4 ${asKmManager}`, expect: 'accepted', events: ['failed payment limit set'] },
    { line: `bill-and-receipt set-failed-payment-limit --outlet-id {outletB} --limit 2 ${asKmManager}`, expect: { refused: 'outside your outlets' } },
    { line: `bill-and-receipt show failed-payment-limits ${asKmManager}`, expect: 'rows', row: { outletId: '{outletId}', limit: 4 }, noRow: { outletId: '{outletB}' } },
    { line: 'bill-and-receipt set-failed-payment-limit --outlet-id {outletB} --limit 2', expect: 'accepted', events: ['failed payment limit set'] },
    { line: `bill-and-receipt show failed-payment-limits ${asKmManager}`, expect: 'rows', noRow: { outletId: '{outletB}' } },
    { line: 'bill-and-receipt show failed-payment-limits', expect: 'rows', row: { outletId: '{outletB}', limit: 2 } },
  ]),
});

export const neverChargeTwice = recipe('no second sale goes to the terminal while an attempt is open', {
  intent: 'Bill A on u1 with the terminal silent (timeout): while the attempt is open, a second Pay on the same draft is refused attempt open; an answer typed at the kiosk is refused (actor not allowed, G71); a second answer from the kiosk tender runtime, the attempt already parked on its first, binds to nothing (attempt closed), and the attempt stays parked with no bill.',
  journey: 'bill-and-receipt.never-charge-twice',
  files: tenderFiles,
  steps: onClock(at('12:05:00'), [
    ...billA,
    { line: 'seam card-terminal arm timeout' },
    payByCard,
    { line: 'bill-and-receipt start-tender-attempt --draft-id {draftId} --rail card --from service.json --station u1', expect: { refused: 'attempt open' } },
    attempts({ attemptId: '{attemptId}', state: 'parked' }),
    { line: 'bill-and-receipt record-rail-answer --attempt-id {attemptId} --from stale-answer.json --station u1', expect: { refused: 'actor not allowed' } },
    { line: 'bill-and-receipt record-rail-answer --attempt-id {attemptId} --from stale-answer.json --station u1 --as system:tender-runtime', expect: { refused: 'attempt closed' } },
    attempts({ attemptId: '{attemptId}', state: 'parked' }),
    payments({ draftId: '{draftId}', holding: { attemptId: '{attemptId}', state: 'parked' }, failedPayments: 0, attempts: 1, bill: null }),
  ]),
});

export const unresolvedPark = recipe('a card that never answers parks with its buzzer, and the system abandons it after 10 minutes', {
  intent: 'Bill A on u1 at 12:05 with the terminal silent: at the rail timeout one resolve hears nothing, so the attempt parks holding buzzer 12, nothing prints and u1 takes the next diner; at 12:15 the system abandons it, the draft ends payment not completed and the buzzer is free. No bill.',
  journey: 'bill-and-receipt.unresolved-park',
  files: tenderFiles,
  steps: onClock(at('12:05:00'), [
    ...billA,
    { line: 'seam card-terminal arm timeout' },
    payByCard,
    attempts({ attemptId: '{attemptId}', state: 'parked' }),
    { line: 'bill-and-receipt start-draft --station u1', expect: 'accepted' },
    // 10 minutes on, past the park window: this line and the ones after it run at 12:15:30.
    afterTheWindow(attempts({ attemptId: '{attemptId}', state: 'abandoned' })),
    payments({ draftId: '{draftId}', holding: null, bill: null }),
  ]),
});

export const wrongApprovalVoided = recipe('an approval for another amount is declined, its void is sent and staff finish it at the terminal', {
  intent: 'Bill A on u1: the terminal approves RM0.15 less than asked. The kiosk records a decline (partial approval) with the approval facts and sends its void by the terminal invoice, alerting staff, who finish it at the terminal (host, then OK: `feed void-confirmed`), so the void is recorded voided; the draft stays open for another try.',
  journey: 'bill-and-receipt.wrong-approval-voided',
  files: tenderFiles,
  steps: onClock(at('12:05:00'), [
    ...billA,
    { line: 'seam card-terminal arm amount-differs' },
    { line: 'seam card-terminal feed void-confirmed' },
    payByCard,
    attempts({ attemptId: '{attemptId}', state: 'declined', void: 'voided' }),
    payments({ draftId: '{draftId}', holding: null, bill: null }),
  ]),
});

export const lateAnswerVoided = recipe('an approval heard after the payment was abandoned is recorded, never a bill, and its void nobody finishes stays owed', {
  intent: 'Bill A on u1 parks at 12:05 and is abandoned at 12:15; then the terminal finally approves (the emulator holds the approval until `feed late`). The kiosk records the late answer and sends its void by the terminal invoice, alerting staff; nobody finishes it at the terminal, so it ends not done, stays owed and the manager is alerted: no bill, no receipt number, buzzer 12 stays free.',
  journey: 'bill-and-receipt.late-answer-voided',
  files: tenderFiles,
  steps: onClock(at('12:05:00'), [
    ...billA,
    { line: 'seam card-terminal arm late-answer-after-abandon' },
    payByCard,
    attempts({ attemptId: '{attemptId}', state: 'parked' }),
    // 10 minutes on, past the park window: this line and the ones after it run at 12:15:30.
    afterTheWindow(attempts({ attemptId: '{attemptId}', state: 'abandoned', void: 'none' })),
    { line: 'seam card-terminal feed late' },
    // The kiosk's next turn hears the approval and records it late; the turn after sends its void, which nobody finishes.
    attempts({ attemptId: '{attemptId}', state: 'abandoned', approvedGross: 3750 }),
    attempts({ attemptId: '{attemptId}', state: 'abandoned', void: 'not done' }),
    payments({ draftId: '{draftId}', bill: null }),
  ]),
});

export const abandonedAlertsManager = recipe('an abandoned card payment the terminal cannot void alerts the manager, and nobody can record its outcome', {
  intent: "Bill A on u1 parks and is abandoned after 10 minutes: the attempt ends abandoned with no void, since nothing can void it (the terminal invoice came only in the lost answer), and no command lets a person type its outcome. A manager resolves it only with a terminal check, what the terminal itself shows (the recipes below).",
  journey: 'bill-and-receipt.abandoned-alerts-manager',
  files: tenderFiles,
  steps: onClock(at('12:05:00'), [
    ...billA,
    { line: 'seam card-terminal arm timeout' },
    payByCard,
    attempts({ attemptId: '{attemptId}', state: 'parked' }),
    // 10 minutes on, past the park window: this line and the ones after it run at 12:15:30.
    afterTheWindow(attempts({ attemptId: '{attemptId}', state: 'abandoned', void: 'none' })),
    { line: 'bill-and-receipt abandon-attempt --attempt-id {attemptId} --station u1', expect: { refused: 'actor not allowed' } },
  ]),
});

/** What the manager reads off the terminal (its receipt, transaction history or batch report): never an amount. */
const checkFiles = {
  ...tenderFiles,
  'approved.json': JSON.stringify({ finding: { outcome: 'approved', paidBy: 'card', terminalInvoice: '000004', approvalCode: '770926', seenOn: 'receipt' } }),
  'voided-by-hand.json': JSON.stringify({ finding: { outcome: 'voided by hand', terminalInvoice: '000004', seenOn: 'receipt' } }),
};

/** The manager's terminal check in the command center, for u1's attempt (`--from` the finding they read off the terminal). */
const recordCheck = (file: string) => ({ line: `bill-and-receipt record-terminal-check --outlet-id {outletId} --station-id u1 --attempt-id {attemptId} --from ${file}`, expect: 'accepted', events: ['terminal check recorded'] }) as const;

export const terminalCheckSettles = recipe("a manager's terminal check resolves a parked card payment from the terminal's receipt: approved, the bill is issued for the amount asked", {
  intent: "Bill A on u1 parks at 12:05 with the terminal silent. At 12:08 the manager reads the sale off the terminal's receipt and records it as a terminal check in the command center: approved, by card, with the terminal's invoice 000004 and approval code 770926, and no amount. u1 takes the terminal check on its next sync and its tender runtime applies it: the attempt is confirmed from the terminal's own record (the manager, the receipt as evidence), the bill is issued for RM37.50 with receipt A-20261118-0001, and the park and the terminal's hold end. Nothing is sent to the terminal again.",
  journey: 'bill-and-receipt.terminal-check-settles',
  files: checkFiles,
  steps: onClock(at('12:05:00'), [
    ...billA,
    { line: 'seam card-terminal arm timeout' },
    payByCard,
    attempts({ attemptId: '{attemptId}', state: 'parked' }),
    atTime(recordCheck('approved.json'), '12:08:00'),
    attempts({ attemptId: '{attemptId}', state: 'confirmed', terminalInvoice: '000004', approvedGross: 3750, terminalCheck: { finding: 'approved', seenOn: 'receipt' } }),
    payments({ draftId: '{draftId}', holding: null, bill: { receiptNumber: 'A-20261118-0001', collected: 3750 } }),
    { line: 'bill-and-receipt show payment-follow-ups --station u1', expect: 'rows', row: { stationId: 'u1', parked: [] } },
  ]),
});

export const chargedNoOrderVoidedByHand = recipe('an abandoned card payment the terminal shows charged stays owed to the diner until staff void it at the terminal and the manager records it', {
  intent: "Bill A on u1 parks at 12:05 and is abandoned at 12:15 (check the terminal). The manager finds the sale on the terminal's receipt and records a terminal check: approved, invoice 000004. The kiosk records it with no bill and no void of its own (it never voids on an invoice a person typed): the attempt stays owed to the diner. Staff void it on the terminal, which shows the sale first, and the manager records the void done by hand on the same invoice: the attempt is voided by hand and nothing more is owed.",
  files: checkFiles,
  steps: onClock(at('12:05:00'), [
    ...billA,
    { line: 'seam card-terminal arm timeout' },
    payByCard,
    afterTheWindow(attempts({ attemptId: '{attemptId}', state: 'abandoned', void: 'none', terminalInvoice: null })),
    recordCheck('approved.json'),
    attempts({ attemptId: '{attemptId}', state: 'abandoned', void: 'none', terminalInvoice: '000004', approvedGross: 3750, terminalCheck: { finding: 'approved' } }),
    recordCheck('voided-by-hand.json'),
    attempts({ attemptId: '{attemptId}', state: 'abandoned', void: 'voided by hand', terminalCheck: { finding: 'voided by hand' } }),
    payments({ draftId: '{draftId}', bill: null }),
  ]),
});

/** Bill A on u1 with kiosk u2 bound to Outlet B instead of KM Test: u2 then builds bill A as u1 does and the diner pays by card at 12:05, with the terminal as armed. */
const outletBAttempt = [
  { line: `${organisation.name} ${cliName(SetOutlet.kind)} --brand-id {brandId} --name "Outlet B" --reporting-hour 0 --trading test`, expect: 'accepted', capture: { outletB: 'events.0.payload.outletId' } },
  { line: `${organisation.name} ${cliName(BindStation.kind)} --station-id u2 --outlet-id {outletB} --name "u2" --role unattended --station-code B --token payment-alerts-recipe-station-token-u2`, expect: 'accepted', events: [StationBound.kind] },
  { line: 'bill-and-receipt start-draft --station u2', expect: 'accepted', capture: { draftB: 'events.0.payload.draftId' } },
  { line: 'bill-and-receipt pick-base --draft-id {draftB} --item-id {baseId} --station u2', expect: 'accepted' },
  { line: 'bill-and-receipt pick-spice --draft-id {draftB} --item-id {spiceId} --station u2', expect: 'accepted' },
  { line: 'seam scale feed 486' },
  { line: 'bill-and-receipt weigh-bowl --draft-id {draftB} --station u2', expect: 'accepted', events: ['bowl added'] },
  { line: 'bill-and-receipt review-order --draft-id {draftB} --station u2', expect: 'accepted', events: ['order reviewed'] },
  atTime({ line: 'bill-and-receipt start-tender-attempt --draft-id {draftB} --rail card --from service.json --station u2', expect: 'accepted', events: ['payment attempted'], capture: { attemptB: 'events.0.payload.attemptId' } } as const, '12:05:00'),
] as const;

const abandonedAlertsOutletManager = recipe("an abandoned card payment alerts its outlet's manager, who resolves it with a terminal check and never sees another outlet's payments", {
  intent: "Bill A on KM Test's kiosk u1 parks and is abandoned after 10 minutes; Outlet B's kiosk u2 parks and abandons one too. KM Test's outlet manager reads the uploaded payments (what Payment alerts shows): KM Test's abandoned one, by its outlet, and none of Outlet B's, which the owner still sees. No command lets them type its outcome: abandon attempt is refused them. They record a terminal check for KM Test's: accepted, and u1 applies it. A terminal check for Outlet B's payment is refused outside your outlets, and one naming KM Test with Outlet B's kiosk is refused unknown station.",
  journey: 'bill-and-receipt.abandoned-alerts-manager',
  files: checkFiles,
  steps: onClock(at('12:05:00'), [
    ...billA.filter((step) => !step.line.includes('--station-id u2 ')),
    { line: 'seam card-terminal arm timeout' },
    payByCard,
    ...outletBAttempt,
    outletManagerStep(KM_MANAGER),
    afterTheWindow(attempts({ attemptId: '{attemptId}', state: 'abandoned', void: 'none' })),
    { line: 'bill-and-receipt show tender-attempts --station u2', expect: 'rows', row: { attemptId: '{attemptB}', state: 'abandoned' } },
    { line: `bill-and-receipt show tender-attempts ${asKmManager}`, expect: 'rows', row: { attemptId: '{attemptId}', outletId: '{outletId}', state: 'abandoned' }, noRow: { outletId: '{outletB}' } },
    { line: `bill-and-receipt show tender-attempts ${asKmManager}`, expect: 'rows', noRow: { attemptId: '{attemptB}' } },
    { line: `bill-and-receipt abandon-attempt --attempt-id {attemptId} ${asKmManager}`, expect: 'not allowed' },
    { line: 'bill-and-receipt show tender-attempts', expect: 'rows', row: { attemptId: '{attemptB}', outletId: '{outletB}', state: 'abandoned' } },
    { line: `bill-and-receipt record-terminal-check --outlet-id {outletB} --station-id u2 --attempt-id {attemptB} --from approved.json ${asKmManager}`, expect: { refused: 'outside your outlets' } },
    { line: `bill-and-receipt record-terminal-check --outlet-id {outletId} --station-id u2 --attempt-id {attemptB} --from approved.json ${asKmManager}`, expect: { refused: 'unknown station' } },
    { line: `bill-and-receipt record-terminal-check --outlet-id {outletId} --station-id u1 --attempt-id {attemptId} --from approved.json ${asKmManager}`, expect: 'accepted', events: ['terminal check recorded'] },
    attempts({ attemptId: '{attemptId}', state: 'abandoned', terminalInvoice: '000004', terminalCheck: { manager: KM_MANAGER, finding: 'approved' } }),
    { line: 'bill-and-receipt show tender-attempts --station u2', expect: 'rows', row: { attemptId: '{attemptB}', state: 'abandoned', terminalCheck: null } },
  ]),
});

const B_MANAGER = '01a20000-0000-7000-8000-00000000f002';

const attemptTakenFromAnotherOutlet = recipe("a payment stays with the outlet and kiosk that started it: another outlet's kiosk that reuses its attempt id takes nothing of it", {
  intent: "Bill A on KM Test's kiosk u1 parks when the terminal times out. Outlet B's kiosk u2 then starts its own card payment under u1's command id, so under the same attempt id, and parks and abandons it too. The cloud keeps the attempt KM Test's and u1's: Outlet B's manager reads nothing of it, and u1's abandonment and the terminal check KM Test's manager records, which u1 applies, still land on it.",
  files: checkFiles,
  steps: onClock(at('12:05:00'), [
    ...billA.filter((step) => !step.line.includes('--station-id u2 ')),
    { line: 'seam card-terminal arm timeout' },
    payByCard,
    ...outletBAttempt.map((step) => (step.line.includes('start-tender-attempt') ? { ...step, line: `${step.line} --command-id {attemptId}` } : step)),
    outletManagerStep(KM_MANAGER),
    outletManagerStep(B_MANAGER, 'outletB'),
    afterTheWindow(attempts({ attemptId: '{attemptId}', state: 'abandoned', void: 'none' })),
    { line: 'bill-and-receipt show tender-attempts --station u2', expect: 'rows', row: { attemptId: '{attemptId}', stationId: 'u2', state: 'abandoned' } },
    { line: `bill-and-receipt show tender-attempts --as staff:${B_MANAGER}`, expect: 'rows', noRow: { attemptId: '{attemptId}' } },
    { line: 'bill-and-receipt show tender-attempts', expect: 'rows', row: { attemptId: '{attemptId}', outletId: '{outletId}', stationId: 'u1', state: 'abandoned' }, noRow: { stationId: 'u2' } },
    { line: `bill-and-receipt record-terminal-check --outlet-id {outletId} --station-id u1 --attempt-id {attemptId} --from approved.json ${asKmManager}`, expect: 'accepted', events: ['terminal check recorded'] },
    attempts({ attemptId: '{attemptId}', state: 'abandoned', terminalCheck: { manager: KM_MANAGER, finding: 'approved' } }),
    { line: `bill-and-receipt show tender-attempts ${asKmManager}`, expect: 'rows', row: { attemptId: '{attemptId}', outletId: '{outletId}', stationId: 'u1', state: 'abandoned', terminalInvoice: '000004', terminalCheck: { manager: KM_MANAGER, finding: 'approved' } } },
    { line: `bill-and-receipt show tender-attempts --as staff:${B_MANAGER}`, expect: 'rows', noRow: { attemptId: '{attemptId}' } },
  ]),
});

export const cardDataNeverStored = recipe('no event, row or receipt holds a card number, an expiry or a cardholder name', {
  intent: 'Bill A on u1 approved by card: the confirmed payment holds the card as its type, card name and last 4 only, and the schema has no field for the first six digits, the expiry, the full number or the cardholder name (T17).',
  journey: 'bill-and-receipt.card-data-never-stored',
  files: tenderFiles,
  steps: onClock(at('12:05:00'), [
    ...billA,
    { line: 'seam card-terminal arm approve' },
    payByCard,
    attempts({ attemptId: '{attemptId}', state: 'confirmed', payer: { kind: 'card', scheme: 'visa', last4: '4242' } }),
    payments({ draftId: '{draftId}', holding: null, bill: { receiptNumber: 'A-20261118-0001' } }),
  ]),
});

/**
 * Steps another feature's recipe starts with: on kiosk u1, bill A with two
 * white rice added after its 486 g bowl, then a 380 g bowl of collagen soup,
 * which offers no spice, paid by card at 12:05 (the terminal emulator
 * approves), so the bill is issued with receipt A-20261118-0001, buzzer 12,
 * clips 31 and 32, dine in. Read with `paidOrderFiles`; the lines stay here,
 * the feature that owns them (F04).
 */
export const paidOrderFiles = { ...tenderFiles, ...noSpiceBaseFiles, 'service.json': JSON.stringify({ service: { buzzer: 12, clips: [31, 32], dining: 'dine in' } }) };
export const paidOrderSteps = onClock(at('12:05:00'), [
  ...billA.slice(0, -1),
  { line: 'bill-and-receipt set-item-count --draft-id {draftId} --item-id {riceId} --count 2 --station u1', expect: 'accepted' },
  ...noSpiceBaseStep,
  { line: 'seam scale feed 0' },
  { line: 'bill-and-receipt pick-base --draft-id {draftId} --item-id {collagenId} --station u1', expect: 'accepted' },
  { line: 'seam scale feed 380' },
  { line: 'bill-and-receipt weigh-bowl --draft-id {draftId} --station u1', expect: 'accepted', events: ['bowl added'] },
  { line: 'seam scale feed 0' },
  ...billA.slice(-1),
  { line: 'seam card-terminal arm approve' },
  payByCard,
  payments({ draftId: '{draftId}', holding: null, bill: { receiptNumber: 'A-20261118-0001' } }),
]);

/** Buzzer 12, no clip (the order has no bowl), takeaway: `--from drinks-service.json`. */
const drinksOnlyFiles = { ...tenderFiles, 'drinks-service.json': JSON.stringify({ service: { buzzer: 12, clips: [], dining: 'takeaway' } }) };

export const orderWithoutABowl = recipe('an outlet that allows orders without a bowl takes a snack and two teas with no bowl, pays them by card and sends them to the kitchen', {
  intent: "At KM Test, kiosk u1: a diner adds a white rice (RM1.50) and two iced lemon teas (RM7.00) and no bowl. With the outlet's setting off, Review is refused for want of a bowl. A manager allows orders without a bowl in the cloud; u1 syncs and shows it, and the same order now reviews, is paid by card with buzzer 12 and no clip, and is issued as a bill with no weighed line. The kiosk sends it to the kitchen by itself: kds-1 shows buzzer 12, takeaway, no bowl, the rice as a snack and the two teas.",
  journey: 'bill-and-receipt.order-without-a-bowl',
  files: drinksOnlyFiles,
  steps: onClock(at('12:05:00'), [
    ...demoShopSteps(at('09:00:00')),
    ...sampleMenuSteps,
    { line: 'bill-and-receipt start-draft --station u1', expect: 'accepted', capture: { draftId: 'events.0.payload.draftId' } },
    { line: 'bill-and-receipt set-item-count --draft-id {draftId} --item-id {riceId} --count 1 --station u1', expect: 'accepted', events: ['line added'] },
    { line: 'bill-and-receipt set-item-count --draft-id {draftId} --item-id {teaId} --count 2 --station u1', expect: 'accepted', events: ['line added'] },
    { line: 'bill-and-receipt review-order --draft-id {draftId} --station u1', expect: { refused: 'no bowl on the order' } },
    { line: 'bill-and-receipt set-orders-without-a-bowl --outlet-id {outletId} --allowed', expect: 'accepted', events: ['orders without a bowl set'] },
    { line: 'bill-and-receipt show orders-without-a-bowl --station u1', expect: 'rows', row: { allowed: true } },
    { line: 'bill-and-receipt review-order --draft-id {draftId} --station u1', expect: 'accepted', events: ['order reviewed'] },
    { line: 'bill-and-receipt show drafts --station u1', expect: 'rows', row: { status: 'locked', bowls: [], subtotal: 850 } },
    { line: 'seam card-terminal arm approve' },
    atTime({ line: 'bill-and-receipt start-tender-attempt --draft-id {draftId} --rail card --from drinks-service.json --station u1', expect: 'accepted', events: ['payment attempted'], capture: { attemptId: 'events.0.payload.attemptId' } } as const, '12:05:00'),
    payments({ draftId: '{draftId}', holding: null, bill: { receiptNumber: 'A-20261118-0001' } }),
    { line: `${kitchen.name} show ${kdsTicket.name} --station kds-1 --at ${at('12:05:02')}`, expect: 'rows', row: { kiosk: 'u1', callNumber: 12, dining: 'takeaway', state: 'open', bowls: [], snacks: [{ position: 1, item: '{riceId}', count: 1 }], drinks: [{ position: 1, item: '{teaId}', count: 2 }] } },
  ]),
});

export const tenderRecipes = [cardApproved, qrPaid, cardDeclined, failedPaymentsEndOrder, failedPaymentLimit, failedPaymentLimitByOutlet, neverChargeTwice, unresolvedPark, wrongApprovalVoided, lateAnswerVoided, abandonedAlertsManager, abandonedAlertsOutletManager, attemptTakenFromAnotherOutlet, terminalCheckSettles, chargedNoOrderVoidedByHand, cardDataNeverStored, orderWithoutABowl] as const;
