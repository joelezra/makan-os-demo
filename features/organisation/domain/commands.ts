import { z } from 'zod';
import { sha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { OPERATIONS_GATE, BusinessDay, EventId, LegalEntityId, MarketCode, NAMED_OWNER_ONLY, personal, SetMediaSlotBody, OUTLET_ID_GATE, OutletId, RecordId, Sequence, STATION_CODE_PATTERN, StationId, StockLocationId, StationStream, Series, TRADING_MODES, uuidLayout, defineCommand, type CommandOf, type Pillar } from '@makan/contracts';
import { ADDRESS_LINES_MOST, CLOSE_STYLES, CONTACT_NUMBER_PATTERN, MY_STATE_CODES, POSTCODE_PATTERN, CUSTOM_HOST_PATTERN, HASH_PATTERN, KEPT_ASIDE_CURRENCIES, KEPT_ASIDE_EVENTS_MOST, KEPT_ASIDE_WHY, MSIC_CODE_PATTERN, OLD_SSM_NUMBER_PATTERN, canonicalOldSsmNumber, canonicalSsmNumber, SET_ASIDE_REASON_MOST, SSM_NUMBER_PATTERN, SST_NUMBER_PATTERN, STATION_ROLES, STATION_TOKEN_PATTERN, EDITIONS } from './values.ts';

export const BrandName = z.string().trim().min(1).max(60).brand<'BrandName'>();
export type BrandName = z.infer<typeof BrandName>;

/** A brand's short mark, shown where it has no logo, like KM. */
export const BrandMark = z.string().trim().min(1).max(6).brand<'BrandMark'>();
export type BrandMark = z.infer<typeof BrandMark>;

/** Where a brand's logo image is served, over https. */
export const LogoUrl = z.url({ protocol: /^https$/ }).max(500).brand<'LogoUrl'>();
export type LogoUrl = z.infer<typeof LogoUrl>;

/** The group's own name, as its members and staff know it, like NGJ. */
export const GroupName = z.string().trim().min(1).max(60).brand<'GroupName'>();
export type GroupName = z.infer<typeof GroupName>;

/**
 * The company behind the group, as registered (in Malaysia with SSM): its
 * registered name, registration number and postal address. The privacy notice
 * names it as the data controller and the address members write to.
 */
export const GroupRegistration = z.object({
  legalName: z.string().trim().min(1).max(120).brand<'LegalName'>(),
  number: z.string().trim().min(1).max(40).brand<'RegistrationNumber'>(),
  address: z.string().trim().min(1).max(300).brand<'PostalAddress'>(),
});
export type GroupRegistration = z.infer<typeof GroupRegistration>;

export const OutletName = z.string().trim().min(1).max(60).brand<'OutletName'>();
export type OutletName = z.infer<typeof OutletName>;

export const ReportingHour = z.number().int().min(0).max(23);

/** An outlet's trading mode: `test` sales never reach reports, points or e-invoice. Set when the outlet is added; it never changes. */
export const TradingMode = z.enum(TRADING_MODES);

export const SetBrand = defineCommand({
  kind: 'set brand',
  intent: "Add a brand of the group, or change its name, its short mark, its logo or its square logo, which the pages a customer opens through it carry. The square logo is the brand's picture for square places (a member QR's centre), uploaded to the same brand-logo slot as the logo. Left out, a brand keeps the mark, logo and square logo it has; `removeLogo` and `removeSquareLogo` take a picture away.",
  actorKinds: ['staff'],
  schema: z.object({ brandId: RecordId.optional(), name: BrandName, mark: BrandMark.optional(), logoUrl: LogoUrl.optional(), removeLogo: z.boolean().optional(), squareLogoUrl: LogoUrl.optional(), removeSquareLogo: z.boolean().optional() }),
});

export const NameGroup = defineCommand({
  kind: 'name group',
  intent: "Set the group's own name and logo: what the command center and a member page that belongs to no one brand show. Its square logo (`squareLogoUrl`, in the same brand-logo slot) is for square places such as a member QR's centre. Its header photo (`headerPhotoUrl`, in the header-photo slot) is drawn behind the band at the top of a member's page, under a dark tint; without one the band is the brand's red. Its registration (`registration`: the company's registered name, number and postal address) is what the privacy notice names as the data controller. Left out, the group keeps the logo, square logo, header photo and registration it has; `removeLogo`, `removeSquareLogo` and `removeHeaderPhoto` take one away, and a group with no logo shows its name.",
  actorKinds: ['staff'],
  schema: z.object({ name: GroupName, logoUrl: LogoUrl.optional(), removeLogo: z.boolean().optional(), squareLogoUrl: LogoUrl.optional(), removeSquareLogo: z.boolean().optional(), headerPhotoUrl: LogoUrl.optional(), removeHeaderPhoto: z.boolean().optional(), registration: GroupRegistration.optional() }),
});

export const SetOutlet = defineCommand({
  kind: 'set outlet',
  intent: "Add an outlet of a brand, or change its name, brand or the reporting hour that closes its business day. A new outlet may trade in another country than the group's (`market`); left out, it trades in the group's. A new outlet is live unless it says `trading: test`: a test outlet's sales never reach reports, points or e-invoice. Once set, an outlet's country and trading mode stay. A change of reporting hour takes effect at a day's end, never inside a day: it is refused at a moment when the hour held and the new one would have a different business day open (`business day would move`), so it never reopens a closed day nor closes the open one early, and is taken at any time when both have the same day open.",
  actorKinds: ['staff'],
  schema: z.object({ outletId: OutletId.optional(), brandId: RecordId, name: OutletName, reportingHour: ReportingHour, market: MarketCode.optional(), trading: TradingMode.optional() }),
});

export const StationName = z.string().trim().min(1).max(40).brand<'StationName'>();
export type StationName = z.infer<typeof StationName>;

export const StationRole = z.enum(STATION_ROLES);
export type StationRole = z.infer<typeof StationRole>;

/** The secret a bound device holds, minted by the device; the group keeps only its hash, on the station's row. */
export const StationToken = z.string().regex(STATION_TOKEN_PATTERN).brand<'StationToken'>();

/** sha256 of a station login (the secret a kiosk makes at set-up and keeps), as hex: the cloud keeps only this, and finds the login's row of `station logins` by it. */
export const LoginHash = z.string().regex(HASH_PATTERN).brand<'LoginHash'>();
export type LoginHash = z.infer<typeof LoginHash>;

/** sha256 of the secret a device made for its pairing QR, as hex: the device shows only the hash (`MKP1:`, @makan/contracts kit/claim.ts), the manager's phone scans it and sends this, and the device claims with the secret. */
export const ClaimHash = z.string().regex(HASH_PATTERN).brand<'ClaimHash'>();
export type ClaimHash = z.infer<typeof ClaimHash>;

/** The letters a station's receipts carry before their number, unique among the outlet's stations (fnb-pos docs/spec/station-stream-epoch.md 1.2, 4.2, 10.10). */
export const StationCode = z.string().regex(STATION_CODE_PATTERN).brand<'StationCode'>();
export type StationCode = z.infer<typeof StationCode>;

/**
 * Where a station is: an outlet (`outletId`), or, for a stock station, one stock location (`stockLocationId`), a
 * warehouse's or an outlet's, which needs no outlet of the group. A command names exactly one.
 */
export const StationPlace = z.object({ outletId: OutletId.optional(), stockLocationId: StockLocationId.optional() });
export type StationPlace = z.infer<typeof StationPlace>;

/** Only the place a body, event or row names: its outlet, or its stock location, with no key for the other. */
export const placeOf = (place: StationPlace): StationPlace => ({ ...(place.outletId !== undefined && { outletId: place.outletId }), ...(place.stockLocationId !== undefined && { stockLocationId: place.stockLocationId }) });

const onePlace = (body: StationPlace): boolean => (body.outletId === undefined) !== (body.stockLocationId === undefined);

const placeFitsRole = (body: StationPlace & { readonly role?: StationRole | undefined }): boolean => body.role === undefined || (body.role === 'stock') === (body.stockLocationId !== undefined);

export const SetStation = defineCommand({
  kind: 'set station',
  intent:
    "Add a station to an outlet's list in the command center, or change its name, role or receipt letters (kiosk 1, KDS soup, KDS drinks): a station a manager can later scan a device onto. A stock station (role `stock`, a phone that records stock) is set at one stock location instead (`stockLocationId`), a warehouse's or an outlet's, and needs no outlet, so a group with no outlets has one too: it names no outlet, so the owner or an operations manager sets it, never an outlet manager; its receipt letters are unique among that stock location's stations. No device is bound by it, and a station stays at the outlet or stock location it was set at. The stock location is not checked here: stock locations are WMS's, which a group without WMS does not have.",
  actorKinds: ['staff'],
  staff: OUTLET_ID_GATE,
  schema: StationPlace.extend({ stationId: StationId, name: StationName, role: StationRole, stationCode: StationCode })
    .refine(onePlace, 'name an outlet or a stock location, not both')
    .refine(placeFitsRole, 'a stock station is set at a stock location, every other station at an outlet'),
});

export const BindStation = defineCommand({
  kind: 'bind station',
  intent:
    "Bind a device to a station, which starts the station's next series: a manager picks a station the command center set and scans the device's pairing QR (`claimHash`), and every scan is a reset. A stock station is bound the same way, naming its stock location (`stockLocationId`) instead of an outlet. Until the voucher and cashier set-up screens move to the scan, a device may instead bind with a token it made (`token`), naming the station in full. The login of the series it closes may still send that series' unsent sales for 7 days.",
  actorKinds: ['staff'],
  /** An owner, or an outlet manager of the outlet it names; rebinding a station of another outlet is refused by the decider, which reads the station's outlet (staff-roles R6). */
  staff: OUTLET_ID_GATE,
  schema: StationPlace.extend({ stationId: StationId, claimHash: ClaimHash.optional(), name: StationName.optional(), role: StationRole.optional(), stationCode: StationCode.optional(), token: StationToken.optional() })
    .refine(onePlace, 'name an outlet or a stock location, not both')
    .refine((body) => body.stockLocationId === undefined || body.claimHash !== undefined, 'a stock station binds by a scan')
    .refine(placeFitsRole, 'a stock station is bound at a stock location, every other station at an outlet')
    .refine((body) => (body.claimHash === undefined) !== (body.token === undefined), 'give a pairing QR hash or a token, not both')
    .refine((body) => body.claimHash === undefined || (body.name === undefined && body.role === undefined && body.stationCode === undefined), 'a scan binds the station as the command center set it')
    .refine((body) => body.token === undefined || (body.name !== undefined && body.role !== undefined), 'a token bind names the station and its role'),
});

export const RenameStation = defineCommand({
  kind: 'rename station',
  intent: 'Change the name a bound station shows, and nothing else: its login and its series (the marker its receipts carry) stay, and the device keeps selling (Joel 2026-11-06: a rename is not a reset). It names the station\'s outlet, so an outlet manager renames their own outlets\' stations (fnb-pos staff-roles.md), or a stock station\'s stock location.',
  actorKinds: ['staff'],
  staff: OUTLET_ID_GATE,
  schema: StationPlace.extend({ stationId: StationId, name: StationName }).refine(onePlace, 'name an outlet or a stock location, not both'),
});

/** Why a manager unbinds a station, as typed: the decider refuses one shorter than 10 characters, trimmed (`reason missing`); the schema bounds what a request carries. */
export const TypedUnbindReason = z.string().max(SET_ASIDE_REASON_MOST).brand<'TypedUnbindReason'>();

export const UnbindStation = defineCommand({
  kind: 'unbind station',
  intent:
    "Cut a lost or stolen device off its station at once, with a reason (10 to 500 characters) (Joel 2026-12-03): from then on the login of the station's current series can neither sell nor send, and the logins of its closed series lose what is left of their 7 days too. Unlike a reset it gives no 7 days, so sales the device still holds never reach the cloud, and the nightly check shows them as a gap. A scan the device had not claimed yet is cut with it (`take series` is refused `station not bound`). The station stays on its outlet's list with its receipt letters and its series; the next scan onto it starts the series after. Unbinding a station no device holds records nothing. It names the station's outlet, so an outlet manager unbinds their own outlets' stations, as `rename station` (fnb-pos staff-roles.md); a stock station is unbound the same way, naming its stock location, and its phone stops recording stock at once.",
  actorKinds: ['staff'],
  staff: OUTLET_ID_GATE,
  schema: StationPlace.extend({ stationId: StationId, reason: TypedUnbindReason }).refine(onePlace, 'name an outlet or a stock location, not both'),
});

export const TakeSeries = defineCommand({
  kind: 'take series',
  intent:
    "A device a manager scanned takes its binding's series, once, with the hash of the login it made (the claim route issues it, as the system, after it matched the pairing QR's secret). It says how far it holds the previous series' stream (`holdsPrevious`, 0 when it holds that stream with nothing written, as `ClosedStream` and `HeldStream` say) and which series it holds (`holdsSeries`), absent when it holds none; `uploadedSeries` is the highest series of the station the cloud's ingest cursors hold, absent for none. A second take of the series is refused: a kiosk that lost its storage is bound again, so it never writes a sequence that already exists. A take after the station was unbound is refused `station not bound`. A series not above what the kiosk or the cloud already saw is passed (`series passed`), never refused, so the next bind numbers past it.",
  actorKinds: ['system'],
  schema: z.object({ stationId: StationId, series: Series, loginHash: LoginHash, holdsPrevious: z.union([Sequence, z.literal(0)]).optional(), holdsSeries: Series.optional(), uploadedSeries: Series.optional() }),
});

/** Where a closed stream ended: its series and its last sequence, 0 when it wrote none. */
export const ClosedStream = z.object({ series: Series, head: z.union([Sequence, z.literal(0)]) });

export const StartSeries = {
  ...defineCommand({
    kind: 'start series',
    intent:
      "The first event a station writes in a new series, before any sale, when it still holds its previous one (a reset of a kiosk that kept its storage): where the previous stream ends, so every reader of the new stream knows without asking the cloud. The station runtime issues it at boot, never a person; it is decided at the station, never in the cloud.",
    actorKinds: ['device'],
    schema: z.object({ previous: ClosedStream }),
  }),
  authority: 'station',
  whenClosed: 'runs',
} as const;

/** A business day of a stream's outlet. `shelvedOn` is the day the cloud kept an append aside, which the safety stop counts by; `soldOn` the day its sales belong to, null when unreadable (D-026 shape addendum 9b). */
export const BusinessDate = BusinessDay.shape.date.brand<'BusinessDate'>();
export type BusinessDate = z.infer<typeof BusinessDate>;

/** The id of one kept-aside append. */
export const KeptAsideId = z.uuid().brand<'KeptAsideId'>();
export type KeptAsideId = z.infer<typeof KeptAsideId>;

/**
 * The id of the append of `stream` that starts at `fromSequence` with `firstEventId`,
 * made as `deriveCommandId` makes a command id: the same append sent again
 * gets the same id, so it is kept aside once. The first event id is part of
 * it because a copied device can send another append at the same sequence.
 */
export function keptAsideIdOf(stream: StationStream, fromSequence: Sequence, firstEventId: EventId): KeptAsideId {
  return KeptAsideId.parse(uuidLayout(sha256(utf8ToBytes(`kept aside\n${stream}\n${String(fromSequence)}\n${firstEventId}`)).slice(0, 16)));
}

/** Why the cloud kept an append aside: it does not fit its stream's outlet, station or trading; it clashes with what the cloud holds at its sequence; or it came after such a clash. */
export const KeptAsideWhy = z.enum(KEPT_ASIDE_WHY);

/** An amount as read from a kept-aside append, with its currency: the total of its `bill issued`, as stored. */
export const KeptAsideMoney = z.object({ sen: z.number().int(), currency: z.enum(KEPT_ASIDE_CURRENCIES) });

export const KeepStreamEventsAside = defineCommand({
  kind: 'keep stream events aside',
  intent:
    "The ingest route keeps one append of a kiosk's stream aside, whole, never half: its sequences `fromSequence` through `throughSequence` and their event ids, why, the money it read (null when the append has no bill or its body does not parse) and the business day it was sold on. An append that does not fit its stream's outlet, station or trading is kept aside by the cloud itself and its cursor moves past it, so the kiosk's later sales land at once; a test outlet's sale never counts as a live one, and nothing kept aside counts in the outlet's sales. The id of the kept-aside append is made from the stream, `fromSequence` and the first event id, so a re-send changes nothing. The safety stop: past 3 appends kept aside for not fitting in one business day of the stream's outlet, the stream is held back instead (`stream held back`), its later sales wait behind it and the owner is alerted, until the owner resumes it.",
  actorKinds: ['system'],
  /** `soldOn`: the business day its bill was issued on, as the bill reads it; null when it has none or its body does not parse (D-026 shape addendum 9b). */
  schema: z.object({ stream: StationStream, fromSequence: Sequence, throughSequence: Sequence, eventIds: z.array(EventId).min(1).max(KEPT_ASIDE_EVENTS_MOST), why: KeptAsideWhy, money: KeptAsideMoney.nullable(), soldOn: BusinessDate.nullable().optional() }),
});

/** A reason as the person typed it: the decider refuses one shorter than 10 characters, trimmed (`reason missing`); the schema bounds what a request carries. */
const TypedSetAsideReason = z.string().max(SET_ASIDE_REASON_MOST).brand<'TypedSetAsideReason'>();

export const ResumeHeldStream = defineCommand({
  kind: 'resume held stream',
  intent:
    "The owner resumes a kiosk stream the safety stop held back, with a reason (10 to 500 characters), once the cause is fixed: its later sales land again and that business day's count of appends kept aside starts again from 0. Refused `not held back` unless the stream is held. The owner's alone, audited with who and why.",
  actorKinds: ['staff'],
  staff: NAMED_OWNER_ONLY,
  schema: z.object({ stream: StationStream, reason: TypedSetAsideReason }),
});

export const SetMarket = defineCommand({
  kind: 'set market',
  intent: "Set the country the group trades in: its phone country, clock, currency and locale. Set it before the first brand; once set it stays, since every amount the group records is in that market's currency. An outlet may trade in another (`set outlet`).",
  actorKinds: ['staff'],
  schema: z.object({ market: MarketCode }),
});

/** A host of the group's own domain (CUSTOM_HOST_PATTERN), taken in lower case. */
export const CustomHost = z.string().trim().toLowerCase().regex(CUSTOM_HOST_PATTERN).brand<'CustomHost'>();
export type CustomHost = z.infer<typeof CustomHost>;

export const AddHost = defineCommand({
  kind: 'add host',
  intent: "Give the group a host of its own domain, like member.kampongmalamy.com: its customer pages (join, member, privacy, voucher station) open there with no group id in the path, and the links and card QR codes the system makes for the group carry the first host it added that it still holds. A host held by another group is refused; adding one the group holds records nothing. The domain's owner points its DNS at us and our ops add its certificate on the load balancer; until then the host only refuses. Only our ops issue it (`system`, process `ops`), never a manager: a manager could add another client's host first and block it.",
  actorKinds: ['system'],
  ops: true,
  schema: z.object({ host: CustomHost }),
});

export const RemoveHost = defineCommand({
  kind: 'remove host',
  intent: 'Take a host away from the group: its pages stop opening there, and links made from then on carry the next host it holds, or the product address. Only our ops issue it, like `add host`.',
  actorKinds: ['system'],
  ops: true,
  schema: z.object({ host: CustomHost }),
});

/** Which parts of Makan a group runs (EDITIONS). */
export const Edition = z.enum(EDITIONS);
export type Edition = z.infer<typeof Edition>;

/** The pillars each edition turns on; the kernel (pillar `none`: the group, its outlets, staff) runs in every edition. */
export const EDITION_PILLARS: { readonly [E in Edition]: readonly Pillar[] } = {
  'WMS alone': ['WMS'],
  'POS with KDS and CRM': ['POS', 'KDS', 'CRM'],
  suite: ['POS', 'KDS', 'CRM', 'WMS'],
};

export const SetEdition = defineCommand({
  kind: 'set edition',
  intent:
    "Set which parts of Makan the group runs: `WMS alone`, `POS with KDS and CRM`, or the whole `suite`. A group nobody has set runs the suite, so a group already live keeps working. From then on a command of a part the group does not run is refused `not in your edition` and its pages are hidden; the group, its outlets and its staff run in every edition. The change is in the log with who set it and when; setting the edition the group has records nothing. Only our ops issue it (`system`, process `ops`), never a manager: the edition is what the group bought.",
  actorKinds: ['system'],
  ops: true,
  schema: z.object({ edition: Edition }),
});

export const CloseStyle = z.enum(CLOSE_STYLES);
/** An outlet's close style: its own, or `group` to follow the group's. */
export const OutletCloseStyle = z.enum([...CLOSE_STYLES, 'group']);

export const SetGroupClosing = defineCommand({
  kind: 'set group closing',
  intent: "Set how the group's business days close: flexible (a manager closes when done and may reopen with a reason), the default, or fixed (the day closes only at the auto-close time, by itself). An outlet follows it unless it names its own. A change applies from each outlet's next business day.",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ closeStyle: CloseStyle }),
});

