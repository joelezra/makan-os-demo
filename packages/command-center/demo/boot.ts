import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GroupId } from '@makan/contracts';
import { buildCloud, fromProcessEnv, type Cloud } from '@makan/cloud';
import { STAFF_COOKIE } from '../../cloud/src/auth/actor.ts';
import seedSteps from './seed.json' with { type: 'json' };
import { sameOnEveryInstance } from './same-everywhere.ts';

export const DEMO_OWNER = { email: 'owner@demo.example.com', password: 'makan-demo-2026' } as const;
export const DEMO_GROUP = '0192a1b2-0000-7000-8000-00000000d3e0';
const ORIGIN = 'https://demo.makan.example';
const SAME_EVERYWHERE = 'makan-os vercel demo, made-up data only';

type SeedStep = { readonly feature: string; readonly command: string; readonly data: unknown; readonly capture?: Readonly<Record<string, string>> };
type Answer = { readonly result?: { readonly outcome: string; readonly refusal?: unknown; readonly events?: readonly { readonly payload: Record<string, unknown> }[] } };
type Snapshot = { readonly day: string; /** Every directory of the database, empty ones too: a deploy may leave an empty directory out, and Postgres will not start without them. */ readonly dirs: readonly string[] };

/** The day in Malaysia (UTC+8): the seed's dates count back from it. */
const mytDay = (): string => new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);

/**
 * The demo's cloud. With a snapshot made at build time for today (`snapshotDemoCloud`), a copy of its
 * database opens in about a second; the owner's session is minted afresh, so it lasts its full hours
 * from now. Without one, or once the day has turned (the seed's dates count back from the day it ran),
 * the cloud is built and seeded here, as it always was: about five seconds of a cold start.
 * Either way inside `sameOnEveryInstance`, so every instance holds the same ids and the same session token.
 */
export async function bootDemoCloud(staticDir: string, snapshotDir?: string): Promise<{ readonly cloud: Cloud; readonly heldToken: string }> {
  const snapshot = snapshotDir === undefined ? null : readSnapshot(snapshotDir);
  if (snapshotDir !== undefined && snapshot?.day === mytDay()) {
    try {
      const copy = mkdtempSync(join(tmpdir(), 'makan-demo-'));
      cpSync(join(snapshotDir, 'pgdata'), copy, { recursive: true });
      for (const dir of snapshot.dirs) mkdirSync(join(copy, dir), { recursive: true });
      return await sameOnEveryInstance(SAME_EVERYWHERE, async () => {
        const cloud = await open(staticDir, copy);
        return { cloud, heldToken: await ownerSession(cloud) };
      });
    } catch (error) {
      console.error('demo snapshot did not open; seeding afresh', error);
    }
  }
  return sameOnEveryInstance(SAME_EVERYWHERE, () => boot(staticDir));
}

/** At build time: the seeded database written to `<dir>/pgdata`, and the day it was seeded for, which bootDemoCloud opens instead of seeding again. */
export async function snapshotDemoCloud(dir: string): Promise<void> {
  const day = mytDay();
  await sameOnEveryInstance(SAME_EVERYWHERE, async () => {
    const cloud = await open(dir, join(dir, 'pgdata'));
    await seed(cloud);
    await cloud.close();
  });
  writeFileSync(join(dir, 'pgdata.json'), JSON.stringify({ day, dirs: directoriesIn(join(dir, 'pgdata')) } satisfies Snapshot));
}

function directoriesIn(root: string, under = ''): readonly string[] {
  return readdirSync(join(root, under), { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? [join(under, entry.name), ...directoriesIn(root, join(under, entry.name))] : []));
}

function readSnapshot(dir: string): Snapshot | null {
  const file = join(dir, 'pgdata.json');
  if (!existsSync(file) || !existsSync(join(dir, 'pgdata'))) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Snapshot;
  } catch {
    return null;
  }
}

async function boot(staticDir: string): Promise<{ readonly cloud: Cloud; readonly heldToken: string }> {
  const cloud = await open(staticDir, 'memory');
  return { cloud, heldToken: await seed(cloud) };
}

/** The cloud on PGlite: `memory` for a fresh in-memory database, else the directory of one. */
async function open(staticDir: string, pgliteDir: string): Promise<Cloud> {
  const parsed = fromProcessEnv({
    MAKAN_ENV: 'local',
    PGLITE_DIR: pgliteDir,
    COOKIE_SECURE: 'true',
    IDENTITY_KEY_SECRET: 'makan-os vercel demo identity key, made-up data only',
    CARD_CODE_KEY_SECRET: 'makan-os vercel demo card code key, made-up data only',
    STATIC_DIR: staticDir,
    PORT: '3000',
  });
  if (!parsed.ok) throw new Error(parsed.problems.join('; '));
  return buildCloud({ ...parsed.config, rateLimitScale: 50 });
}

async function ownerSession(cloud: Cloud): Promise<string> {
  const session = await cloud.staff.signIn(DEMO_OWNER.email, DEMO_OWNER.password, 'in-process');
  if (session === null || 'outcome' in session) throw new Error('demo owner cannot sign in');
  return session.token;
}

async function seed(cloud: Cloud): Promise<string> {
  const groupId = GroupId.parse(DEMO_GROUP);
  const added = await cloud.staff.addFirstOwner({ ...DEMO_OWNER, groupId });
  if (added.outcome !== 'added') throw new Error(`demo owner not added: ${JSON.stringify(added)}`);
  const token = await ownerSession(cloud);
  const send = async (feature: string, command: string, data: object): Promise<Record<string, unknown>> => {
    const response = await cloud.app.fetch(
      new Request(`${ORIGIN}/api/g/${DEMO_GROUP}/${feature}/${command}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: `${STAFF_COOKIE}=${token}` },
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

  return token;
}
