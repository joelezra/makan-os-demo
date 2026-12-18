import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import type { Board, Run } from './contract.ts';
import { showroom, type ShowroomOptions } from './server.ts';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

const RUNNER = join(mkdtempSync(join(tmpdir(), 'showroom-runner-')), 'runner.mjs');
writeFileSync(
  RUNNER,
  [
    "const [journey, , recipe] = process.argv.slice(2);",
    "console.log('START ' + JSON.stringify({ journey, recipe, steps: 2 }));",
    "console.log('STEP ' + JSON.stringify({ n: 1, who: 'The manager', does: 'adds a note', promises: ['A note was added'], recorded: [process.env.WORDING === 'new' ? 'The manager added a note' : 'A note was added'], kinds: ['note added'], held: true }));",
    "console.log('STEP ' + JSON.stringify({ n: 2, who: 'The manager', does: 'looks at the notes', promises: [], recorded: [], shown: 1, held: true }));",
    "console.log('RESULT: PASS ' + journey + ' held');",
  ].join('\n'),
);

function setUp(role: string | null, over: Partial<ShowroomOptions> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'showroom-'));
  const catalog = join(dir, 'notes.json');
  writeFileSync(catalog, JSON.stringify({ contract: 1, feature: 'notes', title: 'Notes', about: 'Notes.', journeys: [{ id: 'notes.add', title: 'Add', promises: [{ id: 'notes.add.p1', says: 'A note is added' }], recipes: [{ name: 'add a note', about: '', steps: [], setup: 0, inputs: [], diagram: '' }], trace: { text: 'notes.add', paths: ['nowhere'] } }] }));
  const product = new Hono().get('*', (c) => c.text('the product'));
  const verified: string[] = [];
  const app = showroom(product, {
    environment: 'local',
    root: ROOT,
    catalogs: () => [catalog],
    evidenceDir: join(dir, 'evidence'),
    pageDir: mkdirSync(join(dir, 'page'), { recursive: true }) ?? dir,
    verify: (feature) => {
      verified.push(feature);
      return Promise.resolve({ passed: ['add a note'], failed: [] });
    },
    checks: 'when the board is read',
    staffOf: () => Promise.resolve(role === null ? null : { role, email: `${role}@notes.test` }),
    runner: { argv: [process.execPath, RUNNER], cwd: dir },
    ...over,
  });
  return { app, verified, dir };
}

const until = async (probe: () => Promise<boolean>) => {
  for (let i = 0; i < 200 && !(await probe()); i++) await new Promise((resolve) => setTimeout(resolve, 25));
};