export const SetOutletClosing = defineCommand({
  kind: 'set outlet closing',
  intent: "Set how one outlet's business days close: flexible, fixed, or `group` to follow the group's style, the default. A change applies from the outlet's next business day.",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ outletId: OutletId, closeStyle: OutletCloseStyle }),
});

export const SetMediaSlot = defineCommand({
  kind: 'set media slot',
  intent: "Point one of the group's single media slots (any feature's, like the ordering site's logo) at a picture uploaded into it, or at none: every page that uses the slot shows it from then on. The cloud refuses a slot no feature declares single as invalid.",
  actorKinds: ['staff'],
  /** The business's face: the owner's alone, like the pictures it points at (uploadBy owner). */
  staff: NAMED_OWNER_ONLY,
  schema: SetMediaSlotBody,
});

const RegisteredName = z.string().trim().min(1).max(300).brand<'RegisteredName'>();

/**
 * A legal entity's SSM registration number in its 12-digit form (MyInvois's BRN), held in one form (D-063 3): the spaces
 * it was typed with dropped (2026 0100 0123 is 202601000123). One legal entity per SSM number in a group (`legal entity
 * already recorded`).
 */
export const SsmNumber = z.string().overwrite(canonicalSsmNumber).regex(SSM_NUMBER_PATTERN).brand<'SsmNumber'>();
export type SsmNumber = z.infer<typeof SsmNumber>;

