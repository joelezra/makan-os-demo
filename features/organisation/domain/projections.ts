import { z } from 'zod';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { EventId, FeatureName, GROUP_ROW, GroupId, LegalEntityId, MediaId, MediaSlotName, Instant, MarketCode, OutletId, RecordId, Sequence, StaffId, StationId, StationStream, StockLocationId, Series, defineProjection, isBefore, stationLoginHash } from '@makan/contracts';
import { BrandMark, BrandName, BusinessDate, ClaimHash, placeOf, CloseStyle, CustomHost, GroupName, GroupRegistration, KeptAsideId, LegalEntityDetails, OldSsmNumber, SsmNumber, KeptAsideMoney, KeptAsideWhy, LoginHash, LogoUrl, OutletCloseStyle, OutletName, ReportingHour, StationCode, StationName, StationRole, TradingMode, Edition } from './commands.ts';
import { placeVersion, sameValue } from './values.ts';
import { StationSet, BrandSet, EditionSet, GroupClosingSet, GroupNamed, HeldStreamResumed, HostAdded, HostRemoved, LegalEntitySet, MarketSet, MediaSlotSet, OutletClosingSet, OutletLegalEntitySet, OutletSet, StationBound, StationRenamed, StationTokenHash, StationUnbound, SeriesPassed, SeriesTaken, StreamEventsKeptAside, StreamHeldBack } from './events.ts';

export const brands = defineProjection({
  name: 'brands',
  /** Shared group data: an outlet manager reads every row (staff-roles section 2). */
  staffReads: { 'outlet-manager': 'all' },
  intent: 'The brands of the group, with the mark, logo and square logo the pages a customer opens through a brand carry.',
  // Names and logos are the brands' public face: the sign-up and member pages read them.
  public: true,
  consumes: [BrandSet],
  row: z.object({ brandId: RecordId, name: BrandName, mark: BrandMark.optional(), logoUrl: LogoUrl.optional(), squareLogoUrl: LogoUrl.optional(), setAt: Instant }),
  query: z.object({ brandId: RecordId.optional(), limit: z.number().int().min(1).max(500).default(100), after: RecordId.optional() }),
  keyOf: (event) => event.payload.brandId,
  apply: (_row, event) => ({ ...event.payload, setAt: event.eventTime }),
});

export const groupName = defineProjection({
  name: 'group-name',
  /** Shared group data: an outlet manager reads every row (staff-roles section 2). */
  staffReads: { 'outlet-manager': 'all' },
  intent: "The group's own name, logo, square logo, header photo and registration, once set.",
  public: true,
  consumes: [GroupNamed],
  row: z.object({ name: GroupName, logoUrl: LogoUrl.optional(), squareLogoUrl: LogoUrl.optional(), headerPhotoUrl: LogoUrl.optional(), registration: GroupRegistration.optional(), setAt: Instant }),
  keyOf: () => GROUP_ROW,
  apply: (_row, event) => ({ ...event.payload, setAt: event.eventTime }),
});

const OutletLegalEntityVersion = z.object({ from: BusinessDate, legalEntityId: LegalEntityId });

const OutletLegalEntity = z.object({ versions: z.array(OutletLegalEntityVersion).min(1), setBy: StaffId.nullable(), setAt: Instant });

const sameLegalEntity = (held: { readonly legalEntityId: string }, next: { readonly legalEntityId: string }): boolean => held.legalEntityId === next.legalEntityId;

/**
 * `market` only when the outlet named one: without it the outlet trades in the group's (marketAt in @makan/contracts reads both).
 * `trading` only on a test outlet: without it the outlet is live. `legalEntity` only once the owner set the one it trades under.
 * `addedAt`: when the outlet was first set; `setAt`: when last.
 */
export const OutletRow = z.object({ outletId: OutletId, brandId: RecordId, name: OutletName, reportingHour: ReportingHour, market: MarketCode.optional(), trading: z.literal(TradingMode.enum.test).optional(), legalEntity: OutletLegalEntity.optional(), addedAt: Instant, setAt: Instant });
export type OutletRow = z.infer<typeof OutletRow>;

