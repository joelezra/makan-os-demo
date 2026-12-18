import { env } from 'node:process';
import { describe, expect, it } from 'vitest';
import { explore, replay } from './money-effects/explore.ts';
import { J5C1ZCYF, J5C1ZCYF_AS_FOUND, J5C1ZCYF_EFFECT } from './money-effects/mutants.ts';
import { afterTheVoidTimedOut, chargeAcrossRestart, diskRefusesAWrite, lateAnswerMeetsAbandon, refusedSettle, staffFinishTheVoid, voidFinishedLate, voidHoldsTheNextSale, type Story } from './money-effects/stories.ts';
import type { Schedule, Subject } from './money-effects/world.ts';

const today: Subject = { label: 'today' };
const SEARCH = { timeout: 120_000 };
const show = (lines: readonly string[] | undefined) => {
  if (lines !== undefined && env['MONEY_EFFECTS_SHOW'] === '1') console.log(lines.join('\n'));
  return lines;
};

describe('card money effects hold in every schedule within bounds', () => {
  it('S1 a late answer meets the abandon: one late delivery, the bank answering at any stop', SEARCH, async () => {
    const result = await explore(lateAnswerMeetsAbandon, today, { delays: 1 });
    expect(result.counterexample?.steps.join('\n')).toBeUndefined();
    expect(result).toMatchObject({ complete: true });
  });

  it('S2t the next sale after a void timed out: the next diner pays at any stop, the power cut before any write', SEARCH, async () => {
    const result = await explore(afterTheVoidTimedOut, today, { delays: 0, cuts: 1, maxRuns: 2_900 });
    expect(result.counterexample?.steps.join('\n')).toBeUndefined();
    expect(result).toMatchObject({ complete: true });
  });

  it('S2s staff finish the void at any stop while the next diner pays at any stop', SEARCH, async () => {
    const result = await explore(staffFinishTheVoid, today, { delays: 0, maxRuns: 1_800 });
    expect(result.counterexample?.steps.join('\n')).toBeUndefined();
    expect(result).toMatchObject({ complete: true });
  });

  it('S2l staff finish the void after the station stopped waiting: one late delivery, the next diner pays at any stop, the power cut before any write', SEARCH, async () => {
    const result = await explore(voidFinishedLate, today, { delays: 1, cuts: 1, maxRuns: 3_500 });
    expect(result.counterexample?.steps.join('\n')).toBeUndefined();
    expect(result).toMatchObject({ complete: true });
  });

  it.each(['approve', 'timeout', 'decline'] as const)('S3 a charge across a restart, terminal %s: one late delivery, the power cut before any write', SEARCH, async (scenario) => {
    const result = await explore(chargeAcrossRestart(scenario), today, { delays: 1, cuts: 1 });
    expect(result.counterexample?.steps.join('\n')).toBeUndefined();
    expect(result).toMatchObject({ complete: true });
  });
});

describe('each past bug, put back, is found', () => {
  it('#266 J5C1ZCYF: with af93a9c3 reverted, an approval heard after the abandon gets neither a bill nor a void', SEARCH, async () => {
    const { counterexample } = await explore(lateAnswerMeetsAbandon, J5C1ZCYF, { delays: 1 });
    expect(show(counterexample?.steps)?.join('\n')).toMatch(/hears resolve attempt …\w{4}: approved[\s\S]*'resolve attempt', which was refused: attempt closed/);
    expect(counterexample).toMatchObject({ broke: 'M1' });
  });

  it('#266 J5C1ZCYF as found: with af93a9c3 and 139d9484 reverted, the hearing reads parked, the abandon lands, and its resolve is refused', SEARCH, async () => {
    const { counterexample } = await explore(lateAnswerMeetsAbandon, J5C1ZCYF_AS_FOUND, { delays: 2 });
    expect(show(counterexample?.steps)?.join('\n')).toMatch(/resolve attempt …\w{4} reaches the terminal\n.*park window end\n.*appended 'tender attempt abandoned'[\s\S]*hears resolve attempt …\w{4}: approved\n.*which was refused: attempt closed/);
    expect(counterexample).toMatchObject({ broke: 'M1' });
  });

  it('#266 with only 139d9484 reverted, the decider still records the late approval (the two fixes overlap)', SEARCH, async () => {
    const result = await explore(lateAnswerMeetsAbandon, J5C1ZCYF_EFFECT, { delays: 1 });
    expect(result.counterexample?.steps.join('\n')).toBeUndefined();
    expect(result).toMatchObject({ complete: true });
  });
});

const STORIES: readonly Story[] = [lateAnswerMeetsAbandon, voidHoldsTheNextSale, staffFinishTheVoid, afterTheVoidTimedOut, voidFinishedLate, chargeAcrossRestart('approve'), chargeAcrossRestart('timeout'), chargeAcrossRestart('decline'), refusedSettle, diskRefusesAWrite];
const SUBJECTS: readonly Subject[] = [today, J5C1ZCYF, J5C1ZCYF_AS_FOUND, J5C1ZCYF_EFFECT];
const asked = typeof env['MONEY_EFFECTS_REPLAY'] === 'string' ? env['MONEY_EFFECTS_REPLAY'] : undefined;

it.runIf(asked !== undefined)('replays one schedule', async () => {
  const { story: name, subject: label = 'today', ...schedule } = JSON.parse(asked ?? '{}') as Schedule & { readonly story: string; readonly subject?: string };
  const story = STORIES.find((one) => one.name === name);
  const subject = SUBJECTS.find((one) => one.label === label);
  if (story === undefined || subject === undefined) throw new Error(`no story '${name}' or subject '${label}'`);
  const { lines } = await replay(story, subject, schedule);
  console.log(lines.join('\n'));
});
