import { execFileSync } from 'node:child_process';
import type { Registry } from '@makan/contracts';
import { describe, expect, it } from 'vitest';
import { isDerived } from '../../gate/src/derived.ts';
import { REPO_ROOT, filesUnder } from './files.ts';
import { generated } from './gen.ts';

/**
 * The attestation judge lets a merge of main differ from git's merge in a
 * derived file (tools/gate/src/derived.ts) when main's generator writes it
 * byte for byte. That holds only while the list is exactly what `pnpm
 * features gen` writes: a listed path no generator writes could never be
 * regenerated, and a written path left off costs a no-mistakes run on every
 * conflict in it.
 */
describe('the derived files are exactly the files `pnpm features gen` writes', { timeout: 60_000 }, () => {
  it('every generated file is derived, and every tracked derived file is generated', async () => {
    const { registry } = (await import('@makan/domain')) as { registry: Registry };
    const written = (await generated(REPO_ROOT, filesUnder(REPO_ROOT), registry)).map((file) => file.path).sort();
    const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: REPO_ROOT, encoding: 'utf8' }).split('\0').filter(isDerived).sort();
    expect(written.filter((path) => !isDerived(path))).toEqual([]);
    expect(tracked).toEqual(written);
  });
});
