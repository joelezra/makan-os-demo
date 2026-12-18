import { MARKETS, MARKET_CODES, STATION_KINDS, addDaysToDate, defineRoutes, type MediaSlotSpec } from '@makan/contracts/client';

export const routes = defineRoutes({
  home: { path: '/home', access: 'staff', staffHome: true, intent: "The staff home: what needs you now, each line from the feature that knows it (the needs-attention slot)." },
  pictures: { path: '/pictures', access: 'staff', intent: "The owner's pictures: every single media slot of every feature, each with where it is used, the shape, least width and formats it needs, the picture it shows now, and upload, change and remove." },
  legalEntities: { path: '/legal-entities', access: 'staff', intent: "The owner's legal entities: each company of the group with its registered name, SSM number, TIN, SST registration, MSIC code, business activity, contact number and address, added or changed, and which one each outlet trades under, each with the day it applies from." },
  stations: { path: '/stations', access: 'staff', intent: "The stations of the group: each outlet's cashiers, kiosks, kitchen screens and voucher machines, and each stock location's stock phones, with whether a device is authorised; a manager adds a station, authorises its device by scanning the pairing QR it shows, renames it, or cuts a lost device off." },
});

/**
 * The editions a group may run (fnb-pos shared data contract, RATIONALE 3):
 * WMS alone, POS with KDS and CRM, or the whole suite. A group nobody has
 * set runs the suite.
 */
export const EDITIONS = ['WMS alone', 'POS with KDS and CRM', 'suite'] as const;

/** The names a page or a browser test of another feature reaches this one by: its outlets, the group's market, and the commands that set them up. */
export const ORGANISATION = { feature: 'organisation', brands: 'brands', groupName: 'group-name', nameGroup: 'name-group', hosts: 'hosts', addHost: 'add-host', removeHost: 'remove-host', outlets: 'outlets', stations: 'stations', setBrand: 'set-brand', setOutlet: 'set-outlet', setStation: 'set-station', bindStation: 'bind-station', renameStation: 'rename-station', unbindStation: 'unbind-station', market: 'market', setMarket: 'set-market', mediaSlots: 'media-slots', setMediaSlot: 'set-media-slot', legalEntities: 'legal-entities', setLegalEntity: 'set-legal-entity', setOutletLegalEntity: 'set-outlet-legal-entity', revealLegalEntityPhone: 'reveal-legal-entity-phone' } as const;

/**
 * How an outlet's business day closes (business-day-close.md B15): `flexible`,
 * the default, a manager closes when done and may reopen with a reason;
 * `fixed`, the day closes only at the auto-close time, by itself.
 */
export const CLOSE_STYLES = ['flexible', 'fixed'] as const;
export const DEFAULT_CLOSE_STYLE = 'flexible' satisfies (typeof CLOSE_STYLES)[number];

/**
 * organisation's media slots (the manifest's `media`), each read by anyone at
 * `/api/g/:groupId/organisation/media/<slot>/:mediaId` and uploaded by a
 * manager only: `brand-logo`, a brand's or the group's logo (the URL `set
 * brand` and `name group` take as `logoUrl` or `squareLogoUrl`), PNG and
 * WebP; `header-photo`, the photo behind the member page's band (`name
 * group`'s `headerPhotoUrl`), PNG, WebP or JPEG, as a photo is most often a
 * JPEG. No SVG: an SVG can carry script, and the public route serves the
 * bytes on our own origin.
 */
export const MEDIA_SLOTS = {
  'brand-logo': { types: ['image/png', 'image/webp'], maxBytes: 512 * 1024, public: true, uploadBy: 'owner', usedOn: ['Member page: band', 'Sign-up page: band', 'Command center: header'] },
  'header-photo': { types: ['image/png', 'image/webp', 'image/jpeg'], maxBytes: 512 * 1024, public: true, uploadBy: 'owner', usedOn: ['Member page: photo behind the band'] },
  /** The ordering site's logo: one picture (`single`), set by `set media slot` and read from `media slots` wherever the site shows it. PNG or WebP only: a logo sits on the site's own colour, so it needs transparency. */
  'site-logo': { types: ['image/png', 'image/webp'], maxBytes: 512 * 1024, public: true, uploadBy: 'owner', single: true, size: { aspect: { width: 3, height: 1 }, minWidth: 480 }, title: 'Site logo', usedOn: ['Ordering site: header'] },
} as const satisfies Readonly<Record<string, MediaSlotSpec>>;

/** What a bound device is: a cashier or voucher station, or one of the station kinds (an unattended station, a kitchen display, a stock station). */
export const STATION_ROLES = ['cashier', 'voucher', ...STATION_KINDS] as const;

