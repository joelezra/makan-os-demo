import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import { describe, expect, it } from 'vitest';
import JourneyVideos from './videos.reporter.ts';

interface Fake {
  readonly project: string;
  readonly spec: string;
  readonly title: string;
  readonly journeys?: readonly string[];
  readonly screen?: string;
  readonly status?: TestResult['status'];
  readonly attachments?: TestResult['attachments'];
}

function repo(specs: readonly string[]) {
  const root = mkdtempSync(join(tmpdir(), 'journey-videos-'));
  for (const spec of specs) {
    mkdirSync(join(root, spec, '..'), { recursive: true });
    writeFileSync(join(root, spec), `test('${spec}')`);
  }
  const dir = join(root, '.data', 'showroom', 'videos');
  let recorded = 0;
  const video = () => {
    const path = join(root, 'test-results', `video-${String(recorded++)}.webm`);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, `video ${String(recorded)}`);
    return path;
  };
  const reporter = (): Reporter => new JourneyVideos({ dir, root });
  const ends = (run: Reporter, { project, spec, title, journeys = [], screen, status = 'passed', attachments }: Fake) => {
    const test = { title, titlePath: () => ['', project, spec, title], location: { file: join(root, spec), line: 1, column: 1 }, annotations: journeys.map((id) => ({ type: 'journey', description: id })), parent: { project: () => ({ name: project }) } } as unknown as TestCase;
    run.onTestEnd?.(test, { status, attachments: attachments ?? [{ name: 'trace', contentType: 'application/zip', path: video() }, { name: 'video', contentType: 'video/webm', path: video() }], annotations: screen === undefined ? [] : [{ type: 'screen', description: screen }] } as unknown as TestResult);
  };
  const run = (tests: readonly Fake[]) => {
    const one = reporter();
    for (const test of tests) ends(one, test);
    void one.onEnd?.({ status: 'passed' } as never);
  };
  const files = () => (existsSync(dir) ? readdirSync(dir) : []).sort();
  const records = () => files().filter((file) => file.endsWith('.json')).map((file) => JSON.parse(readFileSync(join(dir, file), 'utf8')) as Record<string, unknown>);
  const videos = () => files().filter((file) => file.endsWith('.webm'));
  return { root, dir, reporter, ends, run, files, records, videos };
}

const PAY = 'features/kiosk/e2e/pay.station.spec.ts';
const HOST = 'features/notes/e2e/share.spec.ts';
const paid = { project: 'station-web', spec: PAY, title: 'the third failed payment ends the order', journeys: ['kiosk.failed-payments-end-order'], screen: 'kiosk' };
const owner = { project: 'journeys', spec: HOST, title: 'the owner adds a host', journeys: ['notes.share'] };
const member = { project: 'journeys', spec: HOST, title: 'a member opens the host', journeys: ['notes.share'] };

