import type { AnyCommandKind } from './command.ts';
import type { ActorKind } from '../actor.ts';
import type { GroupId, Instant, OutletId, StationId, SupplierId } from '../ids.ts';
import type { StaffAccess } from '../staff-access.ts';
import type { AnyDecider, Decider } from './decider.ts';
import type { BearerCodesJoin } from './bearer-code.ts';
import type { KeyedSecretField } from './keyed-secret.ts';
import type { AnyEventKind } from './event.ts';
import type { AnyProcess } from './process.ts';
import type { AnyProjection } from './projection.ts';
import type { AnyRecordKind } from './record.ts';
import type { FeatureMedia, MediaSlotsJoin } from './media.ts';
import type { AnySeam } from './seam.ts';
import type { DownKind } from './down.ts';
import type { AnyStationReaction, StationDayJoin } from './station.ts';
import type { AnyStationEffect } from './station-effect.ts';
import type { AnyDownload } from './download.ts';
import type { AnyWebhook } from './webhook.ts';
import type { StationUploadJoin, UploadSale } from './upload.ts';
import type { StationPairingJoin, StockLocationNamesJoin } from './claim.ts';

export type Pillar = 'POS' | 'KDS' | 'WMS' | 'CRM' | 'none';

/** A pillar a feature can need: any but `none`. */
export type ProductPillar = Exclude<Pillar, 'none'>;

/**
 * The pillar a feature belongs to, or the two or more it needs together (a
 * bridge between them, such as POS sales folded into WMS): such a feature runs
 * only where every one of them is on.
 */
export type FeaturePillar = Pillar | readonly [ProductPillar, ProductPillar, ...ProductPillar[]];

/** The pillars a feature's `pillar` names, as a list: none for a kernel feature. */
export const pillarsOf = (pillar: FeaturePillar): readonly ProductPillar[] => (typeof pillar === 'string' ? (pillar === 'none' ? [] : [pillar]) : pillar);

/** A feature's `pillar` as words: "WMS", or "WMS and POS". */
export const pillarWords = (pillar: FeaturePillar): string => (typeof pillar === 'string' ? pillar : pillar.join(' and '));

/**
 * Whether a feature of `pillar` runs for a group whose edition turns on
 * `pillars` (RATIONALE 3, Settled D1): a kernel feature (pillar `none`) runs
 * in every edition, a group with no edition set (`null`) runs the whole
 * suite, so a group already live keeps working, and a feature that needs
 * several pillars runs only where every one of them is on.
 */
export function runsIn(pillar: FeaturePillar, pillars: readonly Pillar[] | null): boolean {
  return pillars === null || pillarsOf(pillar).every((each) => pillars.includes(each));
}

/**
 * The feature manifest, in two steps that live in one file (manifest.ts).
 *
 * 1. `declareFeature(commands, events)({...})` is the declaration, checked
 *    against the folder's own unions (the `commands` and `events` tuples):
 *      - a kind the folder defines but the declaration omits: missing property;
 *      - a kind the declaration names but the folder does not define: the
 *        stray key is typed `never`;
 *      - an `emits` entry naming a kind the folder does not define: not in the union.
 *    Each command declares what it `emits` and what it `refuses`. The refusals
 *    of all commands are the feature's closed refusal list: the page maps them
 *    to screens, the CLI to exit code 1 with the refusal as data, the checks
 *    assert them by name, MAP.gen.md lists them.
 *
 * 2. `defineFeature(declared, { decider, records, projections, processes, ... })`
 *    adds the parts. The decider is typed from `typeof declared`
 *    (kit/decider.ts), so the declaration is the one place that says what a
 *    command may do, and the compiler holds the decider to it.
 *
 * Nothing here is for the CLI, HTTP or the tools. They read it: the cloud
 * guards each command's `publicLimit` and joins the `identity` record onto
 * staff query rows, so it names no feature.
 */

/** At most `max` requests per client address in each `windowMs`, and, when `perDay` is set, at most that many in any day as well. */
export interface RateLimit {
  readonly max: number;
  readonly windowMs: number;
  readonly perDay?: number;
}

