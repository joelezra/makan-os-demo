import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GroupId, Instant, OutletId, type Actor } from '@makan/contracts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';
import { buildCloud, pgliteSql, type Cloud } from '@makan/cloud';
import { routes } from '../../../crm/domain/values.ts';
import { ORGANISATION } from '../../domain/values.ts';
import { anOutlet } from './an-outlet.ts';

vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/**
 * Every route that takes a group id, the crm sign-up's included: a request
 * that spells the id any other way than small letters is refused where it
 * arrives, with the same clear answer on every route, and keeps nothing
 * (Joel, 2026-12-01); the normal spelling works as it did; and a group's own
 * host stays that group's.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-00000000000c');
const another = GroupId.parse('0192a1b2-0000-7000-8000-00000000000d');
const newGroup = GroupId.parse('0192a1b2-0000-7000-8000-00000000000e');
const TOKEN = 'group-spelling-routes-dev-token';
const OPS_TOKEN = 'ops-token-for-tests-0000000000000000';
const KIOSK = 'group-spelling-kiosk-token-00000000';
const HOST = 'member.kampongmalamy.com';
const SLOT = 'brand-logo';
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
const owner: Actor = { kind: 'staff', staffId: FIXTURE_OWNER, role: 'owner' };
const staff = { authorization: `Bearer ${TOKEN}` };
const ops = { authorization: `Ops ${OPS_TOKEN}` };
const json = { 'content-type': 'application/json' };

/** Every way to spell an id: each of its letters small or capital, 2 to the power of its letters. */
function everySpelling(id: string): readonly string[] {
  return Array.from(id).reduce<readonly string[]>((spelt, character) => spelt.flatMap((start) => (/[a-f]/.test(character) ? [start + character, start + character.toUpperCase()] : [start + character])), ['']);
}

const ODD = everySpelling(groupId).filter((spelling) => spelling !== groupId);

let cloud: Cloud;
let outletId: OutletId;
let home: string;
const boot = async (dataDir?: string) => {
  cloud = await buildCloud({
    identityKeySecret: new TextEncoder().encode('organisation-group-spelling-secret'),
    staffDevToken: { token: TOKEN, staffId: FIXTURE_OWNER, groupId },
    opsToken: OPS_TOKEN,
    passwordCost: { N: 2, r: 1, p: 1 },
    clock: () => Instant.parse('2026-11-30T02:00:00.000Z'),
    staticDir: home,
    ...(dataDir !== undefined && { dataDir }),
  });
};
const setUp = async () => {
  await cloud.store.groups.open(another, Instant.parse('2026-11-30T02:00:00.000Z'));
  outletId = await anOutlet(cloud, groupId, owner);
  expect((await post(groupId, `${ORGANISATION.feature}/${ORGANISATION.bindStation}`, { stationId: 'kiosk-1', outletId, name: 'Kiosk 1', role: 'unattended', token: KIOSK }, staff)).status).toBe(200);
};
beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), 'makan-spelling-'));
  writeFileSync(join(home, 'index.html'), '<!doctype html><title>the customer pages</title>');
  await boot();
  await setUp();
});
afterEach(async () => {
  await cloud.close();
  rmSync(home, { recursive: true, force: true });
});

const post = (spelling: string, path: string, body: unknown, headers: Record<string, string> = {}) => cloud.app.request(`/api/g/${spelling}/${path}`, { method: 'POST', body: JSON.stringify(body), headers: { ...json, ...headers } });
const get = (spelling: string, path: string, headers: Record<string, string> = {}) => cloud.app.request(`/api/g/${spelling}/${path}`, { headers });
const turnedAway = (response: Response) => response.status >= 400 && response.status < 500;
const upload = (spelling: string, headers: Record<string, string> = staff) => cloud.app.request(`/api/g/${spelling}/${ORGANISATION.feature}/media/${SLOT}`, { method: 'POST', headers: { 'content-type': 'image/png', ...headers }, body: PNG });

