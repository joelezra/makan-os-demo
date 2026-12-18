import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GroupId } from '@makan/contracts';
import { buildCloud, fromProcessEnv, serveCloud } from '@makan/cloud';
import { emulatorBanner } from '@makan/emulators';
import { publicPages } from './banner.ts';
import { E2E } from './fixture.ts';
import { seedOutletManager } from './server.ts';
import { showroomPath, withShowroom } from './showroom.ts';

/**
 * `pnpm dev`: the cloud to click through by hand, on this machine only. The
 * production composition through `fromProcessEnv` with MAKAN_ENV=local, every
 * seam on its emulator adapter (each prints the line a person needs, its `banner`),
 * PGlite under `.data/dev` so members and the staff account survive a
 * restart, COOKIE_SECURE=false so Safari keeps the cookie on http://localhost,
 * and the built command center (`pnpm dev` builds it first). The demo group is
 * the Playwright one; the staff accounts, an owner and an outlet manager, are not the Playwright ones.
 *
 * PORT picks the port; without it the first free one from 4173 (the e2e
 * server may hold 4173). DEV_DATA_DIR replaces .data/dev (the `*.dev.spec.ts`
 * journeys start `pnpm dev` on a throwaway one, e2e/dev-process.ts, with
 * SHOWROOM_CHECKS="when asked" so the showroom checks no feature until asked). The
 * banner prints the port in use, every public page from the features'
 * routes and each emulator's line, the showroom (tools/showroom, mounted here and nowhere else), then the outlet manager's and the owner's sign-in lines last; the
 * `*.dev.spec.ts` journeys use exactly what it prints.
 */

/** LOCAL ONLY. Well-known demo logins for this machine's `.data/dev`, the owner and an outlet manager of its counter outlet; never seeded anywhere else. */
const LOCAL_STAFF = { email: 'ops@ngj.local', password: 'makan-demo' } as const;
const LOCAL_OUTLET_MANAGER = { email: 'counter@ngj.local', password: 'makan-demo', outlet: 'Local counter' } as const;
/** LOCAL ONLY. The identity-key secret for `.data/dev`, which holds made-up phones only. */
const LOCAL_IDENTITY_KEY_SECRET = 'makan-os local dev identity key, local data only';
/** LOCAL ONLY. The bearer code key for `.data/dev`, whose cards are worth nothing. */
const LOCAL_CARD_CODE_KEY_SECRET = 'makan-os local dev card code key, test data only';
const DATA_DIR = process.env['DEV_DATA_DIR'] ?? fileURLToPath(new URL('../../../.data/dev', import.meta.url));
const SHOWROOM_DIR = process.env['DEV_DATA_DIR'] === undefined ? fileURLToPath(new URL('../../../.data/showroom', import.meta.url)) : `${DATA_DIR}-showroom`;
const STATIC_DIR = fileURLToPath(new URL('../dist', import.meta.url));
const FIRST_PORT = 4173;
const PORTS_TRIED = 10;

async function main(): Promise<void> {
  mkdirSync(DATA_DIR, { recursive: true });
  const explicitPort = process.env['PORT'];
  const parsed = fromProcessEnv({
    MAKAN_ENV: 'local',
    PGLITE_DIR: DATA_DIR,
    COOKIE_SECURE: 'false',
    IDENTITY_KEY_SECRET: LOCAL_IDENTITY_KEY_SECRET,
    CARD_CODE_KEY_SECRET: LOCAL_CARD_CODE_KEY_SECRET,
    STATIC_DIR,
    PORT: explicitPort ?? String(FIRST_PORT),
  });
  if (!parsed.ok) throw new Error(parsed.problems.join('; '));
  // One laptop seeds and clicks through every journey from one address, as the e2e server does: the limits' shape, not their size.
  const cloud = await buildCloud({ ...parsed.config, rateLimitScale: 20 });

  // Seeded when missing and kept in .data/dev: a later start finds both accounts and adds nothing.
  const groupId = GroupId.parse(E2E.groupId);
  const added = await cloud.staff.addFirstOwner({ ...LOCAL_STAFF, groupId });
  if (!(added.outcome === 'added' || (added.outcome === 'refused' && (added.refusal === 'group has an owner' || added.refusal === 'email taken')))) {
    throw new Error(`could not seed the local owner: ${JSON.stringify(added)}`);
  }
  const owner = await cloud.staff.signIn(LOCAL_STAFF.email, LOCAL_STAFF.password, 'in-process');
  if (owner === null || 'outcome' in owner) throw new Error(`the local owner ${LOCAL_STAFF.email} cannot sign in with its banner password: remove ${DATA_DIR} to start over`);
  await cloud.staff.signOut(owner.token);
  const outletManager = await cloud.staff.signIn(LOCAL_OUTLET_MANAGER.email, LOCAL_OUTLET_MANAGER.password, 'in-process');
  if (outletManager === null || 'outcome' in outletManager) await seedOutletManager(cloud, groupId, { kind: 'staff', staffId: owner.staffId, role: 'owner' }, LOCAL_OUTLET_MANAGER);
  else await cloud.staff.signOut(outletManager.token);

  const app = withShowroom(cloud.app, parsed.config.environment ?? 'test', SHOWROOM_DIR, process.env['SHOWROOM_CHECKS'] === 'when asked' ? 'when asked' : 'when the board is read');
  const port = await listen({ ...cloud, app }, parsed.server, explicitPort === undefined);
  const origin = `http://localhost:${String(port)}`;
  console.log(
    [
      'Makan OS local',
      ...publicPages(origin, E2E.groupId).map((page) => `Public page:   ${page.url}   (${page.id}) ${page.intent}`),
      ...emulatorBanner(),
      `Showroom:        ${origin}${showroomPath}   (every feature's journeys and whether they hold; sign in as the owner)`,
      `Outlet manager sign-in: ${origin}/sign-in   ${LOCAL_OUTLET_MANAGER.email} / ${LOCAL_OUTLET_MANAGER.password}   (${LOCAL_OUTLET_MANAGER.outlet} only)`,
      `Owner sign-in: ${origin}/sign-in   ${LOCAL_STAFF.email} / ${LOCAL_STAFF.password}`,
    ].join('\n'),
  );
}

/** Serves on the configured port; when no PORT was given and it is taken, on the next free one. */
async function listen(cloud: Awaited<ReturnType<typeof buildCloud>>, server: { readonly port: number; readonly pollMs: number }, mayMove: boolean): Promise<number> {
  for (let port = server.port; ; port++) {
    try {
      return await serveCloud(cloud, { ...server, port });
    } catch (error) {
      const taken = (error as NodeJS.ErrnoException).code === 'EADDRINUSE';
      if (!taken || !mayMove || port >= server.port + PORTS_TRIED - 1) throw error;
    }
  }
}

if (import.meta.main) await main();
