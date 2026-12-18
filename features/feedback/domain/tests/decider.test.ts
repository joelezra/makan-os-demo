import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { given as givenFeature } from '@makan/contracts/testing';
import { feature } from '../index.ts';
import { cleanPath, scrub, toolkitShows } from '../values.ts';
import { context, feedbackId, give, given, owner, ownerId, screenshot, system, tester, testerId, groupId } from './fixtures.ts';

/** Given events, when a command, then the decision. */
const on = (events: readonly { kind: string; payload: unknown }[]) => givenFeature(feature, groupId).events(events);

describe('give feedback', () => {
  it('records the item with who sent it, from the actor, and its id from the command', () => {
    expect(on([]).when(give(), tester)).toAccept([
      { kind: 'feedback given', payload: { feedbackId, by: testerId, role: 'outlet-manager', kind: 'bug', description: 'The members list is empty after I filter', media: [screenshot], context } },
    ]);
  });

  it('takes an item with no media: a description alone is enough', () => {
    expect(on([]).when(give({ media: [] }), owner)).toAccept([{ kind: 'feedback given', payload: expect.objectContaining({ by: ownerId, role: 'owner', media: [] }) }]);
  });

  it('is refused when an owner turned the toolkit off', () => {
    expect(on([{ kind: 'feedback toolkit set', payload: { mode: 'off' } }]).when(give(), tester)).toRefuse('feedback toolkit off');
  });

  it('refuses an empty description, a fourth medium, and text that is not scrubbed to size', () => {
    expect(() => on([]).when(give({ description: '   ' }), tester)).toThrow();
    expect(() => on([]).when(give({ media: [screenshot, screenshot, screenshot, screenshot] }), tester)).toThrow();
    expect(() => on([]).when(give({ context: { ...context, steps: [{ at: context.at, kind: 'click', label: 'x'.repeat(81), role: 'button' }] } }), tester)).toThrow();
  });
});

describe('change feedback status', () => {
  const change = (status: string) => ({ kind: 'change feedback status', body: { feedbackId, status } });

  it('moves an item along', () => {
    expect(on([given()]).when(change('in progress'), owner)).toAccept([{ kind: 'feedback status changed', payload: { feedbackId, status: 'in progress' } }]);
  });

  it('refuses an item that does not exist, and the status it already has', () => {
    expect(on([]).when(change('seen'), owner)).toRefuse('no such feedback');
    expect(on([given()]).when(change('new'), owner)).toRefuse('status unchanged');
  });

  it('cannot set sent to github by hand', () => {
    expect(() => on([given()]).when(change('sent to github'), owner)).toThrow();
  });
});

describe('reply to feedback', () => {
  it('answers an item as the owner who wrote it', () => {
    expect(on([given()]).when({ kind: 'reply to feedback', body: { feedbackId, reply: 'Fixed in the next build' } }, owner)).toAccept([
      { kind: 'feedback replied', payload: { feedbackId, by: ownerId, reply: 'Fixed in the next build' } },
    ]);
  });

  it('refuses an item that does not exist', () => {
    expect(on([]).when({ kind: 'reply to feedback', body: { feedbackId, reply: 'Hello' } }, owner)).toRefuse('no such feedback');
  });
});

describe('send feedback to github', () => {
  const send = { kind: 'send feedback to github', body: { feedbackId } };
  const opened = { kind: 'feedback sent to github', payload: { feedbackId, number: 12, url: 'https://github.com/joelezra/makan-os/issues/12' } };

  it('asks for an issue', () => {
    expect(on([given()]).when(send, owner)).toAccept([{ kind: 'feedback github issue requested', payload: { feedbackId } }]);
  });

  it('asks again after an issue did not open', () => {
    const notOpened = { kind: 'feedback github issue not opened', payload: { feedbackId, reason: 'tracker down' } };
    expect(on([given(), { kind: 'feedback github issue requested', payload: { feedbackId } }, notOpened]).when(send, owner)).toAccept([{ kind: 'feedback github issue requested', payload: { feedbackId } }]);
  });

  it('refuses a missing item, one already asked for, and one already on GitHub', () => {
    expect(on([]).when(send, owner)).toRefuse('no such feedback');
    expect(on([given(), { kind: 'feedback github issue requested', payload: { feedbackId } }]).when(send, owner)).toRefuse('github issue requested');
    expect(on([given(), { kind: 'feedback github issue requested', payload: { feedbackId } }, opened]).when(send, owner)).toRefuse('already on github');
  });
});

