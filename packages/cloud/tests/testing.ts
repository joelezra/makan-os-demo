import { z } from 'zod';
import { ACCOUNT_ROLES, OutletId, RecordId, cliName, uuidLayout, type AccountRole, type Actor, type GroupId, type Instant, type Registry, type StaffId, type StationStream, type StockLocationId, type StoredEventWire } from '@makan/contracts';
import type { Cloud } from '../src/main.ts';

/** An account a test signs in with: the group's first owner, or one an owner (`by`) adds. */
export type TestAccount = { readonly email: string; readonly password: string; readonly groupId: GroupId } & (
  | { readonly role: 'owner'; readonly by?: Actor }
  | { readonly role: 'operations-manager'; readonly by: Actor }
  | { readonly role: 'outlet-manager'; readonly outletIds: readonly OutletId[]; readonly by: Actor }
  | { readonly role: 'warehouse-manager'; readonly stockLocationIds: readonly StockLocationId[]; readonly by: Actor }
);

/** A signed-in staff member: the account, the actor it is, and the session cookie its requests carry. */
export interface SignedInAccount {
  readonly staffId: StaffId;
  readonly actor: Actor;
  /** The `makan_staff=<token>` pair, for a `cookie` header. */
  readonly cookie: string;
  readonly headers: { readonly cookie: string };
}

/**
 * The one way a test acts as staff over HTTP: the account is added as the
 * product adds it (the first owner through ops, any other by an owner, each
 * a staff command), then signed in at `/api/auth/sign-in`, and its session
 * cookie answered. So a test copies the real session path, never a shared
 * token (audit CLD-02). Throws when either step is not accepted.
 */
export async function signedIn(cloud: Pick<Cloud, 'app' | 'staff'>, account: TestAccount): Promise<SignedInAccount> {
  const { email, password, groupId } = account;
  const added =
    account.by === undefined ? await cloud.staff.addFirstOwner({ email, password, groupId }) : await cloud.staff.add({ email, password, groupId, role: account.role, outletIds: account.role === 'outlet-manager' ? account.outletIds : [], stockLocationIds: account.role === 'warehouse-manager' ? account.stockLocationIds : [], by: account.by });
  if (added.outcome !== 'added') throw new Error(`adding ${email} was answered ${JSON.stringify(added)}`);
  const response = await cloud.app.request('/api/auth/sign-in', { method: 'POST', body: JSON.stringify({ email, password }), headers: { 'content-type': 'application/json' } });
  const cookie = /^(makan_staff=[^;]+)/.exec(response.headers.get('set-cookie') ?? '')?.[1];
  if (response.status !== 200 || cookie === undefined) throw new Error(`signing ${email} in was answered ${String(response.status)}`);
  return { staffId: added.staffId, actor: { kind: 'staff', staffId: added.staffId, role: added.role }, cookie, headers: { cookie } };
}

/** A synthetic UUID numbered `n` (0 to 255): the same id for the same `n` in every test. */
export const numberedId = (n: number): string => uuidLayout(Uint8Array.from({ length: 16 }, (_, i) => (i === 15 ? n : i === 0 ? 9 : 0)));

/** A group as its first owner sets it up: their account, one brand, and its outlets in order. */
export interface OwnedGroup<Outlets extends readonly string[]> {
  readonly groupId: GroupId;
  readonly owner: { readonly email: string; readonly password: string };
  readonly brand: string;
  readonly outlets: Outlets;
  /** Organisation's `SetBrand` and `SetOutlet`, handed in: a shell names no feature (R17). */
  readonly commands: { readonly setBrand: { readonly kind: string }; readonly setOutlet: { readonly kind: string } };
}

/**
 * Signs the group's first owner in, sets the brand, then each outlet of it,
 * as the product does, and answers the owner and each outlet's id in the
 * order named. Throws when any step is not accepted.
 */