export const outlets = defineProjection({
  name: 'outlets',
  /** An outlet manager reads the rows of their outlets only (staff-roles R7). */
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  intent: "The outlets of the group: brand, name, the reporting hour that closes each business day, the country of an outlet that trades in another than the group's, whether it is a test outlet, and the legal entity it trades under.",
  consumes: [OutletSet, OutletLegalEntitySet],
  row: OutletRow,
  query: z.object({ outletId: OutletId.optional(), brandId: RecordId.optional(), limit: z.number().int().min(1).max(500).default(100), after: OutletId.optional() }),
  keyOf: (event) => event.payload.outletId,
  apply: (row, event) => {
    if (event.kind === 'outlet set') return { ...event.payload, ...(row?.legalEntity === undefined ? {} : { legalEntity: row.legalEntity }), addedAt: row?.addedAt ?? event.eventTime, setAt: event.eventTime };
    if (row === undefined) throw new Error(`outlet ${event.payload.outletId} set to a legal entity before it was set`);
    const { legalEntityId, from } = event.payload;
    const setBy = event.actor.kind === 'staff' ? event.actor.staffId : null;
    return { ...row, legalEntity: { versions: placeVersion(row.legalEntity?.versions ?? [], { from, legalEntityId }, sameLegalEntity), setBy, setAt: event.eventTime } };
  },
});

/** sha256("station token:<token>") as hex: the hash a token-bound station's login is kept under (`form: legacy`). */
export function stationTokenHash(token: string): StationTokenHash {
  return StationTokenHash.parse(bytesToHex(sha256(utf8ToBytes(`station token:${token}`))));
}

/** The hash a scanned device's login is kept under (`form: login`): `stationLoginHash` of @makan/contracts, the one the claim sends. */
export function loginHashOf(login: string): LoginHash {
  return LoginHash.parse(stationLoginHash(login));
}

/** A closed series whose login may still send that series' unsent sales, until `uploadUntil` by the cloud's clock. */
export const UploadOnly = z.object({ series: Series, loginHash: LoginHash, uploadUntil: Instant });

/**
 * A station as the command center set it and its latest bind left it, at
 * its outlet (`outletId`) or, a stock station, at its stock location
 * (`stockLocationId`), never both.
 * `series` is its current series, null until a device is first bound
 * ("not set up"), `claimedAt` when that series was spent (a device took it,
 * or the take passed it), and `loginHash` that series' login (null until a
 * device takes it); `uploadOnly` the closed series of the last 7 days that may still send.
 * `unboundAt` is when a manager cut the device off (`station unbound`): no
 * login of the station signs in or sends until the next bind, which clears it.
 */
export const StationRow = z.object({
  stationId: StationId,
  outletId: OutletId.optional(),
  stockLocationId: StockLocationId.optional(),
  name: StationName,
  role: StationRole,
  stationCode: StationCode.nullable(),
  series: Series.nullable(),
  seenSeries: Series.nullable(),
  claimHash: ClaimHash.nullable(),
  claimedAt: Instant.nullable(),
  loginHash: LoginHash.nullable(),
  uploadOnly: z.array(UploadOnly),
  boundAt: Instant.nullable(),
  unboundAt: Instant.nullable(),
});
export type StationRow = z.infer<typeof StationRow>;

const higher = (a: Series | null, b: Series): Series => (a !== null && a > b ? a : b);

