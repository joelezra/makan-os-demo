import { z, type ZodType } from 'zod';
import { staffReadsProblem, type AnyStaffReads, type StaffReads } from '../staff-access.ts';
import type { GroupId, StationId } from '../ids.ts';
import type { StoredEvent } from '../envelope.ts';
import type { NoPersonalCheck } from '../personal.ts';
import type { AnyEventKind, EventOf } from './event.ts';
import type { IdentityJoin, RateLimit } from './feature.ts';
import type { AnyRecordKind } from './record.ts';
import type { StationKindName } from '../client.ts';
import type { Trading } from './station.ts';

/**
 * A projection (ADR 0005 A.5): rows computed from events and nothing else,
 * rebuildable from the log so that a rebuild reproduces it exactly. One fold
 * per row key. The store keeps rows as (group, projection, key) -> row and
 * maintains them in the same transaction as the append, so a query never
 * shows a state the log does not hold.
 *
 * A projection is a pure object: no storage, no clock. `keyOf` routes an event
 * to a row (or to none); `apply` folds it. The kit supplies the rebuild
 * (fold the stream) and the equality test (incremental == rebuilt) once, for
 * every projection, so no feature writes those twice.
 *
 * Projections hold no personal data: `defineProjection` refuses a row schema
 * with a `personal()` field by the same check events use. A query that must show a name joins the record by id
 * in the cloud's query layer for an authorised staff actor (see cloud/http/queries.ts).
 */
export interface Projection<Name extends string, Row extends object, E extends AnyEventKind, Query = void> {
  readonly name: Name;
  readonly consumes: readonly E[];
  readonly row: ZodType<Row>;
  /** Query parameters for `pos <feature> show <name>`; `void` when the projection is a single row keyed by the group. */
  readonly query: ZodType<Query>;
  /** Which row the event folds into. `null` means this event does not touch this projection. */
  keyOf(event: EventOf<E>, at?: FoldAt): string | null;
  apply(row: Row | undefined, event: EventOf<E>, at?: FoldAt): Row;
  readonly intent: string;
  /**
   * The order a `show` lists rows in, by row key: `ascending` (the default) or
   * `descending`, where UUIDv7 keys read newest first. `after` pages on in this
   * order, so on a descending projection it reads older rows.
   */
  readonly order: ProjectionOrder;
  /** The row field holding a member id: a `member` actor may read this projection's rows that hold its own id, and no other projection. */
  readonly memberField?: string;
  /** The row field holding a crew member id: a `crew` actor may read this projection's rows that hold its own id, and no other projection (fnb-pos docs/spec/staff-app.md). */
  readonly crewField?: string;
  /** Every crew member of the group reads every row: a group's settings the staff app shows (role labels, kinds of leave), never a row about one person. Never beside `crewField`. */
  readonly crewReadsAll?: true;
  /** The row field holding a supplier id: a `supplier` actor may read this projection's rows of its own supplier, and no other projection. */
  readonly supplierField?: string;
  /**
   * A crew member reads their colleagues' rows: the rows whose `outletField`
   * holds what their own row (the one whose `crewField` holds their id) holds
   * there, and none when they have no row or it holds no outlet. The cloud
   * joins each colleague's name onto those rows, never their phone, so a crew
   * member can pick a colleague to offer a duty to (A7). Never beside
   * `crewField` or `crewReadsAll`.
   */
  readonly crewColleagues?: CrewColleagues;
  /** The row field holding a station id: a `device` actor may read this projection's rows that hold its own station id. */
  readonly stationField?: string;
  /**
   * Read by a stock station (a `device` bound to one stock location): every
   * row (`all`), or only with a query naming its own stock location in one of
   * `oneOf`. Any other device reads none of it.
   */
  readonly stockStationReads?: StockStationReads;
  /** The row field holding a staff id: a staff actor of any role reads only the rows holding its own id (a tester's own items), whatever `staffReads` says. */
  readonly staffField?: string;
  /** Read by anyone, the public page included: rows that are a business's public face (brand names and logos), never a person's. */
  readonly public?: boolean;
  /**
   * Read by anyone, one row at a time: a query naming `field` shows the row
   * holding that value, and only who may read the projection otherwise sees
   * more. For a row only its holder can name, by the unguessable id its own
   * command answered (a code's delivery, by its challenge id). Per address
   * at most `limit` reads, like a command's `publicLimit`.
   */
  readonly publicByKey?: { readonly field: string; readonly limit: RateLimit };
  /**
   * Who besides an owner reads it (R7, staff-access.ts): an outlet manager every row, one record by key, or the
   * rows of their outlets by an outlet field, filtered in the store query. Left out, the owner only (R5).
   */
  readonly staffReads?: AnyStaffReads;
  /** The record whose masked phone the cloud joins onto this projection's staff rows, in place of the feature's `identity`: a row that names a person other than by member id (a sign-up by its phone challenge). Joined only by key, on a read whose query names its `rowField`; a bulk read gets the rows with no identity. */
  readonly identity?: IdentityJoin<AnyRecordKind>;
  /**
   * One row per key across every group, not per group: what one group holds
   * that no other may (a host of its own domain). The store keeps its rows
   * under ACROSS_GROUPS; a decider loads one by key like any row, and no
   * query, staff or public, ever shows it, since it names other groups.
   */
  readonly acrossGroups?: true;
  /**
   * Which events it reads (RATIONALE 3.4, `seesTrading`): absent is live
   * only, so a test outlet's sales never reach it; `all` adds the test events
   * of the outlet's current test epoch (a station's working views). The
   * station runtime applies it; the cloud does with station sync.
   */
  readonly trading?: Trading;
  /**
   * Whether a station folds its peers' events into it too (ADR 0012 peer
   * delivery: the KDS board folds the kiosks' orders, the kiosk's kitchen
   * path the KDS's answers). Absent: a station folds only its own stream, so
   * a kiosk never holds another kiosk's drafts. Such a projection is the
   * folding station's own view: `keyOf` and `apply` get that station
   * (`at.station`, of kind `at.kind`), which tells its own events from its
   * peers', and it is folded on stations only, never in the cloud, where no
   * one station folds.
   */
  readonly readsPeers?: true;
}