/**
 * The older form of a legal entity's SSM number, held by one registered before 2019, as SSM and a receipt print it
 * (1478758-K), held in one form (D-063 3): upper case, no spaces, no zeros before its number (01478758-k is 1478758-K).
 */
export const OldSsmNumber = z.string().overwrite(canonicalOldSsmNumber).regex(OLD_SSM_NUMBER_PATTERN).brand<'OldSsmNumber'>();
export type OldSsmNumber = z.infer<typeof OldSsmNumber>;

const Tin = z.string().trim().toUpperCase().min(1).max(20).brand<'Tin'>();

const CalendarDate = z.iso.date().brand<'CalendarDate'>();

/**
 * The business day a legal entity's version or an outlet's applies from: a BusinessDate the calendar has (D-063 4), so a
 * kept event with an impossible date (2026-02-30) is refused when it is read, before any fold.
 */
export const VersionFrom = BusinessDate.refine((date) => z.iso.date().safeParse(date).success, { message: 'a business day the calendar has' });

const SstRegistration = z
  .object({ number: z.string().trim().toUpperCase().regex(SST_NUMBER_PATTERN).brand<'SstNumber'>(), from: CalendarDate, until: CalendarDate.nullable() })
  .refine((sst) => sst.until === null || sst.until >= sst.from, { message: 'an SST registration ends on or after the date it applies from', path: ['until'] });

