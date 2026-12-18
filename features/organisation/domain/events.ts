import { z } from 'zod';
import { EventId, FeatureName, GROUP_KIND, Instant, LegalEntityId, MediaId, MediaSlotName, MarketCode, OutletId, RecordId, STATION_KIND, Sequence, StationId, StockLocationId, StationStream, Series, defineEvent, type EventOf } from '@makan/contracts';
import { BrandMark, BrandName, BusinessDate, ClaimHash, CloseStyle, ClosedStream, CustomHost, GroupName, GroupRegistration, KeptAsideId, LegalEntityDetails, KeptAsideMoney, KeptAsideWhy, LoginHash, LogoUrl, OutletCloseStyle, OutletName, ReportingHour, StationCode, StationName, StationRole, TradingMode, VersionFrom, Edition } from './commands.ts';
import { SET_ASIDE_REASON_LEAST, SET_ASIDE_REASON_MOST } from './values.ts';

export const BrandSet = defineEvent({
  kind: 'brand set',
  version: 1,
  intent: 'A brand of the group, as it now stands: its name, and its mark, logo and square logo when it has them.',
  payload: z.object({ brandId: RecordId, name: BrandName, mark: BrandMark.optional(), logoUrl: LogoUrl.optional(), squareLogoUrl: LogoUrl.optional() }),
  traits: GROUP_KIND,
});

export const GroupNamed = defineEvent({
  kind: 'group named',
  version: 1,
  intent: "The group's own name, logo, square logo, header photo and registration, as they now stand.",
  payload: z.object({ name: GroupName, logoUrl: LogoUrl.optional(), squareLogoUrl: LogoUrl.optional(), headerPhotoUrl: LogoUrl.optional(), registration: GroupRegistration.optional() }),
  traits: GROUP_KIND,
});

export const OutletSet = defineEvent({
  kind: 'outlet set',
  version: 1,
  intent: "An outlet of a brand, as it now stands: its name, the reporting hour that closes its business day, and its country when it names one; without one it trades in the group's. `trading: test` marks a test outlet; without it the outlet is live.",
  payload: z.object({ outletId: OutletId, brandId: RecordId, name: OutletName, reportingHour: ReportingHour, market: MarketCode.optional(), trading: z.literal(TradingMode.enum.test).optional() }),
  traits: GROUP_KIND,
});

export const StationTokenHash = z.string().length(64).brand<'StationTokenHash'>();
export type StationTokenHash = z.infer<typeof StationTokenHash>;

/** The series a bind closed: its login (null when no kiosk took it), which may still send that series' unsent sales until `uploadUntil`. */
export const PreviousBinding = z.object({ series: Series, loginHash: LoginHash.nullable(), uploadUntil: Instant });
export type PreviousBinding = z.infer<typeof PreviousBinding>;

const StationBoundV1 = z.object({ stationId: StationId, outletId: OutletId, name: StationName, role: StationRole, tokenHash: StationTokenHash });

/** How long the login of a closed series may still send its unsent sales (Joel, 2026-11-06). */
export const UPLOAD_AFTER_RESET_DAYS = 7;

export const StationSet = defineEvent({
  kind: 'station set',
  version: 1,
  intent: "A station is on its outlet's list in the command center, with its name, role and receipt letters: a manager may scan a device onto it. A stock station is on one stock location's list instead (`stockLocationId`, and no `outletId`). Set again, it keeps its binding, its login and its series.",
  payload: z.object({ stationId: StationId, outletId: OutletId.optional(), stockLocationId: StockLocationId.optional(), name: StationName, role: StationRole, stationCode: StationCode }),
  traits: GROUP_KIND,
});

export const StationBound = defineEvent({
  kind: 'station bound',
  version: 2,
  intent:
    "A device was bound to an outlet as a cashier, voucher, unattended or kitchen station, or to one stock location as a stock station (`stockLocationId`, and no `outletId`), starting the station's next series: by a scan of its pairing QR (`claimHash`, the hash the device takes the series with), its station as the command center set it, or with the hash of a token the device holds (`legacyTokenHash`), which is its login at once. `previous` is the series it closed, whose login may send that series' unsent sales until `uploadUntil` and nothing else. v1 bound with a token only: it reads as series 1 with that token's hash as its login.",
  payload: z.object({
    stationId: StationId,
    outletId: OutletId.optional(),
    stockLocationId: StockLocationId.optional(),
    name: StationName,
    stationCode: StationCode.nullable(),
    role: StationRole,
    claimHash: ClaimHash.nullable(),
    series: Series,
    previous: PreviousBinding.nullable(),
    legacyTokenHash: StationTokenHash.nullable(),
  }),
  traits: GROUP_KIND,
  upcast: {
    // Pure (fnb-pos station-stream-epoch.md 10.10): no v1 stream ever reached the cloud, so series 1 clashes with none, and the fold keeps the higher series.
    1: (older) => {
      const { stationId, outletId, name, role, tokenHash } = StationBoundV1.parse(older);
      return { stationId, outletId, name, stationCode: null, role, claimHash: null, series: Series.parse(1), previous: null, legacyTokenHash: tokenHash };
    },
  },
});