interface Refusal {
  readonly issues?: readonly { readonly path: string; readonly message: string }[];
  readonly result?: { readonly outcome: string; readonly issues?: readonly { readonly path: string; readonly message: string }[] };
}
/** How a route refused a request: its status, and the words for the group id wherever its answer keeps them (the CLI's envelope, or bare). */
const refusalOf = async (response: Response) => {
  const text = await response.text();
  const body = (() => {
    try {
      return JSON.parse(text) as Refusal;
    } catch {
      return {} as Refusal;
    }
  })();
  return { status: response.status, issues: body.result?.issues ?? body.issues ?? text };
};
/** The one clear answer: the group id is the problem, in words that say what is wrong with it. */
const CLEARLY_REFUSED = { status: 400, issues: [{ path: 'groupId', message: expect.stringMatching(/small letters|lower[ -]?case/i) as string }] };
const expectRefused = async (spelling: string, response: Response) => {
  expect({ spelling, ...(await refusalOf(response)) }).toEqual({ spelling, ...CLEARLY_REFUSED });
};

it("a kiosk is given its outlet's updates, or refused, whichever spelling it was set up with, never told it is up to date when it is not", async () => {
  const pull = (spelling: string) => post(spelling, 'station/sync', { after: 0, copy: '', reads: cloud.registry.downReads() }, { station: KIOSK });
  const updates = async (answer: Response) => ((await answer.json()) as { events: readonly { payload: { outletId?: string } }[] }).events.map((event) => event.payload.outletId);
  const first = await pull(groupId);
  expect(first.status).toBe(200);
  expect(await updates(first)).toEqual([outletId]);
  for (const spelling of ODD) {
    const answer = await pull(spelling);
    if (answer.status === 200) expect({ spelling, outletsUpdated: await updates(answer.clone()) }).toEqual({ spelling, outletsUpdated: [outletId] });
    // Not the 401 or 403 a kiosk stops selling on (seams/cloud-link/device): it is told its group id is wrong, and sells on from the copy it holds.
    await expectRefused(spelling, answer);
  }
  const last = await pull(groupId);
  expect(last.status).toBe(200);
  expect(await updates(last)).toEqual([outletId]);
});

it('staff and customers read the same group through every spelling, or are turned away, and never see half of it', async () => {
  const reads: readonly (readonly [string, Record<string, string>])[] = [
    [`${ORGANISATION.feature}/show/${ORGANISATION.brands}`, {}],
    [`${ORGANISATION.feature}/show/${ORGANISATION.outlets}`, staff],
    [`${ORGANISATION.feature}/show/${ORGANISATION.stations}`, staff],
    [`${ORGANISATION.feature}/show/${ORGANISATION.stations}`, { station: KIOSK }],
    ['outcomes', staff],
    ['rejections', staff],
    ['station/sync-status', staff],
  ];
  const holdsTheGroup: string[] = [];
  for (const [path, headers] of reads) {
    const normal = await get(groupId, path, headers);
    expect({ path, status: normal.status }).toEqual({ path, status: 200 });
    const said = await normal.text();
    if (said.includes(outletId) || said.includes('kiosk-1')) holdsTheGroup.push(path);
    for (const spelling of ODD) await expectRefused(spelling, await get(spelling, path, headers));
    expect(await (await get(groupId, path, headers)).text()).toBe(said);
  }
  // The normal reads show the group's own things, so they are not seven equal empty answers.
  expect(holdsTheGroup).toEqual(expect.arrayContaining([`${ORGANISATION.feature}/show/${ORGANISATION.outlets}`, `${ORGANISATION.feature}/show/${ORGANISATION.stations}`, 'station/sync-status']));
});

it('a picture staff upload shows the normal way, and any other spelling is refused for upload and view', async () => {
  const media = `${ORGANISATION.feature}/media/${SLOT}`;
  const uploaded = await upload(groupId);
  expect(uploaded.status).toBe(201);
  const { mediaId } = (await uploaded.json()) as { mediaId: string };
  const shown = async () => {
    const answer = await get(groupId, `${media}/${mediaId}`);
    return { status: answer.status, bytes: new Uint8Array(await answer.arrayBuffer()) };
  };
  expect(await shown()).toEqual({ status: 200, bytes: PNG });
  for (const spelling of ODD) {
    await expectRefused(spelling, await upload(spelling));
    await expectRefused(spelling, await get(spelling, `${media}/${mediaId}`));
    await expectRefused(spelling, await get(spelling, `${ORGANISATION.feature}/media/${mediaId}`, staff));
  }
  expect(await shown()).toEqual({ status: 200, bytes: PNG });
  expect((await upload(groupId)).status).toBe(201);
});

