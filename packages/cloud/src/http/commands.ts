import type { Context, Hono } from 'hono';
import { TrieRouter } from 'hono/router/trie-router';
import { GroupId, RecordId, cliName, type Actor, type AnyCommandKind, type AnyRecordKind, type IdentityReveal, type Registry, type RevealedIds, type RecordsReader, type StoredEvent } from '@makan/contracts';
import type { Authenticate } from '../auth/actor.ts';
import type { GroupRuntime } from '../runtime/group-runtime.ts';
import { ProjectionSuperseded } from '../store/store.ts';
import { envelopeOf, type WireOutcome } from './envelope.ts';

/** The pattern the command route is mounted on. */
const COMMAND_ROUTE_PATH = '/api/g/:groupId/:feature/:command';

/**
 * One route, derived from the registry, for every command in every feature:
 *
 *   POST /api/g/:groupId/:feature/:command        body: the command's schema
 *                                                 header `command-id`: the client's id for the retry (optional)
 *
 * where `:command` is the kind in kebab case (the CLI's spelling, CLI standard
 * s3), so the public page, the CLI's --cloud target and an agent tool all hit
 * the same path. The route does three things and nothing else: authenticate
 * into an Actor, hand the body to `runtime.execute`, map the Outcome to a
 * status. Validation, authorisation by actor kind and the decision are the
 * runtime's.
 *
 * Every answer, the turned-away ones included, lands in the command outcome
 * log (runtime/outcome-log.ts) through the runtime.
 *
 * Outcome -> HTTP: accepted 200, refused 409, invalid 400, not allowed 403,
 * unknown command 404, unknown group 404, no actor 401, a body past the
 * command's `maxBodyBytes` 413 (invalid). The body is the CLI's JSON envelope
 * (envelope.ts), so `pos --cloud` prints the response as is. One answer is
 * no outcome: a command that loads a projection a newer revision rebuilt
 * (ProjectionSuperseded, an old revision still draining after a deploy)
 * wrote nothing and is answered 503 without an envelope, which the page and
 * the CLI take as no answer and retry with the same command id.
 *
 * A public page is a `customer` actor: no session, its group in the URL.
 * This route answers every command alike from its outcome alone: nothing
 * here may add an answer the decider did not give (a decider that answers
 * two cases alike must not be undone by a different status or timing). The
 * per-IP limits on commands that declare a publicLimit are middleware
 * mounted before this route (rate-limit.ts), not in the runtime.
 *
 * A command that declares `maxBodyBytes` (a whole import file in one
 * request) is past the cloud's 64 KB limit (`isLargeCommandBody`), so its
 * route reads the body only once its caller is signed in and the runtime's
 * gate admits them (`runtime.admit`: actor kind, role, outlet), and no
 * further than one chunk past that size. Its order:
 *   1. the group id, the route, the declared size; no byte of the body read
 *   2. the credential (authenticate): refused -> 401
 *   3. the gate, without the body (runtime.admit): refused -> 403, 404 or 409
 *   4. a content-length past the size -> 413, unread; else the body, read up
 *      to the size: past it -> 413, the upload stopped; not JSON -> 400
 *   5. execute, which runs the gate again with the body, then decides
 */