export const StationRenamed = defineEvent({
  kind: 'station renamed',
  version: 1,
  intent: 'A bound station shows another name; its login and its series stay.',
  payload: z.object({ stationId: StationId, name: StationName }),
  traits: GROUP_KIND,
});

/** Why a manager unbound a station: trimmed, 10 to 500 characters. */
export const UnbindReason = z.string().min(SET_ASIDE_REASON_LEAST).max(SET_ASIDE_REASON_MOST).brand<'UnbindReason'>();

export const StationUnbound = defineEvent({
  kind: 'station unbound',
  version: 1,
  intent:
    "A manager cut the device off its station, with a reason: the login of `series`, the station's current series, can neither sell nor send from now on, and no closed series' login may send what it still holds, with no 7 days. The manager is the actor. The station stays on its outlet's list, or a stock station on its stock location's; the next scan onto it starts the series after `series`.",
  payload: z.object({ stationId: StationId, outletId: OutletId.optional(), stockLocationId: StockLocationId.optional(), series: Series, reason: UnbindReason }),
  traits: GROUP_KIND,
});

export const SeriesTaken = defineEvent({
  kind: 'series taken',
  version: 1,
  intent: "A device took its binding's series, once, at the outlet it was bound to (or the stock location, for a stock station), with the pairing QR's hash it was scanned by (`claimHash`, spent from then on) and the hash of the login it made: that login may now sell and send the series' stream. `holdsPrevious` is the highest sequence it said it holds of the previous series' stream, 0 when that stream wrote nothing, null when it holds none.",
  payload: z.object({ stationId: StationId, outletId: OutletId.optional(), stockLocationId: StockLocationId.optional(), series: Series, claimHash: ClaimHash, holdsPrevious: z.union([Sequence, z.literal(0)]).nullable(), loginHash: LoginHash }),
  traits: GROUP_KIND,
});

export const SeriesPassed = defineEvent({
  kind: 'series passed',
  version: 1,
  intent: "A kiosk's take of a series came to a series not above one the kiosk or the cloud already saw (a cloud restored from a copy older than the kiosk): the series is spent and its pairing QR (`claimHash`) with it, and the station's next binding numbers from past `seenSeries`, so a series is never given twice.",
  payload: z.object({ stationId: StationId, series: Series, claimHash: ClaimHash, seenSeries: Series }),
  traits: GROUP_KIND,
});

export const SeriesStarted = defineEvent({
  kind: 'series started',
  version: 1,
  intent: "A station began a new series on a device that still held its previous one: the series it closed and that stream's last sequence (0 when it wrote none). A kiosk whose storage was wiped writes none; its reset is on the record as the `station bound` that closed the series.",
  payload: z.object({ previous: ClosedStream }),
  traits: STATION_KIND,
});

export const StreamEventsKeptAside = defineEvent({
  kind: 'stream events kept aside',
  version: 1,
  intent:
    "The cloud kept one append of a kiosk's stream aside, whole: its sequences `fromSequence` through `throughSequence` and their event ids, why (it does not fit its stream's outlet, station or trading; it clashes with what the cloud holds; or it came after such a clash), the money it read, null when it had no bill or its body did not parse, the business day it was kept aside on and the one it was sold on. The system is the actor. Nothing of it counts in the outlet's sales; the owner reviews it.",
  payload: z.object({ keptAsideId: KeptAsideId, stationId: StationId, stream: StationStream, fromSequence: Sequence, throughSequence: Sequence, eventIds: z.array(EventId).min(1), why: KeptAsideWhy, money: KeptAsideMoney.nullable(), shelvedOn: BusinessDate, soldOn: BusinessDate.nullable() }),
  traits: GROUP_KIND,
});

/** A reason as kept: trimmed, 10 to 500 characters. */
export const SetAsideReason = z.string().min(SET_ASIDE_REASON_LEAST).max(SET_ASIDE_REASON_MOST).brand<'SetAsideReason'>();
export type SetAsideReason = z.infer<typeof SetAsideReason>;

export const StreamHeldBack = defineEvent({
  kind: 'stream held back',
  version: 1,
  intent: "The safety stop: a kiosk stream had more appends kept aside for not fitting in one business day than the cloud keeps aside by itself, so the cloud stopped keeping them aside and held the stream back at `sequence`, with `keptAsideToday` appends kept aside that day. The system is the actor, once per stop. Its later sales wait behind it and the owner is alerted, until the owner resumes it.",
  payload: z.object({ stationId: StationId, stream: StationStream, sequence: Sequence, keptAsideToday: z.number().int().min(0), shelvedOn: BusinessDate }),
  traits: GROUP_KIND,
});

