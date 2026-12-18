import { env } from 'node:process';
import { afterEach, expect, it, vi } from 'vitest';
import { EFFECTS_PATH, F2, PEGED1Z6, S1WBFVE, compiled, type RuntimeMutant } from './money-effects/mutants.ts';

afterEach(() => {
  vi.doUnmock(EFFECTS_PATH);
  vi.resetModules();
});

const SEARCH = { timeout: 120_000 };
const unchanged: RuntimeMutant = { label: "today's effects.ts, compiled the same way", run: 'control', reverts: 'nothing', edits: [] };

async function searchWith(mutant: RuntimeMutant, story: 'S2' | 'S2t' = 'S2t') {
  vi.resetModules();
  vi.doMock(EFFECTS_PATH, () => compiled(mutant));
  const { explore } = await import('./money-effects/explore.ts');
  const { afterTheVoidTimedOut, voidHoldsTheNextSale } = await import('./money-effects/stories.ts');
  return explore(story === 'S2' ? voidHoldsTheNextSale : afterTheVoidTimedOut, { label: mutant.label }, { delays: 0, cuts: 1, maxRuns: 3_500 });
}
const show = (lines: readonly string[] | undefined) => {
  if (lines !== undefined && env['MONEY_EFFECTS_SHOW'] === '1') console.log(lines.join('\n'));
  return lines;
};

it("control: today's effects.ts, compiled and swapped in as the mutants are, holds in S2t", SEARCH, async () => {
  const result = await searchWith(unchanged);
  expect(result.counterexample?.steps.join('\n')).toBeUndefined();
  expect(result).toMatchObject({ complete: true });
});

it('#245 PEGED1Z6: with 516d0c46 reverted, a restart while the sale waits behind the hold parks a sale that never reached the terminal', SEARCH, async () => {
  const { counterexample } = await searchWith(PEGED1Z6);
  expect(show(counterexample?.steps)?.join('\n')).toMatch(/the next diner pays[\s\S]*power cut[\s\S]*appended 'tender attempt parked'/);
  expect(counterexample).toMatchObject({ broke: 'restart parks only a sent sale' });
});

it('#245 3S1WBFVE: with 7bcd7326 reverted, a restart forgets the hold and the next sale reaches a terminal that may still be on the void', SEARCH, async () => {
  const { counterexample } = await searchWith(S1WBFVE);
  expect(show(counterexample?.steps)?.join('\n')).toMatch(/power cut[\s\S]*boots again[\s\S]*charge attempt …\w{4} reaches the terminal/);
  expect(counterexample).toMatchObject({ broke: 'M2 one at a time' });
});

it('F2: with 7dd7bd47 reverted, a restart holds the terminal from the boot and the next sale reaches it while it may still be on the void', SEARCH, async () => {
  const { counterexample } = await searchWith(F2, 'S2');
  expect(show(counterexample?.steps)?.join('\n')).toMatch(/void attempt …\w{4} reaches the terminal[\s\S]*power cut[\s\S]*boots again[\s\S]*charge attempt …\w{4} reaches the terminal/);
  expect(counterexample).toMatchObject({ broke: 'M2 one at a time' });
});
