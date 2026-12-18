import { z } from 'zod';
import { GroupId, OutletId, StaffId, StockLocationId } from './ids.ts';

/**
 * Staff roles of the command center, as fnb-pos docs/spec/staff-roles.md
 * (approved, fnb-pos #57) decides them: who may issue a command (`StaffGate`,
 * on every command kind, kit/command.ts) and who may read a list
 * (`StaffReads`, on every projection, kit/projection.ts). The cloud's runtime
 * reads an account's access from the staff list on every request (R11) and
 * runs `gateCommand` before `decide`.
 */

/**
 * The role a staff account holds (R1, D-086), highest first: an `owner` holds
 * the group, every outlet of it, today's and those added later; an
 * `operations-manager` runs every outlet and stock location of it day to day,
 * without the owner's keys (accounts and roles, the group's structure, legal
 * and tax identity); an `outlet-manager` holds the outlets an owner gave
 * them; a `warehouse-manager` holds the stock locations an owner or an
 * operations manager gave them, their warehouses (staff.warehouse-manager-scope),
 * and no outlet. `manager` is not a member and never will be (R2): a stale
 * `manager` fails to parse instead of being read as any role. A later role is
 * one more member here and one more member of StaffAccess with its own scope.
 */
export const AccountRole = z.enum(['owner', 'operations-manager', 'outlet-manager', 'warehouse-manager']);
export type AccountRole = z.infer<typeof AccountRole>;
export const ACCOUNT_ROLES = AccountRole.options;

/** An outlet manager's outlets: one or more of the group's (R1), none named twice. */
export const OutletIdSet = z
  .array(OutletId)
  .min(1)
  .refine((ids) => new Set(ids).size === ids.length, 'an outlet is named twice');

/** A warehouse manager's stock locations: one or more, none named twice. */
export const StockLocationIdSet = z
  .array(StockLocationId)
  .min(1)
  .refine((ids) => new Set(ids).size === ids.length, 'a stock location is named twice');

/**
 * What an account may reach: its role and the scope it holds that role at.
 * One member per role, told apart by `role`, so the scope is part of the
 * role: an owner and an operations manager carry no outlet list (each holds
 * them all, R1, D-086), an outlet manager always carries one. A role added
 * later (scoped to its own locations, or reading only) is a member of its own
 * and never widens an existing one.
 */
export const StaffAccess = z.discriminatedUnion('role', [
  z.object({ role: z.literal('owner') }),
  z.object({ role: z.literal('operations-manager') }),
  z.object({ role: z.literal('outlet-manager'), outletIds: OutletIdSet }),
  z.object({ role: z.literal('warehouse-manager'), stockLocationIds: StockLocationIdSet }),
]);
export type StaffAccess = z.infer<typeof StaffAccess>;

/** What the cloud answers for a signed-in account, read again on every request (R11), so an outlet taken away is refused on the very next request. */
export const StaffSession = z.object({ staffId: StaffId, groupId: GroupId }).and(StaffAccess);
export type StaffSession = z.infer<typeof StaffSession>;

/**
 * The roles a logged actor may carry from before the migration (section 3,
 * `legacyRole`): the event log is append-only, so an old event still parses.
 * A closed historical set: no gate admits either, because no gate reads an
 * actor's role (the runtime reads the account's access from the staff list).
 */
export const LegacyRole = z.enum(['manager', 'cashier']);
export type LegacyRole = z.infer<typeof LegacyRole>;

/** The role a logged staff actor names: the account's role when it acted, or a legacy role of an event from before the migration. */
export const ActorRole = z.enum([...ACCOUNT_ROLES, ...LegacyRole.options]);
export type ActorRole = z.infer<typeof ActorRole>;

/**
 * Where a command an outlet manager may issue finds its outlet (R6, section
 * 3, "One gate for commands"): the envelope's `outletId`; a body field
 * holding an outlet id; or `fromStation`, the outlet of the bound station the
 * request comes through (`Issued.station`), read from state: the counter
 * commands (`identify member`, `redeem voucher`, spec Q3) name no outlet, and
 * are decided at the counter of the outlet they act for. `shared` is a command
 * that acts on no outlet and that an outlet manager may still issue (sign-up,
 * feedback); a counter command is never shared. Whichever it is, an outlet
 * that cannot be resolved refuses an outlet manager (`NamedOutlet`).
 */
