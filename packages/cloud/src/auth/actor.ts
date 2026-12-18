import { timingSafeEqual } from 'node:crypto';
import { OPS_PROCESS, StaffId, type Actor, type CrewMemberId, type GroupId, type RecordId, type AccountRole, type StationId, type SupplierContactId, type SupplierId } from '@makan/contracts';

/**
 * Turns an HTTP request into an Actor for a group, or refuses:
 *   - `Authorization: Bearer <token>` of a staff session for that group -> { kind: 'staff', staffId, role }
 *     (the staff dev token, for the CLI); an unknown token or another group's is refused;
 *   - else the `makan_staff` cookie of a live staff session of that group -> { kind: 'staff', staffId, role }
 *     (command center sign-in; see staff-accounts.ts);
 *   - `Authorization: Ops <token>` of OPS_TOKEN -> { kind: 'system', process: 'ops' }, on a POST to
 *     one of `ops.routes` (`<feature>/<command>`: the commands declared `ops`) and refused on
 *     any other request, a read included; any group, since our ops set every group up;
 *   - `Authorization: Pass <pass>` of a member pass of that group -> { kind: 'member', memberId }
 *     (the member page and its QR); an unknown or replaced pass is refused;
 *   - `Authorization: SupplierPass <pass>` of a live supplier pass of that group -> { kind: 'supplier',
 *     supplierContactId, supplierId } (the supplier portal); an unknown, replaced or expired pass, or one
 *     of a removed contact, is refused;
 *   - `Authorization: Crew <pass>` of a crew pass of that group -> { kind: 'crew', crewMemberId }
 *     (the staff app on a crew member's phone); an unknown, replaced or ended crew member's pass is refused;
 *   - else -> { kind: 'customer' } (the public page). An expired or unknown
 *     cookie, or a session of another group, is no session at all rather
 *     than a refusal, so a phone that once signed in as staff can still sign
 *     up as a customer; a staff read then answers 403 and the command center
 *     asks for sign-in again;
 *   - beside any of these, a `Station: <token>` header of a station bound in that group names the
 *     station the request came from (staff signed in on a cashier station); with no other
 *     credential the station itself is the actor -> { kind: 'device', stationId }. An unknown or
 *     replaced token is refused.
 *
 * The role an actor carries is the account's as sign-in last kept it; what a
 * staff member may do is never read from it. The runtime reads the staff
 * list on every request (fnb-pos docs/spec/staff-roles.md R11) and gates
 * each command and list on that (contracts `gateCommand`). This module only
 * answers "who". It is a shell adapter: Hono types stay out.
 */
export type Authenticate = (request: Request, groupId: GroupId) => Promise<Caller | { readonly refused: 'unknown session' | 'wrong group' | 'unknown member pass' | 'unknown supplier pass' | 'unknown crew pass' | 'unknown station' }>;

/** Who a request is from, and the bound station it came through, if any. */
export interface Caller {
  readonly actor: Actor;
  readonly station?: StationId;
}

export type MemberOfPass = (groupId: GroupId, pass: string) => Promise<RecordId | null>;

/** The contact a live supplier pass of the group signs in, and the supplier the contact is at; null for any other pass. */
export type SupplierOfPass = (groupId: GroupId, pass: string) => Promise<{ readonly supplierContactId: SupplierContactId; readonly supplierId: SupplierId } | null>;

/** The crew member a crew pass names in a group, or null once it is replaced or its holder ended. */
export type CrewOfPass = (groupId: GroupId, pass: string) => Promise<CrewMemberId | null>;

export type StationOfToken = (groupId: GroupId, token: string) => Promise<StationId | null>;

export const STATION_HEADER = 'station';

/** OPS_TOKEN, and the command routes (`<feature>/<command>`) it may issue. */
export interface OpsCredential {
  readonly token: string;
  readonly routes: ReadonlySet<string>;
}

