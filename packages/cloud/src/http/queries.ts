import type { Hono } from 'hono';
import type { ZodType } from 'zod';
import { GroupId, Phone, RecordId, maskPhone, objectFields, type AnyRecordKind, type IdentityJoin, type RecordsReader } from '@makan/contracts';
import type { Authenticate } from '../auth/actor.ts';
import type { GroupRuntime } from '../runtime/group-runtime.ts';
import { OutcomeQuery } from '../runtime/outcome-log.ts';
import { respond } from './commands.ts';

/**
 * Projection reads, derived from the registry:
 *
 *   GET  /api/g/:groupId/:feature/show/:projection?field=value...
 *   POST /api/g/:groupId/:feature/show/:projection   {"field": value, ...}
 *
 * The query string, or the POST's JSON object, is read against the
 * projection's query schema: a number field's string is a number, a boolean
 * field's `true` is true, the rest as given; then `runtime.query` parses it
 * like any other caller's query. The POST lets a read that names a person
 * (a member by phone) keep the phone out of the URL, where access logs keep
 * it; every read is answered `private, no-store`.
 *
 * Projections hold no personal data. Where a staff screen needs a person's
 * phone or name beside the row, the feature's `identity` record is joined by
 * id here, for a `staff` actor only (`withIdentity`): every row carrying the
 * identity's `rowField` gains `identity: { phone, name }`, the phone masked
 * (+6012****789), so no row carries the full phone. Nothing else of the
 * record: a gender, year of birth, birthday month or full phone reaches a
 * manager only on the answer of one of the identity's reveal commands
 * (commands.ts), each recording who saw whose. A projection's own `identity` (a row naming a person
 * by another record) takes the feature's place and joins only by key: on a
 * read whose query names its `rowField`, one row and one record read; a bulk
 * read of it joins nothing, so a list polled every few seconds reads no
 * record. A `member`
 * (the holder of a member pass) gets the same join on the rows that are their
 * own and on no other row: their name and masked phone, for their own page;
 * so does a `crew` member (the holder of a crew pass), for the staff app,
 * and on a projection of their colleagues (`crewColleagues`) every other row
 * gains the colleague's name alone, its phone null.
 * A customer reads no projection at all (`mayQuery`), and the CLI's emulator
 * target, which calls the runtime directly, gets the rows as they are.
 */
export function mountQueryRoutes(app: Hono, runtime: GroupRuntime, authenticate: Authenticate, records: RecordsReader): void {
  app.on(['GET', 'POST'], '/api/g/:groupId/:feature/show/:projection', async (c) => {
    const { feature, projection } = c.req.param();
    const op = `show ${projection}`;
    c.header('cache-control', 'private, no-store');
    const groupId = GroupId.safeParse(c.req.param('groupId'));
    if (!groupId.success) return respond(c, { outcome: 'invalid', issues: [{ path: 'groupId', message: 'a group id is a UUID' }] }, feature, op);
    const caller = await authenticate(c.req.raw, groupId.data);
    if ('refused' in caller) return respond(c, { outcome: 'unauthenticated', refusal: caller.refused }, feature, op);
    const fields = c.req.method === 'POST' ? await bodyFields(c.req.raw) : c.req.query();
    if (fields === undefined) return respond(c, { outcome: 'invalid', issues: [{ path: '', message: 'the body is not a JSON object sent as application/json' }] }, feature, op);
    const { actor } = caller;
    const schema = runtime.registry.projection(feature, projection)?.query;
    const query = schema === undefined ? undefined : queryOf(schema, fields);
    const result = await runtime.query(groupId.data, actor, feature, projection, query);
    const own = runtime.registry.projection(feature, projection)?.identity;
    const identity = own === undefined ? runtime.registry.feature(feature)?.identity : fields[own.rowField] === undefined ? undefined : own;
    if (result.outcome !== 'rows' || identity === undefined) return respond(c, result, feature, op);
    if (actor.kind === 'staff') return respond(c, { outcome: 'rows', rows: await withIdentity(result.rows, identity, records, groupId.data) }, feature, op);
    if (actor.kind === 'member') return respond(c, { outcome: 'rows', rows: await withIdentity(result.rows, identity, records, groupId.data, actor.memberId) }, feature, op);
    if (actor.kind === 'crew') return respond(c, { outcome: 'rows', rows: await withIdentity(result.rows, identity, records, groupId.data, RecordId.parse(actor.crewMemberId), result.projection.crewColleagues !== undefined) }, feature, op);
    return respond(c, result, feature, op);
  });
}