export const stations = defineProjection({
  name: 'stations',
  /** An outlet manager reads the stations of their outlets only (staff-roles R7). */
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  intent: "The stations of the group: the outlet each device is bound to, or the stock location a stock station is, its name, its role (cashier, voucher, unattended, kds or stock), its receipt letters, its series and that series' login, the closed series whose logins may still send their unsent sales, and when a manager cut its device off.",
  consumes: [StationSet, StationBound, StationRenamed, SeriesTaken, SeriesPassed, StationUnbound],
  row: StationRow,
  query: z.object({ stationId: StationId.optional(), outletId: OutletId.optional(), limit: z.number().int().min(1).max(500).default(100), after: StationId.optional() }),
  stationField: 'stationId',
  keyOf: (event) => event.payload.stationId,
  apply: (row, event) => {
    switch (event.kind) {
      case 'station set': {
        const { stationId, name, role, stationCode } = event.payload;
        return { series: null, seenSeries: null, claimHash: null, claimedAt: null, loginHash: null, uploadOnly: [], boundAt: null, unboundAt: null, ...row, stationId, ...placeOf(event.payload), name, role, stationCode };
      }
      case 'station bound': {
        const { stationId, name, role, stationCode, claimHash, series, previous, legacyTokenHash } = event.payload;
        const kept = (row?.uploadOnly ?? []).filter((entry) => isBefore(event.eventTime, entry.uploadUntil));
        const closed = previous?.loginHash == null ? [] : [{ series: previous.series, loginHash: previous.loginHash, uploadUntil: previous.uploadUntil }];
        // The higher series, so a v1 bind read as series 1 never lowers a station's series (station-stream-epoch.md 10.10).
        const current = higher(row?.series ?? null, series);
        return {
          stationId,
          ...placeOf(event.payload),
          name,
          role,
          stationCode: stationCode ?? row?.stationCode ?? null,
          series: current,
          seenSeries: higher(row?.seenSeries ?? null, current),
          claimHash,
          claimedAt: null,
          loginHash: legacyTokenHash === null ? null : LoginHash.parse(legacyTokenHash),
          uploadOnly: [...kept, ...closed],
          boundAt: event.eventTime,
          unboundAt: null,
        };
      }
      case 'series taken':
        if (row === undefined) throw new Error(`no station '${event.payload.stationId}' to take a series of`);
        return { ...row, claimedAt: event.eventTime, loginHash: event.payload.loginHash };
      case 'station renamed':
        if (row === undefined) throw new Error(`no station '${event.payload.stationId}' to rename`);
        return { ...row, name: event.payload.name };
      case 'series passed':
        // Spent like a take, with no login: the next bind numbers past `seenSeries`.
        if (row === undefined) throw new Error(`no station '${event.payload.stationId}' to pass a series of`);
        return { ...row, claimedAt: event.eventTime, seenSeries: higher(row.seenSeries, event.payload.seenSeries) };
      // No 7 days, unlike a reset: every login of the station is cut at once, and the series stays so the next bind numbers past it.
      case 'station unbound':
        if (row === undefined) throw new Error(`no station '${event.payload.stationId}' to unbind`);
        return { ...row, loginHash: null, uploadOnly: [], unboundAt: event.eventTime };
    }
  },
});

/** The key of a station's place: its outlet's id, or a stock station's stock location's. */
export const placeKeyOf = (place: { readonly outletId?: OutletId | undefined; readonly stockLocationId?: StockLocationId | undefined }): string => place.outletId ?? place.stockLocationId ?? '';

/**
 * The receipt letters each station of an outlet holds, by outlet, so a bind
 * finds a taken code in one read: a code is the station's that holds it now.
 * A stock location's stations, by stock location, the same way.
 */
export const stationCodes = defineProjection({
  name: 'station-codes',
  staffReads: { 'operations-manager': 'all' },
  intent: "The receipt letters of each outlet's stations, and of each stock location's stock stations, so no two stations of one place show the same letters.",
  consumes: [StationSet, StationBound],
  row: z.object({ outletId: OutletId.optional(), stockLocationId: StockLocationId.optional(), codes: z.array(z.object({ stationCode: StationCode, stationId: StationId })) }),
  query: z.object({ outletId: OutletId.optional(), limit: z.number().int().min(1).max(500).default(100), after: OutletId.optional() }),
  keyOf: (event) => (event.payload.stationCode === null ? null : placeKeyOf(event.payload)),
  apply: (row, event) => {
    const { stationId, stationCode } = event.payload;
    const others = (row?.codes ?? []).filter((held) => held.stationId !== stationId);
    return { ...placeOf(event.payload), codes: stationCode === null ? others : [...others, { stationCode, stationId }] };
  },
});

