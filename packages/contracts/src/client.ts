/**
 * `@makan/contracts/client`: the part of the kit a browser bundle may
 * import. It imports nothing (rule R20), so a feature's values entry builds
 * on it at no cost to the public page.
 *
 * Routes are data: a feature declares its pages here, in its values entry
 * (features/<f>/domain/values.ts), so the command center, the feature map,
 * page recipes and other features read one table, and node tools read it
 * without loading a page.
 */
export type RouteAccess = 'public' | 'staff';

export interface RouteDecl {
  readonly path: `/${string}`;
  readonly access: RouteAccess;
  /** One line: what the page is for. */
  readonly intent: string;
  /** Where `/` and sign-in send a signed-in staff member. Exactly one route across all features. */
  readonly staffHome?: true;
  /** Where a group's own host opens on its bare address (`https://member.example.com/`): a public route of `:groupId`. At most one across all features. */
  readonly hostHome?: true;
  /**
   * The page belongs to the customer ordering site: a public route its feature
   * binds in ui/site.ts (`bindSitePages`), not ui/index.ts. The build's second
   * entry, site.html, composes only these routes, with the lean site kit, and
   * the cloud serves site.html, not the staff app, for their paths
   * (cloud/src/http/statics.ts), so a phone never loads the staff bundle.
   *
   * `stock-station` is the third entry, stock-station.html: the app on a
   * phone bound as a stock station to one stock location (organisation's stations),
   * public as a page, its calls sent as the station it was bound as. Its
   * routes are bound in ui/stock-station.ts (`bindStockStationPages`).
   */
  readonly entry?: RouteEntry;
}

/** The entries beside the staff app's (index.html): the customer ordering site and the stock station app. */
export const ROUTE_ENTRIES = ['site', 'stock-station'] as const;
export type RouteEntry = (typeof ROUTE_ENTRIES)[number];

export type RouteTable = Readonly<Record<string, RouteDecl>>;

type RoutesChecked<R extends RouteTable> = {
  readonly [K in keyof R]: R[K]['access'] extends 'staff' ? (R[K]['path'] extends `${string}:groupId${string}` | `/g/${string}` ? never : R[K]['entry'] extends RouteEntry ? never : R[K]) : R[K]['entry'] extends RouteEntry ? (R[K]['hostHome'] extends true ? never : R[K]) : R[K];
};

export function defineRoutes<const R extends RouteTable>(routes: R & RoutesChecked<R>): R {
  return routes;
}

/** `/door/:groupId/things/:thingId` -> `{ readonly groupId: string; readonly thingId: string }`: the params a route's path names. */
export type ParamsOf<P extends string> = P extends `${string}:${infer Name}/${infer Rest}`
  ? { readonly [K in Name]: string } & ParamsOf<`/${Rest}`>
  : P extends `${string}:${infer Name}`
    ? { readonly [K in Name]: string }
    : unknown;

/** The URL of a declared route: its path with the params filled in, and the query. Code that links to a page writes this, never the path. */
export function href<D extends RouteDecl>(route: D, params: ParamsOf<D['path']>, query: Readonly<Record<string, string>> = {}): string {
  const values = params as Readonly<Record<string, string>>;
  const path = route.path.replace(/:([A-Za-z]\w*)/g, (_match, name: string) => {
    const value = values[name];
    if (value === undefined) throw new Error(`${route.path}: no value for :${name}`);
    return encodeURIComponent(value);
  });
  const search = Object.entries(query)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&');
  return search === '' ? path : `${path}?${search}`;
}

/**
 * The path of a public route on its group's own host, where the host names
 * the group: href without the `/:groupId` segment (`/join/<id>` is `/join`).
 */
export function hrefOnHost<D extends RouteDecl>(route: D, params: ParamsOf<D['path']>, query: Readonly<Record<string, string>> = {}): string {
  return href({ ...route, path: route.path.replace(/\/:groupId(?=\/|$)/, '') || '/' }, params, query);
}

/** A route's path compiled for matching (`compilePath`). */
export interface CompiledPath {
  /** The param names, in the order the pattern captures them. */
  readonly names: readonly string[];
  /** The path as declared: `:groupId` matches a group's UUID, any other `:param` one segment; a trailing slash and any case. */
  readonly pattern: RegExp;
  /** A public route of `:groupId` on its group's own host, where the host names the group and the path drops `/:groupId`; null for any other route. */
  readonly hostPattern: RegExp | null;
}