it('a new group is opened with one first owner, and a staff email is one account, whichever spelling asks', async () => {
  const account = (email: string) => ({ email, password: 'a-long-enough-password' });
  const open = (spelling: string, n: number) => post(spelling, 'staff-accounts/first-owner', account(`owner${String(n)}@example.com`), ops);
  const spellingsOfNew = everySpelling(newGroup).filter((spelling) => spelling !== newGroup);
  for (const [n, spelling] of spellingsOfNew.entries()) await expectRefused(spelling, await open(spelling, n));
  // The refused ones opened nothing: the first normal ask is the first owner, and the next is not.
  expect([(await open(newGroup, 10)).status, (await open(newGroup, 11)).status]).toEqual([201, 409]);
  for (const [n, spelling] of spellingsOfNew.entries()) await expectRefused(spelling, await open(spelling, 20 + n));

  const add = (spelling: string, email: string) => post(spelling, 'staff-accounts', { ...account(email), role: 'outlet-manager', outletIds: [outletId] }, staff);
  for (const spelling of ODD) await expectRefused(spelling, await add(spelling, 'manager@example.com'));
  expect([(await add(groupId, 'manager@example.com')).status, (await add(groupId, 'manager@example.com')).status]).toEqual([201, 409]);
  for (const spelling of ODD) {
    await expectRefused(spelling, await add(spelling, 'manager@example.com'));
    await expectRefused(spelling, await post(spelling, 'staff-accounts/password', { email: 'manager@example.com', password: 'another-long-password' }, staff));
  }
  const signIn = async (password: string) => (await cloud.app.request('/api/auth/sign-in', { method: 'POST', headers: json, body: JSON.stringify({ email: 'manager@example.com', password }) })).status;
  expect([await signIn('a-long-enough-password'), await signIn('another-long-password')]).toEqual([200, 401]);

  expect((await post(groupId, 'staff-accounts', { ...account('nobody@example.com'), role: 'owner' })).status).toBe(403);
  for (const spelling of ODD) await expectRefused(spelling, await post(spelling, 'staff-accounts', { ...account('nobody@example.com'), role: 'owner' }));
});

it("a group's own host serves that group only, whichever way a request spells another group's id", async () => {
  expect((await post(groupId, `${ORGANISATION.feature}/${ORGANISATION.addHost}`, { host: HOST }, ops)).status).toBe(200);
  const on = (path: string) => cloud.app.request(`http://${HOST}${path}`);
  const brands = `${ORGANISATION.feature}/show/${ORGANISATION.brands}`;
  const customerPages = Object.values(routes).filter((route) => route.access === 'public').map((route) => route.path);
  expect(customerPages.length).toBeGreaterThan(4);
  const pathOf = (pattern: string, group: string) => pattern.replace(':groupId', group);
  const page = async (path: string) => {
    const answer = await on(path);
    return { path, status: answer.status, shown: (await answer.text()).includes('the customer pages') };
  };
  expect((await on(`/api/g/${groupId}/${brands}`)).status).toBe(200);
  for (const pattern of customerPages) expect(await page(pathOf(pattern, groupId))).toEqual({ path: pathOf(pattern, groupId), status: 200, shown: true });
  for (const spelling of everySpelling(another)) {
    expect((await on(`/api/g/${spelling}/${brands}`)).status).toBe(404);
    for (const pattern of customerPages) expect(await page(pathOf(pattern, spelling))).toEqual({ path: pathOf(pattern, spelling), status: 404, shown: false });
    const command = await cloud.app.request(`http://${HOST}/api/g/${spelling}/${ORGANISATION.feature}/${ORGANISATION.setBrand}`, { method: 'POST', body: JSON.stringify({ name: 'Theirs' }), headers: json });
    expect(command.status).toBe(404);
  }
  // On the product's host another group's page is an ordinary address.
  expect((await cloud.app.request(pathOf(routes.join.path, another))).status).toBe(200);
  for (const spelling of ODD) expect({ spelling, turnedAway: turnedAway(await on(`/api/g/${spelling}/${brands}`)) }).toEqual({ spelling, turnedAway: true });
});