/** Which group's station a pairing QR's hash was scanned onto, the series that bind started, and whether it is spent: a device took that series, or the take passed it. A scan no device took is free again once its station was unbound or scanned anew: the bind decider reads that from the station's `stations` row, and so must the claim route. */
export const PairingHolderRow = z.object({ claimHash: ClaimHash, groupId: GroupId, stationId: StationId, series: Series, boundAt: Instant, taken: z.boolean() });
export type PairingHolderRow = z.infer<typeof PairingHolderRow>;

/**
 * The claim route's lookup, across every group: a device that shows a pairing
 * QR knows neither its group nor its station until a manager scans it, so its
 * claim names only its secret, and the cloud finds the bind by the secret's
 * hash. Never queried (it names other groups). Across groups, so a purge of
 * one group refuses the events it folds (pg-store purge), as `host-holders`.
 */
export const pairingHolders = defineProjection({
  name: 'pairing-holders',
  intent: "Which group's station each scanned pairing QR binds, across every group, so a device that knows only its own secret finds its binding.",
  acrossGroups: true,
  consumes: [StationBound, SeriesTaken, SeriesPassed],
  row: PairingHolderRow,
  keyOf: (event) => event.payload.claimHash,
  apply: (row, event) => {
    const { claimHash, stationId } = event.payload;
    if (claimHash === null) throw new Error('a token bind holds no pairing QR');
    switch (event.kind) {
      case 'station bound':
        // The decider refuses a hash another group holds; reaching here means two binds raced for it, and the later transaction must not commit.
        if (row !== undefined && row.groupId !== event.groupId) throw new Error(`pairing QR ${claimHash} is held by another group`);
        return { claimHash, groupId: event.groupId, stationId, series: event.payload.series, boundAt: event.eventTime, taken: false };
      case 'series taken':
      case 'series passed':
        if (row === undefined) throw new Error(`no bind holds pairing QR ${claimHash}`);
        return { ...row, taken: true };
    }
  },
});

export const MarketRow = z.object({ market: MarketCode, setAt: Instant });
export type MarketRow = z.infer<typeof MarketRow>;

/**
 * Public: the join page reads the group's phone country and currency before
 * anyone signs in. No row until `set market`: readers pass `row?.market` to
 * marketOf (@makan/contracts), which reads undefined as Malaysia.
 */
export const market = defineProjection({
  name: 'market',
  /** Shared group data: an outlet manager reads every row (staff-roles section 2). */
  staffReads: { 'outlet-manager': 'all' },
  intent: 'The country the group trades in, once set; Malaysia until then.',
  public: true,
  consumes: [MarketSet],
  row: MarketRow,
  keyOf: () => GROUP_ROW,
  apply: (_row, event) => ({ market: event.payload.market, setAt: event.eventTime }),
});

export const EditionRow = z.object({ edition: Edition, setAt: Instant });
export type EditionRow = z.infer<typeof EditionRow>;

export const edition = defineProjection({
  name: 'edition',
  staffReads: { 'outlet-manager': 'all' },
  intent: 'Which parts of Makan the group runs, and since when, once our ops set it; the whole suite until then.',
  consumes: [EditionSet],
  row: EditionRow,
  keyOf: () => GROUP_ROW,
  apply: (_row, event) => ({ edition: event.payload.edition, setAt: event.eventTime }),
});

/**
 * When the group first had a brand or an outlet: from then on it trades, as
 * Malaysia when it set no market, and `set market` may no longer change that.
 * A new outlet may still name another market: that is how a group gains its second.
 * A row of its own because a decider loads rows by key and cannot ask whether
 * any brand exists.
 */
export const marketInUse = defineProjection({
  name: 'market-in-use',
  staffReads: { 'operations-manager': 'all' },
  intent: 'Since when the group has had a brand or an outlet, which fixes the country it trades in.',
  consumes: [BrandSet, OutletSet],
  row: z.object({ since: Instant }),
  keyOf: () => GROUP_ROW,
  apply: (row, event) => row ?? { since: event.eventTime },
});

/** `removedAt` once removed: a removed host is kept, so the list shows what the group's links carried and when. */
export const HostRow = z.object({ host: CustomHost, addedAt: Instant, removedAt: Instant.nullable() });
export type HostRow = z.infer<typeof HostRow>;