type PublicLimitOf<C extends AnyCommandKind> = readonly ActorKind[] extends C['actorKinds']
  ? { readonly publicLimit?: RateLimit }
  : 'customer' extends C['actorKinds'][number]
    ? { readonly publicLimit: RateLimit }
    : 'member' extends C['actorKinds'][number]
      ? { readonly publicLimit?: RateLimit }
      : { readonly publicLimit?: never };

export type CommandEntry<C extends AnyCommandKind, EK extends string> = {
  readonly command: C;
  readonly emits: readonly EK[];
  readonly refuses: readonly string[];
  /**
   * Decided without the group's stream lock (R-022), for a public beacon a flood must not
   * queue sign-ups and redeems behind: the decider reads state as last committed, writes no
   * record, and its events wait in the store's inbox, kept once per command id (a retry
   * adds nothing) and at most once per kind, payload and minute, until the dispatcher
   * appends them under the lock.
   */
  readonly deferred?: true;
} & PublicLimitOf<C>;

export type KeyedByKind<T extends { readonly kind: string }> = { readonly [K in T['kind']]: Extract<T, { readonly kind: K }> };

export interface DeclarationInput<C extends AnyCommandKind, E extends AnyEventKind> {
  readonly name: string;
  readonly pillar: FeaturePillar;
  readonly intent: string;
  /**
   * A library: rules other features call by value through its values entry, with no
   * commands, projections or processes. Declared, never inferred, so a feature that has
   * not declared its first command yet is not exempt. F10 asks a library for its own
   * unit tests instead of a check and a recipe, and refuses one that declares a command,
   * projection or process.
   */
  readonly library?: true;
  readonly commands: { readonly [K in C['kind']]: CommandEntry<Extract<C, { readonly kind: K }>, E['kind']> };
  readonly events: KeyedByKind<E>;
}

type NoStrayKinds<D extends { readonly commands: object; readonly events: object }, C extends AnyCommandKind, E extends AnyEventKind> = {
  readonly commands: { readonly [K in Exclude<keyof D['commands'], C['kind']>]: never };
  readonly events: { readonly [K in Exclude<keyof D['events'], E['kind']>]: never };
};

/** The declaration, carrying the folder's unions as a phantom so the decider can be typed from it. */
export type FeatureDeclaration<C extends AnyCommandKind, E extends AnyEventKind, D extends DeclarationInput<C, E>> = D & {
  readonly '~kinds'?: { readonly commands: C; readonly events: E };
};

export type AnyDeclaration = FeatureDeclaration<AnyCommandKind, AnyEventKind, DeclarationInput<AnyCommandKind, AnyEventKind>>;
export type CommandKindsOf<Dc extends AnyDeclaration> = NonNullable<Dc['~kinds']>['commands'];
export type EventKindsOf<Dc extends AnyDeclaration> = NonNullable<Dc['~kinds']>['events'];

export function declareFeature<const Cs extends readonly AnyCommandKind[], const Es extends readonly AnyEventKind[]>(commands: Cs, events: Es) {
  return <const D extends DeclarationInput<Cs[number], Es[number]>>(
    declaration: D & NoStrayKinds<D, Cs[number], Es[number]>,
  ): FeatureDeclaration<Cs[number], Es[number], D> => {
    // The types already hold the declaration to the folder; this repeats the
    // check for a declaration that reached here through a cast.
    const { name } = declaration;
    sameKinds(name, 'command', commands, declaration.commands, (entry) => (entry as { command: AnyCommandKind }).command);
    sameKinds(name, 'event', events, declaration.events, (entry) => entry as AnyEventKind);
    for (const [kind, entry] of Object.entries<CommandEntry<AnyCommandKind, string>>(declaration.commands)) {
      const stray = entry.emits.find((emitted) => !(emitted in declaration.events));
      if (stray !== undefined) throw new Error(`${name}: '${kind}' emits '${stray}', which is not an event kind of the feature`);
      const customer = entry.command.actorKinds.includes('customer');
      const limited = entry.publicLimit !== undefined;
      if (customer ? !limited : limited && !entry.command.actorKinds.includes('member')) {
        throw new Error(`${name}: '${kind}' declares a publicLimit when a customer may issue it, and may when a member may; never otherwise`);
      }
    }
    return declaration;
  };
}

