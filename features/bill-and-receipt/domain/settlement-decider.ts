import { accept, atStation, deciderFor, refuse, row, type Decider } from '@makan/contracts';
import type { declared } from './manifest.ts';
import { SettlementAnswered, SettlementSent, type settlementCommands } from './settlement.ts';
import { settlements } from './settlement-projections.ts';

const { on } = deciderFor<typeof declared>();

/**
 * The settlement's decisions, at the kiosk whose card terminal settles: each
 * loads the kiosk's settlements row. A settlement is sent only for the day the
 * kiosk has closed, never while a payment is open on its terminal, and at most
 * once per business day; its answer is recorded once, for the day it was sent.
 */
export const settlementDecider: Pick<Decider<typeof declared, never>, (typeof settlementCommands)[number]['kind']> = {
  'send settlement': on('send settlement', {
    load: (command) => ({ settlement: row(settlements, command.stationContext?.stationId ?? '') }),
    decide(state, command) {
      const at = command.stationContext;
      const { businessDay } = command.body;
      if (at?.businessDay == null || at.day !== 'closed' || at.businessDay.date !== businessDay) return refuse('not the closed business day');
      const latest = state.settlement?.latest ?? null;
      if (latest !== null && latest.businessDay >= businessDay) return refuse('settlement already sent');
      if ((state.settlement?.openOnTerminal.length ?? 0) > 0) return refuse('attempt open');
      return accept([SettlementSent.emit({ businessDay }, atStation(command))]);
    },
  }),

  'record settlement answer': on('record settlement answer', {
    load: (command) => ({ settlement: row(settlements, command.stationContext?.stationId ?? '') }),
    decide(state, command) {
      const latest = state.settlement?.latest ?? null;
      if (latest?.businessDay !== command.body.businessDay) return refuse('no settlement sent');
      if (latest.answer !== null) return refuse('settlement already answered');
      return accept([SettlementAnswered.emit(command.body, atStation(command))]);
    },
  }),
};