describe('mark feedback sent to github', () => {
  const mark = (outcome: unknown) => ({ kind: 'mark feedback sent to github', body: { feedbackId, outcome } });

  it('records the opened issue, or why none opened', () => {
    expect(on([given()]).when(mark({ status: 'opened', number: 12, url: 'https://github.com/joelezra/makan-os/issues/12' }), system)).toAccept([
      { kind: 'feedback sent to github', payload: { feedbackId, number: 12, url: 'https://github.com/joelezra/makan-os/issues/12' } },
    ]);
    expect(on([given()]).when(mark({ status: 'not opened', reason: 'not configured' }), system)).toAccept([
      { kind: 'feedback github issue not opened', payload: { feedbackId, reason: 'not configured' } },
    ]);
  });

  it('refuses an item that does not exist', () => {
    expect(on([]).when(mark({ status: 'not opened', reason: 'tracker down' }), system)).toRefuse('no such feedback');
  });
});

describe('the toolkit switch and the testers', () => {
  it('sets the mode', () => {
    expect(on([]).when({ kind: 'set feedback toolkit', body: { mode: 'testers' } }, owner)).toAccept([{ kind: 'feedback toolkit set', payload: { mode: 'testers' } }]);
  });

  it('names and removes a tester, refusing a repeat either way', () => {
    const add = { kind: 'add feedback tester', body: { staffId: testerId } };
    const remove = { kind: 'remove feedback tester', body: { staffId: testerId } };
    const added = { kind: 'feedback tester added', payload: { staffId: testerId } };
    expect(on([]).when(add, owner)).toAccept([added]);
    expect(on([added]).when(add, owner)).toRefuse('already a tester');
    expect(on([added]).when(remove, owner)).toAccept([{ kind: 'feedback tester removed', payload: { staffId: testerId } }]);
    expect(on([]).when(remove, owner)).toRefuse('not a tester');
  });
});

describe('who sees the toolkit', () => {
  const staffId = testerId;
  it('every staff member in local and staging, unless off', () => {
    for (const environment of ['local', 'staging'] as const) {
      expect(toolkitShows({ environment, mode: 'environment', testers: [], staffId })).toBe(true);
      expect(toolkitShows({ environment, mode: 'off', testers: [staffId], staffId })).toBe(false);
    }
  });

  it('nobody in production and test by default; testers once the group turns it on for them', () => {
    for (const environment of ['production', 'test'] as const) {
      expect(toolkitShows({ environment, mode: 'environment', testers: [staffId], staffId })).toBe(false);
      expect(toolkitShows({ environment, mode: 'testers', testers: [], staffId })).toBe(false);
      expect(toolkitShows({ environment, mode: 'testers', testers: [staffId], staffId })).toBe(true);
      expect(toolkitShows({ environment, mode: 'off', testers: [staffId], staffId })).toBe(false);
    }
  });
});

describe('what the toolkit records', () => {
  it('keeps only the safe query keys of a path, and no fragment', () => {
    expect(cleanPath('/join/g1?c=ABCDEFGHJK&tab=vouchers&phone=0123456789#top')).toBe('/join/g1?tab=vouchers');
    expect(cleanPath('/m/g1?d=0192a1b2-0000-7000-8000-000000000001')).toBe('/m/g1');
  });

  it('takes out emails and long digit runs, collapses spaces and cuts to size', () => {
    expect(scrub('Failed for ali@example.com at +60 12-345 6789 code 123456')).toBe('Failed for [email] at [number] code [number]');
    expect(scrub('Order 42   of\n3')).toBe('Order 42 of 3');
    expect(scrub('x'.repeat(400)).length).toBe(300);
  });
});