describe('showroom server', () => {
  it('runs only where MAKAN_ENV is local', () => {
    for (const environment of ['test', 'staging', 'production']) expect(() => setUp('owner', { environment })).toThrow(/only on pnpm dev/);
  });

  it('answers an owner only', async () => {
    expect((await setUp(null).app.request('/__showroom/api/board')).status).toBe(401);
    expect((await setUp('outlet-manager').app.request('/__showroom/api/board')).status).toBe(403);
    expect((await setUp('owner').app.request('/__showroom/api/board')).status).toBe(200);
  });

  it('checks a feature never checked when the board is first read, then shows it proven', async () => {
    const { app, verified } = setUp('owner');
    const first = (await (await app.request('/__showroom/api/board')).json()) as Board;
    expect(first.features[0]?.journeys[0]?.status).toBe('not checked');
    await until(async () => ((await (await app.request('/__showroom/api/board')).json()) as Board).features[0]?.journeys[0]?.status === 'proven');
    const after = (await (await app.request('/__showroom/api/board')).json()) as Board;
    expect(after.features[0]?.journeys[0]).toMatchObject({ status: 'proven', promises: [{ id: 'notes.add.p1', says: 'A note is added' }] });
    expect(verified).toEqual(['notes']);
  });

  it('checks nothing when the board is read where checks wait to be asked, and checks every feature when asked', async () => {
    const { app, verified } = setUp('owner', { checks: 'when asked' });
    await app.request('/__showroom/api/board');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(verified).toEqual([]);
    expect((await app.request('/__showroom/api/verify', { method: 'POST' })).status).toBe(202);
    await until(() => Promise.resolve(verified.length > 0));
    expect(verified).toEqual(['notes']);
  });

  it('runs a journey through the runner and reads its steps, and a second run with the same inputs says it gave the same result', async () => {
    const { app } = setUp('owner');
    const start = async () => {
      const answer = await app.request('/__showroom/api/runs', { method: 'POST', body: JSON.stringify({ journey: 'notes.add', recipe: 'add a note', inputs: {} }), headers: { 'content-type': 'application/json' } });
      expect(answer.status).toBe(201);
      const { id } = (await answer.json()) as { id: string };
      let run: Run | undefined;
      await until(async () => {
        run = (await (await app.request(`/__showroom/api/runs/${id}`)).json()) as Run;
        return run.result !== undefined;
      });
      return run;
    };
    const first = await start();
    expect(first).toMatchObject({ total: 2, result: { verdict: 'PASS' }, steps: [{ n: 1, does: 'adds a note', recorded: ['A note was added'] }, { n: 2, shown: 1 }] });
    expect(first?.before).toBeUndefined();
    const second = await start();
    expect(second?.before).toMatchObject({ id: first?.id, same: true });
    process.env['WORDING'] = 'new';
    const reworded = await start();
    delete process.env['WORDING'];
    expect(reworded?.steps[0]?.recorded).toEqual(['The manager added a note']);
    expect(reworded?.before).toMatchObject({ id: second?.id, same: true, commit: first?.commit });
  });

  it('refuses a run of a journey it does not list', async () => {
    const answer = await setUp('owner').app.request('/__showroom/api/runs', { method: 'POST', body: JSON.stringify({ journey: 'notes.nope', recipe: 'x', inputs: {} }) });
    expect(answer.status).toBe(404);
  });

  it("shows every test's video of a journey, browser and station, and serves the station clip it lists in parts so the player can seek", async () => {
    const root = mkdtempSync(join(tmpdir(), 'showroom-repo-'));
    const spec = 'features/notes/e2e/add.spec.ts';
    const text = "test('a note is added on the browser', journey('notes.add'));\ntest('a note is added on the station', journey('notes.add'));\n";
    mkdirSync(join(root, 'features', 'notes', 'e2e'), { recursive: true });
    writeFileSync(join(root, spec), text);
    const { app, dir } = setUp('owner', { root });
    const videos = join(dir, 'evidence', 'videos');
    mkdirSync(videos, { recursive: true });
    const record = (surface: 'browser' | 'station', key: string) => ({ journey: 'notes.add', surface, ...(surface === 'station' && { screen: 'kitchen display' }), title: `a note is added on the ${surface}`, at: '2026-10-14T10:00:00Z', project: surface === 'browser' ? 'journeys' : 'station-web', spec, key, specSha: createHash('sha256').update(text).digest('hex') });
    for (const [surface, key] of [['browser', '1a1a1a1a1a'], ['station', '2b2b2b2b2b']] as const) {
      writeFileSync(join(videos, `notes.add.${key}.json`), JSON.stringify(record(surface, key)));
      writeFileSync(join(videos, `notes.add.${key}.webm`), `0123456789 ${surface}`);
    }
    const board = (await (await app.request('/__showroom/api/board')).json()) as Board;
    const listed = board.features[0]?.journeys[0]?.videos ?? [];
    expect(listed).toEqual([{ ...record('browser', '1a1a1a1a1a'), file: 'notes.add.1a1a1a1a1a.webm' }, { ...record('station', '2b2b2b2b2b'), file: 'notes.add.2b2b2b2b2b.webm' }]);
    expect(board.videosSkipped).toBeUndefined();
    const station = listed.find((video) => video.surface === 'station');
    const part = await app.request(`/__showroom/api/videos/${station?.file ?? ''}`, { headers: { range: 'bytes=11-17' } });
    expect([part.status, part.headers.get('content-range'), await part.text()]).toEqual([206, 'bytes 11-17/18', 'station']);
    expect((await app.request('/__showroom/api/videos/..%2Fsecret.webm')).status).toBe(404);
  });

  it('shows the board without the records it cannot read, and says how many', async () => {
    const { app, dir } = setUp('owner');
    mkdirSync(join(dir, 'evidence', 'videos'), { recursive: true });
    writeFileSync(join(dir, 'evidence', 'videos', 'notes.add.0123456789.json'), '{"journey": "notes.a');
    writeFileSync(join(dir, 'evidence', 'videos', 'index.json'), '[{"journey": "notes.a');
    const answer = await app.request('/__showroom/api/board');
    expect(answer.status).toBe(200);
    const board = (await answer.json()) as Board;
    expect([board.features[0]?.journeys[0]?.videos, board.videosSkipped]).toEqual([[], 1]);
  });

  it("shows no video whose test lost its journey tag, and counts a record whose video is gone", async () => {
    const root = mkdtempSync(join(tmpdir(), 'showroom-repo-'));
    const spec = 'features/notes/e2e/add.station.spec.ts';
    mkdirSync(join(root, 'features', 'notes', 'e2e'), { recursive: true });
    writeFileSync(join(root, spec), "test('a note is added', async () => {});\n");
    const { app, dir } = setUp('owner', { root });
    const videos = join(dir, 'evidence', 'videos');
    mkdirSync(videos, { recursive: true });
    const record = (key: string) => ({ journey: 'notes.add', surface: 'station', screen: 'kiosk', title: 'a note is added', at: '2026-10-14T10:00:00Z', project: 'station-web', spec, key, specSha: '' });
    writeFileSync(join(videos, 'notes.add.1a1a1a1a1a.json'), JSON.stringify(record('1a1a1a1a1a')));
    writeFileSync(join(videos, 'notes.add.1a1a1a1a1a.webm'), 'untagged since');
    writeFileSync(join(videos, 'notes.add.2b2b2b2b2b.json'), JSON.stringify(record('2b2b2b2b2b')));
    const board = (await (await app.request('/__showroom/api/board')).json()) as Board;
    expect([board.features[0]?.journeys[0]?.videos, board.videosSkipped]).toEqual([[], 1]);
  });

  it('passes every other path to the product', async () => {
    const answer = await setUp(null).app.request('/sign-in');
    expect(await answer.text()).toBe('the product');
  });
});
