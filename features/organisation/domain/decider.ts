import { DEFAULT_MARKET, GROUP_ROW, LegalEntityId, OutletId, RecordId, record, write, addDaysToDate, addMilliseconds, calendarDateAt, Series, accept, atStation, businessDayAt, deciderFor, isBefore, marketAt, marketOf, partsOf, recordIdOf, refuse, row, type EventId, type Instant, type Market, type Sequence, type StationStream } from '@makan/contracts';
import { BrandSet, GroupClosingSet, GroupNamed, HeldStreamResumed, HostAdded, MediaSlotSet, HostRemoved, LegalEntityPhoneRevealed, LegalEntitySet, MarketSet, OutletClosingSet, OutletLegalEntitySet, OutletSet, SeriesPassed, SeriesStarted, SeriesTaken, SetAsideReason, StationBound, StationRenamed, StationSet, StationUnbound, StreamEventsKeptAside, StreamHeldBack, UnbindReason, UPLOAD_AFTER_RESET_DAYS, EditionSet } from './events.ts';
import { BusinessDate, keptAsideIdOf, placeOf, type KeptAsideId, type StationPlace, type LogoUrl, type StationCode, type StationName, type StationRole } from './commands.ts';
import type { declared } from './manifest.ts';
import { legalEntityPhone, type LegalEntityPhoneRecord } from './records.ts';
import { brands, pairingHolders, placeKeyOf, closings, groupName, heldStreams, hostHolders, hosts, keptAsideEvents, legalEntities, market, marketInUse, outletLegalEntities, mediaSlotKey, mediaSlots, outlets, ssmNumberHolders, stationCodes, stationTokenHash, stations, type OutletLegalEntitiesRow, edition } from './projections.ts';
import { DEFAULT_CLOSE_STYLE, KEPT_ASIDE_PER_DAY_MOST, TIN_PATTERN, legalEntityDates, outletLegalEntityFrom, placeVersion, sameValue, versionOn, versionsFrom } from './values.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

function openDay(at: Instant, outlet: { readonly reportingHour: number; readonly market?: Market | undefined }, group: Market | undefined): string {
  const { utcOffsetMinutes, timezone } = marketAt(outlet, group);
  return businessDayAt(at, { utcOffsetMinutes, timezone, reportingHour: outlet.reportingHour }).date;
}

function legalEntityDatesAt(at: Instant, held: OutletLegalEntitiesRow | undefined, group: Market | undefined, offset: number, legalEntityId: string, latestHeld: string | undefined): { readonly earliest: string; readonly from: string } {
  const outlets = (held?.outlets ?? []).map((outlet) => ({ versions: outlet.versions, open: openDay(at, outlet, group) }));
  return legalEntityDates(outlets, legalEntityId, calendarDateAt(at, offset), latestHeld);
}

const { on, define } = deciderFor<typeof declared, LegalEntityPhoneRecord>();

/** Whether another station of the outlet holds these receipt letters: a code is the station's that holds it now. */
const codeTaken = (codes: { readonly codes: readonly { readonly stationCode: string; readonly stationId: string }[] } | undefined, stationCode: StationCode | undefined, stationId: string): boolean =>
  stationCode !== undefined && codes?.codes.some((held) => held.stationCode === stationCode && held.stationId !== stationId) === true;

const namedStation = { load: (command: { body: { stationId: string } }) => ({ station: row(stations, command.body.stationId) }) };

const elsewhere = (station: StationPlace, named: StationPlace): boolean => station.outletId !== named.outletId || station.stockLocationId !== named.stockLocationId;

const elsewhereRefusal = (named: StationPlace) => (named.stockLocationId === undefined ? ('station in another outlet' as const) : ('station in another stock location' as const));

/** A stream's station and its upload state (the safety stop's count, whether it is held back). */
const streamState = { load: (command: { body: { stream: StationStream } }) => ({ station: row(stations, partsOf(command.body.stream).station), upload: row(heldStreams, command.body.stream) }) };

/** The id an append is kept aside under: its schema holds at least one event id. */
function keptIdOf(body: { readonly stream: StationStream; readonly fromSequence: Sequence; readonly eventIds: readonly EventId[] }): KeptAsideId {
  const [first] = body.eventIds;
  if (first === undefined) throw new Error('an append kept aside holds at least one event');
  return keptAsideIdOf(body.stream, body.fromSequence, first);
}