export type CommandOutlet<Body> = { readonly in: 'envelope' } | { readonly in: 'body'; readonly field: OutletField<Body> } | { readonly fromStation: true } | { readonly shared: true };

/** The fields of a body or a row that hold an outlet id, when they hold one (an optional field: a stock station names a stock location instead, and its row is no outlet's); any field name for a body or row of unknown shape (a gate held by `AnyCommandKind`). */
export type OutletField<T> = [keyof T] extends [never] ? string : { [K in keyof T & string]-?: Exclude<T[K], undefined> extends OutletId ? K : never }[keyof T & string];

/** The fields of a row; any field name for a row of unknown shape (a list held by `AnyProjection`). */
export type FieldOf<T> = [keyof T] extends [never] ? string : keyof T & string;

/** The fields of a body or a row that hold a stock location id, when they hold one; any field name for one of unknown shape. */
export type StockLocationField<T> = [keyof T] extends [never] ? string : { [K in keyof T & string]-?: Exclude<T[K], undefined | null> extends StockLocationId ? K : never }[keyof T & string];

/**
 * Where a command a location's manager may issue finds its stock location
 * (wms.location-scope): a body field holding one (`place outlet order`,
 * `send transfer`), or a row of one of the feature's own lists that the body
 * names by key (`withdraw transfer` names the transfer, whose row holds the
 * location that sent it). A location not found refuses every manager below
 * the operations manager (`outside your stock locations`).
 */
export type CommandStockLocation<Body> =
  | { readonly in: 'body'; readonly field: StockLocationField<Body> }
  | { readonly in: 'row'; readonly list: string; readonly key: FieldOf<Body>; readonly field: string };

/**
 * Who of the staff may issue a command (R4, R5, R6, D-086): one of three
 * tiers, each admitting every role above it, so an operations manager may do
 * whatever an outlet manager may, at every outlet. Owner only is the default,
 * so a command that says nothing fails closed (R5); its refusal is `owner
 * only` where its spec names the owner (B15, the reconciliation switch), else
 * `not allowed`. A command that admits outlet managers must say where its
 * outlet is: the type will not take one without it, and the registry refuses
 * to build on one that slips past the types (6.18). A stock command at a
 * location (wms.location-scope) is a tier of its own: it admits the outlet
 * manager at their outlets' stock locations and the warehouse manager at
 * their own, and says where its stock location is.
 */
export type StaffGate<Body = unknown> =
  | { readonly roles: readonly ['owner']; readonly refusal: 'owner only' | 'not allowed' }
  | { readonly roles: readonly ['owner', 'operations-manager']; readonly refusal: 'not allowed' }
  | { readonly roles: readonly ['owner', 'operations-manager', 'outlet-manager']; readonly outlet: CommandOutlet<Body> }
  | { readonly roles: readonly ['owner', 'operations-manager', 'outlet-manager', 'warehouse-manager']; readonly stockLocation: CommandStockLocation<Body> };

/** The default gate of a command (R5). */
export const OWNER_ONLY = { roles: ['owner'], refusal: 'not allowed' } as const satisfies StaffGate;

/** An owner-only command whose spec names the owner (B15, the reconciliation switch): refused `owner only`, not `not allowed`. */
export const NAMED_OWNER_ONLY = { roles: ['owner'], refusal: 'owner only' } as const satisfies StaffGate;

/** A command that runs the business across every outlet (D-086): the owner and the operations manager, never an outlet manager. */
export const OPERATIONS_GATE = { roles: ['owner', 'operations-manager'], refusal: 'not allowed' } as const satisfies StaffGate;

/** A command an outlet manager may issue for the outlet its body's `outletId` names (R6); an operations manager at any outlet. */
export const OUTLET_ID_GATE = { roles: ['owner', 'operations-manager', 'outlet-manager'], outlet: { in: 'body', field: 'outletId' } } as const;

/** A command an outlet manager may issue at the counter of the station the request comes through, at their own outlets only (spec Q3); an operations manager at any outlet. */
export const COUNTER_GATE = { roles: ['owner', 'operations-manager', 'outlet-manager'], outlet: { fromStation: true } } as const satisfies StaffGate;

/** A command an outlet manager may issue that acts on no outlet (sign-up, feedback). */
export const SHARED_GATE = { roles: ['owner', 'operations-manager', 'outlet-manager'], outlet: { shared: true } } as const satisfies StaffGate;

