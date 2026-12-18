/**
 * Screenshots of the command center's Sold out page, filled by the
 * menu-catalogue.sold-out recipe, at desktop (1280) and phone (390) widths,
 * for a person to look at; no test runs it. Run from the repository root,
 * after building the app:
 *
 *   pnpm --filter @makan/command-center build
 *   node features/menu-catalogue/e2e/sold-out-shots.ts <output folder>
 *
 * The recipe plays on a fresh emulator up to the step where the tea and the
 * soup are both sold out; the cloud opens on that state, a manager signs in
 * and the page is shot.
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { chromium } from '@playwright/test';
import { buildCloud } from '@makan/cloud';
import { EMULATOR_GROUP, EMULATOR_CARD_CODE_KEYS, EMULATOR_SECRET, featureChecks, runPos, runRecipe } from '@makan/cli/showroom';
import { FIXTURE_OWNER } from '@makan/contracts/testing';
import { routes } from '../domain/values.ts';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const given = process.argv[2];
if (given === undefined) throw new Error('usage: node features/menu-catalogue/e2e/sold-out-shots.ts <output folder>');
const OUT = resolve(given);
const SHOOTER = { email: 'showroom@ngj.local', password: 'showroom screenshots only' } as const;
mkdirSync(OUT, { recursive: true });

const menu = featureChecks.find((c) => c.feature.name === 'menu-catalogue');
const recipe = menu?.recipes.find((each) => each.journey === 'menu-catalogue.sold-out');
if (recipe === undefined) throw new Error('no recipe proves menu-catalogue.sold-out');
// Up to the soup marked sold out: the tea is still sold out then too.
const until = recipe.steps.findIndex((step) => step.line.includes('mark-item-sold-out') && step.line.includes('{baseId}'));
if (until < 0) throw new Error('the sold-out recipe changed: no step marks the soup sold out');
const cut = { ...recipe, steps: recipe.steps.slice(0, until + 1) };

async function shoot(state: string) {
  const emulatorState = join(state, 'emulators.json');
  const cloud = await buildCloud({
    dataDir: join(state, 'pglite'),
    ...(existsSync(emulatorState) && { emulatorState: JSON.parse(readFileSync(emulatorState, 'utf8')) as never }),
    identityKeySecret: EMULATOR_SECRET,
    cardCodeKeys: EMULATOR_CARD_CODE_KEYS,
    wakeDispatcher: false,
    passwordCost: { N: 2 ** 10, r: 8, p: 1 },
    staticDir: join(ROOT, 'packages/command-center/dist'),
  });
  const shooter = await cloud.staff.addFirstOwner({ ...SHOOTER, groupId: EMULATOR_GROUP });
  if (shooter.outcome === 'refused' && shooter.refusal === 'group has an owner') await cloud.staff.add({ ...SHOOTER, groupId: EMULATOR_GROUP, role: 'owner', outletIds: [], by: { kind: 'staff', staffId: FIXTURE_OWNER, role: 'owner' } });
  const server = await new Promise<ReturnType<typeof serve>>((started) => {
    const listening = serve({ fetch: cloud.app.fetch, port: 0 }, () => {
      started(listening);
    });
  });
  const address = server.address();
  const origin = `http://localhost:${String(typeof address === 'object' && address !== null ? address.port : 0)}`;
  const browser = await chromium.launch();
  try {
    for (const [width, height, name] of [[1280, 800, 'desktop'], [390, 844, 'phone']] as const) {
      const context = await browser.newContext({ baseURL: origin, viewport: { width, height }, deviceScaleFactor: 2 });
      await context.request.post('/api/auth/sign-in', { data: SHOOTER });
      const page = await context.newPage();
      await page.goto(routes.soldOut.path);
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(800);
      // A whole page is shot in a window as tall as it, not with fullPage, which leaves the fixed bars where the first screen ended.
      await page.setViewportSize({ width, height: Math.max(height, await page.evaluate(() => document.documentElement.scrollHeight)) });
      const file = join(OUT, `sold-out-${name}.png`);
      await page.screenshot({ path: file });
      process.stdout.write(`shot ${file}\n`);
      await context.close();
    }
  } finally {
    await browser.close();
    await new Promise((closed) => server.close(closed));
    await cloud.close();
  }
}

const last = cut.steps.length - 1;
const verdict = await runRecipe(cut, runPos, {
  async afterStep(step) {
    if (step.index === last) await shoot(step.state);
  },
});
process.stdout.write(`menu-catalogue.sold-out: ${verdict.held ? 'held' : `did not hold: ${verdict.why.slice(0, 400)}`}\n`);
