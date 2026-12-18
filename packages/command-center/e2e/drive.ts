import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { serve } from '@hono/node-server';
import { chromium, type Browser } from '@playwright/test';
import { buildCloud } from '@makan/cloud';
import { EMULATOR_GROUP, EMULATOR_CARD_CODE_KEYS, EMULATOR_SECRET, featureChecks, runPos, runRecipe, type StepRun } from '@makan/cli/showroom';
import { FIXTURE_OWNER } from '@makan/contracts/testing';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const STATIC_DIR = join(ROOT, 'packages/command-center/dist');
const SHOOTER = { email: 'showroom@ngj.local', password: 'showroom screenshots only' } as const;

interface CatalogStep {
  readonly who: string;
  readonly does: string;
  readonly promises: readonly string[];
  readonly screen?: string;
  readonly storage?: Readonly<Record<string, string>>;
  readonly phone?: boolean;
}

interface Catalog {
  readonly journeys: readonly { readonly id: string; readonly recipes: readonly { readonly name: string; readonly steps: readonly CatalogStep[] }[] }[];
}

const say = (line: string) => {
  process.stdout.write(`${line}\n`);
};

function phoneOf(seed: string) {
  return (name: string) => {
    const digits = BigInt(`0x${createHash('sha256').update(`${seed}:${name}`).digest('hex').slice(0, 12)}`) % 10_000_000n;
    return `+6012${digits.toString().padStart(7, '0')}`;
  };
}

const eventWords = new Map(featureChecks.flatMap((entry) => Object.entries(entry.words.events)));

const ROLES = new Set(['The manager', 'A customer', 'A member', 'The cashier', 'Makan OS', 'Staff at the counter', 'The test system']);