function sameKinds(
  feature: string,
  what: 'command' | 'event',
  folder: readonly { readonly kind: string }[],
  declared: object,
  kindOf: (entry: unknown) => { readonly kind: string },
): void {
  const entries = Object.entries(declared);
  for (const { kind } of folder) {
    if (!entries.some(([key]) => key === kind)) throw new Error(`${feature}: ${what} kind '${kind}' is not declared`);
  }
  for (const [key, entry] of entries) {
    if (!folder.some((k) => k.kind === key)) throw new Error(`${feature}: '${key}' is not a ${what} kind the folder defines`);
    if (kindOf(entry).kind !== key) throw new Error(`${feature}: ${what} '${key}' is declared with the kind '${kindOf(entry).kind}'`);
  }
}

export interface FeatureParts<Dc extends AnyDeclaration, R extends AnyRecordKind> {
  readonly decider: Decider<Dc, R>;
  readonly records: readonly R[];
  readonly projections: readonly AnyProjection[];
  readonly processes: readonly AnyProcess[];
  readonly seams: readonly AnySeam[];
  /** What the outside parties behind its seams post to the cloud on their own, heard at POST /webhooks/<seam>/<adapter> (kit/webhook.ts): one per seam across the registry. */
  readonly webhooks?: readonly AnyWebhook[];
  /** Files staff take from one row of its own projections, at GET /api/g/<group>/<feature>/download/<download> (kit/download.ts). */
  readonly downloads?: readonly AnyDownload[];
  /** The record a staff row's `rowField` points at; the cloud joins its masked phone and name onto staff query rows. */
  readonly identity?: IdentityJoin<R>;
  /** Commands the cloud issues on a clock, as the system actor named by the schedule: time-based facts (a voucher's last day passed). */
  readonly schedules?: readonly Schedule[];
  /** The record whose identity a member pass is: the cloud resolves `Authorization: Pass <pass>` to the `member` actor holding it. */
  readonly memberPass?: MemberPassJoin<R>;
  /** The record whose identity a supplier pass is, and the projection naming each contact's supplier: the cloud resolves `Authorization: SupplierPass <pass>` to the `supplier` actor holding it while the pass has not expired and the contact is not removed. Declared by one feature only. */
  readonly supplierPass?: SupplierPassJoin<R>;
  /** The record whose identity a crew pass is: the cloud resolves `Authorization: Crew <pass>` to the `crew` actor holding it. */
  readonly crewPass?: MemberPassJoin<R>;
  /** Codes whoever holds them may spend (a cash voucher card): the commands the cloud mints codes for and resolves a scanned code on, and the event whose keys the store indexes (kit/bearer-code.ts). */
  readonly bearerCodes?: BearerCodesJoin;
  /** Secrets a person types that the cloud keys before the body is parsed, so no decider, event or record holds one a plain hash would give away (kit/keyed-secret.ts). */
  readonly keyedSecrets?: readonly KeyedSecretField[];
  /** The projection whose row binds a station token: the cloud resolves a `Station: <token>` header to the station id of the row matching `filterOf(token)`. */
  readonly stationPass?: StationPassJoin;
  /** Where the claim route finds a scanned device's binding: declared by one feature only (kit/claim.ts). */
  readonly stationPairing?: StationPairingJoin;
  /** Where a stock location's name is read: declared by one feature only (kit/claim.ts). */
  readonly stockLocationNames?: StockLocationNamesJoin;
  /** How a station keeps its business day: declared by one feature only (kit/station.ts). */
  readonly stationDay?: StationDayJoin;
  /** The staff list the cloud reads an account's access from on every request (R11), and keeps sign-in's accounts in step with: declared by one feature only. */
  readonly staffAccounts?: StaffAccountsJoin;
  /** Where the group's stock locations are, which the cloud reads to hold a manager to their own (staff-roles, location scope): declared by one feature only. */
  readonly stockLocations?: StockLocationsJoin;
  /** Where a group's outlets are set up: declared by one feature only, so a shell that seeds a group (the e2e server, `pnpm dev`) opens one without naming it. */
  readonly outlets?: OutletsJoin;
  /** How a station marks where its earlier own stream ends when it starts a new series: declared by one feature only. */
  readonly series?: SeriesJoin;
  /** Work the feature's station owes on the state it holds, run by the station runtime only (kit/station.ts). */
  readonly stationReactions?: readonly AnyStationReaction[];
  /** Seam calls the feature's station makes after its own events (a receipt, a kitchen slip, a card charge), run by the station runtime only, off the command queue (kit/station-effect.ts). */
  readonly stationEffects?: readonly AnyStationEffect[];
  /** How the cloud's ingest route records an append of a kiosk stream it does not book (kept aside, the safety stop): declared by one feature only (kit/upload.ts). */
  readonly stationUpload?: StationUploadJoin;
  /** The feature's kinds that record a sale, and what each is worth: what a kept-aside append's money is read from (kit/upload.ts). */
  readonly uploadSales?: readonly UploadSale[];
  /** Which pillars the group runs, its edition: declared by one feature only. The cloud refuses a command of a pillar the group lacks, and the command center hides its pages. */
  readonly edition?: EditionJoin;
  /** The `acrossGroups` projection keyed by host: the cloud serves a request on a host held there as the customer pages of the group holding it (`groupOf`), and refuses any other host but its own. */
  readonly hostDirectory?: HostDirectoryJoin;
  /** The kinds of this feature the cloud sends down to stations (kit/down.ts): none when absent. */
  readonly toStations?: readonly DownKind[];
  /** Pictures, recordings and voice the feature's items point at: the media store seam (also listed in `seams`) and the slots the cloud takes uploads into (kit/media.ts). */
  readonly media?: FeatureMedia;
  /** Where the group's single media slots are set, every feature's (kit/media.ts): declared by one feature only. */
  readonly mediaSlots?: MediaSlotsJoin;
  /** Event kinds from other features this feature's projections or processes consume (ADR 0005 B.4). Empty for CRM at the pilot; later `payment confirmed`, `receipt printed`, `ticket served`. */
  readonly consumes: readonly AnyEventKind[];
}

