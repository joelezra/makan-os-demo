import type { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cliName, type AnySeam, type AnyWebhook, type IdMinter, type ProjectionsReader, type RateLimit } from '@makan/contracts';
import type { GroupRuntime } from '../runtime/group-runtime.ts';
import type { LimitedRoute } from './rate-limit.ts';

const WEBHOOK_ROUTE = '/webhooks/:seam/:adapter';

const OFF = 'off';

/** The most bytes a delivery's body holds, read before anything parses it: a payment rail's event is a few KB. */
export const WEBHOOK_BODY_MOST_BYTES = 64 * 1024;

const WEBHOOK_LIMIT: RateLimit = { max: 600, windowMs: 60_000 };

/**
 * The webhook route as the per-address limiter takes it (http/rate-limit.ts
 * `mountRateLimits`), mounted before the route. The default is a flood stop
 * only, since a rail posts every group's webhooks from a few addresses and
 * retries the ones it did not get a 2xx for.
 */
export function webhookLimits(limit: RateLimit = WEBHOOK_LIMIT): ReadonlyMap<string, LimitedRoute> {
  return new Map([['webhooks', { methods: ['POST'], path: WEBHOOK_ROUTE, feature: 'webhooks', op: 'hear', limit }]]);
}

/** The adapter the cloud runs for a seam, and its name, or undefined for a seam it runs none for. */
export type RunningAdapterOf = (seam: AnySeam) => { readonly name: string; readonly adapter: unknown } | undefined;

/**
 * POST /webhooks/:seam/:adapter, the seam by its CLI spelling (`online-payment`)
 * and the adapter by its name (`curlec`): what a seam's outside party posts on its own
 * (kit/webhook.ts), heard by the one webhook the registry holds for the seam.
 *
 *   404   no webhook hears the seam, or the cloud does not run that adapter for it, or runs it `off`
 *   413   the body is over WEBHOOK_BODY_MOST_BYTES, read before anything parses it
 *   401   `refused`: the delivery is not the party's (its signature does not hold); nothing is written
 *   200   `nothing to do`, logged with why; or `heard`, its commands issued in the group as the system actor
 *         named by the webhook, each through the runtime (who may issue it, the edition, the decider),
 *         a refusal logged. Each command id is derived from the webhook, the kind and the key, so a
 *         repeated delivery replays and records nothing new
 *   500   our own error: `hear` threw, or a command came back neither accepted nor refused
 *
 * Kinds, names and reasons go to `warn`, never a body or a header. A cloud
 * whose every webhook's seam runs `off`, or no adapter, mounts no route.
 */
export function mountWebhookRoutes(
  app: Hono,
  deps: {
    readonly webhooks: readonly AnyWebhook[];
    readonly adapterOf: RunningAdapterOf;
    readonly runtime: Pick<GroupRuntime, 'execute'>;
    readonly projections: ProjectionsReader;
    readonly commandIdOf: IdMinter['derivedCommandId'];
    readonly warn: (line: string) => void;
  },
): void {
  const { adapterOf, runtime, projections, commandIdOf, warn } = deps;
  const hearing = (seam: AnySeam) => {
    const running = adapterOf(seam);
    return running === undefined || running.name === OFF ? undefined : running;
  };
  if (!deps.webhooks.some((webhook) => hearing(webhook.seam) !== undefined)) return;
  const bySeam = new Map(deps.webhooks.map((webhook) => [cliName(webhook.seam.name), webhook]));
  app.post(WEBHOOK_ROUTE, bodyLimit({ maxSize: WEBHOOK_BODY_MOST_BYTES, onError: (c) => c.json({ refused: 'body too large' }, 413) }), async (c) => {
    const webhook = bySeam.get(c.req.param('seam'));
    const running = webhook === undefined ? undefined : hearing(webhook.seam);
    if (webhook === undefined || running?.name !== c.req.param('adapter')) return c.json({ error: 'no such webhook' }, 404);
    const rawBody = await c.req.text();
    const answer = await webhook.hear({ headers: { get: (name) => c.req.header(name) ?? null }, rawBody }, { adapter: running.adapter, projections });
    switch (answer.heard) {
      case 'refused':
        warn(`webhook ${webhook.name}: a delivery to ${running.name} was refused, its signature does not hold`);
        return c.json({ heard: answer.heard }, 401);
      case 'nothing to do':
        warn(`webhook ${webhook.name}: nothing to do, ${answer.why}`);
        return c.json({ heard: answer.heard }, 200);
      case 'heard':
        break;
    }
    const actor = { kind: 'system', process: webhook.name } as const;
    for (const { kind, body, key } of answer.commands) {
      if (!webhook.issues.some((issued) => issued.kind === kind)) throw new Error(`webhook ${webhook.name}: heard '${kind}', a command it does not list in issues`);
      const outcome = await runtime.execute(answer.groupId, actor, { kind, body, commandId: commandIdOf(webhook.name, `${kind}:${key}`) });
      if (outcome.outcome === 'refused') warn(`webhook ${webhook.name}: '${kind}' was refused (${outcome.refusal})`);
      else if (outcome.outcome !== 'accepted') throw new Error(`webhook ${webhook.name}: '${kind}' was ${outcome.outcome}`);
    }
    return c.json({ heard: answer.heard }, 200);
  });
}