/** A stock command a manager issues at a location they hold, named by its body's `stockLocationId` (wms.location-scope): an operations manager at any. */
export const STOCK_LOCATION_GATE = { roles: ['owner', 'operations-manager', 'outlet-manager', 'warehouse-manager'], stockLocation: { in: 'body', field: 'stockLocationId' } } as const;

const GATE_TIERS: readonly (readonly AccountRole[])[] = [['owner'], ['owner', 'operations-manager'], ['owner', 'operations-manager', 'outlet-manager'], ['owner', 'operations-manager', 'outlet-manager', 'warehouse-manager']];

/**
 * How an outlet manager reads a list (R7, section 3, "One gate for lists"):
 * every row (shared group data: brands, the menu), one record by key and
 * never a list across them (`oneOf`, query fields: a member by phone, as a cashier did),
 * or only the rows whose outlet field holds one of their outlets, filtered
 * in the store query. A list that declares none is owner only.
 */
export type OutletManagerRead<Row, Query = object> = 'all' | { readonly oneOf: readonly FieldOf<Query>[] } | { readonly outletField: OutletField<Row> } | StockLocationRead<Row>;

/**
 * A list of stock read by location (wms.location-scope): only the rows where
 * one of these fields holds a stock location the account holds, its outlets'
 * for an outlet manager, its own for a warehouse manager. A movement between
 * two locations names both (`transfers`), so either end reads it.
 */
export interface StockLocationRead<Row> {
  readonly stockLocationFields: readonly StockLocationField<Row>[];
}

/** How a warehouse manager reads a list (staff.warehouse-manager-scope): every row (the stock items, the suppliers), or only the rows of their own stock locations. A list that names them neither way they do not read. */
export type WarehouseManagerRead<Row> = 'all' | StockLocationRead<Row>;

/**
 * Who besides an owner reads a list, per role (R4: an owner reads every
 * list). An operations manager reads every row of a list that names them
 * (`all`), and a list that does not name them as an outlet manager reads it,
 * at every outlet (`staffReadRule`). A role that reads nothing of a list
 * either way reads nothing (R5).
 */
export interface StaffReads<Row = object, Query = object> {
  readonly 'operations-manager'?: 'all';
  readonly 'outlet-manager'?: OutletManagerRead<Row, Query>;
  readonly 'warehouse-manager'?: WarehouseManagerRead<Row>;
}

/** A list's `staffReads` as a projection holds it, whatever its row: what the runtime reads. */
export interface AnyStaffReads {
  readonly 'operations-manager'?: 'all';
  readonly 'outlet-manager'?: 'all' | { readonly oneOf: readonly string[] } | { readonly outletField: string } | { readonly stockLocationFields: readonly string[] };
  readonly 'warehouse-manager'?: 'all' | { readonly stockLocationFields: readonly string[] };
}

/**
 * Whether an account of role `by` may add, change, reset or end an account
 * that holds `role` (D-086, R-037): an owner any account; an operations
 * manager only accounts below their own role, so never an owner, another
 * operations manager or themselves; an outlet manager none. The staff
 * decider holds both the role an account holds and the role it would hold to
 * it, refusing `owner only`.
 */
export function managesRole(by: AccountRole, role: ActorRole): boolean {
  switch (by) {
    case 'owner':
      return true;
    case 'operations-manager':
      return role !== 'owner' && role !== 'operations-manager';
    case 'outlet-manager':
    case 'warehouse-manager':
      return false;
  }
}

/** The roles a list may name in its `staffReads`: every role but the owner, who reads them all. */
export const READING_ROLES = ['operations-manager', 'outlet-manager', 'warehouse-manager'] as const satisfies readonly Exclude<AccountRole, 'owner'>[];

/** The stock locations an account reads rows of: those of its outlets (an outlet manager, resolved by the runtime from the feature that places stock locations), or its own (a warehouse manager). */
export type HeldStockLocations = { readonly ofOutlets: readonly OutletId[] } | { readonly stockLocationIds: readonly StockLocationId[] };

/** How an account reads a list: every row, one record by key, only the rows whose outlet field holds one of its outlets, or only the rows where a stock location field holds one of the locations it holds. */
export type StaffReadRule =
  | 'all'
  | { readonly oneOf: readonly string[] }
  | { readonly outletField: string; readonly outletIds: readonly OutletId[] }
  | { readonly stockLocationFields: readonly string[]; readonly held: HeldStockLocations };