describe('the journey videos reporter', () => {
  it('keeps the video of a tagged passing station test, and a record beside it of its journey, screen and test', () => {
    const { run, files, records, root } = repo([PAY]);
    run([paid]);
    const [record] = records();
    expect(record).toEqual({ journey: 'kiosk.failed-payments-end-order', surface: 'station', screen: 'kiosk', title: 'the third failed payment ends the order', at: expect.any(String) as string, project: 'station-web', spec: PAY, key: expect.stringMatching(/^[0-9a-f]{10}$/) as string, specSha: expect.stringMatching(/^[0-9a-f]{64}$/) as string });
    expect(files()).toEqual([`kiosk.failed-payments-end-order.${String(record?.['key'])}.json`, `kiosk.failed-payments-end-order.${String(record?.['key'])}.webm`]);
    expect(existsSync(join(root, 'test-results'))).toBe(true);
  });

  it('keeps no video of an untagged test, a failed test, or a test of a project that is not recorded', () => {
    const { run, files } = repo([PAY, HOST]);
    run([
      { project: 'station-web', spec: PAY, title: 'untagged' },
      { ...paid, status: 'failed' },
      { project: 'desktop', spec: HOST, title: 'not recorded', journeys: ['notes.share'] },
    ]);
    expect(files()).toEqual([]);
  });

  it('takes the video attachment that is a file, not the first one named video', () => {
    const { run, dir, videos } = repo([PAY]);
    const real = join(dir, '..', 'real.webm');
    mkdirSync(dir, { recursive: true });
    writeFileSync(real, 'the recorded video');
    run([{ ...paid, attachments: [{ name: 'video', contentType: 'video/webm', body: Buffer.from('') }, { name: 'video', contentType: 'video/webm', path: real }] }]);
    expect(videos().map((file) => readFileSync(join(dir, file), 'utf8'))).toEqual(['the recorded video']);
  });

  it("takes the video of the test's first page, whichever Playwright attached first", () => {
    const { run, dir, videos } = repo([PAY]);
    mkdirSync(join(dir, '..', 'out'), { recursive: true });
    writeFileSync(join(dir, '..', 'out', 'video.webm'), 'the kiosk');
    writeFileSync(join(dir, '..', 'out', 'video-1.webm'), 'the kitchen display beside it');
    run([{ ...paid, attachments: [{ name: 'video', contentType: 'video/webm', path: join(dir, '..', 'out', 'video-1.webm') }, { name: 'video', contentType: 'video/webm', path: join(dir, '..', 'out', 'video.webm') }] }]);
    expect(videos().map((file) => readFileSync(join(dir, file), 'utf8'))).toEqual(['the kiosk']);
  });

  it('keeps both videos of two tests of one journey, a browser one and a station one too', () => {
    const { run, records, videos } = repo([HOST, PAY]);
    run([owner, member, { ...paid, journeys: ['notes.share'] }]);
    expect(records().map((record) => [record['journey'], record['surface'], record['title']]).sort()).toEqual([
      ['notes.share', 'browser', 'a member opens the host'],
      ['notes.share', 'browser', 'the owner adds a host'],
      ['notes.share', 'station', 'the third failed payment ends the order'],
    ]);
    expect(videos()).toHaveLength(3);
  });

  it('keeps both videos when two runs end together, in either order', () => {
    for (const order of ['B ends first', 'A ends first']) {
      const { reporter, ends, videos, records } = repo([HOST]);
      const a = reporter();
      const b = reporter();
      ends(a, owner);
      ends(b, member);
      const [first, second] = order === 'B ends first' ? [b, a] : [a, b];
      void first.onEnd?.({ status: 'passed' } as never);
      void second.onEnd?.({ status: 'passed' } as never);
      expect([order, records().map((record) => record['title']).sort(), videos().length]).toEqual([order, ['a member opens the host', 'the owner adds a host'], 2]);
    }
  });

  it("a tagged test that fails, times out or is interrupted removes its own video and record, and no other test's", () => {
    const { run, records, videos, files } = repo([HOST, PAY]);
    run([owner, member, paid]);
    run([{ ...owner, status: 'failed' }]);
    expect(records().map((record) => record['title']).sort()).toEqual(['a member opens the host', 'the third failed payment ends the order']);
    expect(videos()).toHaveLength(2);
    run([{ ...paid, status: 'timedOut' }]);
    expect(records().map((record) => record['title'])).toEqual(['a member opens the host']);
    run([{ ...member, status: 'interrupted' }]);
    expect(files()).toEqual([]);
  });

  it('a tagged test that is skipped keeps the video and record an earlier passing run wrote', () => {
    const { run, records, videos } = repo([HOST, PAY]);
    run([owner, paid]);
    run([{ ...owner, status: 'skipped', attachments: [] }, { ...paid, status: 'skipped', attachments: [] }]);
    expect(records().map((record) => record['title']).sort()).toEqual(['the owner adds a host', 'the third failed payment ends the order']);
    expect(videos()).toHaveLength(2);
  });

  it('a test that fails, then passes on its retry, keeps its video', () => {
    const { reporter, ends, records } = repo([PAY]);
    const one = reporter();
    ends(one, { ...paid, status: 'failed' });
    ends(one, paid);
    expect(records().map((record) => record['title'])).toEqual([paid.title]);
  });

  it('writes each file whole, through a temporary file it leaves no trace of, over a cut-off one', () => {
    const { run, dir, files, records } = repo([PAY]);
    run([paid]);
    const record = files().find((file) => file.endsWith('.json')) ?? '';
    writeFileSync(join(dir, record), '{"journey": "kiosk.fail');
    run([paid]);
    expect(records().map((one) => one['journey'])).toEqual(['kiosk.failed-payments-end-order']);
    expect(files().filter((file) => file.endsWith('.tmp'))).toEqual([]);
  });

  it('touches no file of a test it did not run, nor an old index', () => {
    const { run, dir, files } = repo([PAY]);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'index.json'), '[]');
    writeFileSync(join(dir, 'notes.share.0123456789.webm'), 'another run');
    writeFileSync(join(dir, 'notes.share.0123456789.json'), '{}');
    run([paid, { ...paid, title: 'another', status: 'failed' }]);
    expect(files().filter((file) => !file.startsWith('kiosk.'))).toEqual(['index.json', 'notes.share.0123456789.json', 'notes.share.0123456789.webm']);
  });
});