/** A station binding token, as the device mints it (32 random bytes, base64url). */
export const STATION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,64}$/;

/**
 * A host of the group's own domain its customer pages are served on, like
 * member.kampongmalamy.com: lower case, two labels or more, no port, no
 * trailing dot.
 */
export const CUSTOM_HOST_PATTERN = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

/** A sha256 as lower-case hex: how a station login's hash and a pairing QR's hash are kept. */
export const HASH_PATTERN = /^[0-9a-f]{64}$/;

/** A station is unbound, and a held stream resumed, with a reason of 10 to 500 characters, trimmed (station upload sketch 10.8). */
export const SET_ASIDE_REASON_LEAST = 10;
export const SET_ASIDE_REASON_MOST = 500;

/** Why the cloud kept an append of a kiosk stream aside (D-026 addendum 3b): it does not fit its stream's binding, or it clashes with what the cloud holds, or it came after such a clash. */
export const KEPT_ASIDE_WHY = ['does not fit', 'sequence conflict', 'after conflict'] as const;

/** The currencies a kept-aside append's money is read in: those of the markets. */
export const KEPT_ASIDE_CURRENCIES = MARKET_CODES.map((market) => MARKETS[market].currency.code);

/** One append kept aside holds at most an uploaded batch: 200 events (fnb-pos station-stream-epoch.md 10.6). */
export const KEPT_ASIDE_EVENTS_MOST = 200;

/** The safety stop: past this many appends kept aside for not fitting in one stream's business day, the stream is held back instead (D-026 addendum 2.2). */
export const KEPT_ASIDE_PER_DAY_MOST = 3;

/**
 * The 12-digit form as SSM publishes it (https://www.ssm.com.my/Pages/Publication/Penerbitan/SSM-Penerbitan-Khas-20Tahun.pdf,
 * p.59-60): 4 digits the year the entity was registered, 2 its entity code (01 local company, 02 foreign company, 03
 * business, 04 local LLP, 05 foreign LLP, 06 professional LLP), 6 its running number, 000001 to 999999. The year is not
 * bounded: an entity registered before 2019 holds its own year (196101000151). The older form: the number and its
 * check letter ("123456-X", SSM's CRS manual), no zeros before the number (D-063 3); SSM publishes no rule for the letter.
 */
export const SSM_NUMBER_PATTERN = /^\d{4}0[1-6](?!0{6})\d{6}$/;
export const OLD_SSM_NUMBER_PATTERN = /^[1-9A-Z][0-9A-Z]{0,10}-[A-Z]$/;

/** An SSM number in its one form (D-063 3), as it is compared and keyed: the spaces typed with it dropped. */
export const canonicalSsmNumber = (typed: string): string => typed.replace(/\s+/g, '');

/** An older-form SSM number in its one form (D-063 3): upper case, no spaces, no zeros before its number (01478758-k is 1478758-K). */
export const canonicalOldSsmNumber = (typed: string): string => typed.replace(/\s+/g, '').toUpperCase().replace(/^0+(?=[0-9A-Z])/, '');
export const SST_NUMBER_PATTERN = /^[0-9A-Z][0-9A-Z-]{3,34}$/;
export const MSIC_CODE_PATTERN = /^\d{5}$/;

/**
 * A non-individual's TIN as MyInvois takes it (https://sdk.myinvois.hasil.gov.my/faq/): LHDN's prefix for a company (C),
 * cooperative (CS), partnership (D), association (F), non-resident entertainer (FA), LLP (PT), trust body (TA), unit trust
 * (TC), business trust (TN), REIT (TR), deceased's estate (TP), Hindu joint family (J) or Labuan entity (LE), then the
 * number with no zero after the prefix ("remove any initial zeros after the prefix") and a 0 at the end ("Non-Individual
 * TIN always ends with zero"). The length, 9 to 14 characters, is ours: MyInvois states none for a non-individual. An
 * individual's (IG) is not taken yet.
 */
export const TIN_PATTERN = /^(?=.{9,14}$)(?:CS|FA|PT|TA|TC|TN|TR|TP|LE|C|D|F|J)[1-9]\d*0$/;

const TIN_PREFIX = /^(?:CS|FA|PT|TA|TC|TN|TR|TP|LE|C|D|F|J)/;

/**
 * Why a TIN as typed from an LHDN letter is not one MyInvois takes, so the page can say what to type instead: `individual`
 * (an IG TIN, not supported yet), `zero after prefix` (C01234567890: type C1234567890), `no zero at end` (C123456789:
 * add a 0, C1234567890), each of those two with the TIN to type (`fixed`), `form` (anything else); null when
 * TIN_PATTERN takes it. Upper case, no spaces, as the schema takes it.
 */
