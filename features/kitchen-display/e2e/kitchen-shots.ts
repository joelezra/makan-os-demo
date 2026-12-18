/**
 * Screenshots of the command center's Kitchen pages, filled by the
 * kitchen-display recipes, at desktop (1280) and phone (390) widths, for
 * a person to look at; no test runs it. Run from the repository root, after
 * building the app:
 *
 *   pnpm --filter @makan/command-center build
 *   node features/kitchen-display/e2e/kitchen-shots.ts <output folder> [tab...]
 *
 * Naming tabs (orders, pressure, settings, departments, items, screens)
 * shoots only the runs that hold them.
 *
 * Each run plays a recipe on a fresh emulator, opens the cloud on its end
 * state (the station event streams ingested, standing in for the station
 * upload), signs a manager in and shoots the run's tabs. The pressure run
 * plays the rush recipe after two weeks of service before it, so the
 * busiest-hours heat map has days to show.
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { chromium, type Page } from '@playwright/test';
import { buildCloud } from '@makan/cloud';
import { emulators } from '@makan/emulators';
import { EMULATOR_GROUP, EMULATOR_CARD_CODE_KEYS, EMULATOR_SECRET, featureChecks, runPos, runRecipe } from '@makan/cli/showroom';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const given = process.argv[2];
if (given === undefined) throw new Error('usage: node features/kitchen-display/e2e/kitchen-shots.ts <output folder>');
const OUT = resolve(given);
const SHOOTER = { email: 'showroom@ngj.local', password: 'showroom screenshots only' } as const;
mkdirSync(OUT, { recursive: true });

const kitchen = featureChecks.find((c) => c.feature.name === 'kitchen-display');
if (kitchen === undefined) throw new Error('no kitchen-display checks');
type Recipe = (typeof kitchen.recipes)[number];
type Step = Recipe['steps'][number];
const byJourney = (id: string) => {
  const r = kitchen.recipes.find((each) => each.journey === id);
  if (r === undefined) throw new Error(`no recipe for ${id}`);
  return r;
};

/** The rush recipe's day; the history before it ends the day before. */
const RUSH_DAY = '2026-11-18';
const HISTORY_DAYS = 13;

/** A small seeded random source, so every run shoots the same history. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) % 2 ** 32;
    return state / 2 ** 32;
  };
}

const dayBefore = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(Math.floor(minutes % 60)).padStart(2, '0')}:${String(Math.round((minutes % 1) * 60) % 60).padStart(2, '0')}`;

/**
 * The rush recipe after two weeks of service: the shop set up a day before
 * the history, then each day a lunch and a dinner peak (more on the
 * weekend), each order sent from a kiosk and bumped ready on kds-1 a few
 * minutes later, late now and then and often in a peak; then the recipe's
 * own rush day as written.
 */
function withHistory(recipe: Recipe): Recipe {
  const firstSend = recipe.steps.findIndex((step) => step.line.includes('send-order-to-kitchen'));
  const template = recipe.files?.['rush-1.json'];
  if (firstSend < 0 || template === undefined) throw new Error('the rush recipe changed: no send or no rush-1.json');
  const start = dayBefore(RUSH_DAY, HISTORY_DAYS + 1);
  const setup = recipe.steps.slice(0, firstSend).map((step): Step => ({ ...step, line: step.line.replaceAll(RUSH_DAY, start) }));
  const random = seeded(20_261_118);
  const files: Record<string, string> = { ...recipe.files };
  const history: Step[] = [];
  for (let back = HISTORY_DAYS; back >= 1; back -= 1) {
    const day = dayBefore(RUSH_DAY, back);
    const weekend = [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());
    // Minutes of the day an order is paid: a lunch peak at 12:30, a dinner peak at 19:15, and a trickle from 11:00 to 21:30.
    const placed = [
      ...Array.from({ length: weekend ? 12 : 8 }, () => 12.5 * 60 + (random() + random() + random() - 1.5) * 40),
      ...Array.from({ length: weekend ? 10 : 6 }, () => 19.25 * 60 + (random() + random() + random() - 1.5) * 45),
      ...Array.from({ length: 5 }, () => 11 * 60 + random() * 630),
    ].sort((a, b) => a - b);
    const moves: { readonly minute: number; readonly step: Step }[] = [];
    placed.forEach((minute, n) => {
      const orderId = `0192a1b2-0000-7000-8000-${day.slice(5, 7)}${day.slice(8, 10)}0d00${String(n + 1).padStart(4, '0')}`.slice(0, 36);
      const file = `history-${day}-${String(n + 1)}.json`;
      const order = JSON.parse(template) as Record<string, unknown>;
      files[file] = JSON.stringify({ ...order, orderId, callNumber: (n % 60) + 1, receiptNumber: 1000 + n, placedAt: `${day}T${clock(minute)}+08:00`, dining: random() < 0.6 ? 'dine in' : 'takeaway' });
      // In a peak an order waits longer: some over the 8-minute target.
      const busy = placed.filter((other) => Math.abs(other - minute) < 15).length;
      const cook = 3 + random() * 4 + Math.max(0, busy - 2) * (0.8 + random() * 1.2);
      const at = (when: number) => `--at ${day}T${clock(when)}+08:00`;
      moves.push({ minute, step: { line: `kitchen-display send-order-to-kitchen --from ${file} --station ${n % 2 === 0 ? 'u1' : 'u2'} ${at(minute)}`, expect: 'accepted' } });
      moves.push({ minute: minute + cook, step: { line: `kitchen-display bump-kds-ticket --ticket-id ${orderId} --station kds-1 ${at(minute + cook)}`, expect: 'accepted' } });
    });
    history.push(...moves.sort((a, b) => a.minute - b.minute).map((move) => move.step));
  }
  return { ...recipe, files, steps: [...setup, ...history, ...recipe.steps.slice(firstSend)] };
}