/**
 * How an account reads a list, or undefined when it reads none of it (R4, R7,
 * D-086): an owner every row; an operations manager every row where the list
 * names them, else as an outlet manager reads it at every outlet, so a list
 * read by outlet field is read whole and one read by key stays read by key;
 * an outlet manager as the list names them, by outlet field within their own
 * outlets, by stock location field within their outlets' stock locations; a
 * warehouse manager as the list names them, by stock location field within
 * their own locations.
 */
export function staffReadRule(access: StaffAccess, reads: AnyStaffReads | undefined): StaffReadRule | undefined {
  switch (access.role) {
    case 'owner':
      return 'all';
    case 'operations-manager': {
      if (reads?.['operations-manager'] === 'all') return 'all';
      const below = reads?.['outlet-manager'];
      if (below === undefined) return reads?.['warehouse-manager'] === undefined ? undefined : 'all';
      return below === 'all' || 'outletField' in below || 'stockLocationFields' in below ? 'all' : below;
    }
    case 'outlet-manager': {
      const own = reads?.['outlet-manager'];
      if (own === undefined || own === 'all' || 'oneOf' in own) return own;
      if ('outletField' in own) return { outletField: own.outletField, outletIds: access.outletIds };
      return { stockLocationFields: own.stockLocationFields, held: { ofOutlets: access.outletIds } };
    }
    case 'warehouse-manager': {
      const own = reads?.['warehouse-manager'];
      if (own === undefined || own === 'all') return own;
      return { stockLocationFields: own.stockLocationFields, held: { stockLocationIds: access.stockLocationIds } };
    }
  }
}

/**
 * The refusals of the gates, issued before `decide`, so a refused command
 * emits nothing and is kept in the command outcomes (section 3). `outside
 * your outlets` is also a decider's own refusal where the outlet is in state,
 * not in the command (`bind station` moving a station from another outlet).
 * `outside your stock locations` is a stock command at a stock location the account
 * does not hold (wms.location-scope).
 */
export const GATE_REFUSALS = ['owner only', 'not allowed', 'outside your outlets', 'outside your stock locations'] as const;
export type GateRefusal = (typeof GATE_REFUSALS)[number];

/** The refusal the runtime answers a command a station decides with when it reaches the cloud (RATIONALE 3.1): the cloud never decides one. */
export const DECIDED_AT_THE_STATION = 'decided at the station';

/** The refusal the runtime answers a command of a pillar the group's edition lacks (RATIONALE 3, Settled D1), before its body is read. */
export const NOT_IN_YOUR_EDITION = 'not in your edition';

/**
 * The refusals the runtime answers `refused` with before `decide`, whatever
 * a command declares: the gates' but `not allowed`, which is an outcome of
 * its own, a station's command sent to the cloud, and a command of a pillar
 * the group's edition lacks. A page that issues a
 * command handles them beside the command's own refusals.
 */
export type RuntimeRefusal = Exclude<GateRefusal, 'not allowed'> | typeof DECIDED_AT_THE_STATION | typeof NOT_IN_YOUR_EDITION;

export type GateAnswer = { readonly admitted: true } | { readonly admitted: false; readonly refusal: GateRefusal };

/**
 * The outlet a command acts on, as the runtime resolved it from where its
 * gate says: an outlet, a shared command, or none found (no envelope outlet,
 * no station, a station the group never bound). `unresolved` fails closed:
 * an outlet manager is refused `outside your outlets`, never admitted for
 * want of an outlet; only an owner, who holds every outlet, passes it.
 */
export type NamedOutlet = { readonly outletId: OutletId } | { readonly shared: true } | { readonly unresolved: true };

/**
 * The stock location a command acts on, as the runtime resolved it from where
 * its gate says, with the outlet it belongs to (null for a warehouse), or none
 * found (no such field or row, a location the group does not have). As with
 * an outlet, `unresolved` refuses every manager below the operations manager.
 */
export type NamedStockLocation = { readonly stockLocationId: StockLocationId; readonly outletId: OutletId | null } | { readonly unresolved: true };