const MsicCode = z.string().trim().regex(MSIC_CODE_PATTERN).brand<'MsicCode'>();

const BusinessActivity = z.string().trim().min(1).max(300).brand<'BusinessActivity'>();

/**
 * The legal entity's contact number, as MyInvois takes the supplier's (E.164) and prints it on every e-invoice. Personal
 * (T01): a small company's is often a director's own mobile, so it never enters the log; the `legal entity phone`
 * record holds it, and only the owner sees it whole (`reveal legal entity phone`).
 */
export const ContactNumber = personal(z.string().trim().regex(CONTACT_NUMBER_PATTERN).brand<'ContactNumber'>());

const LegalEntityAddress = z.object({
  lines: z.array(z.string().trim().min(1).max(150).brand<'AddressLine'>()).min(1).max(ADDRESS_LINES_MOST),
  postcode: z.string().trim().regex(POSTCODE_PATTERN).brand<'Postcode'>(),
  city: z.string().trim().min(1).max(50).brand<'City'>(),
  state: z.enum(MY_STATE_CODES),
  country: z.literal(MarketCode.enum.MY),
});

/**
 * What the log keeps of a legal entity, MyInvois's supplier fields but the contact number (personal, kept in the
 * `legal entity phone` record): `oldSsmNumber` null when it holds no older form, `sst` null when it was never registered for SST.
 */
