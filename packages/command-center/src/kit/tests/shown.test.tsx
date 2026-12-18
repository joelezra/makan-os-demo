// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RETRY_FOR_MS } from '../api.ts';
import { Unanswered, currentStaff, issuer, reader, sayRefusal, signOut, useShown, type ShownState } from '../index.ts';
import { shownClient } from '../shown.ts';
import type { probe } from './probe-feature.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const reads = reader<typeof probe>('probe');
const sends = issuer<typeof probe>('probe');
const A = '0192a1b2-0000-7000-8000-0000000000a1';
const B = '0192a1b2-0000-7000-8000-0000000000b1';
const commandId = '0192a1b2-0000-7000-8000-0000000000c1';

interface Asked {
  readonly url: string;
  readonly method: string;
  readonly answer: (result: object) => Promise<void>;
  readonly reply: (body: object) => Promise<void>;
  readonly drop: () => Promise<void>;
}

function fakeCloud() {
  const asked: Asked[] = [];
  const sent = vi.fn(
      (url: string, init?: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          const settle = async (then: () => void) => {
            await act(async () => {
              then();
              await (vi.isFakeTimers() ? vi.advanceTimersByTimeAsync(0) : new Promise((done) => setTimeout(done, 0)));
            });
          };
          asked.push({
            url,
            method: init?.method ?? 'GET',
            answer: (result) =>
              settle(() => {
                resolve(new Response(JSON.stringify({ result }), { status: 200 }));
              }),
            reply: (body) =>
              settle(() => {
                resolve(new Response(JSON.stringify(body), { status: 200 }));
              }),
            drop: () =>
              settle(() => {
                reject(new TypeError('Failed to fetch'));
              }),
          });
        }),
  );
  vi.stubGlobal('fetch', sent);
  const reads = (projection: string) => asked.filter((one) => one.method === 'GET' && one.url.includes(`/show/${projection}`));
  return { asked, sent, reads, last: (projection: string) => reads(projection).at(-1) };
}

const rows = (...names: ('A' | 'B' | 'A again')[]) => ({ outcome: 'rows', rows: names.map((name) => ({ memberId: name === 'B' ? B : A, name })) });

interface Seen {
  readonly state: ShownState;
  readonly names: string;
}

let root: Root;
let host: HTMLElement;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function Diners({ group, memberId, seen, every, reread }: { readonly group: string; readonly memberId?: string; readonly seen: Seen[]; readonly every?: number; readonly reread?: { current: () => void } }) {
  const shown = useShown(reads, group, 'diners', memberId === undefined ? undefined : { memberId }, every === undefined ? undefined : { every });
  seen.push({ state: shown.state, names: shown.rows.map((row) => row.name).join(',') });
  if (reread !== undefined) reread.current = shown.reread;
  return null;
}

function Stamps({ group }: { readonly group: string }) {
  useShown(reads, group, 'stamps', { memberId: A });
  return null;
}

const render = async (node: React.ReactNode): Promise<void> => {
  await act(async () => {
    root.render(node);
    await Promise.resolve();
  });
};