/**
 * A POST read's query fields: its body's JSON object, or undefined when the
 * body is not one or is not sent as `application/json` (a cross-site form
 * cannot send that type without a preflight). An empty JSON body is no field.
 */
async function bodyFields(request: Request): Promise<Readonly<Record<string, unknown>> | undefined> {
  if (!/^application\/json(;|$)/i.test(request.headers.get('content-type')?.trim() ?? '')) return undefined;
  const text = await request.text();
  if (text.trim() === '') return {};
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The command outcome log (runtime/outcome-log.ts), for a manager:
 *
 *   GET /api/g/:groupId/outcomes?kind=redeem-voucher&outcome=refused&refusal=already+redeemed&limit=50&after=<position>
 *   GET /api/g/:groupId/rejections   what the log keeps no row for, counted per reason, route and hour
 */
export function mountOutcomeRoute(app: Hono, runtime: GroupRuntime, authenticate: Authenticate): void {
  app.get('/api/g/:groupId/outcomes', async (c) => {
    c.header('cache-control', 'private, no-store');
    const groupId = GroupId.safeParse(c.req.param('groupId'));
    if (!groupId.success) return respond(c, { outcome: 'invalid', issues: [{ path: 'groupId', message: 'a group id is a UUID' }] }, 'outcomes', 'list');
    const caller = await authenticate(c.req.raw, groupId.data);
    if ('refused' in caller) return respond(c, { outcome: 'unauthenticated', refusal: caller.refused }, 'outcomes', 'list');
    return respond(c, await runtime.outcomes(groupId.data, caller.actor, queryOf(OutcomeQuery, c.req.query()) ?? {}), 'outcomes', 'list');
  });
  // The rejection counts span groups (a made-up group id has no group to file it under); an owner of any group reads them.
  app.get('/api/g/:groupId/rejections', async (c) => {
    c.header('cache-control', 'private, no-store');
    const groupId = GroupId.safeParse(c.req.param('groupId'));
    if (!groupId.success) return respond(c, { outcome: 'invalid', issues: [{ path: 'groupId', message: 'a group id is a UUID' }] }, 'outcomes', 'rejections');
    const caller = await authenticate(c.req.raw, groupId.data);
    if ('refused' in caller) return respond(c, { outcome: 'unauthenticated', refusal: caller.refused }, 'outcomes', 'rejections');
    return respond(c, await runtime.rejections(groupId.data, caller.actor), 'outcomes', 'rejections');
  });
}

export interface Identity {
  /** Masked, +6012****789; null after an erasure. */
  readonly phone: string | null;
  /** Null when not given (a member who joined before it was asked) or after an erasure. */
  readonly name: string | null;
}

/**
 * Each row with the identity's `rowField` plus that record's identity, read
 * by id. With `only`, a row of any other id stays as it is (a member's own
 * rows only), or, with `colleagues`, gains the name alone (a crew member's
 * colleagues).
 */
export async function withIdentity(rows: readonly object[], join: IdentityJoin<AnyRecordKind>, records: RecordsReader, groupId: GroupId, only?: RecordId, colleagues = false): Promise<readonly object[]> {
  return Promise.all(
    rows.map(async (row) => {
      const id = RecordId.safeParse((row as Record<string, unknown>)[join.rowField]);
      const other = only !== undefined && id.success && id.data !== only;
      if (!id.success || (other && !colleagues)) return row;
      const data = (await records.get(join.record, groupId, id.data)) as { phone?: unknown; name?: unknown } | null;
      const phone = Phone.safeParse(data?.phone);
      const identity: Identity = {
        phone: phone.success && !other ? maskPhone(phone.data) : null,
        name: typeof data?.name === 'string' ? data.name : null,
      };
      return { ...row, identity };
    }),
  );
}

/** A read's query fields against the projection's query schema: a number field's string is a number, a boolean field's `true` is true, the rest as given. */
export function queryOf(schema: ZodType, params: Readonly<Record<string, unknown>>): unknown {
  const entries = Object.entries(params);
  if (entries.length === 0) return undefined;
  const fields = objectFields(schema);
  return Object.fromEntries(
    entries.map(([name, value]) => {
      if (typeof value !== 'string') return [name, value];
      switch (fields?.get(name)?.type) {
        case 'number':
          return [name, value.trim() === '' ? value : Number(value)];
        case 'boolean':
          return [name, value === 'true' ? true : value === 'false' ? false : value];
        default:
          return [name, value];
      }
    }),
  );
}