export const GROUP_UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/**
 * The one way a route's path becomes a pattern: the command center's router
 * (kit/routes.tsx) matches pages with it and the cloud picks the entry a path
 * loads with it (cloud/src/http/statics.ts), so the two cannot disagree on
 * which page a path is.
 */
export function compilePath(route: Pick<RouteDecl, 'path' | 'access'>): CompiledPath {
  const names: string[] = [];
  const source = route.path.replace(/:([A-Za-z]\w*)/g, (_match, name: string) => {
    names.push(name);
    return name === 'groupId' ? `(${GROUP_UUID})` : '([^/]+)';
  });
  const onHost = route.access === 'public' && names.includes('groupId') ? route.path.replace(/\/:groupId(?=\/|$)/, '').replace(/:([A-Za-z]\w*)/g, '([^/]+)') || '/' : null;
  return { names, pattern: new RegExp(`^${source}/?$`, 'i'), hostPattern: onHost === null ? null : new RegExp(`^${onHost}/?$`, 'i') };
}

/**
 * Whether a path is one of these routes' on any host: as declared, or without
 * `/:groupId` as on a group's own host (`compilePath`). The cloud and the dev
 * server pick the entry a path loads with it, since neither knows which host
 * names a group.
 */
export function onAnyHost(routes: readonly Pick<RouteDecl, 'path' | 'access'>[]): (path: string) => boolean {
  const compiled = routes.map((route) => compilePath(route));
  return (path) => compiled.some(({ pattern, hostPattern }) => pattern.test(path) || hostPattern?.test(path) === true);
}

/** The CLI and route spelling of a command kind or a seam name: `start sign-up` is `start-sign-up`. */
export function cliName(kind: string): string {
  return kind.trim().toLowerCase().replace(/\s+/g, '-');
}

/** Days in each month of a leap year: a birthday has no year, so 29 February is a day (DayMonth, and the page's day picker). */
export const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

export function daysFromCivil(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yearOfEra = y - era * 400;
  const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146_097 + dayOfEra - 719_468;
}

export function civilFromDays(days: number): { year: number; month: number; day: number } {
  const z = days + 719_468;
  const era = Math.floor(z / 146_097);
  const dayOfEra = z - era * 146_097;
  const yearOfEra = Math.floor((dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36_524) - Math.floor(dayOfEra / 146_096)) / 365);
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const mp = Math.floor((5 * dayOfYear + 2) / 153);
  const day = dayOfYear - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  return { year: yearOfEra + era * 400 + (month <= 2 ? 1 : 0), month, day };
}

/** A YYYY-MM-DD date `days` later (earlier when negative): calendar math on integers, so a page and the domain count days alike. */
export function addDaysToDate(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  const shifted = civilFromDays(daysFromCivil(year ?? 0, month ?? 0, day ?? 0) + days);
  const pad = (n: number, width: number) => String(n).padStart(width, '0');
  return `${pad(shifted.year, 4)}-${pad(shifted.month, 2)}-${pad(shifted.day, 2)}`;
}

/** The markets a group may trade in: zod-free, so a page and a values module read the same table the decider does. */
export * from './market.ts';

const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** Bytes as base64url with no padding, as a pairing secret and a pairing QR carry them. */
export function toBase64url(bytes: Uint8Array): string {
  let text = '';
  for (let at = 0; at < bytes.length; at += 3) {
    const chunk = ((bytes[at] ?? 0) << 16) | ((bytes[at + 1] ?? 0) << 8) | (bytes[at + 2] ?? 0);
    const chars = Math.min(4, Math.ceil(((bytes.length - at) * 8) / 6));
    for (let char = 0; char < chars; char += 1) text += BASE64URL.charAt((chunk >> (18 - 6 * char)) & 63);
  }
  return text;
}

/** The bytes of base64url text with no padding; null for text that is not base64url. */
export function fromBase64url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return null;
  const bytes = new Uint8Array(Math.floor((text.length * 6) / 8));
  let bits = 0;
  let held = 0;
  let at = 0;
  for (const char of text) {
    held = (held << 6) | BASE64URL.indexOf(char);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes[at] = (held >> bits) & 255;
      at += 1;
    }
  }
  return bytes;
}

/** What a pairing QR's text starts with, before base64url(sha256(secret)). */
export const PAIRING_CODE_PREFIX = 'MKP1:';