describe('useShown', () => {
  it('reading, then rows; unauthenticated or not allowed is signed out; another answer is failed', async () => {
    const cloud = fakeCloud();
    const group = '0192a1b2-0000-7000-8000-000000000011';
    const one: Seen[] = [];
    const two: Seen[] = [];
    const three: Seen[] = [];
    await render(
      <>
        <Diners group={group} memberId={A} seen={one} />
        <Diners group={group} memberId={B} seen={two} />
        <Diners group={group} seen={three} />
      </>,
    );
    expect(one.at(-1)).toEqual({ state: 'reading', names: '' });
    const [a, b, all] = cloud.reads('diners');
    await a?.answer(rows('A'));
    await b?.answer({ outcome: 'unauthenticated', refusal: 'no session' });
    await all?.answer({ outcome: 'unknown projection', feature: 'probe', projection: 'diners' });
    expect(one.at(-1)).toEqual({ state: 'rows', names: 'A' });
    expect(two.at(-1)).toEqual({ state: 'signed out', names: '' });
    expect(three.at(-1)).toEqual({ state: 'failed', names: '' });
  });

  it('signed out leaves only by a new key: reread, every, focus and an accepted issue read nothing', async () => {
    vi.useFakeTimers();
    const cloud = fakeCloud();
    const group = '0192a1b2-0000-7000-8000-000000000012';
    const seen: Seen[] = [];
    const reread: { current: () => void } = { current: () => undefined };
    await render(<Diners group={group} memberId={A} seen={seen} every={5_000} reread={reread} />);
    await cloud.last('diners')?.answer({ outcome: 'not allowed', actorKind: 'staff' });
    expect(seen.at(-1)?.state).toBe('signed out');
    await act(async () => {
      reread.current();
      window.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(20_000);
    });
    const issuing = sends.issue(group, 'mute reminders', { memberId: A, channel: 'email' }, commandId, { rereads: ['diners'] });
    await cloud.asked.find((one) => one.method === 'POST')?.answer({ outcome: 'accepted', events: [] });
    await act(() => issuing);
    expect(cloud.reads('diners')).toHaveLength(1);
    expect(seen.at(-1)?.state).toBe('signed out');
    await render(<Diners group={group} memberId={B} seen={seen} every={5_000} reread={reread} />);
    expect(seen.at(-1)?.state).toBe('reading');
    expect(cloud.reads('diners')).toHaveLength(2);
  });

  it('a failed read is read again on reread, showing reading, then rows', async () => {
    const cloud = fakeCloud();
    const group = '0192a1b2-0000-7000-8000-000000000013';
    const seen: Seen[] = [];
    const reread: { current: () => void } = { current: () => undefined };
    await render(<Diners group={group} seen={seen} reread={reread} />);
    await cloud.last('diners')?.answer({ outcome: 'invalid', issues: [] });
    expect(seen.at(-1)?.state).toBe('failed');
    await act(async () => {
      reread.current();
      await Promise.resolve();
    });
    expect(seen.at(-1)?.state).toBe('reading');
    await cloud.last('diners')?.answer(rows('A'));
    expect(seen.at(-1)).toEqual({ state: 'rows', names: 'A' });
  });

  it('B6: an accepted issue with rereads [diners] re-reads each mounted diners read once; refused re-reads none', async () => {
    const cloud = fakeCloud();
    const group = '0192a1b2-0000-7000-8000-000000000014';
    const one: Seen[] = [];
    const two: Seen[] = [];
    await render(
      <>
        <Diners group={group} memberId={A} seen={one} />
        <Diners group={group} seen={two} />
        <Stamps group={group} />
      </>,
    );
    for (const read of [...cloud.reads('diners'), ...cloud.reads('stamps')]) await read.answer(rows('A'));
    expect(cloud.reads('diners')).toHaveLength(2);

    const refused = sends.issue(group, 'mute reminders', { memberId: A, channel: 'sms' }, commandId, { rereads: ['diners'] });
    await cloud.asked.filter((one) => one.method === 'POST').at(-1)?.answer({ outcome: 'refused', refusal: 'already muted' });
    await act(() => refused);
    expect(cloud.reads('diners')).toHaveLength(2);

    const accepted = sends.issue(group, 'mute reminders', { memberId: A, channel: 'email' }, commandId, { rereads: ['diners'] });
    await cloud.asked.filter((one) => one.method === 'POST').at(-1)?.answer({ outcome: 'accepted', events: [] });
    expect(cloud.reads('diners')).toHaveLength(4);
    expect(cloud.reads('stamps')).toHaveLength(1);
    for (const read of cloud.reads('diners').slice(2)) await read.answer(rows('A again'));
    await act(() => accepted);
    expect(one.at(-1)).toEqual({ state: 'rows', names: 'A again' });
    expect(two.at(-1)).toEqual({ state: 'rows', names: 'A again' });
    expect(cloud.reads('diners')).toHaveLength(4);
  });

  it('an accepted issue answered before the first read is read again by a fresh read', async () => {
    const cloud = fakeCloud();
    const group = '0192a1b2-0000-7000-8000-00000000001b';
    const seen: Seen[] = [];
    await render(<Diners group={group} seen={seen} />);
    const first = cloud.last('diners');
    const accepted = sends.issue(group, 'mute reminders', { memberId: A, channel: 'email' }, commandId, { rereads: ['diners'] });
    await cloud.asked.filter((one) => one.method === 'POST').at(-1)?.answer({ outcome: 'accepted', events: [] });
    expect(cloud.reads('diners')).toHaveLength(2);
    await first?.answer(rows('A'));
    expect(seen.at(-1)).toEqual({ state: 'reading', names: '' });
    await cloud.last('diners')?.answer(rows('A again'));
    await act(() => accepted);
    expect(seen.at(-1)).toEqual({ state: 'rows', names: 'A again' });
  });

  it("B7: moving from member A to B, A's late answer never shows (replays members.tsx:809)", async () => {
    const cloud = fakeCloud();
    const group = '0192a1b2-0000-7000-8000-000000000015';
    const seen: Seen[] = [];
    await render(<Diners group={group} memberId={A} seen={seen} />);
    const forA = cloud.last('diners');
    await render(<Diners group={group} memberId={B} seen={seen} />);
    expect(seen.at(-1)).toEqual({ state: 'reading', names: '' });
    await cloud.last('diners')?.answer(rows('B'));
    await forA?.answer(rows('A'));
    expect(seen.at(-1)).toEqual({ state: 'rows', names: 'B' });
    expect(seen.filter((one) => one.names.includes('A'))).toEqual([]);
  });

  it('B8: unmount mid-read sets nothing', async () => {
    const cloud = fakeCloud();
    const errors = vi.spyOn(console, 'error');
    const group = '0192a1b2-0000-7000-8000-000000000016';
    const seen: Seen[] = [];
    await render(<Diners group={group} memberId={A} seen={seen} />);
    const drawn = seen.length;
    await render(null);
    await cloud.last('diners')?.answer(rows('A'));
    expect(seen).toHaveLength(drawn);
    expect(errors).not.toHaveBeenCalled();
  });

  it('B8: every 5000 sends no read while hidden, one on showing', async () => {
    vi.useFakeTimers();
    const cloud = fakeCloud();
    const group = '0192a1b2-0000-7000-8000-000000000017';
    const seen: Seen[] = [];
    await render(<Diners group={group} seen={seen} every={5_000} />);
    await cloud.last('diners')?.answer(rows('A'));
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(cloud.reads('diners')).toHaveLength(2);
    await cloud.last('diners')?.answer(rows('A'));

    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(cloud.reads('diners')).toHaveLength(2);

    visibility.mockReturnValue('visible');
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(cloud.reads('diners')).toHaveLength(3);
    expect(seen.at(-1)).toEqual({ state: 'rows', names: 'A' });
  });

  it('F4: a failed reread after an accepted issue shows failed with rows kept (replays revoke.tsx:65)', async () => {
    const cloud = fakeCloud();
    const group = '0192a1b2-0000-7000-8000-000000000018';
    const seen: Seen[] = [];
    await render(<Diners group={group} memberId={A} seen={seen} />);
    await cloud.last('diners')?.answer(rows('A'));
    const accepted = sends.issue(group, 'mute reminders', { memberId: A, channel: 'email' }, commandId, { rereads: ['diners'] });
    await cloud.asked.filter((one) => one.method === 'POST').at(-1)?.answer({ outcome: 'accepted', events: [] });
    expect(seen.at(-1)).toEqual({ state: 'rows', names: 'A' });
    await cloud.last('diners')?.answer({ outcome: 'invalid', issues: [] });
    const answer = await act(() => accepted);
    expect(answer).toMatchObject({ outcome: 'accepted' });
    expect(seen.at(-1)).toEqual({ state: 'failed', names: 'A' });
  });

  it('a session that ends empties every read: rows one person read are held for no one, though the page stays mounted', async () => {
    const cloud = fakeCloud();
    const group = '0192a1b2-0000-7000-8000-00000000001c';
    const seen: Seen[] = [];
    const signingIn = currentStaff();
    await cloud.asked.at(-1)?.reply({ staff: { staffId: 's', email: 'owner@example.com', groupId: group, role: 'owner', environment: 'local', commands: [], lists: ['probe/diners'] } });
    await act(() => signingIn);
    await render(<Diners group={group} memberId={A} seen={seen} />);
    await cloud.last('diners')?.answer(rows('A'));
    expect(seen.at(-1)).toEqual({ state: 'rows', names: 'A' });

    const leaving = signOut();
    await cloud.asked.at(-1)?.reply({});
    await act(() => leaving);
    const held = shownClient.getQueriesData<unknown[]>({ queryKey: ['show'] }).flatMap(([, data]) => data ?? []);
    expect(held).toEqual([]);
    expect(seen.at(-1)).toEqual({ state: 'reading', names: '' });
    await cloud.last('diners')?.answer({ outcome: 'unauthenticated', refusal: 'no session' });
    expect(seen.at(-1)).toEqual({ state: 'signed out', names: '' });
    expect(seen.filter((one) => one.state !== 'rows' && one.names !== '')).toEqual([]);
  });
});

