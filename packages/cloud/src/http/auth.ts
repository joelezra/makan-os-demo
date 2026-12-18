import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { AccountRole, GroupId, OutletId, StockLocationId, cliName, mayIssue, runsIn, staffReadRule, type Actor, type AnyProjection, type Environment, type Pillar, type Registry, type StaffAccess } from '@makan/contracts';
import { STAFF_COOKIE, cookieValue, type Authenticate } from '../auth/actor.ts';
import { STAFF_SESSION_HOURS, type AddStaffOutcome, type SetStaffPasswordOutcome, type SignedInStaff, type StaffAccounts } from '../auth/staff-accounts.ts';
import { mayQuery } from '../runtime/group-runtime.ts';
import { envelopeOf } from './envelope.ts';
import { clientAddress, type ProxyTrust } from './rate-limit.ts';

type TurnedAway = { readonly outcome: 'unauthenticated'; readonly refusal: string } | { readonly outcome: 'not allowed'; readonly actorKind: string } | { readonly outcome: 'invalid'; readonly issues: readonly { path: string; message: string }[] };

/** What `POST /api/g/:groupId/staff-accounts` answers (and `pos staff add` prints). */
export type StaffAccountAnswer = AddStaffOutcome | TurnedAway;

/** What `POST /api/g/:groupId/staff-accounts/password` answers (and `pos staff set-password` prints). */
export type StaffPasswordAnswer = SetStaffPasswordOutcome | TurnedAway;

/** The body of each account route, parsed before anything reads it (CLD-18); an email or password that falls short is the accounts module's answer, at its rules. */
/** Sign-in's lengths stop a body no account could hold before it is hashed: an address is at most 254 characters (RFC 5321), and a password longer than 1024 is not a password. */
const SignInBody = z.object({ email: z.string().max(254), password: z.string().max(1024) });
const AddAccountBody = z.object({ email: z.string(), password: z.string(), role: AccountRole, outletIds: z.array(OutletId).default([]), stockLocationIds: z.array(StockLocationId).default([]) });
const PasswordBody = z.object({ email: z.string(), password: z.string() });
const FirstOwnerBody = z.object({ email: z.string(), password: z.string() });

/** The ops route that opens a group with its first owner (R13): `Authorization: Ops <OPS_TOKEN>` only, and refused once the group has an owner. */
export const FIRST_OWNER_ROUTE = 'staff-accounts/first-owner';

/**
 * Staff sign-in for the command center (auth/staff-accounts.ts); the routes
 * are not registry-derived because an account's credentials are not a
 * feature's record. Changing a role, outlets or ending an account are the
 * staff feature's commands, at their own routes.
 *
 *   POST /api/auth/sign-in   { email, password }  -> 200 { staff } + session cookie | 401 (same answer for any miss)
 *        | 429 with Retry-After, as a limited route answers, when the email has spent its attempts or the hashes are busy
 *   POST /api/auth/sign-out                       -> 200, session ended, cookie cleared
 *   GET  /api/auth/session                        -> 200 { staff } | 401
 *        `staff` is { staffId, email, groupId, role, outletIds, environment, features, commands, lists }: the
 *        features the group's edition runs, the `<feature>/<command>` routes the role may issue (of
 *        those features only) and the `<feature>/<projection>` it may list (of those too), read from the staff list and
 *        the edition now, so the command center shows only what it can take, and where the cloud runs
 *        (MAKAN_ENV), so a page can tell staging from production
 *   POST /api/g/:groupId/staff-accounts { email, password, role, outletIds?, stockLocationIds? }  -> 201 | 409 email taken or owner only | 400 | 403
 *        for an owner of that group (R9); `role` is owner, operations-manager, outlet-manager or warehouse-manager,
 *        always named (CLD-03); an outlet manager names one or more of the group's outlets, a warehouse
 *        manager one or more of its warehouses
 *   GET  /api/g/:groupId/staff-accounts  -> 200 { accounts: [{ staffId, email, endedAt }] } | 403
 *        for staff of that group who list the staff list in full (an owner, an operations manager); ended
 *        accounts too, with when they ended. The one answer an account's email leaves in: `private, no-store`, limited per address
 *   POST /api/g/:groupId/staff-accounts/password { email, password }  -> 200 | 404 no such staff account in this group | 409 owner only | 400 | 403
 *        for an owner of that group; ends the account's sessions. An email of another group gets the
 *        404 an unknown email gets. The password is in no answer and no log
 *   POST /api/g/:groupId/staff-accounts/first-owner { email, password }  -> 201 | 409 group has an owner | 400 | 401
 *        `Authorization: Ops <OPS_TOKEN>` only: opens the group with its first owner, once (R13)
 *
 * The cookie is httpOnly (no script reads it), SameSite=Strict (no other
 * site's page sends it; a sibling subdomain is the same site, so a POST
 * that carries it must also be from this origin, http/cross-site.ts),
 * Secure unless `secureCookies` is off for local http on a LAN address
 * (browsers treat http://localhost as secure), Path=/, 12 hours.
 */
