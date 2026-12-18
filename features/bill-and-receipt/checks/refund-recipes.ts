import { cliName } from '@makan/contracts';
import { onClock, recipe } from '@makan/cli/kit';
import { outletManagerStep } from '../../organisation/checks/index.ts';
import { SetOutlet, feature as organisation } from '../../organisation/domain/index.ts';
import { at, billA, payByCard, tenderFiles } from './tender-recipes.ts';

const refundFiles = {
  ...tenderFiles,
  'tea-at-terminal.json': JSON.stringify({ lines: [{ lineId: '{teaLine}', quantity: 1 }], madeAt: { at: 'terminal', terminalInvoice: '000123' } }),
  'bowl-at-acquirer-site.json': JSON.stringify({ lines: [{ lineId: '{bowlLine}', quantity: 486 }], madeAt: { at: 'acquirer site', reference: 'RF-20261118-7' } }),
  'part-of-bowl.json': JSON.stringify({ lines: [{ lineId: '{bowlLine}', quantity: 200 }], madeAt: { at: 'terminal', terminalInvoice: '000124' } }),
  'more-than-bowl.json': JSON.stringify({ lines: [{ lineId: '{bowlLine}', quantity: 487 }], madeAt: { at: 'terminal', terminalInvoice: '000124' } }),
};

const refundLine = (file: string, reason: string, as = '') => `bill-and-receipt record-refund --outlet-id {outletId} --bill-id {billId} --reason "${reason}" --from ${file} --at ${at('15:00:00')}${as}`;

const paidBillA = [
  ...billA,
  { line: 'seam card-terminal arm approve' },
  payByCard,
  { line: 'bill-and-receipt show draft-payments --station u1', expect: 'rows', row: { draftId: '{draftId}', bill: { receiptNumber: 'A-20261118-0001', collected: 3750 } } },
  {
    line: 'bill-and-receipt show bill-refunds --receipt-number A-20261118-0001',
    expect: 'rows',
    row: { outletId: '{outletId}', receiptNumber: 'A-20261118-0001', collected: 3750, refunded: 0, lines: [{ kind: 'weighed', quantity: 486, value: 3402 }, { kind: 'count', quantity: 1, value: 350 }], refunds: [] },
    capture: { billId: 'rows.0.billId', bowlLine: 'rows.0.lines.0.lineId', teaLine: 'rows.0.lines.1.lineId' },
  },
] as const;

const refundBillStands = recipe('a manager records two refunds of a card bill, never past what it collected, and the bill stands', {
  intent:
    "Bill A on u1, paid by card: RM37.50 collected. The owner records the iced lemon tea refunded on the terminal (RM3.50, from the bill), then the bowl refunded in the acquirer's site: it is the bill's last line, so it takes what is left, RM34.00, and the refunds add up to exactly what the bill collected. Refunding the tea again is refused. Each refund points at the bill with its lines, reason and reference; the bill, its receipt number and its figures stand, at the kiosk and in the cloud.",
  journey: 'bill-and-receipt.refund-bill-stands',
  files: refundFiles,
  steps: onClock(at('12:05:00'), [
    ...paidBillA,
    { line: refundLine('tea-at-terminal.json', 'Wrong order served'), expect: 'accepted', events: ['refund recorded'] },
    { line: refundLine('bowl-at-acquirer-site.json', 'Food quality'), expect: 'accepted', events: ['refund recorded'] },
    { line: refundLine('tea-at-terminal.json', 'Wrong order served'), expect: { refused: 'line already refunded' } },
    {
      line: 'bill-and-receipt show bill-refunds --receipt-number A-20261118-0001',
      expect: 'rows',
      row: {
        billId: '{billId}',
        collected: 3750,
        refunded: 3750,
        refunds: [
          { amount: 350, lines: [{ lineId: '{teaLine}', quantity: 1, amount: 350 }], reason: 'Wrong order served', madeAt: { at: 'terminal', terminalInvoice: '000123' } },
          { amount: 3400, lines: [{ lineId: '{bowlLine}', quantity: 486, amount: 3402 }], reason: 'Food quality', madeAt: { at: 'acquirer site', reference: 'RF-20261118-7' } },
        ],
      },
    },
    { line: 'bill-and-receipt show draft-payments --station u1', expect: 'rows', row: { draftId: '{draftId}', bill: { billId: '{billId}', receiptNumber: 'A-20261118-0001', collected: 3750 } } },
    { line: 'bill-and-receipt show draft-payments', expect: 'rows', row: { draftId: '{draftId}', bill: { billId: '{billId}', receiptNumber: 'A-20261118-0001', collected: 3750 } } },
  ]),
});