/**
 * The claim hash a scanned text holds, as `bind station` takes it and the
 * claim route looks the bind up by: sha256(secret) as lower-case hex. Null
 * when the text is no pairing QR (another code, or one cut short). Here, with
 * no dependency, so the command center's scan page reads it from
 * `@makan/contracts/client` without bundling the hashing.
 */
export function readPairingCode(text: string): string | null {
  if (!text.startsWith(PAIRING_CODE_PREFIX)) return null;
  const hash = fromBase64url(text.slice(PAIRING_CODE_PREFIX.length));
  return hash?.length === 32 && toBase64url(hash) === text.slice(PAIRING_CODE_PREFIX.length) ? Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('') : null;
}

/**
 * The languages pages are written in: English, Simplified Chinese and Bahasa
 * Melayu. The command center's kit picks a page's words by them, and a
 * command that records the language a person used (the member's, for the
 * messages they get) takes this union, so a page and a decider cannot
 * disagree on which exist. Adding one is a row here and its words in every
 * strings.ts, which the compiler then asks for.
 */
export const LANGUAGES = ['en', 'zh', 'ms'] as const;
export type Language = (typeof LANGUAGES)[number];

/**
 * Where a cloud runs (MAKAN_ENV): `pnpm dev`, the tests, staging (made-up
 * data, deploy.sh staging) and production (real members, deploy.sh live). The
 * cloud refuses any other value at boot, the session tells a page which one it
 * is, and a real adapter names the ones it may run in (`realAdapter`'s
 * `runsIn`). The one list: ESLint fails a copy elsewhere (E14).
 */
export const ENVIRONMENTS = ['local', 'test', 'staging', 'production'] as const;
export type Environment = (typeof ENVIRONMENTS)[number];

/**
 * TYPE SKETCH (docs/design/2026-11-06-pos-architecture/RATIONALE.md 2): a
 * feature's station screens are data in its values entry, as its routes are;
 * its station surface binds a screen component to each (`bindScreens`, rule
 * T10). The station kinds live here, not in kit/station.ts, because this file
 * imports nothing (R20) and both read the one list.
 */
/** Unattended and KDS at the pilot, and `stock`, a phone bound to one stock location that counts and receives stock there (RATIONALE 2026-12-11 shared data contract, D8); `cashier` arrives with packages/cashier, after opening (ADR 0007). */
export const STATION_KINDS = ['unattended', 'kds', 'stock'] as const;
export type StationKindName = (typeof STATION_KINDS)[number];

/** A station's receipt letters, the kiosk code its receipt numbers start with: one to three capital letters (fnb-pos docs/spec/station-stream-epoch.md 1.2, 4.2). organisation's StationCode and a bundled cloud station's EXPO_PUBLIC_STATION_CODE both follow it. */
export const STATION_CODE_PATTERN = /^[A-Z]{1,3}$/;

export interface ScreenDecl {
  /** The station kinds that show it. */
  readonly kinds: readonly StationKindName[];
  /** One line: what the screen is for. */
  readonly intent: string;
}

export type ScreenTable = Readonly<Record<string, ScreenDecl>>;

export function defineScreens<const S extends ScreenTable>(screens: S): S {
  return screens;
}

/**
 * An amount of money in the market's minor unit (sen for MYR), always a safe
 * integer (ADR 0002 rule 1). The money feature (features/money-engine) owns every
 * rule that produces one; the brand lives here because seam ports and pages
 * carry amounts too and may import nothing else.
 */
export type Sen = number & { readonly __brand: 'Sen' };

/** The one way in: a safe integer becomes `Sen`, anything else is a defect and throws. */
export function sen(amount: number): Sen {
  if (!Number.isSafeInteger(amount)) throw new RangeError(`not a whole number of sen: ${String(amount)}`);
  return amount as Sen;
}

/**
 * The units every quantity of stock or of a portion is a whole number of: a
 * kilogram is 1000 grams, a can is a piece (fnb-pos docs/spec/wms.md 7.3).
 */
export const BASE_UNITS = ['gram', 'millilitre', 'piece'] as const;
export type BaseUnitName = (typeof BASE_UNITS)[number];

