import { randomInt } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getCallSites } from 'node:util';
import { expect, type Locator, type Page } from '@playwright/test';
import { PINNED_AT } from './time.ts';

/**
 * What the journeys, the e2e server and `pnpm dev` share: the port, the demo
 * group, the seeded staff account (test data only), and helpers that talk to
 * the server the way the journeys need. The one-time code is not here: a
 * journey types what the emulator sent, as a person types their SMS.
 */
export const E2E = {
  /** 4173 under CI; off CI the gate passes a free one (tools/gate/src/main.ts). */
  port: Number(process.env['E2E_PORT'] ?? 4173),
  groupId: '0192a1b2-0000-7000-8000-0000000000e2',
  staff: { email: 'ops@ngj.example', password: 'demo password for e2e only' },
  /** The owner of another group: a staff URL never shows them the demo group's data, and an old link to the demo group is refused. */
  otherGroup: { groupId: '0192a1b2-0000-7000-8000-0000000000e3', staff: { email: 'ops@other.example', password: 'another group, test data only' } },
  /** Our ops' OPS_TOKEN on the e2e cloud (test data only): it adds a group's own host. */
  opsToken: 'e2e-ops-token-test-data-only-0000000000',
  /**
   * A second group, with its owner (the staff account's password), for the
   * journeys on a group's own host: `member.km.localhost` resolves to this
   * machine in Chromium, as a client's domain would to the load balancer. Its
   * own group, so the demo group's links stay on localhost for every other journey.
   */
  hostGroup: { groupId: '0192a1b2-0000-7000-8000-0000000000e4', host: 'member.km.localhost', email: 'owner@km.example' },
  /** A group of its own, with its owner (the staff account's password), for the journey that names a group at length: no other journey reads its name. */
  longNameGroup: { groupId: '0192a1b2-0000-7000-8000-0000000000e5', email: 'owner@long.example' },
  /** A group of its own, with its owner (the staff account's password), for the journeys that give a group its own logo: no other journey sees its header. */
  logoGroup: { groupId: '0192a1b2-0000-7000-8000-0000000000e6', email: 'owner@logo.example' },
  /** A group of its own, with its owner (the staff account's password), for the journey that gives a group its registration: the privacy notice of no other group names one. */
  registeredGroup: { groupId: '0192a1b2-0000-7000-8000-0000000000e7', email: 'owner@registered.example' },
  /** A group of its own, with its owner (the staff account's password), for the journey whose kiosk uploads a stuck payment: no other journey's Payment alerts show it. */
  alertsGroup: { groupId: '0192a1b2-0000-7000-8000-0000000000e8', email: 'owner@alerts.example' },
  /** A group of its own, with its owner (the staff account's password), for the journey that says each base's spice level: it counts the bases that do not say yet, so no other journey's base may be in it. */
  spiceGroup: { groupId: '0192a1b2-0000-7000-8000-0000000000e9', email: 'owner@spice.example' },
  /** A group of its own, with its owner (the staff account's password), for the journey that sets the daily code budget to 1: every other journey's sign-ups would be refused in a group whose day's codes are spent. */
  budgetGroup: { groupId: '0192a1b2-0000-7000-8000-0000000000ea', email: 'owner@budget.example' },
  /** The outlet manager of the demo group's counter outlet (`outlet`): that outlet's counter, and one member at a time. */
  outletManager: { email: 'till@ngj.example', password: 'demo password for e2e only', outlet: 'E2E counter' },
  /** The instant `pinClock(page)` holds a page at (time.ts): 4 Nov 2026, noon in Kuala Lumpur. */
  pinnedAt: PINNED_AT,
} as const;

/** The e2e server's route that stores an event no command makes any more in the spice group (server.ts `mountStoredBefore`). */
export const STORED_BEFORE = '/__e2e/stored-before';

/**
 * Stores one event of a group kind in the spice group (E2E.spiceGroup) as an
 * older release stored it, past every decider: a base saved before `set menu
 * item` asked about spice.
 * Only for what no command can make now; anything a command makes, a
 * journey makes through the command.
 */
export async function storeAsBefore(page: Page, event: { readonly kind: string; readonly kindVersion: number; readonly payload: unknown }): Promise<void> {
  const answer = await page.request.post(STORED_BEFORE, { data: { kind: event.kind, kindVersion: event.kindVersion, payload: event.payload } });
  if (answer.status() !== 201) throw new Error(`storing a '${event.kind}' as before answered ${String(answer.status())}: ${await answer.text()}`);
}

/**
 * The 10,000,000 numbers after 012, in one block per Playwright worker of a run: TEST_WORKER_INDEX is unique to each
 * worker process of a run, a retry's new worker too (0 outside Playwright). Past 99 workers the blocks are shared again.
 */
const BLOCKS = 100;
const BLOCK_SIZE = 10_000_000 / BLOCKS;
const blockStart = (Number(process.env['TEST_WORKER_INDEX'] ?? 0) % BLOCKS) * BLOCK_SIZE;
const drawn = new Set<number>();

/**
 * A Malaysian mobile no other journey in this run uses: 012 and 7 random digits, in the 01x format a person types. Never
 * one this worker drew before, nor one another worker of the run can draw: a phone drawn twice shares its open challenge
 * (a 55-sign-up journey saw 54, main run 47579043502) or is refused a resend too soon.
 */
export function freshPhone(): { readonly typed: string; readonly e164: string; readonly last3: string } {
  if (drawn.size === BLOCK_SIZE) throw new Error(`freshPhone: this worker drew all ${String(BLOCK_SIZE)} phones of its block`);
  let drawing = blockStart + randomInt(0, BLOCK_SIZE);
  while (drawn.has(drawing)) drawing = blockStart + randomInt(0, BLOCK_SIZE);
  drawn.add(drawing);
  const digits = String(drawing).padStart(7, '0');
  return { typed: `012-${digits.slice(0, 3)} ${digits.slice(3)}`, e164: `+6012${digits}`, last3: digits.slice(-3) };
}

