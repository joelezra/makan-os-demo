import { GROUP_ROW, accept, businessDayAt, deciderFor, marketAt, recordIdOf, refuse, row } from '@makan/contracts';
import { market, outlets, stations, type OutletRow, type StationRow } from '../../organisation/domain/index.ts';
import { CARD_SCHEMES } from './values.ts';
import type { MachineId } from './commands.ts';
import { EndedBecause, LandlordSalesFeedEnded, LandlordSalesFeedSet, LandlordSet, TenderCodeMap } from './events.ts';
import type { declared } from './manifest.ts';
import { feeds, landlords } from './projections.ts';

const { on, define } = deciderFor<typeof declared>();

/** A machine id in the form a landlord's protocol issues: Tangent's is 8 digits. */
const MACHINE_ID_FORMS = { tangent: /^\d{8}$/ } as const;

/** The outlet's business day at `at`: the scope an outlet's settings event carries. */
function businessDayOf(outlet: OutletRow, groupMarket: Parameters<typeof marketAt>[1], at: Parameters<typeof businessDayAt>[0]) {
  const facts = marketAt(outlet, groupMarket);
  return businessDayAt(at, { utcOffsetMinutes: facts.utcOffsetMinutes, timezone: facts.timezone, reportingHour: outlet.reportingHour });
}

const machineIdsOf = (machines: { readonly kind: 'outlet'; readonly machineId: MachineId } | { readonly kind: 'per station'; readonly stations: readonly { readonly machineId: MachineId }[] }): readonly MachineId[] =>
  machines.kind === 'outlet' ? [machines.machineId] : machines.stations.map((station) => station.machineId);

export const decider = define({
  // Rule 10's blocking gap fires here, at onboarding, never on a trading day: every tender scheme has a code before a landlord is set.
  'set landlord': on('set landlord', {
    load: (command) => ({ landlord: row(landlords, command.body.landlordId ?? recordIdOf(command.commandId)) }),
    decide(state, command) {
      const { landlordId, name, protocol, tenderCodes, grossTurnover, sendAt, deadline, windowDays, correctionDays } = command.body;
      if (landlordId !== undefined && state.landlord === undefined) return refuse('unknown landlord');
      const missingCard = CARD_SCHEMES.find((scheme) => tenderCodes.cards[scheme] === undefined);
      if (missingCard !== undefined) return refuse('tender code missing', { scheme: missingCard });
      const { anyOtherWallet, cashback } = tenderCodes;
      if (anyOtherWallet === undefined) return refuse('tender code missing', { scheme: 'any other wallet' });
      if (cashback === undefined) return refuse('tender code missing', { scheme: 'cashback' });
      const complete: TenderCodeMap = { cards: TenderCodeMap.shape.cards.parse(tenderCodes.cards), wallets: tenderCodes.wallets, anyOtherWallet, cashback };
      return accept([LandlordSet.emit({ landlordId: landlordId ?? recordIdOf(command.commandId), name, protocol, tenderCodes: complete, grossTurnover, sendAt, deadline, windowDays, correctionDays }, {})]);
    },
  }),

  // A machine id is one outlet's (or one station's) per landlord on any day: Tangent ties each login to one machine id, and an ended feed holds it through its last day.
  'set landlord sales feed': on('set landlord sales feed', {
    load: (command) => ({
      outlet: row(outlets, command.body.outletId),
      market: row(market, GROUP_ROW),
      landlord: row(landlords, command.body.landlordId),
      feeds: row(feeds, GROUP_ROW),
      ...(command.body.machines.kind === 'per station' ? Object.fromEntries(command.body.machines.stations.map((station) => [`station ${station.stationId}`, row(stations, station.stationId)])) : {}),
    }),
    decide(state, command) {
      const { outletId, landlordId, machines, fromDay } = command.body;
      if (state.outlet === undefined) return refuse('unknown outlet');
      if (state.landlord === undefined) return refuse('unknown landlord');
      const ids = machineIdsOf(machines);
      const form = MACHINE_ID_FORMS[state.landlord.protocol];
      const offForm = ids.find((id) => !form.test(id));
      if (offForm !== undefined) return refuse("machine id not in the landlord's form", { machineId: offForm });
      if (machines.kind === 'per station') {
        // The stations were loaded under keys of their ids, which the state's type cannot name.
        const loaded = state as unknown as Readonly<Record<string, StationRow | undefined>>;
        const elsewhere = machines.stations.find((station) => loaded[`station ${station.stationId}`]?.outletId !== outletId);
        if (elsewhere !== undefined) return refuse('station not at outlet', { stationId: elsewhere.stationId });
      }
      const heldElsewhere = (state.feeds?.feeds ?? []).filter((feed) => feed.outletId !== outletId && feed.landlordId === landlordId && (feed.lastDay === null || feed.lastDay >= fromDay)).flatMap((feed) => machineIdsOf(feed.machines));
      const taken = ids.find((id, index) => heldElsewhere.includes(id) || ids.indexOf(id) !== index);
      if (taken !== undefined) return refuse('machine id taken', { machineId: taken });
      return accept([LandlordSalesFeedSet.emit({ landlordId, machines, fromDay }, { outletId, businessDay: businessDayOf(state.outlet, state.market?.market, command.issuedAt) })]);
    },
  }),

  'end landlord sales feed': on('end landlord sales feed', {
    load: (command) => ({ outlet: row(outlets, command.body.outletId), market: row(market, GROUP_ROW), feeds: row(feeds, GROUP_ROW) }),
    decide(state, command) {
      const { outletId, lastDay } = command.body;
      const feed = state.feeds?.feeds.find((held) => held.outletId === outletId);
      if (state.outlet === undefined || feed === undefined || feed.lastDay !== null) return refuse('no feed');
      const reason = EndedBecause.safeParse(command.body.reason.trim());
      if (!reason.success) return refuse('reason required');
      return accept([LandlordSalesFeedEnded.emit({ lastDay, reason: reason.data }, { outletId, businessDay: businessDayOf(state.outlet, state.market?.market, command.issuedAt) })]);
    },
  }),
});