/**
 * Station names as a shop gives them: the recipes bind each station under
 * its id, and a page shows a station by its name. Plain numbers, not the
 * demo shop's "Kitchen" and "Soup": one recipe gives kds-1 the soup view and
 * another the whole order, so a name tied to a view would mislead.
 */
const STATION_NAMES: Readonly<Record<string, string>> = { u1: 'Station 1', u2: 'Station 2', 'kds-1': 'Kitchen 1', 'kds-2': 'Kitchen 2' };

/** A recipe's `organisation bind-station` line: the station id and the name it binds it under. */
const BIND_STATION = new RegExp(`${ORGANISATION.feature} ${ORGANISATION.bindStation} --station-id (\\S+) .*--name "([^"]*)"`);

function withStationNames(recipe: Recipe): Recipe {
  return {
    ...recipe,
    steps: recipe.steps.map((step): Step => {
      const bound = BIND_STATION.exec(step.line);
      const name = bound?.[1] === undefined ? undefined : STATION_NAMES[bound[1]];
      return bound === null || name === undefined || bound[2] !== bound[1] ? step : { ...step, line: step.line.replace(`--name "${bound[2] ?? ''}"`, `--name "${name}"`) };
    }),
  };
}

/**
 * The items run's kitchen: the item-names recipe sets no department, so
 * every item would show the department that takes the rest. Soup takes the
 * bowls, Drinks makes the tea (teaId, captured by the sample menu steps), as
 * Kampong Mala runs it.
 */
function withDepartments(recipe: Recipe): Recipe {
  const at = '--at 2026-11-18T11:05:00+08:00';
  const department = (key: string, name: string, cooks: number, cookSeconds: number, takesUnnamed: boolean) => JSON.stringify({ kitchenDepartment: { department: key, name, cooks, cookSeconds, takesUnnamed, dineInTargetMinutes: null, takeawayTargetMinutes: null } });
  return {
    ...recipe,
    files: { ...recipe.files, 'shots-soup.json': department('soup', 'Soup', 2, 240, true), 'shots-drinks.json': department('drinks', 'Drinks', 1, 60, false) },
    steps: [
      ...recipe.steps,
      { line: `kitchen-display set-kitchen-department --outlet-id {outletId} --from shots-soup.json ${at}`, expect: 'accepted' },
      { line: `kitchen-display set-kitchen-department --outlet-id {outletId} --from shots-drinks.json ${at}`, expect: 'accepted' },
      { line: `kitchen-display set-item-cooking --outlet-id {outletId} --item-id {teaId} --department drinks --cook-seconds 60 ${at}`, expect: 'accepted' },
    ],
  };
}

/** What a tab's shot does on the page first, and the shot's name; the plain shot of every tab is taken too. */
const ACTS: Readonly<Record<string, readonly { readonly name: string; readonly full: boolean; readonly act: (page: Page) => Promise<void> }[]>> = {
  pressure: [
    {
      name: 'pressure-tapped',
      full: false,
      act: async (page) => {
        const square = page.getByRole('button', { name: /orders in/ }).first();
        await square.scrollIntoViewIfNeeded();
        await square.click();
        // The pointer off the map, so no square is shot in its hover look.
        await page.mouse.move(0, 0);
        // The square's words, written under the map, in view above the phone's tab bar.
        await page.getByText(/orders in, /).evaluate((words) => {
          words.scrollIntoView({ block: 'center' });
        });
      },
    },
  ],
  settings: [
    {
      name: 'settings-unsaved',
      full: false,
      act: async (page) => {
        await page.getByText('Show the fine-tune settings').click();
        await page.getByLabel('Critical at, %').fill('55');
        await page.getByLabel('Restart cut-off, minutes').scrollIntoViewIfNeeded();
      },
    },
  ],
};