it('every address that takes a group id refuses one that is not in small letters with the same clear answer, whoever asks, and keeps nothing', async () => {
  await cloud.close();
  const dataDir = join(home, 'data'); // removed with it, once the cloud is closed
  await boot(dataDir);
  await setUp();
  // Every route the app has under a group id, so one added later is held to this too, and every command and list by name.
  const named = cloud.registry.features.flatMap((feature) => [
    ...Object.keys(feature.commands).map((kind) => ['POST', `${feature.name}/${kind.replaceAll(' ', '-')}`] as const),
    ...feature.projections.map((projection) => ['GET', `${feature.name}/show/${projection.name}`] as const),
  ]);
  const declared = cloud.app.routes
    .filter(({ path, method }) => path.startsWith('/api/g/:groupId/') && method !== 'ALL')
    .map(({ path, method }) => [method, path.slice('/api/g/:groupId/'.length).replace(':feature', ORGANISATION.feature).replace(':command', ORGANISATION.setBrand).replace(':projection', ORGANISATION.brands).replace(':slot', SLOT).replace(':mediaId', `${outletId}.png`)] as const);
  const asks = [...new Map([...declared, ...named].map((ask) => [ask.join(' '), ask])).values()];
  expect(declared.map((ask) => ask.join(' '))).toEqual(expect.arrayContaining(['POST station/sync', 'GET station/sync-status', 'GET outcomes', 'GET rejections', 'POST staff-accounts', 'POST staff-accounts/password', 'POST staff-accounts/first-owner', `POST ${ORGANISATION.feature}/media/${SLOT}`, `GET ${ORGANISATION.feature}/media/${SLOT}/${outletId}.png`]));
  expect(named.length).toBeGreaterThan(50);
  const everyRow = async () => {
    await cloud.close();
    const sql = await pgliteSql(dataDir);
    const tables = await sql.query<{ name: string }>("select table_name as name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1");
    const rows: Record<string, string> = {};
    // What a boot writes of its own accord, and the per-address request count, which is no group's.
    for (const { name } of tables) if (!['cloud_revisions', 'rate_limit_windows'].includes(name)) rows[name] = JSON.stringify(await sql.query(`select to_jsonb(t)::text as row from "${name}" t order by 1`));
    await sql.end();
    await boot(dataDir);
    return rows;
  };
  const before = await everyRow();
  expect(Object.keys(before)).toEqual(expect.arrayContaining(['events', 'records', 'command_receipts', 'command_outcomes', 'event_inbox']));
  const capitals = groupId.toUpperCase();
  const spellings = [capitals, ODD[0] ?? capitals, capitals.replace('A', '%41')];
  const who: readonly Record<string, string>[] = [{}, staff, ops, { station: KIOSK }, { authorization: 'Pass pass-group-spelling-000000000000000' }];
  const wrong: object[] = [];
  const said = new Set<string>();
  let asked = 0;
  for (const [method, path] of asks) {
    for (const spelling of spellings) {
      for (const headers of who) {
        const answer = await cloud.app.request(`/api/g/${spelling}/${path}`, { method, headers: { ...json, ...headers }, ...(method === 'POST' && { body: '{}' }) });
        asked += 1;
        const refusal = await refusalOf(answer);
        said.add(JSON.stringify(refusal));
        const { status, issues } = refusal;
        const clear = status === 400 && typeof issues !== 'string' && issues.every(({ path: at, message }) => at === 'groupId' && /small letters|lower[ -]?case/i.test(message)) && issues.length === 1;
        if (!clear) wrong.push({ method, path, spelling, headers, ...refusal });
      }
    }
  }
  expect({ first: wrong.slice(0, 3), wrong: wrong.length }).toEqual({ first: [], wrong: 0 });
  expect([...said]).toHaveLength(1);
  expect(asked).toBe(asks.length * spellings.length * who.length);
  expect(await everyRow()).toEqual(before);
});