interface Told {
  readonly kind: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

function eventsOf(result: StepRun['result']): readonly Told[] {
  return result?.['outcome'] === 'accepted' ? ((result['events'] ?? []) as readonly Told[]) : [];
}

function recorded(events: readonly Told[], people: ReadonlyMap<unknown, string>): readonly string[] {
  const name = (memberId: unknown) => people.get(memberId) ?? 'a member';
  return events.map((event) => {
    const said = eventWords.get(event.kind);
    if (said === undefined) return event.kind;
    if (typeof said === 'string') return said;
    const sentence = said.tells(event.payload, name);
    return `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}`;
  });
}

async function photograph(browser: Browser, state: string, step: CatalogStep & { readonly screen: string }, file: string): Promise<void> {
  const emulatorState = join(state, 'emulators.json');
  const cloud = await buildCloud({
    dataDir: join(state, 'pglite'),
    ...(existsSync(emulatorState) && { emulatorState: JSON.parse(readFileSync(emulatorState, 'utf8')) as never }),
    identityKeySecret: EMULATOR_SECRET,
    cardCodeKeys: EMULATOR_CARD_CODE_KEYS,
    wakeDispatcher: false,
    passwordCost: { N: 2 ** 10, r: 8, p: 1 },
    staticDir: STATIC_DIR,
  });
  // The emulator's owner adds the shooter as a second owner; a state no recipe ran in has no owner yet, and the shooter is its first.
  const shooter = await cloud.staff.addFirstOwner({ ...SHOOTER, groupId: EMULATOR_GROUP });
  if (shooter.outcome === 'refused' && shooter.refusal === 'group has an owner') await cloud.staff.add({ ...SHOOTER, groupId: EMULATOR_GROUP, role: 'owner', outletIds: [], by: { kind: 'staff', staffId: FIXTURE_OWNER, role: 'owner' } });
  const server = await new Promise<ReturnType<typeof serve>>((resolve) => {
    const started = serve({ fetch: cloud.app.fetch, port: 0 }, () => {
      resolve(started);
    });
  });
  const address = server.address();
  const origin = `http://localhost:${String(typeof address === 'object' && address !== null ? address.port : 0)}`;
  const context = await browser.newContext({ baseURL: origin, viewport: step.phone === true ? { width: 390, height: 844 } : { width: 1280, height: 800 }, deviceScaleFactor: 2 });
  try {
    await context.request.post('/api/auth/sign-in', { data: SHOOTER });
    const storage = Object.entries(step.storage ?? {}).map(([key, value]) => [key.replace('{group}', EMULATOR_GROUP), value] as const);
    if (storage.length > 0) await context.addInitScript((entries) => {
      for (const [key, value] of entries) localStorage.setItem(key, value);
    }, storage);
    const page = await context.newPage();
    await page.goto(step.screen.replace(':groupId', EMULATOR_GROUP));
    await page.waitForLoadState('networkidle');
    const main = page.locator('main').first();
    await ((await main.count()) > 0 ? main.screenshot({ path: file }) : page.screenshot({ path: file, fullPage: true }));
  } finally {
    await context.close();
    await new Promise((resolve) => server.close(resolve));
    await cloud.close();
  }
}

async function main(): Promise<number> {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: { recipe: { type: 'string' }, inputs: { type: 'string' } } });
  const [journey] = positionals;
  const feature = journey?.split('.')[0] ?? '';
  const entry = featureChecks.find((checks) => checks.feature.name === feature);
  const recipe = entry?.recipes.find((r) => r.journey === journey && (values.recipe === undefined || r.name === values.recipe));
  const catalogFile = join(ROOT, 'features', feature, 'SHOWROOM.gen.json');
  if (journey === undefined || recipe === undefined || !existsSync(catalogFile)) {
    say(`no recipe proves '${journey ?? ''}'${values.recipe === undefined ? '' : ` named '${values.recipe}'`}`);
    say('RESULT: ERROR no such journey or recipe');
    return 2;
  }
  const steps = ((JSON.parse(readFileSync(catalogFile, 'utf8')) as Catalog).journeys.find((j) => j.id === journey)?.recipes.find((r) => r.name === recipe.name)?.steps ?? []);
  const files = values.inputs === undefined ? {} : (JSON.parse(readFileSync(values.inputs, 'utf8')) as Record<string, string>);
  const evidence = process.env['KITCHEN_EVIDENCE'] ?? mkdtempSync(join(tmpdir(), 'showroom-run-'));
  mkdirSync(evidence, { recursive: true });
  const seed = process.env['KITCHEN_SEED'] ?? 'showroom';
  const clock = Date.parse(process.env['KITCHEN_CLOCK'] ?? '2026-10-14T10:00:00+08:00');

  let browser: Browser | undefined;
  const people = new Map<unknown, string>();
  say(`START ${JSON.stringify({ journey, recipe: recipe.name, steps: recipe.steps.length, seed })}`);
  const verdict = await runRecipe(recipe, runPos, {
    files,
    phone: phoneOf(seed),
    at: (index) => new Date(clock + index * 60_000).toISOString(),
    async afterStep(run) {
      const words = steps[run.index];
      const events = eventsOf(run.result);
      if (words !== undefined && !ROLES.has(words.who) && !words.who.endsWith("'s phone")) {
        const first = events.find((event) => event.payload['memberId'] !== undefined)?.payload['memberId'];
        if (first !== undefined && !people.has(first)) people.set(first, words.who);
      }
      const [unit, verb] = run.line.split(/\s+/);
      if (unit !== 'seam' && verb !== 'show' && verb !== 'drill') say(`OBSERVED command ${String(unit)}/${String(verb)}`);
      let screenshot: string | undefined;
      if (words?.screen !== undefined && run.verdict === undefined) {
        browser ??= await chromium.launch();
        screenshot = `step-${String(run.index + 1).padStart(2, '0')}.png`;
        await photograph(browser, run.state, { ...words, screen: words.screen }, join(evidence, screenshot));
        say(`EVIDENCE screenshot ${screenshot}`);
      }
      const result = run.result ?? {};
      say(
        `STEP ${JSON.stringify({
          n: run.index + 1,
          who: words?.who ?? '',
          does: words?.does ?? run.line,
          promises: words?.promises ?? [],
          recorded: recorded(events, people),
          kinds: events.map((event) => event.kind),
          ...(typeof result['refusal'] === 'string' && { refused: result['refusal'] }),
          ...(result['outcome'] === 'rows' && { shown: ((result['rows'] ?? []) as readonly unknown[]).length }),
          held: run.verdict === undefined,
          ...(run.verdict !== undefined && { detail: run.verdict }),
          ...(screenshot !== undefined && { screenshot }),
          ...(unit === 'seam' && typeof result['code'] === 'string' && { message: { channel: typeof result['channel'] === 'string' ? result['channel'] : 'sms', to: typeof result['to'] === 'string' ? result['to'] : '', text: result['code'] } }),
        })}`,
      );
    },
  });
  await browser?.close();
  if (verdict.held) {
    say(`RESULT: PASS ${journey} held: ${recipe.name}`);
    return 0;
  }
  say(`SIGNATURE ${journey}.step${String((verdict.step ?? -1) + 1)} ${verdict.why.split('\n')[0] ?? ''}`);
  say(`RESULT: FAIL ${journey} did not hold at step ${String((verdict.step ?? -1) + 1)}`);
  return 1;
}

if (import.meta.main) process.exitCode = await main();
