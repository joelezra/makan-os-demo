import { pbkdf2 } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Run } from './contract.ts';
import { runs } from './runs.ts';

describe('runs', () => {
  it('reads a finished run with every line its runner printed, even while the file system is slow to write them', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'showroom-runs-'));
    const runner = join(dir, 'runner.mjs');
    writeFileSync(
      runner,
      [
        "console.log('START ' + JSON.stringify({ steps: 1 }));",
        "console.log('STEP ' + JSON.stringify({ n: 1, who: 'The manager', does: 'adds a note', promises: [], recorded: ['A note was added'], held: true }));",
        "console.log('RESULT: PASS held');",
      ].join('\n'),
    );
    const store = runs(join(dir, 'runs'), { argv: [process.execPath, runner], cwd: dir });
    // Hashing runs on libuv's thread pool, the one the run's log is written through: keeping it busy delays the log as a loaded CI runner did.
    for (let i = 0; i < 8; i++) pbkdf2('busy', 'pool', 200_000, 64, 'sha512', () => undefined);
    const id = store.start({ journey: 'notes.add', recipe: 'add a note', inputs: {} }, 'abc');
    let run: Run | undefined;
    while (run?.result === undefined) {
      await new Promise((resolve) => setTimeout(resolve, 5));
      run = store.read(id);
    }
    expect(run).toMatchObject({ result: { verdict: 'PASS' }, steps: [{ n: 1, recorded: ['A note was added'] }] });
  });
});