export const hosts = defineProjection({
  name: 'hosts',
  intent: "The hosts of the group's own domain, held or removed: the links and card QR codes the system makes for the group carry the earliest added one it still holds.",
  consumes: [HostAdded, HostRemoved],
  row: HostRow,
  /** Shared group data: an outlet manager reads every row (staff-roles section 2). */
  staffReads: { 'outlet-manager': 'all' },
  query: z.object({ host: CustomHost.optional(), limit: z.number().int().min(1).max(100).default(100), after: CustomHost.optional() }),
  keyOf: (event) => event.payload.host,
  apply: (row, event) => {
    switch (event.kind) {
      case 'host added':
        return { host: event.payload.host, addedAt: row !== undefined && row.removedAt === null ? row.addedAt : event.eventTime, removedAt: null };
      case 'host removed':
        return { host: event.payload.host, addedAt: row?.addedAt ?? event.eventTime, removedAt: event.eventTime };
    }
  },
});

/** `groupId` null once the host was removed: a removed host is free for any group to add. */
export const HostHolderRow = z.object({ host: CustomHost, groupId: GroupId.nullable() });
export type HostHolderRow = z.infer<typeof HostHolderRow>;

/**
 * Which group holds each host, across every group: the cloud resolves a
 * request's Host header through it, and `add host` refuses a host another
 * group holds. Never queried (it names other groups).
 */
export const hostHolders = defineProjection({
  name: 'host-holders',
  intent: 'Which group holds each host of a domain of its own, across every group, so a host is one group\'s and a request on it is that group\'s.',
  acrossGroups: true,
  consumes: [HostAdded, HostRemoved],
  row: HostHolderRow,
  keyOf: (event) => event.payload.host,
  apply: (row, event) => {
    const holder = row?.groupId ?? null;
    switch (event.kind) {
      case 'host added':
        // The decider refuses a host another group holds; reaching here means two groups raced for it, and the loser's transaction must not commit.
        if (holder !== null && holder !== event.groupId) throw new Error(`host '${event.payload.host}' is held by another group`);
        return { host: event.payload.host, groupId: event.groupId };
      case 'host removed':
        return { host: event.payload.host, groupId: holder === event.groupId ? null : holder };
    }
  },
});

const StyleChange = <S extends z.ZodType>(style: S) => z.object({ closeStyle: style, at: Instant });

/**
 * How the group and each outlet close their business days, every change with
 * when it was made (business-day-close.md B15): a change applies from each
 * outlet's next business day (B3), so business-day reads the whole history to
 * find the style in force for a day. No change yet is flexible close,
 * followed by every outlet.
 */
export const closings = defineProjection({
  name: 'closings',
  staffReads: { 'operations-manager': 'all' },
  intent: "How the group's and each outlet's business days close, every change with when it was made.",
  consumes: [GroupClosingSet, OutletClosingSet],
  row: z.object({ group: z.array(StyleChange(CloseStyle)), outlets: z.array(z.object({ outletId: OutletId, changes: z.array(StyleChange(OutletCloseStyle)) })) }),
  keyOf: () => GROUP_ROW,
  apply: (current, event) => {
    const row = current ?? { group: [], outlets: [] };
    if (event.kind === 'group closing set') return { ...row, group: [...row.group, { closeStyle: event.payload.closeStyle, at: event.eventTime }] };
    const { outletId, closeStyle } = event.payload;
    const change = { closeStyle, at: event.eventTime };
    const held = row.outlets.some((outlet) => outlet.outletId === outletId);
    return { ...row, outlets: held ? row.outlets.map((outlet) => (outlet.outletId === outletId ? { outletId, changes: [...outlet.changes, change] } : outlet)) : [...row.outlets, { outletId, changes: [change] }] };
  },
});
export type ClosingsRow = z.infer<typeof closings.row>;

/** How a login's hash was made: `legacy` from a device-made token (`station token:`), `login` from the login a kiosk made at set-up (`station login:`). A lookup matches only rows of its own form. */
export const LoginForm = z.enum(['legacy', 'login']);
export type LoginForm = z.infer<typeof LoginForm>;

