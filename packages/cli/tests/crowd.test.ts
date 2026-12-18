import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { GROUP_KIND, accept, declareFeature, deciderFor, defineCommand, defineEvent, defineFeature } from '@makan/contracts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';
import type { WireOutcome } from '@makan/cloud';
import { latency, runCrowd } from '../src/crowd.ts';
import { Unreachable } from '../src/errors.ts';
import { CheckFailure, defineCrowd } from '../src/kit.ts';
import type { Target } from '../src/target.ts';

/**
 * The crowd runner on a fixture feature and a fake target: every person
 * starts at once, a command the target did not answer is sent again under
 * the same command id, and the report counts answers, retries and failures.
 */
const Add = defineCommand({ kind: 'add note', intent: 'x', actorKinds: ['staff'], schema: z.object({ label: z.enum(['a', 'b']) }) });
const Added = defineEvent({ kind: 'note added', version: 1, intent: 'x', payload: z.object({}), traits: GROUP_KIND });
const declared = declareFeature([Add] as const, [Added] as const)({ name: 'notebook', pillar: 'none', intent: 'x', commands: { 'add note': { command: Add, emits: ['note added'], refuses: [] } }, events: { 'note added': Added } });
const { on, define } = deciderFor<typeof declared>();
const notebook = defineFeature(declared, { decider: define({ 'add note': on('add note', { load: () => ({}), decide: () => accept([Added.emit({}, {})]) }) }), records: [], projections: [], processes: [], seams: [], consumes: [] });

const staff = { kind: 'staff', staffId: FIXTURE_OWNER, role: 'owner' } as const;

/** A target that drops the first try of every `drop`th call, and records each command id it was sent. */
function flakyTarget(drop: number): Target & { readonly sent: string[] } {
  const sent: string[] = [];
  let calls = 0;
  return {
    sent,
    info: { kind: 'emulator', readOnly: false },
    run(_feature, _command, _input, as) {
      calls += 1;
      sent.push(as.commandId ?? 'none');
      if (calls % drop === 0 && sent.filter((id) => id === as.commandId).length === 1) return Promise.reject(new Unreachable('dropped'));
      return Promise.resolve({ outcome: 'accepted', events: [] } as unknown as WireOutcome);
    },
    show: () => Promise.reject(new Error('not here')),
    outcomes: () => Promise.reject(new Error('not here')),
    rejections: () => Promise.reject(new Error('not here')),
    drill: () => Promise.resolve(),
    addStaffAccount: () => Promise.reject(new Error('not here')),
    setStaffPassword: () => Promise.reject(new Error('not here')),
    probe: () => Promise.resolve('fake'),
    close: () => Promise.resolve(),
  };
}

describe('runCrowd', () => {
  it('runs setup once, then every person, and retries an unanswered command under the same id', async () => {
    const seen: number[] = [];
    const crowd = defineCrowd(notebook, 'notes', {
      intent: 'x',
      setup: async (t) => {
        await t.run('add note', { label: 'a' });
        return 'ready';
      },
      person: async (t, prepared, who) => {
        expect(prepared).toBe('ready');
        seen.push(who.index);
        await t.run('add note', { label: 'b' });
      },
    });
    const target = flakyTarget(3);
    const report = await runCrowd(crowd, notebook, target, { count: 6, staff });
    expect(report).toMatchObject({ count: 6, passed: 6, failed: 0, failures: [] });
    expect(seen.sort()).toEqual([0, 1, 2, 3, 4, 5]);
    expect(report.commands['add note']?.answers).toEqual({ accepted: 6 });
    expect(report.commands['add note']?.retries).toBe(2);
    const ids = new Set(target.sent);
    expect(target.sent).toHaveLength(9);
    expect(ids.size).toBe(7);
  });

  it('counts each distinct failure with the people who hit it', async () => {
    const crowd = defineCrowd(notebook, 'notes', {
      intent: 'x',
      setup: () => Promise.resolve(null),
      person: (_t, _p, who) => (who.index % 2 === 0 ? Promise.reject(new CheckFailure('even people fail')) : Promise.resolve()),
    });
    const report = await runCrowd(crowd, notebook, flakyTarget(1_000), { count: 5, staff });
    expect(report).toMatchObject({ passed: 2, failed: 3, failures: [{ why: 'even people fail', people: 3, first: 0 }] });
  });

  it('starts people in waves of --at-once, each when the last has finished', async () => {
    let inside = 0;
    let most = 0;
    const crowd = defineCrowd(notebook, 'notes', {
      intent: 'x',
      setup: () => Promise.resolve(null),
      person: async (t) => {
        inside += 1;
        most = Math.max(most, inside);
        await t.wait(5);
        inside -= 1;
      },
    });
    const report = await runCrowd(crowd, notebook, flakyTarget(1_000), { count: 10, atOnce: 4, staff });
    expect(report.passed).toBe(10);
    expect(most).toBe(4);
  });

  it('gives each person a phone no other person of the run holds', async () => {
    const phones = new Set<string>();
    const crowd = defineCrowd(notebook, 'notes', {
      intent: 'x',
      setup: () => Promise.resolve(null),
      person: (_t, _p, who) => {
        phones.add(who.phone);
        return Promise.resolve();
      },
    });
    await runCrowd(crowd, notebook, flakyTarget(1_000), { count: 50, staff });
    expect(phones.size).toBe(50);
    for (const phone of phones) expect(phone).toMatch(/^\+6011\d{8}$/);
  });
});

describe('latency', () => {
  it('reads nearest-rank percentiles', () => {
    expect(latency(Array.from({ length: 100 }, (_, i) => i + 1))).toEqual({ p50: 50, p95: 95, max: 100 });
    expect(latency([])).toEqual({ p50: 0, p95: 0, max: 0 });
  });
});