export function mountAuthRoutes(
  app: Hono,
  deps: { readonly staff: StaffAccounts; readonly authenticate: Authenticate; readonly secureCookies: boolean; readonly registry: Registry; readonly environment: Environment; readonly onLimited: (route: string) => Promise<void>; readonly trust: ProxyTrust; readonly pillarsOn: (groupId: GroupId) => Promise<readonly Pillar[] | null> },
): void {
  const { staff, secureCookies, registry, environment } = deps;
  const answerOf = async (who: SignedInStaff) => {
    const actor: Actor = { kind: 'staff', staffId: who.staffId, role: who.access.role };
    const pillars = await deps.pillarsOn(who.groupId);
    const run = registry.features.filter((feature) => runsIn(feature.pillar, pillars));
    const commands = run.flatMap((feature) => Object.entries(feature.commands).flatMap(([kind, entry]) => (mayIssue(entry.command, actor) && entry.command.staff.roles.some((role) => role === who.access.role) ? [`${feature.name}/${cliName(kind)}`] : [])));
    const lists = run.flatMap((feature) => feature.projections.flatMap((projection) => (mayQuery(actor, projection) && listsInFull(who.access, projection) ? [`${feature.name}/${projection.name}`] : [])));
    return { staffId: who.staffId, email: who.email, groupId: who.groupId, role: who.access.role, outletIds: who.access.role === 'outlet-manager' ? who.access.outletIds : [], stockLocationIds: who.access.role === 'warehouse-manager' ? who.access.stockLocationIds : [], environment, features: run.map((feature) => feature.name), commands, lists };
  };
  const cookie = (value: string, maxAgeSeconds: number) =>
    [`${STAFF_COOKIE}=${value}`, 'Path=/', `Max-Age=${String(maxAgeSeconds)}`, 'HttpOnly', 'SameSite=Strict', ...(secureCookies ? ['Secure'] : [])].join('; ');
  const tokenOf = (c: Context) => cookieValue(c.req.header('cookie') ?? null, STAFF_COOKIE);

  app.post('/api/auth/sign-in', async (c) => {
    const body = SignInBody.safeParse(await c.req.json().catch(() => undefined));
    const session = body.success ? await staff.signIn(body.data.email, body.data.password, clientAddress(c, deps.trust)) : null;
    if (session === null) return c.json({ refused: 'wrong email or password' }, 401);
    if ('outcome' in session) {
      await deps.onLimited('auth/sign-in');
      const { envelope, status } = envelopeOf(session, { target: { kind: 'cloud' }, feature: 'auth', op: 'sign-in' });
      c.header('retry-after', String(session.retryAfterSeconds));
      return c.json(envelope, status);
    }
    c.header('set-cookie', cookie(session.token, STAFF_SESSION_HOURS * 3600));
    return c.json({ staff: await answerOf(session) });
  });

  app.post('/api/auth/sign-out', async (c) => {
    const token = tokenOf(c);
    if (token !== undefined) await staff.signOut(token);
    c.header('set-cookie', cookie('', 0));
    return c.json({ signedOut: true });
  });

  app.get('/api/auth/session', async (c) => {
    const token = tokenOf(c);
    const who = token === undefined ? null : await staff.whoIs(token);
    if (who === null) return c.json({ refused: 'not signed in' }, 401);
    return c.json({ staff: await answerOf(who) });
  });

  /** The group of the path and the caller; else the answer that turns the caller away. Whether they may is the accounts module's (an owner, R9). */
  const callerOf = async (c: Context): Promise<{ readonly groupId: GroupId; readonly actor: Actor } | { readonly turnedAway: TurnedAway; readonly status: 400 | 401 }> => {
    const groupId = GroupId.safeParse(c.req.param('groupId'));
    if (!groupId.success) return { turnedAway: { outcome: 'invalid', issues: [{ path: 'groupId', message: 'a group id is a UUID' }] }, status: 400 };
    const caller = await deps.authenticate(c.req.raw, groupId.data);
    if ('refused' in caller) return { turnedAway: { outcome: 'unauthenticated', refusal: caller.refused }, status: 401 };
    return { groupId: groupId.data, actor: caller.actor };
  };
  const bodyOf = async <S extends z.ZodType>(c: Context, schema: S): Promise<{ readonly data: z.output<S> } | { readonly turnedAway: TurnedAway }> => {
    const parsed = schema.safeParse(await c.req.json().catch(() => undefined));
    return parsed.success ? { data: parsed.data } : { turnedAway: { outcome: 'invalid', issues: parsed.error.issues.map((issue) => ({ path: issue.path.map(String).join('.'), message: issue.message })) } };
  };
  const statusOf = (outcome: StaffAccountAnswer | StaffPasswordAnswer): 200 | 201 | 400 | 401 | 403 | 404 | 409 => {
    switch (outcome.outcome) {
      case 'added':
        return 201;
      case 'password set':
        return 200;
      case 'invalid':
        return 400;
      case 'unauthenticated':
        return 401;
      case 'not allowed':
        return 403;
      case 'unknown group':
      case 'unknown command':
        return 404;
      case 'refused':
        return outcome.refusal === 'no such staff account in this group' ? 404 : 409;
    }
  };

  app.post('/api/g/:groupId/staff-accounts', async (c) => {
    const caller = await callerOf(c);
    if ('turnedAway' in caller) return c.json(caller.turnedAway, caller.status);
    const body = await bodyOf(c, AddAccountBody);
    if ('turnedAway' in body) return c.json(body.turnedAway, 400);
    const outcome = await staff.add({ ...body.data, groupId: caller.groupId, by: caller.actor });
    return c.json(outcome, statusOf(outcome));
  });

  app.get('/api/g/:groupId/staff-accounts', async (c) => {
    c.header('cache-control', 'private, no-store');
    const caller = await callerOf(c);
    if ('turnedAway' in caller) return c.json(caller.turnedAway, caller.status);
    const outcome = await staff.list({ groupId: caller.groupId, by: caller.actor });
    if (outcome.outcome === 'not allowed') return c.json(outcome, 403);
    return c.json({ accounts: outcome.accounts.map(({ staffId, email, endedAt }) => ({ staffId, email, endedAt })) });
  });

  app.post('/api/g/:groupId/staff-accounts/password', async (c) => {
    const caller = await callerOf(c);
    if ('turnedAway' in caller) return c.json(caller.turnedAway, caller.status);
    const body = await bodyOf(c, PasswordBody);
    if ('turnedAway' in body) return c.json(body.turnedAway, 400);
    const outcome = await staff.setPassword({ ...body.data, groupId: caller.groupId, by: caller.actor });
    return c.json(outcome, statusOf(outcome));
  });

  app.post(`/api/g/:groupId/${FIRST_OWNER_ROUTE}`, async (c) => {
    const caller = await callerOf(c);
    if ('turnedAway' in caller) return c.json(caller.turnedAway, caller.status);
    // Ops only: `authenticate` makes the ops token a system actor on this route alone.
    if (caller.actor.kind !== 'system') return c.json({ outcome: 'not allowed', actorKind: caller.actor.kind }, 403);
    const body = await bodyOf(c, FirstOwnerBody);
    if ('turnedAway' in body) return c.json(body.turnedAway, 400);
    const outcome = await staff.addFirstOwner({ ...body.data, groupId: caller.groupId });
    return c.json(outcome, statusOf(outcome));
  });
}

/** Whether a role reads a list in full (an outlet manager's own outlets' rows count), rather than only with a query naming a field. */
function listsInFull(access: StaffAccess, projection: AnyProjection): boolean {
  const rule = staffReadRule(access, projection.staffReads);
  return rule === 'all' || (rule !== undefined && 'outletField' in rule);
}