/** One station login: the station, outlet (or a stock station's stock location) and series it was given for. Current while its series is the station's; upload only while the station's `uploadOnly` holds its series. */
export const StationLoginRow = z.object({ loginHash: LoginHash, form: LoginForm, stationId: StationId, outletId: OutletId.optional(), stockLocationId: StockLocationId.optional(), series: Series });
export type StationLoginRow = z.infer<typeof StationLoginRow>;

/**
 * Every station login the group gave, keyed by its hash: every upload and
 * every pull finds its login here in one lookup, then the station's row by
 * id (D-026 shape addendum 8). The row holds the outlet and station of the
 * login's series, so a stream drained after its station moved outlets is
 * checked against the outlet it was bound to. A token bind, and a v1 bind,
 * give a `legacy` login at once; a kiosk's `login` comes with the series it took.
 */
export const stationLogins = defineProjection({
  name: 'station-logins',
  intent: 'Every station login the group gave, by its hash: how the hash was made, and the station, outlet or stock location, and series it was given for.',
  consumes: [SeriesTaken, StationBound],
  row: StationLoginRow,
  query: z.object({ stationId: StationId.optional(), limit: z.number().int().min(1).max(500).default(100), after: LoginHash.optional() }),
  keyOf: (event) => (event.kind === 'station bound' ? event.payload.legacyTokenHash : event.payload.loginHash),
  apply: (_row, event) => {
    if (event.kind === 'series taken') {
      const { loginHash, stationId, series } = event.payload;
      return { loginHash, form: 'login' as const, stationId, ...placeOf(event.payload), series };
    }
    const { legacyTokenHash, stationId, series } = event.payload;
    if (legacyTokenHash === null) throw new Error('a bind without a token gives no login');
    return { loginHash: LoginHash.parse(legacyTokenHash), form: 'legacy' as const, stationId, ...placeOf(event.payload), series };
  },
});

/** A kiosk stream's safety stop: appends kept aside for not fitting, counted per business day of its outlet (`shelvedOn`); `heldAt` from the stop until the owner resumes it. */
export const HeldStreamRow = z.object({ stationId: StationId, stream: StationStream, held: z.boolean(), heldAt: Instant.nullable(), keptAsideToday: z.number().int().min(0), shelvedOn: BusinessDate });
export type HeldStreamRow = z.infer<typeof HeldStreamRow>;

/**
 * Each kiosk stream the cloud kept appends aside from, keyed by stream: the
 * count of appends kept aside on the outlet's current business day, which a
 * new business day starts again, and whether the safety stop holds it back
 * (station-stream-epoch.md 10.9). The ingest route reads its upload state here.
 */
export const heldStreams = defineProjection({
  name: 'held-streams',
  staffReads: { 'operations-manager': 'all' },
  intent: "Each kiosk stream with appends kept aside: how many on its outlet's business day, and whether the safety stop holds it back, since when.",
  consumes: [StreamEventsKeptAside, StreamHeldBack, HeldStreamResumed],
  row: HeldStreamRow,
  query: z.object({ stationId: StationId.optional(), held: z.boolean().optional(), limit: z.number().int().min(1).max(500).default(100), after: StationStream.optional() }),
  keyOf: (event) => event.payload.stream,
  apply: (row, event) => {
    switch (event.kind) {
      case 'stream events kept aside': {
        const { stationId, stream, shelvedOn, why } = event.payload;
        const sameDay = row !== undefined && row.shelvedOn === shelvedOn;
        // Only an append that does not fit counts toward the safety stop (D-026 addendum 2.2); a clash's appends are kept aside without it.
        const counted = why === 'does not fit' ? 1 : 0;
        return { stationId, stream, held: row?.held ?? false, heldAt: row?.heldAt ?? null, keptAsideToday: (sameDay ? row.keptAsideToday : 0) + counted, shelvedOn };
      }
      case 'stream held back': {
        const { stationId, stream, keptAsideToday, shelvedOn } = event.payload;
        return { stationId, stream, held: true, heldAt: event.eventTime, keptAsideToday, shelvedOn };
      }
      case 'held stream resumed':
        // The decider refuses a stream that is not held back (`not held back`).
        if (row === undefined) throw new Error(`no held stream '${event.payload.stream}' to resume`);
        return { ...row, held: false, heldAt: null, keptAsideToday: 0 };
    }
  },
});