/**
 * A text as a duplicate or a match is judged (decision D-050), case aside as
 * an ERP does (`as01` is `AS01`): the one fold for menu item codes, stock item
 * codes, supplier codes, source ids and names. In Unicode composed form (NFC),
 * so an e-acute typed as one character or as an e and an accent is one, and
 * with case folded, not only lowercased, so a final sigma is a sigma and "ß"
 * is "ss". Upper then lower case folds every character whose fold the two
 * case maps agree on, which is all but a few Cherokee and Turkic letters
 * (Unicode CaseFolding.txt). It may lengthen a text up to three times ("ΐ" is
 * three characters upper-cased), so a key's bound allows for that. A record
 * keeps the text as typed.
 */
export const foldKey = (text: string): string => text.normalize('NFC').toUpperCase().toLowerCase().normalize('NFC');

/** The highest number a buzzer or a clip carries: its sticker, the kiosk's keypad and the kitchen's board show 1 to this. */
export const TOKEN_NUMBER_MOST = 999;

/**
 * A bill's receipt number as printed: the station's receipt letters (and its
 * series from series 2 on), the business date as eight digits and that
 * series' counter that day, as `A-20261118-0001` or `A2-20261118-0001`.
 */
export const RECEIPT_NUMBER_PATTERN = /^[A-Z][A-Z0-9-]{0,31}-\d{8}-\d{4,6}$/;

/** What a feature declares of a media slot (kit/media.ts): zod-free, so a page reads the same spec the cloud checks. */
export interface MediaSlotSpec {
  /** The content types the slot takes. */
  readonly types: readonly string[];
  /** The most bytes one upload holds. */
  readonly maxBytes: number;
  /**
   * Read by anyone, the public pages included, at
   * `/api/g/:groupId/:feature/media/:slot/:mediaId`: a business's public face
   * (an offer's picture), never a person's. Left out, only an owner reads it: menu and offer pictures, which outlet managers read too (fnb-pos docs/spec/staff-roles.md section 2), are public.
   */
  readonly public?: boolean;
  /** Who uploads into it: any staff member, only an owner (a business's face, like a brand's logo), or any staff member and any station bound in the group (`station`: a stock phone's photo of waste on the scale). Left out, any staff member. */
  readonly uploadBy?: 'owner' | 'station';
  /** The slot's name in the owner's words ("Site logo"), the Pictures page's heading: a single slot states one. */
  readonly title?: string;
  /** Where the slot's pictures show, in the owner's words ("Ordering site: header"): the Pictures page lists them beside the slot. */
  readonly usedOn: readonly string[];
  /** The shape and least width an upload must have: the cloud reads a PNG, WebP or JPEG header and refuses another (`sizeProblem`). Left out, any size. Image slots only. */
  readonly size?: MediaSize;
  /**
   * The slot holds one current picture (a logo, a badge), not one per item:
   * `set media slot` points it at an upload and the public `media slots`
   * projection holds it, so every surface that uses the slot reads it there
   * and one upload shows everywhere. A single slot is public, uploaded by an
   * owner, and states its title and size (the registry refuses one that is not).
   */
  readonly single?: true;
}

/**
 * The shape an upload must have: its width to height as `aspect`, within
 * ASPECT_TOLERANCE, and at least `minWidth` pixels wide. A shape, not exact
 * pixels, so an owner's real file is not refused for being a pixel off.
 */
export interface MediaSize {
  readonly aspect: { readonly width: number; readonly height: number };
  readonly minWidth: number;
}

/** How far an upload's width to height may stray from its slot's aspect: 1 percent. */
export const ASPECT_TOLERANCE = 0.01;

/** The size a slot needs, in the owner's words: "a square image at least 240 px wide", "a 3:1 image (wide) at least 480 px wide". */
export function sizeNeeded(size: MediaSize): string {
  const { width, height } = size.aspect;
  const shape = width === height ? 'a square image' : `a ${String(width)}:${String(height)} image (${width > height ? 'wide' : 'tall'})`;
  return `${shape} at least ${String(size.minWidth)} px wide`;
}

/** Why an image of `actual` pixels does not fit `size` (the cloud's refusal: "wrong size: needs ..."), or null when it fits. */
export function sizeProblem(size: MediaSize, actual: { readonly width: number; readonly height: number }): string | null {
  const wanted = size.aspect.width / size.aspect.height;
  const fits = actual.height > 0 && Math.abs(actual.width / actual.height - wanted) <= wanted * ASPECT_TOLERANCE && actual.width >= size.minWidth;
  return fits ? null : `wrong size: needs ${sizeNeeded(size)}, this one is ${String(actual.width)}x${String(actual.height)}`;
}
