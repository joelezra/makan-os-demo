import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RETRY_FOR_MS, Unanswered, type Shown } from '../api.ts';
import { freshSend } from '../fresh.ts';

interface Item {
  readonly itemId: string;
  readonly price: number;
  readonly spice: boolean;
}

let sent: { readonly commandId: string; readonly body: unknown }[] = [];
let answers: (object | null)[] = [];

beforeEach(() => {
  sent = [];
  answers = [];
  vi.useFakeTimers();
  vi.stubGlobal('fetch', (_path: string, init: RequestInit) => {
    sent.push({ commandId: new Headers(init.headers).get('command-id') ?? '', body: JSON.parse(init.body as string) });
    const answer = answers.shift();
    return answer === null || answer === undefined ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve(Response.json({ result: answer }));
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const rows = (...items: readonly Item[]) => (): Promise<Shown<Item>> => Promise.resolve({ outcome: 'rows', rows: items });
const withSpice = (spice: boolean) => (items: readonly Item[]) => {
  const now = items.find((item) => item.itemId === 'i1');
  return now === undefined ? { stop: 'gone' as const } : { send: { ...now, spice } };
};

async function unansweredPastRetryWindow(send: Promise<unknown>): Promise<unknown> {
  const caught = send.catch((error: unknown) => error);
  await vi.advanceTimersByTimeAsync(RETRY_FOR_MS + 1_000);
  return caught;
}

describe('freshSend', () => {
  it('builds the body from the rows read just before sending, not from what the page loaded', async () => {
    const send = freshSend('g1', 'till', 'set-dish');
    answers = [{ outcome: 'accepted', events: [] }];
    const answer = await send(rows({ itemId: 'i1', price: 1290, spice: false }), withSpice(true));
    expect(answer.outcome).toBe('accepted');
    expect(sent.map((one) => one.body)).toEqual([{ itemId: 'i1', price: 1290, spice: true }]);
  });

  it('sends nothing when the fresh rows say stop, and answers the stop', async () => {
    const send = freshSend('g1', 'till', 'set-dish');
    expect(await send(rows(), withSpice(true))).toEqual({ outcome: 'stopped', stop: 'gone' });
    expect(sent).toEqual([]);
  });

  it('answers the read when it gives no rows, and sends nothing', async () => {
    const send = freshSend('g1', 'till', 'change-till-settings');
    const signedOut = { outcome: 'unauthenticated', refusal: 'no session' } as const;
    expect(await send(() => Promise.resolve(signedOut), withSpice(true))).toEqual(signedOut);
    expect(sent).toEqual([]);
  });

  it('never sends the old body of a lost send: a change made since it was lost goes out with the ask, under a new command id', async () => {
    const send = freshSend('g1', 'till', 'set-dish');
    answers = Array.from({ length: 20 }, () => null);
    await unansweredPastRetryWindow(send(rows({ itemId: 'i1', price: 1290, spice: false }), withSpice(true)));
    const first = sent[0];
    answers = [{ outcome: 'accepted', events: [] }];
    sent = [];
    const priceChangedSince = rows({ itemId: 'i1', price: 1490, spice: false });
    await send(priceChangedSince, withSpice(true));
    expect(sent.map((one) => one.body)).toEqual([{ itemId: 'i1', price: 1490, spice: true }]);
    expect(sent[0]?.commandId).not.toBe(first?.commandId);
  });

  it('writes again when a lost send landed, the value was set back elsewhere, and the same tap comes again: it is not answered as the lost one', async () => {
    const runtimeReceiptByCommandId = new Set<string>();
    const written: unknown[] = [];
    let answering = false;
    vi.stubGlobal('fetch', (_path: string, init: RequestInit) => {
      const commandId = new Headers(init.headers).get('command-id') ?? '';
      const body: unknown = JSON.parse(init.body as string);
      sent.push({ commandId, body });
      if (!runtimeReceiptByCommandId.has(commandId)) {
        runtimeReceiptByCommandId.add(commandId);
        written.push(body);
      }
      return answering ? Promise.resolve(Response.json({ result: { outcome: 'accepted', events: [] } })) : Promise.reject(new TypeError('Failed to fetch'));
    });
    const send = freshSend('g1', 'till', 'set-dish');
    expect(await unansweredPastRetryWindow(send(rows({ itemId: 'i1', price: 1290, spice: false }), withSpice(true)))).toBeInstanceOf(Unanswered);
    expect(written).toEqual([{ itemId: 'i1', price: 1290, spice: true }]);
    answering = true;
    const spiceSetBackElsewhere = rows({ itemId: 'i1', price: 1290, spice: false });
    const answer = await send(spiceSetBackElsewhere, withSpice(true));
    expect(answer.outcome).toBe('accepted');
    expect(written).toEqual([
      { itemId: 'i1', price: 1290, spice: true },
      { itemId: 'i1', price: 1290, spice: true },
    ]);
  });

  it('sends every call under its own command id, the body as built, an equal body included', async () => {
    const send = freshSend('g1', 'till', 'set-dish');
    answers = [{ outcome: 'accepted', events: [] }, { outcome: 'accepted', events: [] }];
    await send(rows({ itemId: 'i1', price: 1290, spice: false }), withSpice(true));
    await send(rows({ itemId: 'i1', price: 1290, spice: false }), (items) => ({ send: { spice: true, price: items[0]?.price, itemId: 'i1' } }));
    expect(sent.map((one) => one.body)).toEqual([
      { itemId: 'i1', price: 1290, spice: true },
      { itemId: 'i1', price: 1290, spice: true },
    ]);
    expect(new Set(sent.map((one) => one.commandId)).size).toBe(2);
  });
});