/** One kept-aside append: its sequences and event ids, why, the money it read, the business day it was kept aside on and the one it was sold on, and when. */
const KeptAsideRow = z.object({ keptAsideId: KeptAsideId, stationId: StationId, stream: StationStream, fromSequence: Sequence, throughSequence: Sequence, eventIds: z.array(EventId), why: KeptAsideWhy, money: KeptAsideMoney.nullable(), shelvedOn: BusinessDate, soldOn: BusinessDate.nullable(), keptAt: Instant });
type KeptAsideRow = z.infer<typeof KeptAsideRow>;

/**
 * Every append of a kiosk stream the cloud kept aside, one row per kept-aside
 * id: the owner's list, the nightly reconciliation and the AutoCount day
 * file's cut all read one row. The bodies stay in the cloud's
 * `kept_aside_events` table, never projected.
 */
export const keptAsideEvents = defineProjection({
  name: 'kept-aside-events',
  staffReads: { 'operations-manager': 'all' },
  intent: "Every append of a kiosk stream the cloud kept aside: its sequences and event ids, why, the money it read, the business day it was kept aside on and the one its sales belong to, and when.",
  consumes: [StreamEventsKeptAside],
  row: KeptAsideRow,
  query: z.object({ stationId: StationId.optional(), stream: StationStream.optional(), limit: z.number().int().min(1).max(500).default(100), after: KeptAsideId.optional() }),
  keyOf: (event) => event.payload.keptAsideId,
  apply: (row, event) => {
    const { keptAsideId, stationId, stream, fromSequence, throughSequence, eventIds, why, money, shelvedOn, soldOn } = event.payload;
    // Kept once: the decider keeps an id aside only once, and the first record stands.
    return row ?? { keptAsideId, stationId, stream, fromSequence, throughSequence, eventIds, why, money, shelvedOn, soldOn, keptAt: event.eventTime };
  },
});


/** A single media slot's row key: its feature and its name. */
export const mediaSlotKey = (feature: string, slot: string): string => `${feature}/${slot}`;

export const mediaSlots = defineProjection({
  name: 'media-slots',
  /** Shared group data: an outlet manager reads every row (staff-roles section 2). */
  staffReads: { 'outlet-manager': 'all' },
  intent: "The picture each of the group's single media slots shows now, by feature and slot: what every page that uses a slot reads, so one upload shows everywhere. A slot never set has no row; one cleared holds no picture.",
  // The business's public face: the ordering site reads its logo and badge here.
  public: true,
  consumes: [MediaSlotSet],
  row: z.object({ feature: FeatureName, slot: MediaSlotName, mediaId: MediaId.nullable(), setAt: Instant }),
  query: z.object({ limit: z.number().int().min(1).max(500).default(100) }),
  keyOf: (event) => mediaSlotKey(event.payload.feature, event.payload.slot),
  apply: (_row, event) => ({ feature: event.payload.feature, slot: event.payload.slot, mediaId: event.payload.after, setAt: event.eventTime }),
});

const LegalEntityVersion = z.object({ from: BusinessDate, values: LegalEntityDetails, contactNumberChanged: z.boolean() });

const LegalEntityRow = z.object({ legalEntityId: LegalEntityId, versions: z.array(LegalEntityVersion).min(1), setBy: StaffId.nullable(), setAt: Instant });
export type LegalEntityRow = z.infer<typeof LegalEntityRow>;

export const legalEntities = defineProjection({
  name: 'legal-entities',
  intent: "The legal entities of the group: each one's versions, each with its registered name, SSM number in both forms, TIN, SST registration, MSIC code, business activity and address, the first business day they apply to, and whether its contact number changed; who set it last and when.",
  consumes: [LegalEntitySet],
  row: LegalEntityRow,
  query: z.object({ legalEntityId: LegalEntityId.optional(), limit: z.number().int().min(1).max(500).default(100), after: LegalEntityId.optional() }),
  keyOf: (event) => event.payload.legalEntityId,
  apply: (row, event) => {
    const { legalEntityId, from, contactNumberChanged, ...values } = event.payload;
    const versions = placeVersion(row?.versions ?? [], { from, values, contactNumberChanged }, (held, next) => !next.contactNumberChanged && sameValue(held.values, next.values));
    return { legalEntityId, versions, setBy: event.actor.kind === 'staff' ? event.actor.staffId : null, setAt: event.eventTime };
  },
});

