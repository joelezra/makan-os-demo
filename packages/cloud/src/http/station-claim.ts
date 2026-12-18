import type { Hono } from 'hono';
import { ACROSS_GROUPS, CLAIM_WINDOW_MS, ClaimRequest, claimHashOf, deriveCommandId, stationStream, type Actor, type AnyProjection, type ClaimAnswer, type Instant, type Registry } from '@makan/contracts';
import type { GroupRuntime } from '../runtime/group-runtime.ts';
import type { Store } from '../store/store.ts';

const SYSTEM: Actor = { kind: 'system', process: 'station claim' };
const WAITING: ClaimAnswer = { claim: 'waiting' };
const NOT_VALID: ClaimAnswer = { claim: 'pairing QR not valid' };

export interface StationClaimDeps {
  readonly registry: Registry;
  readonly store: Pick<Store, 'projections' | 'stationStream'>;
  readonly runtime: Pick<GroupRuntime, 'execute'>;
  readonly clock: () => Instant;
}

/**
 * POST /api/station/claim   body { secret, loginHash, holdsPrevious?, holdsSeries? }  ->  ClaimAnswer
 *
 * A device with no binding asks, naming no group or station (station-sync.md
 * 2.4). The cloud finds the scan by the hash of the secret, across groups:
 * none yet is `waiting`, the same as for a hash nobody made; a scan older
 * than the claim window is `pairing QR not valid`; otherwise the device takes
 * the scan's series (`take series`, as the system) and is answered its
 * binding. A binding that cannot be read (a stock phone in an edition with
 * no stock location names, or a station no scan binds) is not valid, and
 * nothing is taken, so the device can be scanned again once it can be. The command id comes from the hash and the login, so a device
 * that lost the answer and asks again with the same login is answered the
 * same binding, and any other login is refused. The per-address limit is the
 * rate limiter's (`station/claim`).
 */
export function mountStationClaimRoute(app: Hono, deps: StationClaimDeps): void {
  const pairing = deps.registry.stationPairing();
  if (pairing === undefined) return;
  const places = deps.registry.stockLocationNames();
  app.post('/api/station/claim', async (c) => {
    c.header('cache-control', 'private, no-store');
    const parsed = ClaimRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ issues: parsed.error.issues.slice(0, 5).map((issue) => ({ path: issue.path.map(String).join('.'), message: issue.message })) }, 400);
    const request = parsed.data;
    const claimHash = claimHashOf(request.secret);
    const held = claimHash === null ? undefined : await deps.store.projections.get(pairing.holders, ACROSS_GROUPS, claimHash);
    if (claimHash === null || held === undefined) return c.json(WAITING);
    const holder = pairing.holderOf(held);
    if (!holder.taken && Date.parse(deps.clock()) - Date.parse(holder.boundAt) > CLAIM_WINDOW_MS) return c.json(NOT_VALID);
    const groupId = holder.groupId;
    const uploaded = await deps.store.stationStream(groupId, stationStream(holder.stationId, holder.series), []);
    const body = {
      stationId: holder.stationId,
      series: holder.series,
      loginHash: request.loginHash,
      ...(request.holdsPrevious !== undefined && { holdsPrevious: request.holdsPrevious }),
      ...(request.holdsSeries !== undefined && { holdsSeries: request.holdsSeries }),
      ...(uploaded.cursor > 0 && { uploadedSeries: holder.series }),
    };
    const read = (projection: AnyProjection, key: string): Promise<object | undefined> => deps.store.projections.get(projection, groupId, key);
    const stockLocationName = async (stockLocationId: string): Promise<string | undefined> => {
      const row = places === undefined ? undefined : await deps.store.projections.get(places.projection, groupId, stockLocationId);
      return row === undefined || places === undefined ? undefined : places.nameOf(row);
    };
    const binding = await pairing.bindingOf(groupId, holder.stationId, read, stockLocationName);
    if (binding?.series !== holder.series) return c.json(NOT_VALID);
    const outcome = await deps.runtime.execute(groupId, SYSTEM, { kind: pairing.take.kind, body, commandId: deriveCommandId(pairing.take.kind, `${claimHash}\n${request.loginHash}`) });
    if (outcome.outcome !== 'accepted' || !outcome.events.some((event) => event.kind === pairing.taken.kind)) return c.json(NOT_VALID);
    return c.json({ claim: 'bound', binding } satisfies ClaimAnswer);
  });
}
