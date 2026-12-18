import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { CommandId, EventId, GroupId, Instant, OutletId, RecordId, uuidV7, type Actor } from '@makan/contracts';
import { buildCloud, serveCloud, type Cloud } from '@makan/cloud';
import { publicPages } from './banner.ts';
import { E2E, STORED_BEFORE } from './fixture.ts';

/**
 * The cloud the Playwright journeys run against: `buildCloud` on PGlite in
 * memory with every seam on its emulator adapter (the /__emulator routes
 * answer what each observed, such as a code "sent" to a phone),
 * serving the built command center (run `pnpm --filter @makan/command-center
 * build` first; `pnpm e2e` does), with one staff account of the demo group.
 * Real composition, real HTTP, no mocks; only the seams are emulated.
 *
 * To click through by hand with data that survives a restart, use `pnpm dev`
 * (e2e/dev.ts) instead.
 */
async function main(): Promise<void> {
  const cloud = await buildCloud({
    identityKeySecret: new TextEncoder().encode('makan-os e2e identity key, test data only'),
    cardCodeKeys: { mintWith: 1, keys: new Map([[1, new TextEncoder().encode('makan-os e2e card code key, test data only')]]) },
    staticDir: fileURLToPath(new URL('../dist', import.meta.url)),
    sourceMapsDir: fileURLToPath(new URL('../sourcemaps', import.meta.url)),
    rateLimitScale: 20,
    // Every worker signs staff in; at the real cost (N=2^17, 128 MiB, ~0.5 s each on libuv's 4 threads) sign-ins queue past the journeys' timeouts.
    passwordCost: { N: 2 ** 10, r: 8, p: 1 },
    opsToken: E2E.opsToken,
    // The product's hosts: any other host is refused unless a group holds it (member.km.localhost, custom-host.spec.ts).
    productHosts: ['localhost', '127.0.0.1'],
  });
  // Each group opens with its first owner, as our ops open one (staff-roles R13).
  const owners = [
    { ...E2E.staff, groupId: E2E.groupId },
    { ...E2E.otherGroup.staff, groupId: E2E.otherGroup.groupId },
    ...[E2E.hostGroup, E2E.longNameGroup, E2E.logoGroup, E2E.registeredGroup, E2E.alertsGroup, E2E.spiceGroup, E2E.budgetGroup].map((group) => ({ email: group.email, password: E2E.staff.password, groupId: group.groupId })),
  ];
  for (const owner of owners) {
    const added = await cloud.staff.addFirstOwner({ ...owner, groupId: GroupId.parse(owner.groupId) });
    if (added.outcome !== 'added') throw new Error(`could not seed the owner ${owner.email}: ${JSON.stringify(added)}`);
  }
  const demoOwner = await cloud.staff.signIn(E2E.staff.email, E2E.staff.password, 'in-process');
  if (demoOwner === null || 'outcome' in demoOwner) throw new Error('the demo group owner could not sign in');
  await seedOutletManager(cloud, GroupId.parse(E2E.groupId), { kind: 'staff', staffId: demoOwner.staffId, role: 'owner' }, E2E.outletManager);
  mountStoredBefore(cloud);
  const port = await serveCloud(cloud, { port: E2E.port, pollMs: 500 });
  const origin = `http://localhost:${String(port)}`;
  console.log([`e2e cloud on ${origin}  staff: ${E2E.staff.email}`, ...publicPages(origin, E2E.groupId).map((page) => `  ${page.id}: ${page.url}`)].join('\n'));
}

/** The demo group's counter outlet and its outlet manager, added by the owner: the counter journeys sign in as them. */
export async function seedOutletManager(cloud: Cloud, groupId: GroupId, owner: Actor, manager: { readonly email: string; readonly password: string; readonly outlet: string }): Promise<void> {
  const outlets = cloud.registry.outlets();
  if (outlets === undefined) throw new Error('the registry sets up no outlet');
  const brand = await cloud.runtime.execute(groupId, owner, { kind: outlets.setBrand.kind, body: { name: 'KampongMala' } });
  const { brandId } = z.object({ brandId: RecordId }).parse(brand.outcome === 'accepted' ? brand.events[0]?.payload : undefined);
  const outlet = await cloud.runtime.execute(groupId, owner, { kind: outlets.setOutlet.kind, body: { brandId, name: manager.outlet, reportingHour: 4 } });
  const { outletId } = z.object({ outletId: OutletId }).parse(outlet.outcome === 'accepted' ? outlet.events[0]?.payload : undefined);
  const added = await cloud.staff.add({ email: manager.email, password: manager.password, groupId, role: 'outlet-manager', outletIds: [outletId], by: owner });
  if (added.outcome !== 'added') throw new Error(`could not seed the outlet manager: ${JSON.stringify(added)}`);
}

/**
 * POST {@link STORED_BEFORE}, an event of a group kind as a decider emits it
 * (`{ kind, kindVersion, payload }`): appended to the spice group's stream
 * (E2E.spiceGroup) as it is and folded into every projection, as the runtime
 * does with an accepted command's events (group-runtime.ts: tx.append, then
 * tx.project). No decider sees it, so it writes only to the group of the one
 * journey that needs what no command makes any more: a base stored before
 * `set menu item` asked about spice (features/menu-catalogue/e2e/spice.spec.ts).
 * The e2e cloud's alone: `pnpm dev` and the product never mount it.
 */
function mountStoredBefore(cloud: Cloud): void {
  const Sent = z.object({ kind: z.string(), kindVersion: z.number().int(), payload: z.unknown() });
  const groupId = GroupId.parse(E2E.spiceGroup.groupId);
  cloud.app.post(STORED_BEFORE, async (c) => {
    const sent = Sent.parse(await c.req.json());
    const known = cloud.registry.eventKind(sent.kind, sent.kindVersion);
    if (known === undefined) return c.json({ error: `no event kind '${sent.kind}' at version ${String(sent.kindVersion)}` }, 400);
    const now = Date.now();
    const event = {
      kind: sent.kind,
      kindVersion: sent.kindVersion,
      payload: known.event.payload.parse(sent.payload),
      eventId: EventId.parse(uuidV7(randomBytes(16), now)),
      streamId: groupId,
      commandId: CommandId.parse(uuidV7(randomBytes(16), now)),
      groupId,
      actor: { kind: 'system', process: 'e2e stored before' } as const,
      eventTime: Instant.parse(new Date(now).toISOString()),
    };
    await cloud.store.withGroupStream(groupId, async (tx) => {
      await tx.project(cloud.registry.projections(), await tx.append([event]));
    });
    return c.json({ stored: 1 }, 201);
  });
}

if (import.meta.main) await main();