const ADMITTED: GateAnswer = { admitted: true };
const OUTSIDE: GateAnswer = { admitted: false, refusal: 'outside your outlets' };
const OUTSIDE_LOCATIONS: GateAnswer = { admitted: false, refusal: 'outside your stock locations' };
const NO_LOCATION: NamedStockLocation = { unresolved: true };

/** Whether an account holds a stock location: an outlet manager one of their outlets', a warehouse manager one of their own that is a warehouse (an outlet's stock location given them is never held, since the staff feature cannot tell one from the other); an owner and an operations manager every one. */
export function holdsStockLocation(access: StaffAccess, location: NamedStockLocation): boolean {
  switch (access.role) {
    case 'owner':
    case 'operations-manager':
      return true;
    case 'outlet-manager':
      return 'stockLocationId' in location && location.outletId !== null && access.outletIds.includes(location.outletId);
    case 'warehouse-manager':
      return 'stockLocationId' in location && location.outletId === null && access.stockLocationIds.includes(location.stockLocationId);
  }
}

/**
 * The one gate for commands (section 3), run by the runtime before `decide`:
 * the role against the command's gate, then the outlet the command acts on
 * against the outlet manager's outlets. An owner and an operations manager
 * hold every outlet, so only their role counts. An unresolved outlet refuses
 * an outlet manager. A command that arrives through a station is gated the
 * same: the station it came through never widens an outlet manager's outlets.
 */
export function gateCommand(gate: StaffGate, access: StaffAccess, outlet: NamedOutlet, location: NamedStockLocation = NO_LOCATION): GateAnswer {
  if (!gate.roles.some((role) => role === access.role)) return { admitted: false, refusal: 'refusal' in gate ? gate.refusal : 'not allowed' };
  if ('stockLocation' in gate) return holdsStockLocation(access, location) ? ADMITTED : OUTSIDE_LOCATIONS;
  if (access.role !== 'outlet-manager') return ADMITTED;
  if ('shared' in outlet) return 'outlet' in gate && 'shared' in gate.outlet ? ADMITTED : OUTSIDE;
  if ('unresolved' in outlet) return OUTSIDE;
  return access.outletIds.includes(outlet.outletId) ? ADMITTED : OUTSIDE;
}

/**
 * The outlets an account reads rows of, for a list whose outlet manager read
 * is by outlet field: every outlet for an owner and an operations manager,
 * else its own; the store query filters by them, whatever the query asks for
 * (R7).
 */
export function readableOutlets(access: StaffAccess): 'every outlet' | readonly OutletId[] {
  switch (access.role) {
    case 'owner':
    case 'operations-manager':
      return 'every outlet';
    case 'outlet-manager':
      return access.outletIds;
    case 'warehouse-manager':
      return [];
  }
}

/** A stray value as an error message shows it: a string, number or boolean as written, anything else by its type. */
const shown = (value: unknown): string => (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : `a value of type ${value === null ? 'null' : typeof value}`);

/**
 * Why a gate as declared at run time cannot stand (6.18, 6.21), or null: a
 * role that is no account role (`manager`, `cashier`, R2), roles that are no
 * tier (one admitted without every role above it), an outlet manager
 * admitted with no outlet, a gate with no outlet and no refusal, or a gate
 * of the owner and the operations manager refusing `owner only`. The
 * registry refuses to build on any (kit/registry.ts): the types hold a gate
 * written in TypeScript, this holds one that reached here past the types.
 */