const JOURNEYS = 'tools/features/journeys.gen.json';
const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

let known: { readonly ids: ReadonlySet<string>; readonly commit: string; readonly features: ReadonlySet<string> } | undefined;

function knownJourneys(): NonNullable<typeof known> {
  if (known !== undefined) return known;
  const list = JSON.parse(readFileSync(join(ROOT, JOURNEYS), 'utf8')) as { source: { commit: string }; approved: readonly { id: string }[]; proposed: readonly { id: string }[] };
  const features = new Set(readdirSync(join(ROOT, 'features'), { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() && !entry.name.startsWith('_') && entry.name !== 'node_modules' ? [entry.name] : [])));
  known = { ids: new Set([...list.approved, ...list.proposed].map((entry) => entry.id)), commit: list.source.commit, features };
  return known;
}

const featureOf = (id: string) => id.split('.')[0] ?? '';

/**
 * The tag `journey()` gives a test of the spec file `spec` (absolute): each id approved or proposed in
 * tools/features/journeys.gen.json, as a recipe's is (F09), and, in a feature's own e2e folder (features/<f>/e2e), a
 * journey of that feature, or of one with no folder yet (voucher-card's, tagged from crm); the shell's own specs
 * (packages/command-center/e2e) show the product across features and may tag any.
 */
export function journeyTag(spec: string, ids: readonly string[]): { tag: string; annotation: { type: string; description: string }[] } {
  const { ids: listed, commit, features } = knownJourneys();
  const unknown = ids.filter((id) => !listed.has(id));
  if (unknown.length > 0) throw new Error(`journey(${unknown.map((id) => `'${id}'`).join(', ')}): no approved or proposed journey of ${JOURNEYS} (the Journeys table of fnb-pos docs/spec/mvp.md at ${commit.slice(0, 8)}) has this id; tag one it lists, or add the journey to that table, then \`pnpm features journeys:sync\``);
  const file = relative(ROOT, spec);
  const own = /^features\/([^/]+)\/e2e\//.exec(file)?.[1];
  const others = own === undefined ? [] : ids.filter((id) => featureOf(id) !== own && features.has(featureOf(id)));
  if (others.length > 0) throw new Error(`journey(${others.map((id) => `'${id}'`).join(', ')}) in ${file}: a journey of another feature; a test of features/${String(own)} tags a ${String(own)}.* journey, as its recipes do (F09): tag it from that feature's e2e folder, or from the shell's own (packages/command-center/e2e) when the test shows several features`);
  return { tag: '@journey', annotation: ids.map((id) => ({ type: 'journey', description: id })) };
}

function caller(): string {
  const site = getCallSites().map((one) => one.scriptName).find((name) => name !== '' && (name.startsWith('file:') ? fileURLToPath(name) : name) !== fileURLToPath(import.meta.url));
  if (site === undefined) throw new Error('journey(): no spec file called it');
  return site.startsWith('file:') ? fileURLToPath(site) : site;
}

/**
 * Details for `test(title, journey('<id>'), ...)`: the product journeys a browser or station test shows, so project
 * journeys (or station-web, for a `*.station.spec.ts`) records it and its video is one of the journey's videos in the
 * showroom (e2e/videos.reporter.ts). Which ids it may carry: journeyTag; any other (a typo, another feature's) fails the
 * spec file.
 */
export function journey(...ids: readonly string[]): { tag: string; annotation: { type: string; description: string }[] } {
  return journeyTag(caller(), ids);
}

/** The width under which the staff frame shows the phone's tab bar (kit.css `--breakpoint-tablet`). */
const TABLET_PX = 640;

/** Opens every app heading the staff menu holds folded (POS, Kitchen, Warehouse and the rest), as a person does who wants the whole menu. */
export async function unfoldMenu(menu: Locator): Promise<void> {
  const folded = menu.locator('button[aria-expanded="false"]:visible');
  while ((await folded.count()) > 0) await folded.first().click();
}

/**
 * Opens a page from the staff menu as a person does: a desk's sidebar, or on a
 * phone the tab bar's More, whose sheet holds the whole menu (the tab bar holds
 * Home, Kitchen, Kiosk and Members only), each app heading opened first.
 */
export async function openFromMenu(page: Page, name: string): Promise<void> {
  const desk = (page.viewportSize()?.width ?? TABLET_PX) >= TABLET_PX;
  if (!desk) await page.getByRole('button', { name: 'More', exact: true }).click();
  const menu = desk ? page.getByRole('navigation') : page.getByRole('dialog');
  await unfoldMenu(menu);
  const entry = menu.getByRole('link').filter({ has: page.getByText(name, { exact: true }) });
  // Asserted, so a menu that does not offer the page fails here as a finding, not as a click that timed out.
  await expect(entry, `the menu offers ${name}`).toBeVisible();
  await entry.click();
}

/**
 * Runs the page's fake clock (`page.clock.install()`) a minute at a time until
 * `said` shows: the kit tries a call the cloud does not answer again until
 * its RETRY_FOR_MS (src/kit/api.ts) has passed, then gives up and says so.
 * Each step lets one real attempt land past the window, so the wait takes a
 * step or two of real time whatever the window is.
 */
export async function untilGivenUp(page: Page, said: Locator): Promise<void> {
  await expect(async () => {
    await page.clock.runFor(60_000);
    await expect(said).toBeVisible({ timeout: 500 });
  }).toPass();
}

export { answerLate, daysAround, pinClock, realNow } from './time.ts';
export { fresh, freshId } from './fresh.ts';
