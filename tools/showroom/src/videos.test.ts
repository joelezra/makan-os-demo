import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { VideoRecord } from './contract.ts';
import { readVideos } from './videos.ts';

const SPEC = 'features/notes/e2e/add.station.spec.ts';
const TEXT = "test('a note is added', journey('notes.add'), async () => {});\n";

function setUp(spec = TEXT) {
  const root = mkdtempSync(join(tmpdir(), 'showroom-videos-'));
  mkdirSync(join(root, 'features', 'notes', 'e2e'), { recursive: true });
  writeFileSync(join(root, SPEC), spec);
  const dir = join(root, '.data', 'showroom', 'videos');
  mkdirSync(dir, { recursive: true });
  const record = (over: Partial<VideoRecord> = {}): VideoRecord => ({ journey: 'notes.add', surface: 'station', screen: 'kiosk', title: 'a note is added', at: '2026-12-08T00:00:00Z', project: 'station-web', spec: SPEC, key: '0123456789', specSha: createHash('sha256').update(TEXT).digest('hex'), ...over });
  const keep = (one: VideoRecord, { video = true, json }: { video?: boolean; json?: string } = {}) => {
    if (video) writeFileSync(join(dir, `${one.journey}.${one.key}.webm`), 'webm');
    writeFileSync(join(dir, `${one.journey}.${one.key}.json`), json ?? JSON.stringify(one));
  };
  return { root, dir, record, keep };
}

describe('the journey videos the showroom reads', () => {
  it('shows each kept video of a test that still reads so, with its record', () => {
    const { root, dir, record, keep } = setUp();
    keep(record());
    expect(readVideos(dir, root)).toEqual({ videos: [{ ...record(), file: 'notes.add.0123456789.webm' }], skipped: 0 });
  });

  it('skips and counts a record that is not JSON, not a record, or of another file name, and one whose video is gone', () => {
    const { root, dir, record, keep } = setUp();
    keep(record({ key: 'aaaaaaaaaa' }), { json: '{"journey": "notes.a' });
    keep(record({ key: 'bbbbbbbbbb' }), { json: JSON.stringify({ ...record(), surface: 'tablet' }) });
    keep(record({ key: 'cccccccccc' }), { json: JSON.stringify(record({ key: 'dddddddddd' })) });
    keep(record({ key: 'eeeeeeeeee' }), { video: false });
    keep(record());
    expect(readVideos(dir, root)).toEqual({ videos: [{ ...record(), file: 'notes.add.0123456789.webm' }], skipped: 4 });
  });

  it('does not show a video whose spec file is gone, or no longer holds its title or its journey', () => {
    for (const spec of [undefined, "test('a note is added', async () => {});\n", "test('a note is written', journey('notes.add'), async () => {});\n"]) {
      const { root, dir, record, keep } = setUp(spec ?? TEXT);
      keep(record({ spec: spec === undefined ? 'features/notes/e2e/gone.station.spec.ts' : SPEC }));
      expect(readVideos(dir, root)).toEqual({ videos: [], skipped: 0 });
    }
  });

  it("marks a video whose spec file has changed since it was recorded", () => {
    const { root, dir, record, keep } = setUp(`${TEXT}// one more line\n`);
    keep(record());
    expect(readVideos(dir, root).videos.map((video) => video.changed)).toEqual([true]);
  });

  it('ignores an old index.json and a video with no record', () => {
    const { root, dir } = setUp();
    writeFileSync(join(dir, 'index.json'), JSON.stringify([{ journey: 'notes.add', file: 'notes.add.webm' }]));
    writeFileSync(join(dir, 'notes.add.webm'), 'webm');
    expect(readVideos(dir, root)).toEqual({ videos: [], skipped: 0 });
  });

  it('reads no spec outside the repository', () => {
    const { root, dir, record, keep } = setUp();
    keep(record({ spec: '../../etc/hosts' }));
    expect(readVideos(dir, root)).toEqual({ videos: [], skipped: 0 });
  });
});