export const HeldStreamResumed = defineEvent({
  kind: 'held stream resumed',
  version: 1,
  intent: "The owner resumed a kiosk stream the safety stop held back, with a reason: its later sales land again, and that business day's count of appends kept aside starts again from 0. The owner is the actor.",
  payload: z.object({ stationId: StationId, stream: StationStream, reason: SetAsideReason }),
  traits: GROUP_KIND,
});

export const MarketSet = defineEvent({
  kind: 'market set',
  version: 1,
  intent: 'The country the group trades in: what its phone numbers, clock, currency and locale follow.',
  payload: z.object({ market: MarketCode }),
  traits: GROUP_KIND,
});

export const HostAdded = defineEvent({
  kind: 'host added',
  version: 1,
  intent: "The group holds a host of its own domain: a request on it is the group's, and no other group may hold it.",
  payload: z.object({ host: CustomHost }),
  traits: GROUP_KIND,
});

export const HostRemoved = defineEvent({
  kind: 'host removed',
  version: 1,
  intent: 'The group no longer holds the host: a request on it is refused, and another group may add it.',
  payload: z.object({ host: CustomHost }),
  traits: GROUP_KIND,
});

export const EditionSet = defineEvent({
  kind: 'edition set',
  version: 1,
  intent: 'Our ops set which parts of Makan the group runs: a command of a part it does not run is refused, and its pages are hidden. The actor and the event time say who set it and when.',
  payload: z.object({ edition: Edition }),
  traits: GROUP_KIND,
});

export const GroupClosingSet = defineEvent({
  kind: 'group closing set',
  version: 1,
  intent: "How the group's business days close, as it now stands: from each outlet's next business day.",
  payload: z.object({ closeStyle: CloseStyle }),
  traits: GROUP_KIND,
});

export const OutletClosingSet = defineEvent({
  kind: 'outlet closing set',
  version: 1,
  intent: "How one outlet's business days close, its own or the group's, as it now stands: from the outlet's next business day.",
  payload: z.object({ outletId: OutletId, closeStyle: OutletCloseStyle }),
  traits: GROUP_KIND,
});

export const MediaSlotSet = defineEvent({
  kind: 'media slot set',
  version: 1,
  intent: 'A single media slot now shows another picture, or none: the one before and the one after, by media id.',
  payload: z.object({ feature: FeatureName, slot: MediaSlotName, before: MediaId.nullable(), after: MediaId.nullable() }),
  traits: GROUP_KIND,
});

export const LegalEntitySet = defineEvent({
  kind: 'legal entity set',
  version: 1,
  intent:
    "A version of a legal entity of the group: its registered name, SSM number (and its older form, null when none), TIN, SST registration (null when never registered), MSIC code, business activity and address, which apply to business days dated on or after `from` until a later version's `from`; it replaces any version dated on or after its own. Its contact number, personal, is in the `legal entity phone` record, never here. `from` is the later of the earliest business day open at any outlet of the group (with none, the date in Malaysia's zone at the event's time) and the day after the latest business day any outlet traded under the legal entity, so a change never reaches a day an outlet has open or closed under it; and never before the latest version held at the event's time. `from` is a date the calendar has. `contactNumberChanged` says whether the contact number set differs from the one in force the business day before `from`, without either number; false when no version is in force then. The owner is the actor.",
  payload: LegalEntityDetails.extend({ legalEntityId: LegalEntityId, from: VersionFrom, contactNumberChanged: z.boolean() }),
  traits: GROUP_KIND,
});

export const OutletLegalEntitySet = defineEvent({
  kind: 'outlet legal entity set',
  version: 1,
  intent:
    "A version of the legal entity an outlet trades under: on business days dated on or after `from` until a later version's `from`; it replaces any version dated on or after its own. `from` is the outlet's business day at the event's time for its first, its next business day for a change, never before the legal entity's first version nor the outlet's latest version held then. `from` is a date the calendar has. The owner is the actor.",
  payload: z.object({ outletId: OutletId, legalEntityId: LegalEntityId, from: VersionFrom }),
  traits: GROUP_KIND,
});

export const LegalEntityPhoneRevealed = defineEvent({
  kind: 'legal entity phone revealed',
  version: 1,
  intent: "The owner saw a legal entity's whole contact number: the trail of who saw it and when (the envelope). The number is never in the log.",
  payload: z.object({ legalEntityId: LegalEntityId }),
  traits: GROUP_KIND,
});

export const events = [BrandSet, GroupNamed, OutletSet, StationSet, StationBound, StationRenamed, StationUnbound, SeriesTaken, SeriesPassed, SeriesStarted, StreamEventsKeptAside, StreamHeldBack, HeldStreamResumed, MarketSet, HostAdded, HostRemoved, EditionSet, GroupClosingSet, OutletClosingSet, MediaSlotSet, LegalEntitySet, OutletLegalEntitySet, LegalEntityPhoneRevealed] as const;
export type OrganisationEvent = EventOf<(typeof events)[number]>;