export function tinProblem(tin: string): { readonly problem: 'individual' | 'form' } | { readonly problem: 'zero after prefix' | 'no zero at end'; readonly fixed: string } | null {
  if (TIN_PATTERN.test(tin)) return null;
  if (tin.startsWith('IG')) return { problem: 'individual' };
  const prefix = TIN_PREFIX.exec(tin)?.[0];
  if (prefix === undefined || !/^\d+$/.test(tin.slice(prefix.length))) return { problem: 'form' };
  const digits = tin.slice(prefix.length).replace(/^0+/, '');
  const fixed = `${prefix}${digits}${digits.endsWith('0') ? '' : '0'}`;
  if (!TIN_PATTERN.test(fixed)) return { problem: 'form' };
  return { problem: tin.slice(prefix.length).startsWith('0') ? 'zero after prefix' : 'no zero at end', fixed };
}

/** An address line of a legal entity: MyInvois takes up to three. */
export const ADDRESS_LINES_MOST = 3;

/** A Malaysian postcode: 5 digits, as MyInvois takes a Malaysian address's postal zone. */
export const POSTCODE_PATTERN = /^\d{5}$/;

/**
 * A legal entity's contact number as MyInvois takes the supplier's (E.164: a plus, the country code and
 * the number, no spaces), printed on every e-invoice it issues. Often a director's own mobile, so personal data.
 */
export const CONTACT_NUMBER_PATTERN = /^\+[1-9]\d{7,14}$/;

/**
 * MyInvois's state codes for a Malaysian address, with the names it gives them
 * (https://sdk.myinvois.hasil.gov.my/codes/state-codes/). Its 17, "Not Applicable", is for an address
 * abroad, which a Malaysian legal entity does not have.
 */
export const MY_STATES = {
  '01': 'Johor',
  '02': 'Kedah',
  '03': 'Kelantan',
  '04': 'Melaka',
  '05': 'Negeri Sembilan',
  '06': 'Pahang',
  '07': 'Pulau Pinang',
  '08': 'Perak',
  '09': 'Perlis',
  '10': 'Selangor',
  '11': 'Terengganu',
  '12': 'Sabah',
  '13': 'Sarawak',
  '14': 'Wilayah Persekutuan Kuala Lumpur',
  '15': 'Wilayah Persekutuan Labuan',
  '16': 'Wilayah Persekutuan Putrajaya',
} as const;
/** The codes in MyInvois's order: sorted, since an object lists `10` to `16` before `01` (integer keys first). */
export const MY_STATE_CODES = (Object.keys(MY_STATES) as (keyof typeof MY_STATES)[]).sort() as [keyof typeof MY_STATES, ...(keyof typeof MY_STATES)[]];


/** A value with the first business day it applies to. */
export interface Version {
  readonly from: string;
}

/** The version in force on business day `date`: the latest dated on or before it; undefined before the first. */
export function versionOn<V extends Version>(versions: readonly V[], date: string): V | undefined {
  let found: V | undefined;
  for (const version of versions) {
    if (version.from > date) break;
    found = version;
  }
  return found;
}

/** The versions in force on business day `date` or any day after it: the one in force on it, and every later one. */
export function versionsFrom<V extends Version>(versions: readonly V[], date: string): readonly V[] {
  const before = versions.filter((version) => version.from <= date).length;
  return versions.slice(Math.max(before - 1, 0));
}

/**
 * The list with `version` placed: every version dated on or after its `from` is dropped (it replaces them before they
 * apply), then it goes last, unless the one now last holds the same value (`same`), so going back to what is in force
 * cancels what waits and two neighbours never hold the same value.
 */
export function placeVersion<V extends Version>(versions: readonly V[], version: V, same: (held: V, next: V) => boolean): [V, ...V[]] {
  const [first, ...rest] = versions.filter((held) => held.from < version.from);
  if (first === undefined) return [version];
  return same(rest.at(-1) ?? first, version) ? [first, ...rest] : [first, ...rest, version];
}

/** Plain values (strings, numbers, booleans, null, and arrays and objects of them) equal field by field, whatever their key order. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false;
  const theirs = new Map(Object.entries(b));
  const ours = Object.entries(a);
  return ours.length === theirs.size && ours.every(([key, value]) => theirs.has(key) && sameValue(value, theirs.get(key)));
}

/** One version of the legal entity an outlet trades under (the outlets row's `legalEntity.versions`). */
export interface OutletLegalEntityVersion extends Version {
  readonly legalEntityId: string;
}

