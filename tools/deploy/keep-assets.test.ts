import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** keep-assets.sh as the image build runs it: this build's dist and the serving build's assets beside it. */
const SCRIPT = fileURLToPath(new URL('keep-assets.sh', import.meta.url));

function build(files: readonly string[], lists: Readonly<Record<string, readonly string[]>> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'keep-assets-'));
  mkdirSync(join(dir, 'assets'));
  for (const file of files) writeFileSync(join(dir, 'assets', file), file);
  if (Object.keys(lists).length > 0) mkdirSync(join(dir, 'builds'));
  for (const [name, listed] of Object.entries(lists)) writeFileSync(join(dir, 'builds', name), `${listed.join('\n')}\n`);
  return dir;
}

const keep = (previous: string, dist: string) => execFileSync('sh', [SCRIPT, previous, dist], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const assets = (dist: string) => readdirSync(join(dist, 'assets')).sort();

describe('keep-assets.sh', () => {
  it('keeps only its own assets, and still succeeds, when there is no previous build', () => {
    const dist = build(['index-B.js', 'member-B.js']);
    keep(join(dist, 'missing'), dist);
    expect(assets(dist)).toEqual(['index-B.js', 'member-B.js']);
    expect(readdirSync(join(dist, 'builds'))).toHaveLength(1);
  });

  it('keeps a previous build that has no build lists (the first deploy after this script) as one build', () => {
    const previous = build(['index-A.js', 'member-A.js']);
    const dist = build(['index-B.js', 'member-B.js']);
    keep(previous, dist);
    expect(assets(dist)).toEqual(['index-A.js', 'index-B.js', 'member-A.js', 'member-B.js']);
    expect(readdirSync(join(dist, 'builds'))).toHaveLength(2);
  });

  it('keeps the files of the newest 5 builds and drops the older ones', () => {
    const lists = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`2026010${String(n)}T000000Z.txt`, [`member-${String(n)}.js`]]));
    const previous = build([1, 2, 3, 4, 5].map((n) => `member-${String(n)}.js`), lists);
    const dist = build(['member-6.js']);
    keep(previous, dist);
    expect(assets(dist)).toEqual(['member-2.js', 'member-3.js', 'member-4.js', 'member-5.js', 'member-6.js']);
    expect(readdirSync(join(dist, 'builds'))).toHaveLength(5);
  });
});