describe('issuer', () => {
  it('F5: an issue unanswered in RETRY_FOR_MS resolves Unanswered and rereads nothing', async () => {
    vi.useFakeTimers();
    const cloud = fakeCloud();
    const group = '0192a1b2-0000-7000-8000-000000000019';
    const seen: Seen[] = [];
    await render(<Diners group={group} seen={seen} />);
    await cloud.last('diners')?.answer(rows('A'));
    let settled: unknown = 'pending';
    void sends.issue(group, 'mute reminders', { memberId: A, channel: 'email' }, commandId, { rereads: ['diners'] }).then((answer) => (settled = answer));
    for (let waited = 0; waited <= RETRY_FOR_MS + 10_000; waited += 500) {
      const sent = cloud.asked.filter((one) => one.method === 'POST');
      await sent.at(-1)?.drop();
      await act(() => vi.advanceTimersByTimeAsync(500));
    }
    expect(settled).toBeInstanceOf(Unanswered);
    expect((settled as Unanswered).why).toBe('no connection');
    expect(new Set(cloud.asked.filter((one) => one.method === 'POST').map((one) => one.url)).size).toBe(1);
    expect(cloud.reads('diners')).toHaveLength(1);
    expect(seen.at(-1)).toEqual({ state: 'rows', names: 'A' });
  });

  it('F6: an issue settles on the command\'s answer; a reread that never answers leaves it settled and the read where the States table puts it', async () => {
    const cloud = fakeCloud();
    const group = '0192a1b2-0000-7000-8000-00000000001d';
    const seen: Seen[] = [];
    await render(<Diners group={group} memberId={A} seen={seen} />);
    await cloud.last('diners')?.answer(rows('A'));
    let settled: unknown = 'pending';
    void sends.issue(group, 'mute reminders', { memberId: A, channel: 'email' }, commandId, { rereads: ['diners'] }).then((answer) => (settled = answer));
    await cloud.asked.filter((one) => one.method === 'POST').at(-1)?.answer({ outcome: 'accepted', events: [] });
    await act(async () => {
      await Promise.resolve();
    });
    expect(cloud.reads('diners')).toHaveLength(2);
    expect(settled).toMatchObject({ outcome: 'accepted' });
    expect(seen.at(-1)).toEqual({ state: 'rows', names: 'A' });
    await cloud.last('diners')?.answer({ outcome: 'invalid', issues: [] });
    expect(seen.at(-1)).toEqual({ state: 'failed', names: 'A' });
  });

  it('B14: a refusal the runtime sends for any command reaches the page as sent, and the kit says it', async () => {
    const cloud = fakeCloud();
    const group = '0192a1b2-0000-7000-8000-00000000001e';
    for (const refusal of ['owner only', 'outside your outlets', 'decided at the station'] as const) {
      const issuing = sends.issue(group, 'mute reminders', { memberId: A, channel: 'email' }, commandId);
      await cloud.asked.at(-1)?.answer({ outcome: 'refused', refusal });
      const answer = await issuing;
      expect(answer).toMatchObject({ outcome: 'refused', refusal });
      if (answer instanceof Unanswered || answer.outcome !== 'refused' || answer.refusal === 'already muted' || answer.refusal === 'diner gone') throw new Error('not the runtime refusal');
      expect(sayRefusal(answer.refusal)).not.toBe('');
    }
    expect(new Set((['owner only', 'outside your outlets', 'decided at the station'] as const).map(sayRefusal)).size).toBe(3);
  });

  it('sends the command to its route, under the tap’s command id', async () => {
    const cloud = fakeCloud();
    const group = '0192a1b2-0000-7000-8000-00000000001a';
    const issuing = sends.issue(group, 'mute reminders', { memberId: A, channel: 'email' }, commandId);
    const sent = cloud.asked.at(-1);
    expect(sent?.url).toBe(`/api/g/${group}/probe/mute-reminders`);
    await sent?.answer({ outcome: 'accepted', events: [] });
    expect(await issuing).toMatchObject({ outcome: 'accepted' });
    const headers = (cloud.sent.mock.calls.at(-1)?.[1]?.headers ?? {}) as Record<string, string>;
    expect(headers['command-id']).toBe(commandId);
  });

  it('canIssue and canList read the session by route and projection', () => {
    const staff = { staffId: 's', email: 'owner@example.com', groupId: 'g', role: 'owner', environment: 'local', commands: ['probe/mute-reminders'], lists: ['probe/diners'] } as const;
    expect(sends.canIssue(staff, 'mute reminders')).toBe(true);
    expect(sends.canIssue(null, 'mute reminders')).toBe(false);
    expect(reads.canList(staff, 'diners')).toBe(true);
    expect(reads.canList(staff, 'stamps')).toBe(false);
  });
});