export function mountCommandRoutes(app: Hono, runtime: GroupRuntime, authenticate: Authenticate, records: RecordsReader): void {
  const routes = commandRoutes(runtime.registry);
  const reveals = new Map(runtime.registry.features.flatMap(({ identity }) => (identity === undefined ? [] : (identity.reveals ?? []).map((reveal) => [reveal.command.kind, { record: reveal.record ?? identity.record, rowField: reveal.rowField ?? identity.rowField, reveal }] as const))));

  app.post(COMMAND_ROUTE_PATH, async (c) => {
    const { feature, command } = c.req.param();
    const answer = (outcome: WireOutcome) => respond(c, outcome, feature, command);
    const groupId = GroupId.safeParse(c.req.param('groupId'));
    if (!groupId.success) return answer({ outcome: 'invalid', issues: [{ path: 'groupId', message: 'a group id is a UUID' }] });
    const route = routes.get(`${feature}/${command}`);
    const kind = route?.kind ?? `${feature}/${command}`;
    const most = route?.command.maxBodyBytes;
    const commandId = c.req.header('command-id');
    const early: unknown = most === undefined ? await c.req.json().catch(() => NOT_JSON) : undefined;
    const caller = await authenticate(c.req.raw, groupId.data);
    const head = { kind, ...(commandId !== undefined && { commandId }), ...(!('refused' in caller) && caller.station !== undefined && { station: caller.station }) };
    const requestOf = (body: unknown) => ({ ...head, body: body === NOT_JSON ? undefined : body });
    if ('refused' in caller) {
      const turned = { outcome: 'unauthenticated', refusal: caller.refused } as const;
      await runtime.turnAway(groupId.data, requestOf(early), turned);
      return answer(turned);
    }
    if (most !== undefined) {
      const refused = await runtime.admit(groupId.data, caller.actor, head);
      if (refused !== null) return answer(refused);
    }
    const body = most === undefined ? early : await jsonWithin(c.req.raw, most);
    if (body instanceof TooLarge) {
      const turned = { outcome: 'invalid', issues: [{ path: '', message: tooLargeMessage(kind, body.most) }] } as const;
      await runtime.turnAway(groupId.data, requestOf(undefined), turned);
      return c.json(envelopeOf(turned, { target: { kind: 'cloud' }, feature, op: command }).envelope, 413);
    }
    const request = requestOf(body);
    if (body === NOT_JSON) {
      const turned = { outcome: 'invalid', issues: [{ path: '', message: 'the body is not JSON' }] } as const;
      await runtime.turnAway(groupId.data, request, turned);
      return answer(turned);
    }
    try {
      const outcome = await runtime.execute(groupId.data, caller.actor, request);
      const join = reveals.get(kind);
      if (outcome.outcome !== 'accepted' || join === undefined) return answer(outcome);
      return answer({ ...outcome, revealed: await revealedOf(outcome.events, caller.actor, join, records, groupId.data) });
    } catch (error) {
      if (error instanceof ProjectionSuperseded) return c.json({ retry: error.message }, 503, { 'retry-after': '1' });
      throw error;
    }
  });
}

const NOT_JSON = Symbol('not json');
/** A body past the most bytes its command takes: never what JSON.parse answers. */
class TooLarge {
  readonly most: number;
  constructor(most: number) {
    this.most = most;
  }
}
const MB = 1024 * 1024;

/** Every command's route, `<feature>/<command in kebab case>`, and its kind as the registry names it. */
function commandRoutes(registry: Registry): ReadonlyMap<string, { readonly kind: string; readonly command: AnyCommandKind }> {
  return new Map(registry.features.flatMap((feature) => Object.entries(feature.commands).map(([kind, entry]) => [`${feature.name}/${cliName(kind)}`, { kind, command: entry.command }] as const)));
}

const COMMAND_ROUTE = /^\/api\/g\/[^/]+\/([^/]+)\/([^/]+)$/;

/** The route of every command that declares `maxBodyBytes`, `<feature>/<command in kebab case>`. */
function largeCommandRoutes(registry: Registry): readonly string[] {
  return [...commandRoutes(registry)].flatMap(([route, { command }]) => (command.maxBodyBytes === undefined ? [] : [route]));
}

/**
 * Whether a request is a POST to the route of a command that declares
 * `maxBodyBytes`: the cloud's 64 KB is not its limit, as its route reads no
 * more than that size itself. The path is the command route's alone
 * (refuseSharedLargeCommandPaths), so no other route is spared the 64 KB.
 */
export function isLargeCommandBody(registry: Registry): (method: string, path: string) => boolean {
  const large = new Set(largeCommandRoutes(registry));
  return (method, path) => {
    const [, feature, command] = COMMAND_ROUTE.exec(path) ?? [];
    return method === 'POST' && large.has(`${feature ?? ''}/${command ?? ''}`);
  };
}

/** A group id to try a route pattern with: any one matches a `:groupId`. */
const ANY_GROUP = '00000000-0000-7000-8000-000000000000';