const outletOn = (outlet: readonly OutletLegalEntityVersion[], date: string): OutletLegalEntityVersion | undefined => versionOn(outlet, date);

/**
 * The legal entity outlet X trades under on business day `date`, and the version of that legal entity's values in force
 * on it, with `tradesUnder` the outlet's own version (the legal entity's id and the first day it trades under it);
 * null before the outlet's first. `outlet` is the outlet's versions (the outlets row's `legalEntity.versions`),
 * `legalEntities` the legal-entities rows (or any with their `versions`). Every day an outlet trades under a legal
 * entity has a version of its values (the dates in decider.ts keep it so), so the answer is one legal entity with its
 * values, or none.
 */
export function legalEntityOn<L extends { readonly legalEntityId: string; readonly versions: readonly Version[] }>(
  outlet: readonly OutletLegalEntityVersion[],
  legalEntities: readonly L[],
  date: string,
): { readonly tradesUnder: OutletLegalEntityVersion; readonly legalEntity: L; readonly version: L['versions'][number] } | null {
  const tradesUnder = outletOn(outlet, date);
  if (tradesUnder === undefined) return null;
  const legalEntity = legalEntities.find((held) => held.legalEntityId === tradesUnder.legalEntityId);
  const version = legalEntity === undefined ? undefined : versionOn(legalEntity.versions, date);
  return legalEntity === undefined || version === undefined ? null : { tradesUnder, legalEntity, version };
}

function lastTradedUnder(outlet: readonly OutletLegalEntityVersion[], legalEntityId: string, open: string): string | undefined {
  const lastDays = [open, ...outlet.map((version) => addDaysToDate(version.from, -1)).filter((day) => day < open)];
  const traded = lastDays.filter((day) => outletOn(outlet, day)?.legalEntityId === legalEntityId);
  return traded.length === 0 ? undefined : traded.reduce((a, b) => (a > b ? a : b));
}

/**
 * The dates a set of legal entity `legalEntityId` gets (D-053 1, D-054, D-063 1). `earliest`: the earliest business day
 * open at any outlet of the group (`none`, the date in the group's market, with no outlet). `from`: the latest of
 * `earliest`, the day after the latest business day any outlet traded under it, open or closed, and `latestHeld`, the
 * `from` of its latest version held (undefined for a new one). So a new one covers every open day, a change waits for
 * the day after every open day an outlet trades under it, no version reaches a day an outlet has already traded, and a
 * command applied after a later one never dates a version under one held: at most it replaces the latest on its day.
 * `outlets`: each outlet's versions and its business day open now.
 */
export function legalEntityDates(outlets: readonly { readonly versions: readonly OutletLegalEntityVersion[]; readonly open: string }[], legalEntityId: string, none: string, latestHeld: string | undefined): { readonly earliest: string; readonly from: string } {
  const earliest = outlets.length === 0 ? none : outlets.map((outlet) => outlet.open).reduce((a, b) => (a < b ? a : b));
  const traded = outlets.flatMap((outlet) => lastTradedUnder(outlet.versions, legalEntityId, outlet.open) ?? []);
  const after = traded.length === 0 ? earliest : addDaysToDate(traded.reduce((a, b) => (a > b ? a : b)), 1);
  return { earliest, from: [earliest, after, latestHeld ?? ''].reduce((a, b) => (a > b ? a : b)) };
}

/**
 * The business day an outlet's legal entity applies from when set at a moment its business day `open` is open (D-053 1,
 * D-063 1): its first from `open`, a change from the day after; never before `legalEntityFirst`, the legal entity's own
 * first day, nor before the outlet's latest version held (`held`), so a command applied after a later one never dates a
 * version under it: at most it replaces the latest on its day.
 */
export function outletLegalEntityFrom(open: string, held: readonly OutletLegalEntityVersion[], legalEntityFirst: string): string {
  return [held.length === 0 ? open : addDaysToDate(open, 1), legalEntityFirst, held.at(-1)?.from ?? ''].reduce((a, b) => (a > b ? a : b));
}

/**
 * The host the group's links and QR codes carry: the earliest added one it
 * still holds (organisation `hosts`), or null when it holds none.
 */
export function linkHostOf(rows: Iterable<{ readonly host: string; readonly addedAt: string; readonly removedAt: string | null }>): string | null {
  const held = [...rows].filter((row) => row.removedAt === null);
  return held.sort((a, b) => a.addedAt.localeCompare(b.addedAt))[0]?.host ?? null;
}