export async function ownedGroup<const Outlets extends readonly string[]>(
  cloud: Pick<Cloud, 'app' | 'staff' | 'runtime'>,
  group: OwnedGroup<Outlets>,
): Promise<{ readonly owner: SignedInAccount; readonly outletIds: { readonly [K in keyof Outlets]: OutletId } }> {
  const { groupId, commands } = group;
  const owner = await signedIn(cloud, { ...group.owner, groupId, role: 'owner' });
  const brand = await cloud.runtime.execute(groupId, owner.actor, { kind: commands.setBrand.kind, body: { name: group.brand } });
  if (brand.outcome !== 'accepted') throw new Error(`setting the brand ${group.brand} was answered ${JSON.stringify(brand)}`);
  const { brandId } = z.object({ brandId: RecordId }).parse(brand.events[0]?.payload);
  const outletIds: OutletId[] = [];
  for (const name of group.outlets) {
    const outlet = await cloud.runtime.execute(groupId, owner.actor, { kind: commands.setOutlet.kind, body: { brandId, name, reportingHour: 0 } });
    if (outlet.outcome !== 'accepted') throw new Error(`setting ${name} was answered ${JSON.stringify(outlet)}`);
    outletIds.push(z.object({ outletId: OutletId }).parse(outlet.events[0]?.payload).outletId);
  }
  return { owner, outletIds: outletIds as { readonly [K in keyof Outlets]: OutletId } };
}

/** One upload of a station's outbox as the ingest route reads it: envelopes with a sequence and no recorded time, after `after` (the first one's sequence less one when left out), with nothing more unsent unless it says so. */
export interface StationUpload {
  readonly streamId: StationStream;
  readonly after?: number;
  readonly senderClock: Instant;
  readonly unsent?: number;
  readonly oldestUnsentAt?: Instant | null;
  readonly events: readonly Omit<StoredEventWire, 'recordedTime'>[];
}

/**
 * Uploads a station's events through the cloud's own ingest route,
 * POST /api/g/:groupId/station/ingest (src/http/ingest.ts: the station's
 * login alone, the wire shape, the stream's own station and series, the
 * store's checks of each kind), signed in with `login` as the `Station`
 * header, the way the kiosk's cloud link sends it.
 */
export function uploadAsStation(cloud: Pick<Cloud, 'app'>, groupId: GroupId, login: string, upload: StationUpload): Promise<Response> {
  const after = upload.after ?? (upload.events[0]?.sequence ?? 1) - 1;
  const body = { streamId: upload.streamId, after, senderClock: upload.senderClock, unsent: upload.unsent ?? 0, oldestUnsentAt: upload.oldestUnsentAt ?? null, events: upload.events };
  return Promise.resolve(cloud.app.request(`/api/g/${groupId}/station/ingest`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', station: login } }));
}

/** What a role's request for a command meets at the staff gate: admitted (then the outlet, the body and the decider judge it), or refused before its body is read. */
export type RoleAccess = 'admitted' | 'not allowed' | 'owner only';

/** One row of the access table: the route a role posts a command to, and what the staff gate answers it. */
export interface AccessRow {
  readonly route: string;
  readonly role: AccountRole;
  readonly access: RoleAccess;
}

/**
 * Every command of the registry, for every account role: what the staff gate
 * answers (fnb-pos docs/spec/staff-roles.md R4, R5). Read straight off each
 * command's `actorKinds` and `staff` gate, not through `mayIssue`, which the
 * runtime and the session call: a role a command gains or loses anywhere but
 * its declaration (mayIssue, the runtime, the HTTP layer, the session) breaks
 * the tests that hold the cloud to it.
 */
export function accessTable(registry: Pick<Registry, 'features'>): readonly AccessRow[] {
  return registry.features.flatMap((feature) =>
    Object.entries(feature.commands).flatMap(([kind, { command }]) =>
      ACCOUNT_ROLES.map((role): AccessRow => {
        const route = `${feature.name}/${cliName(kind)}`;
        if (!command.actorKinds.some((kind) => kind === 'staff')) return { route, role, access: 'not allowed' };
        if (command.staff.roles.some((admitted) => admitted === role)) return { route, role, access: 'admitted' };
        return { route, role, access: 'refusal' in command.staff ? command.staff.refusal : 'not allowed' };
      }),
    ),
  );
}

/** The staff list's command that ends an account, read from the registry: besides carrying a cashier over, the one command whose only event is the ended one. */
export function endStaffKind(cloud: Pick<Cloud, 'registry'>): string {
  const carryOver = cloud.registry.staffAccounts()?.commands.carryOver.kind;
  const feature = carryOver === undefined ? undefined : cloud.registry.commandKind(carryOver)?.feature;
  const ended = carryOver === undefined ? undefined : feature?.commands[carryOver]?.emits[1];
  const kind = Object.entries(feature?.commands ?? {}).find(([other, command]) => other !== carryOver && command.emits.length === 1 && command.emits[0] === ended)?.[0];
  if (kind === undefined) throw new Error('the staff list has no command that ends an account');
  return kind;
}