export function authenticate(deps: { readonly sessions: SessionStore; readonly cookieSessions?: SessionStore; readonly memberOf?: MemberOfPass; readonly supplierOf?: SupplierOfPass; readonly crewOf?: CrewOfPass; readonly stationOf?: StationOfToken; readonly ops?: OpsCredential }): Authenticate {
  const actorOf = async (request: Request, groupId: GroupId): Promise<Actor | { readonly refused: 'unknown session' | 'wrong group' | 'unknown member pass' | 'unknown supplier pass' | 'unknown crew pass' }> => {
    const header = request.headers.get('authorization');
    const opsToken = header === null ? undefined : /^Ops\s+(\S+)$/i.exec(header)?.[1];
    if (opsToken !== undefined) return deps.ops !== undefined && sameSecret(opsToken, deps.ops.token) && opsRouteOf(request, groupId, deps.ops.routes) ? { kind: 'system', process: OPS_PROCESS } : { refused: 'unknown session' };
    const supplierPass = header === null ? undefined : /^SupplierPass\s+(\S+)$/i.exec(header)?.[1];
    if (supplierPass !== undefined) {
      const contact = deps.supplierOf === undefined ? null : await deps.supplierOf(groupId, supplierPass);
      return contact === null ? { refused: 'unknown supplier pass' } : { kind: 'supplier', ...contact };
    }
    const pass = header === null ? undefined : /^Pass\s+(\S+)$/i.exec(header)?.[1];
    if (pass !== undefined) {
      const memberId = deps.memberOf === undefined ? null : await deps.memberOf(groupId, pass);
      return memberId === null ? { refused: 'unknown member pass' } : { kind: 'member', memberId };
    }
    const crewPass = header === null ? undefined : /^Crew\s+(\S+)$/i.exec(header)?.[1];
    if (crewPass !== undefined) {
      const crewMemberId = deps.crewOf === undefined ? null : await deps.crewOf(groupId, crewPass);
      return crewMemberId === null ? { refused: 'unknown crew pass' } : { kind: 'crew', crewMemberId };
    }
    if (header === null) {
      const cookie = cookieValue(request.headers.get('cookie'), STAFF_COOKIE);
      const session = cookie === undefined || deps.cookieSessions === undefined ? null : await deps.cookieSessions.staffFor(cookie);
      return session !== null && session.groupId === groupId ? { kind: 'staff', staffId: StaffId.parse(session.staffId), role: session.role } : { kind: 'customer' };
    }
    const token = /^Bearer\s+(\S+)$/i.exec(header)?.[1];
    const session = token === undefined ? null : await deps.sessions.staffFor(token);
    if (session === null) return { refused: 'unknown session' };
    if (session.groupId !== groupId) return { refused: 'wrong group' };
    return { kind: 'staff', staffId: StaffId.parse(session.staffId), role: session.role };
  };
  return async (request, groupId) => {
    const actor = await actorOf(request, groupId);
    if ('refused' in actor) return actor;
    const token = request.headers.get(STATION_HEADER)?.trim();
    if (token === undefined || token === '') return { actor };
    const station = deps.stationOf === undefined ? null : await deps.stationOf(groupId, token);
    if (station === null) return { refused: 'unknown station' };
    return { actor: actor.kind === 'customer' ? { kind: 'device', stationId: station } : actor, station };
  };
}

/** The command center's session cookie: httpOnly, SameSite=Strict, Secure outside local http (http/auth.ts). */
export const STAFF_COOKIE = 'makan_staff';

/** One cookie's value from a `Cookie` header, or undefined. */
export function cookieValue(header: string | null, name: string): string | undefined {
  if (header === null) return undefined;
  for (const part of header.split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim() || undefined;
  }
  return undefined;
}

export interface SessionStore {
  staffFor(sessionToken: string): Promise<{ staffId: string; groupId: GroupId; role: AccountRole } | null>;
}

/**
 * The staff dev token: an owner of one group by configuration, for the CLI
 * against a local or staging cloud (the runtime's `devOwner`). No token
 * configured, no staff. The cloud refuses to start with one on live
 * (main.ts `devTokenRefusal`).
 */
export function devTokenSessions(config: { readonly token: string; readonly staffId: StaffId; readonly groupId: GroupId } | undefined): SessionStore {
  const expected = config && Buffer.from(config.token);
  return {
    staffFor: (token) => {
      const given = Buffer.from(token);
      const match = expected !== undefined && given.length === expected.length && timingSafeEqual(given, expected);
      return Promise.resolve(match && config ? { staffId: config.staffId, groupId: config.groupId, role: 'owner' as const } : null);
    },
  };
}

/** Whether the request is a POST to one of the ops command routes of this group. */
function opsRouteOf(request: Request, groupId: GroupId, routes: ReadonlySet<string>): boolean {
  if (request.method !== 'POST') return false;
  const match = /^\/api\/g\/([^/]+)\/([^/]+)\/([^/]+)$/.exec(new URL(request.url).pathname);
  return match !== null && match[1] === groupId && routes.has(`${match[2] ?? ''}/${match[3] ?? ''}`);
}

/** Whether a secret given equals the one held, in time that does not depend on where they differ. */
export function sameSecret(given: string, held: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(held);
  return a.length === b.length && timingSafeEqual(a, b);
}