export const LegalEntityDetails = z.object({
  registeredName: RegisteredName,
  ssmNumber: SsmNumber,
  oldSsmNumber: OldSsmNumber.nullable(),
  tin: Tin,
  sst: SstRegistration.nullable(),
  msicCode: MsicCode,
  businessActivity: BusinessActivity,
  address: LegalEntityAddress,
});
export type LegalEntityDetails = z.infer<typeof LegalEntityDetails>;

export const SetLegalEntity = defineCommand({
  kind: 'set legal entity',
  intent:
    "Add a legal entity of the group, the unit of tax and e-invoice with its own TIN and SST registration, or change one by its `legalEntityId`: its registered name, SSM number (the 12-digit form, and the older form when it has one), TIN, SST registration (its number, the date it applies from and the date it ended, or null when it was never registered), MSIC code, business activity, contact number and address, as MyInvois names its supplier's fields. Each set is a version, dated the later of the earliest business day open at an outlet of the group (with none, the current date in Malaysia's zone) and the day after the latest business day an outlet traded under it, taken from the command's time, and never before the latest version held, so a command applied after a later one never dates a version under it: it replaces any version dated on or after its own, and the days before it keep the versions they had. Setting the values and number it was last set to records nothing. The contact number is personal: kept in the `legal entity phone` record, never in the log. An SSM number, in either form, that a version of another legal entity holds on a business day still open, or later, is refused (`legal entity already recorded`). A TIN not of a non-individual's form is refused (`tin not valid`): a sole proprietorship, whose TIN and address are its owner's own, is not supported yet. A legal entity is Malaysian for now (SSM, LHDN's TIN, SST, MyInvois): a Singapore one is a later shape. The owner's alone.",
  actorKinds: ['staff'],
  staff: NAMED_OWNER_ONLY,
  schema: LegalEntityDetails.extend({ contactNumber: ContactNumber, legalEntityId: LegalEntityId.optional() }),
});

