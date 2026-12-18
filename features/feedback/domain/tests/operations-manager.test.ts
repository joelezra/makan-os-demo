import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { given as givenFeature } from '@makan/contracts/testing';
import { feature } from '../index.ts';
import { feedbackId, give, groupId } from './fixtures.ts';

const opsId = '0192a1b2-0000-7000-8000-0000000000cc';
const operationsManager = { actor: { kind: 'staff', staffId: opsId, role: 'operations-manager' }, access: { role: 'operations-manager' }, at: '2026-12-10T10:00:00+08:00' } as const;

describe('plan 445 step 2: feedback from an operations manager', () => {
  it('F1: an operations manager gives feedback: accepted, and `feedback given` holds role operations-manager', () => {
    let decision: unknown;
    try {
      decision = givenFeature(feature, groupId).events([]).when(give({ media: [] }), operationsManager).decision;
    } catch (error) {
      decision = `threw: ${error instanceof Error ? error.message.slice(0, 200) : String(error)}`;
    }
    expect(decision).toMatchObject({ outcome: 'accepted', events: [{ kind: 'feedback given', payload: { feedbackId, by: opsId, role: 'operations-manager' } }] });
  });
});