const SsmNumbersVersion = z.object({ from: BusinessDate, ssmNumber: SsmNumber, oldSsmNumber: OldSsmNumber.nullable() });

/**
 * The SSM numbers of each legal entity of the group, by version: `set legal entity` reads it to refuse one with an SSM
 * number, in either form, that another legal entity's version in force on a business day still open, or a later one,
 * holds (`legal entity already recorded`). One row for the group, since a legal entity holds two forms and a row has
 * one key.
 */
export const ssmNumberHolders = defineProjection({
  name: 'ssm-number-holders',
  intent: 'The SSM numbers, in both forms, each legal entity of the group holds, by the business day each applies from, so one SSM number is one legal entity of the group on any business day still open.',
  consumes: [LegalEntitySet],
  row: z.object({ holders: z.array(z.object({ legalEntityId: LegalEntityId, versions: z.array(SsmNumbersVersion).min(1) })) }),
  keyOf: () => GROUP_ROW,
  apply: (row, event) => {
    const { legalEntityId, ssmNumber, oldSsmNumber, from } = event.payload;
    const holders = row?.holders ?? [];
    const held = holders.find((holder) => holder.legalEntityId === legalEntityId);
    const versions = placeVersion(held?.versions ?? [], { from, ssmNumber, oldSsmNumber }, (a, b) => a.ssmNumber === b.ssmNumber && a.oldSsmNumber === b.oldSsmNumber);
    return { holders: held === undefined ? [...holders, { legalEntityId, versions }] : holders.map((holder) => (holder === held ? { legalEntityId, versions } : holder)) };
  },
});

/**
 * Each outlet of the group with the reporting hour that dates its business days, the market whose zone they are in
 * (only when the outlet named one), and the legal entities it trades under by version (empty before its first):
 * `set legal entity` reads it to date a change after every business day, open or closed, an outlet traded under the
 * legal entity. One row for the group, since a decider loads rows by key and cannot list the outlets.
 */
export const outletLegalEntities = defineProjection({
  name: 'outlet-legal-entities',
  intent: "Each outlet's reporting hour and market and the legal entities it trades under, each from the business day it applies to, so a legal entity's change applies after every business day an outlet traded under it.",
  consumes: [OutletSet, OutletLegalEntitySet],
  row: z.object({ outlets: z.array(z.object({ outletId: OutletId, reportingHour: ReportingHour, market: MarketCode.optional(), versions: z.array(OutletLegalEntityVersion) })) }),
  keyOf: () => GROUP_ROW,
  apply: (row, event) => {
    const outlets = row?.outlets ?? [];
    const held = outlets.find((outlet) => outlet.outletId === event.payload.outletId);
    const next =
      event.kind === 'outlet set'
        ? { outletId: event.payload.outletId, reportingHour: event.payload.reportingHour, ...(event.payload.market !== undefined && { market: event.payload.market }), versions: held?.versions ?? [] }
        : { ...(held ?? missingOutlet(event.payload.outletId)), versions: placeVersion(held?.versions ?? [], { from: event.payload.from, legalEntityId: event.payload.legalEntityId }, sameLegalEntity) };
    return { outlets: held === undefined ? [...outlets, next] : outlets.map((outlet) => (outlet === held ? next : outlet)) };
  },
});

export type OutletLegalEntitiesRow = z.infer<typeof outletLegalEntities.row>;

function missingOutlet(outletId: string): never {
  throw new Error(`outlet ${outletId} set to a legal entity before it was set`);
}

export const projections = [brands, groupName, outlets, stations, stationCodes, pairingHolders, market, marketInUse, edition, hosts, hostHolders, closings, stationLogins, heldStreams, keptAsideEvents, mediaSlots, legalEntities, ssmNumberHolders, outletLegalEntities] as const;
