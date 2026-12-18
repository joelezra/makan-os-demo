import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Unanswered, siteIssuer } from '../site/cloud.ts';
import type { probe } from './probe-feature.ts';

let sent: { readonly path: string; readonly commandId: string; readonly body: unknown }[] = [];
let answers: (object | null)[] = [];

beforeEach(() => {
  sent = [];
  answers = [];
  vi.useFakeTimers();
  vi.stubGlobal('fetch', (path: string, init: RequestInit) => {
    sent.push({ path, commandId: new Headers(init.headers).get('command-id') ?? '', body: JSON.parse(init.body as string) });
    const answer = answers.shift();
    return answer === null || answer === undefined ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve(Response.json({ result: answer }));
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('siteIssuer', () => {
  const issuer = siteIssuer<typeof probe>('probe');

  it("sends the bearer code in the field the manifest names, beside the command's body, under the command id", async () => {
    answers.push({ outcome: 'refused', refusal: 'already muted', detail: {} });
    const answer = await issuer.issue('g1', 'mute reminders', { memberId: 'm1', channel: 'sms' } as never, 'c1', { bearer: { field: 'dinerKey', code: 'ABCDEFGH12' } });
    expect(answer).toEqual({ outcome: 'refused', refusal: 'already muted', detail: {} });
    expect(sent).toEqual([{ path: '/api/g/g1/probe/mute-reminders', commandId: 'c1', body: { memberId: 'm1', channel: 'sms', dinerKey: 'ABCDEFGH12' } }]);
  });

  it('sends the body alone without a bearer code', async () => {
    answers.push({ outcome: 'accepted', events: [] });
    await issuer.issue('g1', 'mute reminders', { memberId: 'm1', channel: 'sms' } as never, 'c2');
    expect(sent[0]?.body).toEqual({ memberId: 'm1', channel: 'sms' });
  });

  it('resolves Unanswered, never throws it, once the retry window passes', async () => {
    const answer = issuer.issue('g1', 'mute reminders', { memberId: 'm1', channel: 'sms' } as never, 'c3');
    await vi.runAllTimersAsync();
    expect(await answer).toBeInstanceOf(Unanswered);
  });
});