export interface Schedule {
  readonly name: string;
  readonly intent: string;
  readonly everyMinutes: number;
  /** The commands due at `at`, each with the key that names it (a date): the cloud derives the command id from the schedule, the kind and the key, so a repeat is a replay, and the commands must converge when issued again. */
  commands(at: Instant): readonly { readonly kind: string; readonly body: unknown; readonly key: string }[];
}

export interface MemberPassJoin<R extends AnyRecordKind> {
  readonly record: R;
  identityOf(pass: string): object;
}

export interface SupplierPassJoin<R extends AnyRecordKind> {
  readonly record: R;
  identityOf(pass: string): object;
  /** When the held pass stops opening the portal, read from its record's data. */
  expiresAtOf(data: object): Instant;
  readonly contacts: AnyProjection;
  /** The supplier a contact's row names, or null once the contact is removed. */
  supplierOf(row: object): SupplierId | null;
}

export interface HostDirectoryJoin {
  readonly projection: AnyProjection;
  /** The group holding the row's host, or null once no group does. */
  groupOf(row: object): GroupId | null;
}

/**
 * How a station signs in (D-026 shape addendum 8): a credential is looked up
 * by key in `logins`, once per hash form it may be kept under, and a row
 * answers only for its own form; the login then names its station's row in
 * `projection`, and only the station's current series signs in. Two key reads,
 * no scan.
 */