/**
 * Throws when a POST route other than the command route takes the path of a
 * command that declares `maxBodyBytes` (station sync, a staff account route):
 * the cloud's 64 KB is lifted on that path, so the other route would read a
 * body with no limit, and one of the two would never be reached. Run once
 * every route is mounted; `routes` is the app's (Hono `app.routes`), and the
 * paths are matched as the app's own router matches them.
 */
export function refuseSharedLargeCommandPaths(routes: readonly { readonly method: string; readonly path: string }[], registry: Registry): void {
  const others = routes.filter((route) => route.method === 'POST' && route.path !== COMMAND_ROUTE_PATH);
  const router = new TrieRouter<string>();
  for (const route of others) router.add(route.method, route.path, route.path);
  for (const large of largeCommandRoutes(registry)) {
    const [matched] = router.match('POST', `/api/g/${ANY_GROUP}/${large}`);
    const [taker] = matched;
    if (taker !== undefined) {
      const [feature, command] = large.split('/');
      throw new Error(`'${command ?? ''}' of ${feature ?? ''} declares maxBodyBytes, but another route takes its path, POST ${taker[0]}: rename the command or that route`);
    }
  }
}

/**
 * The body as JSON, read no further than `most` bytes: TooLarge for a
 * content-length past it before a byte is read, else at the first chunk that
 * goes past it, which stops the upload; a stop that fails changes no answer.
 */
async function jsonWithin(request: Request, most: number): Promise<unknown> {
  if (Number(request.headers.get('content-length')) > most) return new TooLarge(most);
  const body: ReadableStream<Uint8Array> | null = request.body;
  if (body === null) return NOT_JSON;
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (let read = await reader.read(); !read.done; read = await reader.read()) {
      total += read.value.length;
      if (total > most) {
        reader.cancel().catch(() => undefined);
        return new TooLarge(most);
      }
      chunks.push(read.value);
    }
    return JSON.parse(new TextDecoder().decode(Buffer.concat(chunks))) as unknown;
  } catch {
    return NOT_JSON;
  }
}

/** What an operator reads when a file is past what the command takes: the limit in MB and in bytes, and what to do. */
function tooLargeMessage(kind: string, most: number): string {
  return `this file is larger than ${String(Number((most / MB).toPrecision(3)))} MB (${String(most)} bytes), the most one '${kind}' takes in one go: split it into smaller files`;
}

export function respond(c: Context, outcome: WireOutcome, feature: string, op: string): Response {
  const { envelope, status } = envelopeOf(outcome, { target: { kind: 'cloud' }, feature, op });
  return c.json(envelope, status);
}

type RevealJoin = { readonly record: AnyRecordKind; readonly rowField: string; readonly reveal: IdentityReveal };

async function revealedOf(events: readonly StoredEvent[], caller: Actor, join: RevealJoin, records: RecordsReader, groupId: GroupId): Promise<readonly object[]> {
  const ids = events.filter((event) => event.kind === join.reveal.event.kind && sameActor(event.actor, caller)).flatMap((event) => idsOf((event.payload as Record<string, unknown>)[join.reveal.ids] as RevealedIds | undefined));
  return Promise.all(
    ids.map(async (id) => {
      const data: unknown = await records.get(join.record, groupId, RecordId.parse(id));
      const fields = Object.entries(join.reveal.fields).map(([name, path]) => {
        const value = path.reduce<unknown>((at, key) => (typeof at === 'object' && at !== null ? (at as Record<string, unknown>)[key] : undefined), data);
        return [name, typeof value === 'string' || typeof value === 'number' || Array.isArray(value) ? value : null] as const;
      });
      return { [join.rowField]: id, ...Object.fromEntries(fields) };
    }),
  );
}

function idsOf(named: RevealedIds | undefined): readonly string[] {
  if (named === undefined) return [];
  return typeof named === 'string' ? [named] : named;
}

/** Every field alike, so a staff whose role changed since is not the actor who issued it. */
function sameActor(a: Actor, b: Actor): boolean {
  const theirs = new Map<string, unknown>(Object.entries(b));
  const ours = Object.entries(a);
  return ours.length === theirs.size && ours.every(([field, value]) => theirs.get(field) === value);
}