/** The group the rows of an `acrossGroups` projection are kept under: the nil UUID, which no group is. */
export const ACROSS_GROUPS = '00000000-0000-0000-0000-000000000000' as GroupId;

/** The group a projection's row of `groupId` is kept under. */
export const rowGroupOf = (projection: AnyProjection, groupId: GroupId): GroupId => (projection.acrossGroups === true ? ACROSS_GROUPS : groupId);

export type ProjectionOrder = 'ascending' | 'descending';

/** How a stock station reads a projection (`stockStationReads`): whole, or only with a query naming its own stock location in one of these query fields. */
export type StockStationReads = 'all' | { readonly oneOf: readonly [string, ...string[]] };

export function defineProjection<Name extends string, Row extends object, E extends AnyEventKind, Query = void>(spec: {
  name: Name;
  intent: string;
  consumes: readonly E[];
  row: ZodType<Row> & NoPersonalCheck<Row, 'a projection row'>;
  query?: ZodType<Query>;
  order?: ProjectionOrder;
  memberField?: string;
  crewField?: string;
  crewReadsAll?: true;
  supplierField?: string;
  crewColleagues?: CrewColleagues;
  stationField?: string;
  stockStationReads?: StockStationReads;
  staffField?: string;
  staffReads?: StaffReads<Row, Query>;
  identity?: IdentityJoin<AnyRecordKind>;
  public?: boolean;
  publicByKey?: { readonly field: string; readonly limit: RateLimit };
  acrossGroups?: true;
  trading?: Trading;
  readsPeers?: true;
  keyOf(event: EventOf<E>, at?: FoldAt): string | null;
  apply(row: Row | undefined, event: EventOf<E>, at?: FoldAt): Row;
}): Projection<Name, Row, E, Query> {
  const { query, order, ...rest } = spec;
  if (spec.acrossGroups === true && (spec.public === true || spec.publicByKey !== undefined || spec.staffReads !== undefined || spec.identity !== undefined || spec.memberField !== undefined || spec.crewField !== undefined || spec.crewReadsAll !== undefined || spec.supplierField !== undefined || spec.stationField !== undefined || spec.stockStationReads !== undefined || spec.staffField !== undefined)) {
    throw new Error(`projection '${spec.name}' is across groups, so nobody may read it: it takes no public, publicByKey, staffReads, identity or reader field`);
  }
  if (spec.crewField !== undefined && spec.crewReadsAll !== undefined) throw new Error(`projection '${spec.name}' gives crew every row already: crewField would narrow nothing`);
  if (spec.crewColleagues !== undefined && (spec.crewField !== undefined || spec.crewReadsAll !== undefined)) throw new Error(`projection '${spec.name}' gives crew their colleagues' rows: it takes no crewField or crewReadsAll beside crewColleagues`);
  if (spec.crewColleagues !== undefined && spec.acrossGroups === true) throw new Error(`projection '${spec.name}' is across groups, so nobody may read it: it takes no crewColleagues`);
  const colleagueFields = spec.crewColleagues === undefined ? [] : [spec.crewColleagues.crewField, spec.crewColleagues.outletField];
  const rowFields = fieldsOf(spec.row) ?? [];
  const missing = colleagueFields.find((field) => !rowFields.includes(field));
  if (missing !== undefined) throw new Error(`projection '${spec.name}': crewColleagues names '${missing}', which its row does not have`);
  const reads = staffReadsProblem(spec.staffReads, { row: fieldsOf(spec.row), query: spec.query === undefined ? [] : fieldsOf(spec.query) });
  if (reads !== null) throw new Error(`projection '${spec.name}': ${reads}`);
  const stockFields = typeof spec.stockStationReads === 'object' ? spec.stockStationReads.oneOf : [];
  const queried = (spec.query === undefined ? undefined : fieldsOf(spec.query)) ?? [];
  const unknown = stockFields.find((field) => !queried.includes(field));
  if (unknown !== undefined) throw new Error(`projection '${spec.name}': stockStationReads names '${unknown}', which its query does not have`);
  if (spec.public === true && spec.publicByKey !== undefined) throw new Error(`projection '${spec.name}' is public already: publicByKey would narrow nothing`);
  // No query schema means a single row keyed by the group: `void` is the only query.
  return Object.freeze({ ...rest, query: query ?? (z.void() as unknown as ZodType<Query>), order: order ?? 'ascending' });
}