export interface StationPassJoin {
  /** The stations, by id: the outlet each is bound to and its current series. */
  readonly projection: AnyProjection;
  stationOf(row: object): StationId;
  /** The filter that finds a station's row by its id, and the outlet that row binds it to: a station booted in the CLI's process takes its outlet from there. */
  boundFilterOf(stationId: StationId): Readonly<Record<string, unknown>>;
  /** The outlet the station is bound to, or null for a station bound to a stock location, which has no outlet (a stock station). */
  outletOf(row: object): OutletId | null;
  /** The stock location a stock station is bound to, or null for a station bound to an outlet: a stock station reads the projections that declare `stockStationReads` for that location only. */
  stockLocationOf(row: object): string | null;
  /** The station's current series, null for a station set but never bound: only a login of that series signs in. */
  seriesOf(row: object): number | null;
  /** The station's receipt letters, null for one bound by a token with none: a station booted in the CLI's process prints them in its receipt numbers. */
  stationCodeOf(row: object): string | null;
  /** The hash of the station's current login, null before a device took its series and after an unbind: only that login signs in, so a token a rebind of the same series replaced does not (two v1 binds both read as series 1). */
  currentLoginOf(row: object): string | null;
  /** The logins, keyed by hash. */
  readonly logins: AnyProjection;
  /** The keys a presented credential may be kept under, each with the form a row there must have to answer for it. */
  loginKeysOf(credential: string): readonly { readonly key: string; readonly form: string }[];
  /** A login row's form, station and series. */
  loginOf(row: object): { readonly form: string; readonly stationId: StationId; readonly series: number };
  /** The station's closed series whose logins may still upload that series' stream, each until its `uploadUntil` by the cloud's clock (D-026 shape addendum 8). */
  uploadOnlyOf(row: object): readonly { readonly series: number; readonly loginHash: string; readonly uploadUntil: Instant }[];
}

/**
 * The group's stock locations, by id: the outlet each is at, or none for a
 * warehouse. The cloud reads it to admit an outlet manager only at their
 * outlets' stock locations and a warehouse manager only at their own
 * warehouses, and to list the rows of those locations only.
 */
export interface StockLocationsJoin {
  readonly projection: AnyProjection;
  /** The outlet the location is at, or null for a warehouse. */
  outletOf(row: object): OutletId | null;
  /** The filter that finds the locations at an outlet. */
  atOutletFilter(outletId: OutletId): Readonly<Record<string, unknown>>;
}

/**
 * The staff list (fnb-pos docs/spec/staff-roles.md section 3): one row per
 * account, keyed by its staff id. The cloud's runtime reads a staff actor's
 * access from it on every request (R11), and in the transaction that folds
 * a staff event it copies the row's role and end into sign-in's accounts
 * table, ending the account's sessions on `endsSessions` kinds.
 */
export interface StaffAccountsJoin {
  readonly projection: AnyProjection;
  /** The access a row grants, or null when it grants none (an ended account, a cashier recorded by the migration). */
  accessOf(row: object): StaffAccess | null;
  /** What sign-in keeps of a row: its role and when it ended, or null for a row the projection does not hold. */
  accountOf(row: object): { readonly role: string; readonly endedAt: Instant | null } | null;
  /** The event kinds after which the account's sessions end (a password reset, an ended account, R11). */
  readonly endsSessions: readonly AnyEventKind[];
  /** The staff commands sign-in issues, so the cloud and the CLI name none of them (R17): each takes the body named here. */
  readonly commands: StaffAccountCommands;
}

/**
 * A group's edition (RATIONALE 3): the one row of `projection` under `key`,
 * read on every command and every staff session. A group with no row runs
 * every pillar.
 */
export interface EditionJoin {
  readonly projection: AnyProjection;
  readonly key: string;
  /** Each edition our ops may set, by its name, with the pillars it turns on. */
  readonly editions: Readonly<Record<string, readonly Pillar[]>>;
  /** The pillars the row turns on; kernel features (pillar `none`) run in every edition whatever it says. */
  pillarsOf(row: object): readonly Pillar[];
  /** `{ edition }`, one of `editions` by name, by our ops (`ops`): the command that sets it, so a shell names none (R17). */
  readonly set: AnyCommandKind;
}

/** The commands that set up an outlet: a brand, then an outlet of it. */
export interface OutletsJoin {
  /** `{ name }`, by an owner: a brand, its id at `brandId` of the first event's payload. */
  readonly setBrand: AnyCommandKind;
  /** `{ brandId, name, reportingHour }`, by an owner: an outlet of the brand, its id at `outletId` of the first event's payload. */
  readonly setOutlet: AnyCommandKind;
}