const KM_MANAGER = '01a20000-0000-7000-8000-00000000f011';
const B_MANAGER = '01a20000-0000-7000-8000-00000000f012';

const refundManagerNamed = recipe("an outlet manager refunds with a reason from the group's refund reason list, recorded under their name; another outlet's manager is refused", {
  intent:
    "The owner sets the group's refund reason list to Cold food, Wrong bowl and Long wait (a list naming Cold food twice is refused). On bill A, paid by card at KM Test, KM Test's outlet manager records the tea refunded on the terminal: a reason the list no longer holds (Wrong order served, from the default list) is refused, Cold food is recorded, with no second approver, under their staff id. Outlet B's manager is refused the same refund (outside your outlets) and reads none of KM Test's bills.",
  journey: 'bill-and-receipt.refund-manager-named',
  files: refundFiles,
  steps: onClock(at('12:05:00'), [
    ...paidBillA,
    { line: `${organisation.name} ${cliName(SetOutlet.kind)} --brand-id {brandId} --name "Outlet B" --reporting-hour 0 --trading test`, expect: 'accepted', capture: { outletB: 'events.0.payload.outletId' } },
    outletManagerStep(KM_MANAGER),
    outletManagerStep(B_MANAGER, 'outletB'),
    { line: 'bill-and-receipt set-refund-reasons --reasons "Cold food,Wrong bowl,cold  food"', expect: { refused: 'refund reason named twice' } },
    { line: 'bill-and-receipt set-refund-reasons --reasons "Cold food,Wrong bowl,Long wait"', expect: 'accepted', events: ['refund reasons set'] },
    { line: `bill-and-receipt show refund-reasons --as staff:${KM_MANAGER}`, expect: 'rows', row: { reasons: ['Cold food', 'Wrong bowl', 'Long wait'] } },
    { line: refundLine('tea-at-terminal.json', 'Wrong order served', ` --as staff:${KM_MANAGER}`), expect: { refused: 'unknown refund reason' } },
    { line: refundLine('tea-at-terminal.json', 'Cold food', ` --as staff:${B_MANAGER}`), expect: { refused: 'outside your outlets' } },
    { line: refundLine('tea-at-terminal.json', 'Cold food', ` --as staff:${KM_MANAGER}`), expect: 'accepted', events: ['refund recorded'] },
    { line: `bill-and-receipt show bill-refunds --as staff:${KM_MANAGER}`, expect: 'rows', row: { billId: '{billId}', refunded: 350, refunds: [{ amount: 350, reason: 'Cold food', manager: KM_MANAGER }] } },
    { line: `bill-and-receipt show bill-refunds --as staff:${B_MANAGER}`, expect: 'rows', noRow: { billId: '{billId}' } },
  ]),
});

const refundWeighedLineWhole = recipe('a weighed bowl is refunded whole at its figures on the bill; part of its weight is refused', {
  intent:
    "Bill A on u1, paid by card: its bowl weighed 486 g, RM34.02 on the bill. Refunding 200 g of it is refused, and so is 487 g: a bowl is refunded whole or not at all. Refunding all 486 g records RM34.02, the bowl's own figure on the bill, and the bowl's line shows it refunded; refunding it again is refused.",
  journey: 'bill-and-receipt.refund-weighed-line-whole',
  files: refundFiles,
  steps: onClock(at('12:05:00'), [
    ...paidBillA,
    { line: refundLine('part-of-bowl.json', 'Food quality'), expect: { refused: 'part of a weighed bowl' } },
    { line: refundLine('more-than-bowl.json', 'Food quality'), expect: { refused: 'part of a weighed bowl' } },
    { line: refundLine('bowl-at-acquirer-site.json', 'Food quality'), expect: 'accepted', events: ['refund recorded'] },
    { line: 'bill-and-receipt show bill-refunds', expect: 'rows', row: { billId: '{billId}', collected: 3750, refunded: 3402, lines: [{ lineId: '{bowlLine}', refundedQuantity: 486, refundedAmount: 3402 }, { lineId: '{teaLine}', refundedQuantity: 0, refundedAmount: 0 }], refunds: [{ amount: 3402, lines: [{ lineId: '{bowlLine}', quantity: 486, amount: 3402 }] }] } },
    { line: refundLine('bowl-at-acquirer-site.json', 'Food quality'), expect: { refused: 'line already refunded' } },
  ]),
});

export const refundRecipes = [refundBillStands, refundManagerNamed, refundWeighedLineWhole] as const;