/** A picture a group or brand carries after a set: the one given, none when removed, else the one it has. Renaming never drops a picture by leaving it out. */
function pictureAfter(given: LogoUrl | undefined, remove: boolean | undefined, current: LogoUrl | undefined): LogoUrl | undefined | 'conflict' {
  if (remove === true) return given === undefined ? undefined : 'conflict';
  return given ?? current;
}

export const decider = define({
  'set brand': on('set brand', {
    load: (command) => ({ brand: row(brands, command.body.brandId ?? recordIdOf(command.commandId)) }),
    decide(state, command) {
      if (command.body.brandId !== undefined && state.brand === undefined) return refuse('unknown brand');
      const { name } = command.body;
      const mark = command.body.mark ?? state.brand?.mark;
      const logo = pictureAfter(command.body.logoUrl, command.body.removeLogo, state.brand?.logoUrl);
      if (logo === 'conflict') return refuse('logo given and removed');
      const square = pictureAfter(command.body.squareLogoUrl, command.body.removeSquareLogo, state.brand?.squareLogoUrl);
      if (square === 'conflict') return refuse('square logo given and removed');
      return accept([BrandSet.emit({ brandId: command.body.brandId ?? recordIdOf(command.commandId), name, ...(mark !== undefined && { mark }), ...(logo !== undefined && { logoUrl: logo }), ...(square !== undefined && { squareLogoUrl: square }) }, {})]);
    },
  }),

  'name group': on('name group', {
    load: () => ({ group: row(groupName, GROUP_ROW) }),
    decide(state, command) {
      const logo = pictureAfter(command.body.logoUrl, command.body.removeLogo, state.group?.logoUrl);
      if (logo === 'conflict') return refuse('logo given and removed');
      const square = pictureAfter(command.body.squareLogoUrl, command.body.removeSquareLogo, state.group?.squareLogoUrl);
      if (square === 'conflict') return refuse('square logo given and removed');
      const photo = pictureAfter(command.body.headerPhotoUrl, command.body.removeHeaderPhoto, state.group?.headerPhotoUrl);
      if (photo === 'conflict') return refuse('header photo given and removed');
      const registration = command.body.registration ?? state.group?.registration;
      return accept([GroupNamed.emit({ name: command.body.name, ...(logo !== undefined && { logoUrl: logo }), ...(square !== undefined && { squareLogoUrl: square }), ...(photo !== undefined && { headerPhotoUrl: photo }), ...(registration !== undefined && { registration }) }, {})]);
    },
  }),

  // A new outlet may name another market than the group's: that is how a group
  // gains its second. An outlet's market is set once, like the group's: what it
  // records is in its currency. Left out, an existing outlet keeps the one it named.
  'set outlet': on('set outlet', {
    load: (command) => ({
      outlet: row(outlets, command.body.outletId ?? recordIdOf(command.commandId)),
      brand: row(brands, command.body.brandId),
      market: row(market, GROUP_ROW),
    }),
    decide(state, command) {
      const { outletId, brandId, name, reportingHour } = command.body;
      if (outletId !== undefined && state.outlet === undefined) return refuse('unknown outlet');
      if (state.brand === undefined) return refuse('unknown brand');
      const named = command.body.market ?? state.outlet?.market;
      if (state.outlet !== undefined && named !== undefined && named !== marketAt(state.outlet, state.market?.market).market) return refuse('market already set');
      // Fixed at creation (RATIONALE 3.4): a test outlet never turns live with test sales inside it.
      const trading = state.outlet === undefined ? (command.body.trading ?? 'live') : (state.outlet.trading ?? 'live');
      if (command.body.trading !== undefined && command.body.trading !== trading) return refuse('trading mode fixed');
      if (state.outlet !== undefined && reportingHour !== state.outlet.reportingHour && openDay(command.issuedAt, state.outlet, state.market?.market) !== openDay(command.issuedAt, { ...state.outlet, reportingHour }, state.market?.market)) return refuse('business day would move');
      return accept([OutletSet.emit({ outletId: outletId ?? OutletId.parse(recordIdOf(command.commandId)), brandId, name, reportingHour, ...(named !== undefined && { market: named }), ...(trading === 'test' && { trading }) }, {})]);
    },
  }),

  // Nothing is bound without a station set (D-026 addenda 6.2, 10.2).
  'set station': on('set station', {
    load: (command) => ({
      ...(command.body.outletId !== undefined && { outlet: row(outlets, command.body.outletId) }),
      station: row(stations, command.body.stationId),
      codes: row(stationCodes, placeKeyOf(command.body)),
    }),
    decide(state, command) {
      const { stationId, outletId, name, role, stationCode } = command.body;
      if (outletId !== undefined && state.outlet === undefined) return refuse('unknown outlet');
      // Station codes never move between outlets: a device moves by a scan onto a station set at the other outlet (D-026 addendum 10.2).
      if (state.station !== undefined && elsewhere(state.station, command.body)) return refuse(elsewhereRefusal(command.body));
      if (codeTaken(state.codes, stationCode, stationId)) return refuse('station code taken');
      return accept([StationSet.emit({ stationId, ...placeOf(command.body), name, role, stationCode }, {})]);
    },
  }),

  // `bind station` already ships, and its v2 must keep binding (D-026 addendum 6.2).
  'bind station': on('bind station', {
    load: (command) => ({
      ...(command.body.outletId !== undefined && { outlet: row(outlets, command.body.outletId) }),
      bound: row(stations, command.body.stationId),
      codes: row(stationCodes, placeKeyOf(command.body)),
      ...(command.body.claimHash !== undefined && { holder: row(pairingHolders, command.body.claimHash) }),
    }),
    thenLoad: (state, command) => {
      const holder = state.holder;
      return holder !== undefined && holder.groupId === command.groupId && holder.stationId !== command.body.stationId ? { holderStation: row(stations, holder.stationId) } : {};
    },
    decide(state, command) {
      const { stationId, outletId, claimHash, token } = command.body;
      if (outletId !== undefined && state.outlet === undefined) return refuse('unknown outlet');
      const station = state.bound;
      // The gate held the outlet the command names to an outlet manager's outlets; the outlet a rebind takes the station from is in state, so it is held here (staff-roles R6, 6.4).
      const access = command.access;
      if (access?.role === 'outlet-manager' && station !== undefined && (station.outletId === undefined || !access.outletIds.includes(station.outletId))) return refuse('outside your outlets');
      let named: { readonly name: StationName; readonly role: StationRole; readonly stationCode: StationCode | null };
      if (claimHash !== undefined) {
        // A scan binds the station as the command center set it, at its own outlet (D-026 addendum 9c).
        if (station?.stationCode == null) return refuse('station not set');
        if (elsewhere(station, command.body)) return refuse(elsewhereRefusal(command.body));
        // Spent (a device took or passed its series), another group's, or another station's scan still waiting for its device: a photo of an old QR never resets a working kiosk. An unbind or a later scan of that station frees it.
        const holder = state.holder;
        const other = state.holderStation;
        const pendingElsewhere = other !== undefined && other.claimHash === claimHash && other.claimedAt === null && other.unboundAt === null;
        if (holder !== undefined && (holder.taken || holder.groupId !== command.groupId || pendingElsewhere)) return refuse('pairing QR already used');
        named = { name: station.name, role: station.role, stationCode: station.stationCode };
      } else {
        const { name, role, stationCode } = command.body;
        if (name === undefined || role === undefined) throw new Error('bind station: a token bind names the station and its role');
        // A station stays at its outlet, with letters or without: station codes never move between outlets (D-026 addendum 10.2).
        if (station !== undefined && elsewhere(station, command.body)) return refuse(elsewhereRefusal(command.body));
        const letters = stationCode ?? station?.stationCode ?? null;
        if (codeTaken(state.codes, letters ?? undefined, stationId)) return refuse('station code taken');
        named = { name, role, stationCode: letters };
      }
      // Past every series the station has seen, so a series is never given twice (station-stream-epoch.md 1.2, 10.4).
      const series = Series.parse(Math.max(station?.series ?? 0, station?.seenSeries ?? 0) + 1);
      // In UTC: the deadline is one instant, read by the cloud's clock wherever the outlet trades.
      const uploadUntil = addMilliseconds(command.issuedAt, UPLOAD_AFTER_RESET_DAYS * DAY_MS, 0);
      const previous = station?.series == null ? null : { series: station.series, loginHash: station.loginHash, uploadUntil };
      return accept([
        StationBound.emit({ stationId, ...placeOf(command.body), ...named, claimHash: claimHash ?? null, series, previous, legacyTokenHash: token === undefined ? null : stationTokenHash(token) }, {}),
      ]);
    },
  }),

  // The gate held the outlet the command names; the station must be at it, so an outlet manager renames only their own outlets' stations.
  'rename station': on('rename station', {
    ...namedStation,
    decide(state, command) {
      if (state.station === undefined) return refuse('unknown station');
      if (elsewhere(state.station, command.body)) return refuse(elsewhereRefusal(command.body));
      // Only the name: the login, the series and the receipt letters stay (station-stream-epoch.md 1.2).
      return accept([StationRenamed.emit({ stationId: command.body.stationId, name: command.body.name }, {})]);
    },
  }),
  // No 7 days, unlike a reset: the current login, a scan no device claimed yet and every closed series' login still in its 7 days are cut at once (Joel 2026-12-03).
  'unbind station': on('unbind station', {
    ...namedStation,
    decide(state, command) {
      const station = state.station;
      if (station === undefined) return refuse('unknown station');
      if (elsewhere(station, command.body)) return refuse(elsewhereRefusal(command.body));
      const reason = UnbindReason.safeParse(command.body.reason.trim());
      if (!reason.success) return refuse('reason missing');
      const unclaimedScan = station.claimHash !== null && station.claimedAt === null && station.unboundAt === null;
      const sending = station.uploadOnly.some((closed) => isBefore(command.issuedAt, closed.uploadUntil));
      // Revoking what no device holds changes nothing (RFC 7009 2.2): never bound, already unbound, or only spent series and closed logins past their 7 days.
      if (station.series === null || (station.loginHash === null && !unclaimedScan && !sending)) return accept([]);
      return accept([StationUnbound.emit({ stationId: station.stationId, ...placeOf(station), series: station.series, reason: reason.data }, {})]);
    },
  }),

  // The claim route takes the series the station's latest scan started, once (station-stream-epoch.md 1.3, 10.4, 10.11).
  'take series': on('take series', {
    ...namedStation,
    decide(state, command) {
      const station = state.station;
      if (station === undefined) return refuse('unknown station');
      const { stationId, series, loginHash, holdsPrevious, holdsSeries, uploadedSeries } = command.body;
      // A series a later scan closed (a wiped kiosk retrying its old one, or a token bind after a scan): the kiosk shows a new pairing QR.
      if (station.series !== null && series < station.series) return refuse('series already taken');
      // The claim route finds a station only by the pairing QR of its latest scan, so it never asks for a station with no scan or a series no scan started.
      if (station.claimHash === null || station.series === null || series > station.series) throw new Error(`take series: station ${stationId} was never scanned for series ${String(series)}`);
      // An unbind cut the station's binding, a scan no device claimed yet included: only a new scan binds it again.
      if (station.unboundAt !== null) return refuse('station not bound');
      // The binding's own series is spent once taken or passed.
      if (station.claimedAt !== null) return refuse('series already taken');
      const seen = Math.max(holdsSeries ?? 0, uploadedSeries ?? 0);
      if (series <= seen) return accept([SeriesPassed.emit({ stationId, series, claimHash: station.claimHash, seenSeries: Series.parse(seen) }, {})]);
      return accept([SeriesTaken.emit({ stationId, ...placeOf(station), series, claimHash: station.claimHash, holdsPrevious: holdsPrevious ?? null, loginHash }, {})]);
    },
  }),
  // Decided at the station, the first event of a stream after a reset: the cloud refuses it before this runs (`decided at the station`).
  'start series': on('start series', {
    load: () => ({}),
    decide: (_state, command) => accept([SeriesStarted.emit({ previous: command.body.previous }, atStation(command))]),
  }),
  // The safety stop (station-stream-epoch.md 10.9): an append that does not fit is kept aside while the stream's
  // outlet's business day has fewer than 3 of them; the next one holds the stream back instead, once.
  'keep stream events aside': on('keep stream events aside', {
    ...streamState,
    thenLoad: (state, command) => ({
      outlet: row(outlets, state.station?.outletId ?? ''),
      market: row(market, GROUP_ROW),
      kept: row(keptAsideEvents, keptIdOf(command.body)),
    }),
    decide(state, command) {
      const { station, outlet, upload } = state;
      if (station === undefined || (outlet === undefined && station.stockLocationId === undefined)) return refuse('unknown station');
      const { stream, fromSequence, throughSequence, eventIds, why, money } = command.body;
      // Kept aside already: a resend of the same append, or one sent again after a lost answer.
      if (state.kept !== undefined) return accept([]);
      const misfit = why === 'does not fit';
      // Held back already: the stream waits behind its stop, and nothing more is kept aside until the owner resumes it.
      if (misfit && upload?.held === true) return accept([]);
      const local = marketAt(outlet, state.market?.market);
      const stockStationDay = (): string => calendarDateAt(command.issuedAt, local.utcOffsetMinutes);
      const shelvedOn = BusinessDate.parse(outlet === undefined ? stockStationDay() : businessDayAt(command.issuedAt, { utcOffsetMinutes: local.utcOffsetMinutes, timezone: local.timezone, reportingHour: outlet.reportingHour }).date);
      const today = upload?.shelvedOn === shelvedOn ? upload.keptAsideToday : 0;
      if (misfit && today >= KEPT_ASIDE_PER_DAY_MOST) return accept([StreamHeldBack.emit({ stationId: station.stationId, stream, sequence: fromSequence, keptAsideToday: today, shelvedOn }, {})]);
      const soldOn = command.body.soldOn ?? null;
      return accept([StreamEventsKeptAside.emit({ keptAsideId: keptIdOf(command.body), stationId: station.stationId, stream, fromSequence, throughSequence, eventIds, why, money, shelvedOn, soldOn }, {})]);
    },
  }),
  'resume held stream': on('resume held stream', {
    ...streamState,
    decide(state, command) {
      if (state.station === undefined) return refuse('unknown station');
      if (state.upload?.held !== true) return refuse('not held back');
      const reason = SetAsideReason.safeParse(command.body.reason.trim());
      if (!reason.success) return refuse('reason missing');
      return accept([HeldStreamResumed.emit({ stationId: state.station.stationId, stream: command.body.stream, reason: reason.data }, {})]);
    },
  }),

  // Set once: amounts carry no currency, so moving MY to SG would re-read every
  // sen as a cent. A group that trades before setting one trades as Malaysia
  // (marketOf), and that sticks the same way.
  'set market': on('set market', {
    load: () => ({ market: row(market, GROUP_ROW), inUse: row(marketInUse, GROUP_ROW) }),
    decide(state, command) {
      const wanted = command.body.market;
      const current = state.market?.market ?? (state.inUse === undefined ? undefined : DEFAULT_MARKET);
      if (current === wanted) return accept([]);
      if (state.market !== undefined) return refuse('market already set');
      if (current !== undefined) return refuse('market already in use');
      return accept([MarketSet.emit({ market: wanted }, {})]);
    },
  }),

  // host-holders is across groups: the one state a decider reads past its own
  // group, so a host is one group's.
  'add host': on('add host', {
    load: (command) => ({ held: row(hosts, command.body.host), holder: row(hostHolders, command.body.host) }),
    decide(state, command) {
      const holder = state.holder?.groupId ?? null;
      if (holder !== null && holder !== command.groupId) return refuse('host taken');
      if (state.held !== undefined && state.held.removedAt === null) return accept([]);
      return accept([HostAdded.emit({ host: command.body.host }, {})]);
    },
  }),

  'remove host': on('remove host', {
    load: (command) => ({ held: row(hosts, command.body.host) }),
    decide(state, command) {
      if (state.held === undefined || state.held.removedAt !== null) return refuse('unknown host');
      return accept([HostRemoved.emit({ host: command.body.host }, {})]);
    },
  }),

  'set edition': on('set edition', {
    load: () => ({ held: row(edition, GROUP_ROW) }),
    decide(state, command) {
      if (state.held?.edition === command.body.edition) return accept([]);
      return accept([EditionSet.emit({ edition: command.body.edition }, {})]);
    },
  }),

  // The latest style as set; setting it again records nothing.
  'set group closing': on('set group closing', {
    load: () => ({ styles: row(closings, GROUP_ROW) }),
    decide(state, command) {
      const current = state.styles?.group.at(-1)?.closeStyle ?? DEFAULT_CLOSE_STYLE;
      if (current === command.body.closeStyle) return accept([]);
      return accept([GroupClosingSet.emit({ closeStyle: command.body.closeStyle }, {})]);
    },
  }),

  'set outlet closing': on('set outlet closing', {
    load: (command) => ({ outlet: row(outlets, command.body.outletId), styles: row(closings, GROUP_ROW) }),
    decide(state, command) {
      const { outletId, closeStyle } = command.body;
      if (state.outlet === undefined) return refuse('unknown outlet');
      const current = state.styles?.outlets.find((outlet) => outlet.outletId === outletId)?.changes.at(-1)?.closeStyle ?? 'group';
      if (current === closeStyle) return accept([]);
      return accept([OutletClosingSet.emit({ outletId, closeStyle }, {})]);
    },
  }),

  // The cloud has already answered `invalid` for a slot that is not single (MediaSlotsJoin): here the slot is one.
  'set media slot': on('set media slot', {
    load: (command) => ({ slot: row(mediaSlots, mediaSlotKey(command.body.feature, command.body.slot)) }),
    decide(state, command) {
      const { feature, slot, mediaId } = command.body;
      const before = state.slot?.mediaId ?? null;
      if (before === mediaId) return accept([]);
      return accept([MediaSlotSet.emit({ feature, slot, before, after: mediaId }, {})]);
    },
  }),

  'set legal entity': on('set legal entity', {
    load: (command) => {
      const id = command.body.legalEntityId ?? recordIdOf(command.commandId);
      return {
        legalEntity: row(legalEntities, id),
        phone: record(legalEntityPhone, RecordId.parse(id)),
        holders: row(ssmNumberHolders, GROUP_ROW),
        outlets: row(outletLegalEntities, GROUP_ROW),
        market: row(market, GROUP_ROW),
      };
    },
    decide(state, command) {
      const { legalEntityId, contactNumber, ...values } = command.body;
      const id = legalEntityId ?? LegalEntityId.parse(recordIdOf(command.commandId));
      const versions = state.legalEntity?.versions ?? [];
      if (legalEntityId !== undefined && state.legalEntity === undefined) return refuse('unknown legal entity');
      const { earliest, from } = legalEntityDatesAt(command.issuedAt, state.outlets, state.market?.market, marketOf(values.address.country).utcOffsetMinutes, id, versions.at(-1)?.from);
      const wanted: readonly string[] = [values.ssmNumber, values.oldSsmNumber].filter((n) => n !== null);
      const taken = (state.holders?.holders ?? []).filter((holder) => holder.legalEntityId !== id).flatMap((holder) => versionsFrom(holder.versions, earliest).flatMap((version) => [version.ssmNumber, version.oldSsmNumber]));
      if (taken.some((n) => n !== null && wanted.includes(n))) return refuse('legal entity already recorded');
      if (!TIN_PATTERN.test(values.tin)) return refuse('tin not valid');
      const phones = state.phone?.versions ?? [];
      const latest = versions.at(-1);
      if (latest !== undefined && sameValue(latest.values, values) && phones.at(-1)?.phone === contactNumber) return accept([]);
      const before = versions.some((version) => version.from < from);
      const contactNumberChanged = before && versionOn(phones, addDaysToDate(from, -1))?.phone !== contactNumber;
      const written = placeVersion(phones, { from: BusinessDate.parse(from), phone: contactNumber }, (held, next) => held.phone === next.phone);
      return accept([LegalEntitySet.emit({ legalEntityId: id, ...values, from: BusinessDate.parse(from), contactNumberChanged }, {})], [write(legalEntityPhone, RecordId.parse(id), { phone: contactNumber, versions: written })]);
    },
  }),

  'reveal legal entity phone': on('reveal legal entity phone', {
    load: (command) => ({ legalEntity: row(legalEntities, command.body.legalEntityId) }),
    decide(state, command) {
      if (state.legalEntity === undefined) return refuse('unknown legal entity');
      return accept([LegalEntityPhoneRevealed.emit({ legalEntityId: command.body.legalEntityId }, {})]);
    },
  }),

  'set outlet legal entity': on('set outlet legal entity', {
    load: (command) => ({ outlet: row(outlets, command.body.outletId), legalEntity: row(legalEntities, command.body.legalEntityId), market: row(market, GROUP_ROW) }),
    decide(state, command) {
      const { outletId, legalEntityId } = command.body;
      const { outlet, legalEntity } = state;
      if (outlet === undefined) return refuse('unknown outlet');
      if (legalEntity === undefined) return refuse('unknown legal entity');
      const [first] = legalEntity.versions;
      if (first === undefined) return refuse('unknown legal entity');
      if (marketAt(outlet, state.market?.market).market !== first.values.address.country) return refuse('legal entity in another market');
      const versions = outlet.legalEntity?.versions ?? [];
      if (versions.at(-1)?.legalEntityId === legalEntityId) return accept([]);
      const from = outletLegalEntityFrom(openDay(command.issuedAt, outlet, state.market?.market), versions, first.from);
      return accept([OutletLegalEntitySet.emit({ outletId, legalEntityId, from: BusinessDate.parse(from) }, {})]);
    },
  }),
});