/**
 * The station's own side of a reset (fnb-pos station-stream-epoch.md 2.2,
 * 10.8): at every boot, before any sale, the runtime issues `start` when its
 * current stream holds no `started` and an earlier own stream exists.
 */
export interface SeriesJoin {
  /** `{ previous: { series, head } }`, by the station as a device: where the earlier own stream ends. */
  readonly start: AnyCommandKind;
  /** The event `start` emits, which the runtime finds in the current stream by its kind. */
  readonly started: AnyEventKind;
}

/** The commands behind sign-in's accounts (auth/staff-accounts.ts, auth/carry-staff-over.ts, the CLI emulator's owner). */
export interface StaffAccountCommands {
  /** `{ staffId, role, outletIds }`, by an owner: an account added. */
  readonly add: AnyCommandKind;
  /** `{ staffId }`, by our ops: a group's first owner. */
  readonly addFirstOwner: AnyCommandKind;
  /** `{ staffId }`, by an owner: a password reset, which ends the account's sessions. */
  readonly resetPassword: AnyCommandKind;
  /** `{ staffId, roleBefore }`, by the system actor `migration`: an account from before staff roles, recorded. */
  readonly carryOver: AnyCommandKind;
}

export interface IdentityJoin<R extends AnyRecordKind> {
  readonly record: R;
  readonly rowField: string;
  /** Personal fields of the record beyond the masked phone and name, each shown only through a command (who may issue it, and its event, are the trail): one reveal per command, so each trail says what was shown. */
  readonly reveals?: readonly IdentityReveal<R>[];
}

/**
 * A command whose accepted answer the cloud gives the record's `fields` of
 * the members its event names: the event's `ids` field holds them, a list
 * (`memberIds`) or a single id (`memberId`, see RevealedIds), and each
 * field is read at its path in the record (`birthMonth` at birthday.month):
 * a string, a number or a list (a record's dated versions), else null.
 * Read at the HTTP route after the runtime answered and logged, so the values
 * reach no event, no outcome row and no retry's stored answer: a retry reads
 * them again.
 */
export interface IdentityReveal<R extends AnyRecordKind = AnyRecordKind> {
  readonly command: AnyCommandKind;
  readonly event: AnyEventKind;
  /** The event payload's field naming the members shown: its value is a RevealedIds. */
  readonly ids: string;
  readonly fields: Readonly<Record<string, readonly string[]>>;
  /** Another of the feature's records to read the fields from, by the ids the event names, in place of the identity's (a personal note kept apart from the identity's record): none reads the identity's. */
  readonly record?: R;
  /** The field each answered row names its id in, with `record`: none names it in the identity's `rowField`. */
  readonly rowField?: string;
}

/** What an identity reveal's `ids` field holds in its event: one member's id, or a list of them. */
export type RevealedIds = string | readonly string[];

export type FeatureManifest<Dc extends AnyDeclaration, R extends AnyRecordKind> = Dc & FeatureParts<Dc, R>;

/**
 * The projections and processes keep their literal tuples on the manifest,
 * so a caller typed by the manifest (a check's `t.show('members')`) is
 * checked against the names the feature declares.
 */
export function defineFeature<Dc extends AnyDeclaration, R extends AnyRecordKind = never, const P extends readonly AnyProjection[] = readonly AnyProjection[], const Pr extends readonly AnyProcess[] = readonly AnyProcess[]>(
  declaration: Dc,
  parts: FeatureParts<Dc, R> & { readonly projections: P; readonly processes: Pr },
): FeatureManifest<Dc, R> & { readonly projections: P; readonly processes: Pr } {
  return { ...declaration, ...parts };
}

/** Any feature, as the registry holds it. The decider is widened to `AnyDecider` (see kit/decider.ts). */
export type AnyFeature = AnyDeclaration & Omit<FeatureParts<AnyDeclaration, AnyRecordKind>, 'decider'> & { readonly decider: AnyDecider };
