import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { given } from '@makan/contracts/testing';
import { TALLY_LIMIT } from '../decider.ts';
import { feature } from '../index.ts';

/** Given events, when a command, then the decision. No mocks: the kit runs the checks the runtime runs around a decision. */
const groupId = '0192a1b2-0000-7000-8000-000000000001';
const staff = { actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000aa', role: 'owner' }, at: '2026-10-19T10:00:00+08:00' };
const add = (step: number) => ({ kind: 'add to template tally', body: { step } });

describe('template decider', () => {
  it('adds a step to an empty tally and states the total', () => {
    expect(given(feature, groupId).events([]).when(add(3), staff)).toAccept([{ kind: 'template tally added', payload: { step: 3, total: 3 } }]);
  });

  it('adds to the total the projection holds', () => {
    const d = given(feature, groupId)
      .events([{ kind: 'template tally added', payload: { step: 5, total: 5 } }])
      .when(add(2), staff);
    expect(d).toAccept([{ kind: 'template tally added', payload: { step: 2, total: 7 } }]);
  });

  it('refuses a step past the limit', () => {
    const d = given(feature, groupId)
      .events([{ kind: 'template tally added', payload: { step: 100, total: TALLY_LIMIT } }])
      .when(add(1), staff);
    expect(d).toRefuse('tally full');
  });
});