export function gateProblem(gate: unknown): string | null {
  if (typeof gate !== 'object' || gate === null || !('roles' in gate) || !Array.isArray(gate.roles)) return 'it declares no roles';
  const roles: readonly unknown[] = gate.roles;
  const stray = roles.find((role) => !AccountRole.safeParse(role).success);
  if (stray !== undefined) return `it names '${shown(stray)}', which is no account role (${ACCOUNT_ROLES.join(', ')})`;
  if (!roles.includes('owner')) return 'it leaves the owner out: an owner may do everything any other role may (R4)';
  if (roles.includes('warehouse-manager')) {
    if (!roles.includes('outlet-manager')) return 'it admits warehouse managers and no outlet manager: a stock command at a location admits the managers of both kinds of location';
    if (!('stockLocation' in gate) || typeof gate.stockLocation !== 'object' || gate.stockLocation === null) return 'it admits warehouse managers and names no stock location: say where its stock location is (the location scope journey)';
    const at = gate.stockLocation;
    const known =
      ('in' in at && at.in === 'body' && 'field' in at && typeof at.field === 'string') ||
      ('in' in at && at.in === 'row' && 'list' in at && typeof at.list === 'string' && 'key' in at && typeof at.key === 'string' && 'field' in at && typeof at.field === 'string');
    if (!known) return 'its stock location is neither a body field nor a row of a list the body names by key';
  }
  if (roles.includes('outlet-manager') && !roles.includes('operations-manager')) return 'it leaves the operations manager out: an operations manager may do everything an outlet manager may, at every outlet (D-086)';
  if (!GATE_TIERS.some((tier) => tier.length === roles.length && tier.every((role, at) => roles[at] === role))) return `its roles are no tier: ${GATE_TIERS.map((tier) => tier.join(' + ')).join('; or ')}, in that order`;
  if (roles.includes('warehouse-manager')) return 'outlet' in gate ? 'a gate at a stock location names no outlet: its stock location says whose it is' : null;
  if (roles.includes('outlet-manager')) {
    if (!('outlet' in gate) || typeof gate.outlet !== 'object' || gate.outlet === null) return 'it admits outlet managers and names no outlet: say where its outlet is, or mark it shared (6.18)';
    const outlet = gate.outlet;
    const known = ('in' in outlet && (outlet.in === 'envelope' || (outlet.in === 'body' && 'field' in outlet && typeof outlet.field === 'string'))) || ('fromStation' in outlet && outlet.fromStation === true) || ('shared' in outlet && outlet.shared === true);
    return known ? null : 'it admits outlet managers and its outlet is none of envelope, a body field, fromStation or shared (6.18)';
  }
  if (roles.includes('operations-manager') && 'refusal' in gate && gate.refusal === 'owner only') return "a gate of the owner and the operations manager refuses 'not allowed': 'owner only' names the owner alone (D-086)";
  return 'refusal' in gate && (gate.refusal === 'owner only' || gate.refusal === 'not allowed') ? null : "a gate that admits no outlet manager refuses 'owner only' or 'not allowed'";
}

/** Why a list's `staffReads` as declared at run time cannot stand (6.21), or null: a role no list may name (`manager`, `cashier`, the owner who reads them all), an outlet field its row does not hold, or a key its query does not take. */
export function staffReadsProblem(reads: unknown, fields: { readonly row: readonly string[] | undefined; readonly query: readonly string[] | undefined }): string | null {
  if (reads === undefined) return null;
  if (typeof reads !== 'object' || reads === null) return 'its staffReads is not an object';
  const entries: readonly (readonly [string, unknown])[] = Object.entries(reads);
  for (const [role, read] of entries) {
    if (!READING_ROLES.some((reading) => reading === role)) return `its staffReads names '${role}', which no list may name (only ${READING_ROLES.join(', ')}; an owner reads every list)`;
    if (read === 'all' || read === undefined) continue;
    if (role === 'operations-manager') return `its staffReads for '${role}' is all or nothing: an operations manager reads every row of a list, or reads it as an outlet manager does, at every outlet`;
    if (typeof read !== 'object' || read === null) return `its staffReads for '${role}' is none of all, oneOf, outletField or stockLocationFields`;
    const byLocation = 'stockLocationFields' in read && Array.isArray(read.stockLocationFields) ? read.stockLocationFields : null;
    if (byLocation !== null && byLocation.length === 0) return `its staffReads for '${role}' reads by stock location and names no field`;
    if (role === 'warehouse-manager' && byLocation === null) return `its staffReads for '${role}' is all or stockLocationFields: a warehouse manager holds no outlet`;
    const named: { readonly names: readonly unknown[]; readonly from: 'row' | 'query' } | null =
      byLocation !== null ? { names: byLocation, from: 'row' } : 'oneOf' in read && Array.isArray(read.oneOf) ? { names: read.oneOf, from: 'query' } : 'outletField' in read ? { names: [read.outletField], from: 'row' } : null;
    if (named === null) return `its staffReads for '${role}' is none of all, oneOf, outletField or stockLocationFields`;
    const known = fields[named.from];
    const missing = known === undefined ? undefined : named.names.find((field) => typeof field !== 'string' || !known.includes(field));
    if (missing !== undefined) return `its staffReads for '${role}' names '${shown(missing)}', which its ${named.from} does not hold`;
  }
  return null;
}
