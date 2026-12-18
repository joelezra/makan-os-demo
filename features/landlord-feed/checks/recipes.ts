import { recipe } from '@makan/cli/kit';
import { orchardCashierSteps, trxSteps } from '../../organisation/checks/index.ts';
import { TRX_GROSS_TURNOVER, TRX_TENDER_CODES, TRX_WITHOUT_MYDEBIT } from './trx.ts';

/** The files the set-up lines read: TRX's terms, the same terms with MyDebit left out, and the machine id TRX gave the outlet. */
const trxFiles = {
  'trx.json': JSON.stringify({ name: 'TRX', protocol: 'tangent', tenderCodes: TRX_TENDER_CODES, grossTurnover: TRX_GROSS_TURNOVER }),
  'trx-without-mydebit.json': JSON.stringify({ name: 'TRX', protocol: 'tangent', tenderCodes: TRX_WITHOUT_MYDEBIT, grossTurnover: TRX_GROSS_TURNOVER }),
  'trx-machine.json': JSON.stringify({ machines: { kind: 'outlet', machineId: '50100023' } }),
};

/**
 * The owner sets TRX up from the terminal: a landlord with a scheme left out
 * is refused by its name; with every scheme TRX is set, the outlet gets its
 * machine id once, a second outlet with the same id is refused, and the
 * settings read back.
 */
export const setUpByHand = recipe('the owner sets TRX up as a landlord and gives the outlet its machine id', {
  journey: 'landlord-feed.set-up',
  intent: "Set TRX with MyDebit left out (refused, naming mydebit), then with every scheme; give the TRX outlet machine id 50100023 from 1 December; a second outlet with the same id is refused; read the landlords and the feeds; end the feed with a reason.",
  files: trxFiles,
  steps: [
    ...trxSteps,
    ...orchardCashierSteps,
    { line: 'landlord-feed set-landlord --from trx-without-mydebit.json', expect: { refused: 'tender code missing', detail: { scheme: 'mydebit' } } },
    { line: 'landlord-feed set-landlord --from trx.json', expect: 'accepted', events: ['landlord set'], capture: { landlordId: 'events.0.payload.landlordId' } },
    { line: 'landlord-feed set-landlord-sales-feed --outlet-id {outletId} --landlord-id {landlordId} --from-day 2026-12-01 --from trx-machine.json', expect: 'accepted', events: ['landlord sales feed set'] },
    { line: 'landlord-feed set-landlord-sales-feed --outlet-id {orchardId} --landlord-id {landlordId} --from-day 2026-12-01 --from trx-machine.json', expect: { refused: 'machine id taken', detail: { machineId: '50100023' } } },
    { line: 'landlord-feed show landlords', expect: 'rows', row: { landlordId: '{landlordId}', name: 'TRX', sendAt: '01:00', windowDays: 7, grossTurnover: { from: 'net sales', serviceCharge: 'in', rounding: 'out' } } },
    { line: 'landlord-feed show landlord-sales-feeds', expect: 'rows' },
    { line: 'landlord-feed end-landlord-sales-feed --outlet-id {outletId} --last-day 2026-12-31 --reason "The outlet left the mall"', expect: 'accepted', events: ['landlord sales feed ended'] },
    { line: 'landlord-feed show landlord-days --outlet-id {outletId}', expect: 'rows', noRow: { outletId: '{outletId}' } },
  ],
});