/** Each run: a recipe (cut at `until` steps when given) and the tabs to shoot from its end state. */
const runs = [
  { journey: 'kitchen-display.priority-override', until: 20, tabs: ['orders'] },
  { journey: 'kitchen-display.views-setting', tabs: ['departments', 'screens'] },
  { journey: 'kitchen-display.thresholds-setting', tabs: ['settings'] },
  { journey: 'kitchen-display.local-item-names', departments: true, tabs: ['items'] },
  // Last: the slow one, two weeks of service replayed.
  { journey: 'kitchen-display.kitchen-pressure', history: true, tabs: ['pressure'] },
] as const;
const PATHS: Readonly<Record<string, string>> = { orders: '/kitchen', pressure: '/kitchen/pressure', settings: '/kitchen/settings', departments: '/kitchen/departments', items: '/kitchen/items', screens: '/kitchen/screens' };

async function shoot(state: string, tabs: readonly string[]) {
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
  // Stand in for the station upload (not built yet): each station's own stream into the cloud.
  const stationsFile = join(state, 'stations-v2.json');
  if (existsSync(stationsFile)) {
    const saved = JSON.parse(readFileSync(stationsFile, 'utf8')) as Record<string, never>;
    for (const [id, storeState] of Object.entries(saved)) {
      const store = emulators({ 'station event store': storeState })['station event store'];
      for (const { stream } of await store.ownStreams()) {
        const events = await store.read(stream, 0, 1_000_000);
        const groupId = events[0]?.groupId;
        if (groupId === undefined) continue;
        const ack = await cloud.store.ingest({ groupId, streamId: stream, events, senderClock: events.at(-1)?.eventTime as never });
        process.stdout.write(`ingest ${id} ${stream}: ${String(events.length)} ${JSON.stringify(ack).slice(0, 120)}\n`);
      }
    }
  }
  // The emulator's owner adds the shooter as a second owner; a state no recipe ran in has no owner yet, and the shooter is its first.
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
      for (const tab of tabs) {
        for (const shot of [{ name: tab, full: true, act: async () => {} }, ...(ACTS[tab] ?? [])]) {
          await page.goto(PATHS[tab] ?? '/');
          await page.waitForLoadState('networkidle');
          await page.waitForTimeout(800);
          await shot.act(page);
          await page.waitForTimeout(300);
          const file = join(OUT, `${shot.name}-${name}.png`);
          // A whole page is shot in a window as tall as it, not with fullPage, which leaves the fixed bars (tab bar, status bar) and a sticky one where the first screen ended.
          if (shot.full) await page.setViewportSize({ width, height: Math.max(height, await page.evaluate(() => document.documentElement.scrollHeight)) });
          await page.screenshot({ path: file });
          await page.setViewportSize({ width, height });
          process.stdout.write(`shot ${file}\n`);
        }
      }
      await context.close();
    }
  } finally {
    await browser.close();
    await new Promise((closed) => server.close(closed));
    await cloud.close();
  }
}

// After the folder, tabs may be named to shoot only the runs that hold them (`orders settings`): the pressure run replays two weeks and takes minutes.
const only = process.argv.slice(3);
for (const run of runs.filter((each) => only.length === 0 || each.tabs.some((tab) => only.includes(tab)))) {
  const played = withStationNames(byJourney(run.journey));
  const recipe = 'history' in run ? withHistory(played) : 'departments' in run ? withDepartments(played) : played;
  const cut = 'until' in run ? { ...recipe, steps: recipe.steps.slice(0, run.until) } : recipe;
  const last = cut.steps.length - 1;
  const verdict = await runRecipe(cut, runPos, {
    async afterStep(step) {
      // The two weeks of history are many steps: say how far it is.
      if (step.index % 100 === 0) process.stdout.write(`${run.journey}: step ${String(step.index + 1)} of ${String(last + 1)}\n`);
      if (step.index === last) await shoot(step.state, run.tabs);
    },
  });
  process.stdout.write(`${run.journey}: ${verdict.held ? 'held' : `did not hold: ${verdict.why.slice(0, 400)}`}\n`);
}
