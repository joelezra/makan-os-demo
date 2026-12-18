import type { Hono } from 'hono';
import type { Instant } from '@makan/contracts';
import { sameSecret } from '../auth/actor.ts';
import type { Store } from '../store/store.ts';

export interface StoreRestoreNumberDeps {
  readonly store: Pick<Store, 'raiseStoreRestoreNumber'>;
  /** OPS_TOKEN: the only credential this route takes. */
  readonly opsToken: string;
  readonly clock: () => Instant;
}

/**
 * POST /api/ops/store-restore-number   `Authorization: Ops <OPS_TOKEN>`, alone
 *   -> 200 { storeRestoreNumber }
 *
 * The restore runbook's step (docs/deploy.md, "Restore the database"), run
 * once a restored database serves again: raises the store restore number past
 * every one it named before, so each station checks all of its streams
 * against the cloud again and sends what the restore lost (tools/tla/
 * station-upload, finding 2). It names no group: a restore brings back every
 * group's events at once. 401 `{ refused: 'ops only' }` for any other
 * credential or none. Mounted only where OPS_TOKEN is set.
 */
export function mountStoreRestoreNumberRoute(app: Hono, deps: StoreRestoreNumberDeps): void {
  app.post('/api/ops/store-restore-number', async (c) => {
    const given = /^Ops\s+(\S+)$/i.exec(c.req.header('authorization') ?? '')?.[1];
    const alone = c.req.header('cookie') === undefined && c.req.header('station') === undefined;
    if (given === undefined || !alone || !sameSecret(given, deps.opsToken)) return c.json({ refused: 'ops only' }, 401);
    return c.json({ storeRestoreNumber: await deps.store.raiseStoreRestoreNumber(deps.clock()) });
  });
}