/** The fields an object schema names; undefined when its shape cannot be read (a union, a transform). */
function fieldsOf(schema: ZodType): readonly string[] | undefined {
  return schema instanceof z.ZodObject ? Object.keys(schema.shape) : undefined;
}

/** The row fields a crew member's colleagues are found by: their own row by `crewField`, their colleagues by the same `outletField`. */
export interface CrewColleagues {
  readonly crewField: string;
  readonly outletField: string;
}

export type AnyProjection = Projection<string, object, AnyEventKind, unknown>;
export type RowOf<P> = P extends Projection<string, infer Row, AnyEventKind, unknown> ? Row : never;

/** The key of a projection that has exactly one row per group (a count, the settings). */
export const GROUP_ROW = 'group' as const;

/** Rebuild from a stream, at a station when one folds it (a projection that reads peers folds nowhere else): the reference every incremental result is tested against. Pure. */
export function rebuild<P extends AnyProjection>(projection: P, events: readonly StoredEvent[], at?: FoldAt): ReadonlyMap<string, RowOf<P>> {
  const rows = new Map<string, RowOf<P>>();
  for (const event of events) {
    const key = rowKeyOf(projection, event, at);
    if (key !== null) rows.set(key, projection.apply(rows.get(key), event, at) as RowOf<P>);
  }
  return rows;
}

/**
 * The row an event folds into, or null when the projection does not consume
 * the event's kind and version or `keyOf` routes it nowhere. The one routing
 * rule for the rebuild, the store's incremental fold and the test helpers, so
 * `keyOf` and `apply` only ever see the kinds the projection names.
 */
export function rowKeyOf(projection: AnyProjection, event: StoredEvent, at?: FoldAt): string | null {
  // A projection that reads peers is one station's view: folded only where a station folds it.
  if (projection.readsPeers === true && at === undefined) return null;
  const consumed = projection.consumes.some((kind) => kind.kind === event.kind && kind.kindVersion === event.kindVersion);
  return consumed ? projection.keyOf(event, at) : null;
}

/** Where a fold runs: the station folding its own and its peers' events (a projection that reads peers). */
export interface FoldAt {
  readonly station: StationId;
  readonly kind: StationKindName;
}
