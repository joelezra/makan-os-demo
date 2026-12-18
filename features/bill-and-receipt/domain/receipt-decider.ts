import { accept, atStation, businessDayAt, deciderFor, GROUP_ROW, marketAt, refuse, row, type Decider } from '@makan/contracts';
import { market, outlets } from '../../organisation/domain/index.ts';
import type { declared } from './manifest.ts';
import type { receiptCommands } from './receipt-commands.ts';
import { ReceiptNotPrinted, ReceiptPrinted, ReceiptPrintingSet, ReceiptReprintAsked } from './receipt-events.ts';
import { issuedReceipts, receiptPrinting } from './receipt-projections.ts';
import { DEFAULT_RECEIPT_PRINTING } from './receipt.values.ts';

const { on } = deciderFor<typeof declared>();

/**
 * The receipt's decisions, at the kiosk that issued the bill: each loads the
 * bill's issued-receipts row and refuses a bill this station never issued. A
 * reprint touches no tender state and no card terminal, so staff reprint with
 * the terminal down; the envelope's actor is who asked.
 */
export const receiptDecider: Pick<Decider<typeof declared, never>, (typeof receiptCommands)[number]['kind']> = {
  'reprint receipt': on('reprint receipt', {
    load: (command) => ({ issued: row(issuedReceipts, command.body.billId) }),
    decide(state, command) {
      if (state.issued === undefined) return refuse('unknown bill');
      return accept([ReceiptReprintAsked.emit({ billId: state.issued.billId, receiptNumber: state.issued.receiptNumber }, atStation(command))]);
    },
  }),

  'record receipt printed': on('record receipt printed', {
    load: (command) => ({ issued: row(issuedReceipts, command.body.billId) }),
    decide(state, command) {
      if (state.issued === undefined) return refuse('unknown bill');
      return accept([ReceiptPrinted.emit(command.body, atStation(command))]);
    },
  }),

  'record receipt not printed': on('record receipt not printed', {
    load: (command) => ({ issued: row(issuedReceipts, command.body.billId) }),
    decide(state, command) {
      if (state.issued === undefined) return refuse('unknown bill');
      return accept([ReceiptNotPrinted.emit(command.body, atStation(command))]);
    },
  }),

  'set receipt printing': on('set receipt printing', {
    load: (command) => ({ outlet: row(outlets, command.body.outletId), set: row(receiptPrinting, command.body.outletId), market: row(market, GROUP_ROW) }),
    decide(state, command) {
      if (state.outlet === undefined) return refuse('unknown outlet');
      const was = state.set?.printing ?? DEFAULT_RECEIPT_PRINTING;
      if (was === command.body.printing) return accept([]);
      const local = marketAt(state.outlet, state.market?.market);
      const where = { outletId: state.outlet.outletId, businessDay: businessDayAt(command.issuedAt, { utcOffsetMinutes: local.utcOffsetMinutes, timezone: local.timezone, reportingHour: state.outlet.reportingHour }) };
      return accept([ReceiptPrintingSet.emit({ printing: command.body.printing, was }, where)]);
    },
  }),
};
