import { GroupId } from '@makan/contracts';
import { buildCloud, fromProcessEnv, type Cloud } from '@makan/cloud';
import { STAFF_COOKIE } from '../../cloud/src/auth/actor.ts';
import seedSteps from './seed.json' with { type: 'json' };
import { sameOnEveryInstance } from './same-everywhere.ts';

export const DEMO_OWNER = { email: 'owner@demo.example.com', password: 'makan-demo-2026' } as const;
export const DEMO_GROUP = '0192a1b2-0000-7000-8000-00000000d3e0';
const ORIGIN = 'https://demo.makan.example';

type SeedStep = { readonly feature: string; readonly command: string; readonly data: unknown; readonly capture?: Readonly<Record<string, string>> };
type Answer = { readonly result?: { readonly outcome: string; readonly refusal?: unknown; readonly events?: readonly { readonly payload: Record<string, unknown> }[] } };

export async function bootDemoCloud(staticDir: string): Promise<{ readonly cloud: Cloud; readonly heldToken: string }> {
  return sameOnEveryInstance('makan-os vercel demo, made-up data only', () => boot(staticDir));
}

async function boot(staticDir: string): Promise<{ readonly cloud: Cloud; readonly heldToken: string }> {
  const parsed = fromProcessEnv({
    MAKAN_ENV: 'local',
    PGLITE_DIR: 'memory',
    COOKIE_SECURE: 'true',
    IDENTITY_KEY_SECRET: 'makan-os vercel demo identity key, made-up data only',
    CARD_CODE_KEY_SECRET: 'makan-os vercel demo card code key, made-up data only',
    STATIC_DIR: staticDir,
    PORT: '3000',
  });
  if (!parsed.ok) throw new Error(parsed.problems.join('; '));
  const cloud = await buildCloud({ ...parsed.config, rateLimitScale: 50 });
  return { cloud, heldToken: await seed(cloud) };
}

async function seed(cloud: Cloud): Promise<string> {
  const groupId = GroupId.parse(DEMO_GROUP);
  const added = await cloud.staff.addFirstOwner({ ...DEMO_OWNER, groupId });
  if (added.outcome !== 'added') throw new Error(`demo owner not added: ${JSON.stringify(added)}`);
  const session = await cloud.staff.signIn(DEMO_OWNER.email, DEMO_OWNER.password, 'in-process');
  if (session === null || 'outcome' in session) throw new Error('demo owner cannot sign in');
  const send = async (feature: string, command: string, data: object): Promise<Record<string, unknown>> => {
    const response = await cloud.app.fetch(
      new Request(`${ORIGIN}/api/g/${DEMO_GROUP}/${feature}/${command}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: `${STAFF_COOKIE}=${session.token}` },
        body: JSON.stringify(data),
      }),
    );
    const answer = (await response.json()) as Answer;
    if (answer.result?.outcome !== 'accepted') throw new Error(`${feature} ${command}: ${String(response.status)} ${JSON.stringify(answer)}`);
    return answer.result.events?.[0]?.payload ?? {};
  };

  const today = Date.now() + 8 * 3600_000;
  const captured = new Map<string, string>();
  const fill = (value: unknown): unknown => {
    if (typeof value === 'string') {
      const back = /^\{day-(\d+)\}$/.exec(value);
      if (back !== null) return new Date(today - Number(back[1]) * 86_400_000).toISOString().slice(0, 10);
      const name = /^\{(.+)\}$/.exec(value)?.[1];
      return name === undefined ? value : captured.get(name) ?? value;
    }
    if (Array.isArray(value)) return value.map(fill);
    if (typeof value === 'object' && value !== null) return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, fill(inner)]));
    return value;
  };
  for (const step of seedSteps.steps as readonly SeedStep[]) {
    const payload = await send(step.feature, step.command, fill(step.data) as object);
    for (const [name, field] of Object.entries(step.capture ?? {})) captured.set(name, String(payload[field]));
  }

  return session.token;
}