/**
 * The owner reads a legal entity's whole contact number: its event names the legal entity and, on its envelope, who and
 * when, the trail of who saw it. The number never enters the log; the cloud reads it from the `legal entity phone`
 * record onto the accepted answer. The rows show it masked.
 */
export const RevealLegalEntityPhone = defineCommand({
  kind: 'reveal legal entity phone',
  intent: "Show the owner a legal entity's whole contact numbers, each with the business day it applies from, recording who saw them; the rows show the last masked. The owner's alone.",
  actorKinds: ['staff'],
  staff: NAMED_OWNER_ONLY,
  schema: z.object({ legalEntityId: LegalEntityId }),
});

export const SetOutletLegalEntity = defineCommand({
  kind: 'set outlet legal entity',
  intent:
    "Say which legal entity an outlet trades under: its sales are that legal entity's from the outlet's current business day for its first, from its next business day for a later change, taken from the command's time, never before the legal entity's own first date nor before the outlet's latest version held (a command applied after a later one never dates a version under it); it replaces a version dated on its own day. Setting the one it trades under records nothing. An outlet that trades in another market than the legal entity's is refused (`legal entity in another market`). The owner's alone.",
  actorKinds: ['staff'],
  staff: NAMED_OWNER_ONLY,
  schema: z.object({ outletId: OutletId, legalEntityId: LegalEntityId }),
});

export const commands = [SetBrand, NameGroup, SetOutlet, SetStation, BindStation, RenameStation, UnbindStation, TakeSeries, StartSeries, KeepStreamEventsAside, ResumeHeldStream, SetMarket, AddHost, RemoveHost, SetEdition, SetGroupClosing, SetOutletClosing, SetMediaSlot, SetLegalEntity, SetOutletLegalEntity, RevealLegalEntityPhone] as const;
export type OrganisationCommand = CommandOf<(typeof commands)[number]>;
