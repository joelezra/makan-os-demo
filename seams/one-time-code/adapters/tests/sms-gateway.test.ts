import { describe, expect, it } from 'vitest';
import { Phone, personal } from '@makan/contracts';
import { genericJsonGateway, smsGatewayAdapter } from '../sms-gateway.ts';

/**
 * The SMS adapter against a fake gateway (an injected `fetch`): what it sends,
 * how it reads the answer, its dedupe window, and that a slow gateway is a
 * failed delivery rather than a hang, through the generic JSON vendor. iSMS
 * has its own test (isms.test.ts).
 */
const to = personal(Phone).parse('+60123456789');

function fakeGateway(answer: (call: number) => Response | Promise<Response> | 'throw') {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    calls.push({ url: url instanceof Request ? url.url : url.toString(), init: init ?? {} });
    const answered = answer(calls.length);
    return answered === 'throw' ? Promise.reject(new TypeError('fetch failed')) : Promise.resolve(answered);
  };
  return { calls, fetch };
}

const jsonGateway = {
  endpoint: new URL('https://sms.example/v1/messages'),
  apiKey: 'key-1',
  senderId: 'NGJ',
};

const config = (fetch: typeof globalThis.fetch, timeoutMs = 1_000) => ({
  template: (code: string) => `Your NGJ code is ${code}`,
  vendor: genericJsonGateway({ ...jsonGateway, fetch, timeoutMs }),
});

describe('SMS gateway adapter', () => {
  it('posts the message with a fresh six-digit code and answers sent with that code', async () => {
    const gateway = fakeGateway(() => new Response('{}', { status: 202 }));
    const delivery = await smsGatewayAdapter(config(gateway.fetch)).send({ to, channel: 'sms', idempotencyKey: 'e1' });
    expect(delivery.status).toBe('sent');
    const code = delivery.status === 'sent' ? delivery.code : '';
    expect(code).toMatch(/^\d{6}$/);
    expect(gateway.calls).toHaveLength(1);
    const [call] = gateway.calls;
    expect(call?.url).toBe('https://sms.example/v1/messages');
    expect(call?.init.method).toBe('POST');
    expect(new Headers(call?.init.headers).get('authorization')).toBe('Bearer key-1');
    expect(JSON.parse(call?.init.body as string)).toEqual({ to: '+60123456789', from: 'NGJ', message: `Your NGJ code is ${code}`, reference: 'e1' });
  });

  it('a repeated idempotency key within the window answers the same code without a second send', async () => {
    const gateway = fakeGateway(() => new Response('{}', { status: 200 }));
    const adapter = smsGatewayAdapter(config(gateway.fetch));
    const first = await adapter.send({ to, channel: 'sms', idempotencyKey: 'e1' });
    expect(await adapter.send({ to, channel: 'sms', idempotencyKey: 'e1' })).toEqual(first);
    expect(gateway.calls).toHaveLength(1);
    await adapter.send({ to, channel: 'sms', idempotencyKey: 'e2' });
    expect(gateway.calls).toHaveLength(2);
  });

  it('reads a rejected number, a gateway error, a network failure and a timeout as not delivered; a failure is not remembered', async () => {
    const statuses = [400, 503];
    const gateway = fakeGateway((call) => (call <= statuses.length ? new Response('{}', { status: statuses[call - 1] ?? 500 }) : 'throw'));
    const adapter = smsGatewayAdapter(config(gateway.fetch));
    expect(await adapter.send({ to, channel: 'sms', idempotencyKey: 'e1' })).toEqual({ status: 'not delivered', reason: 'number rejected' });
    expect(await adapter.send({ to, channel: 'sms', idempotencyKey: 'e1' })).toEqual({ status: 'not delivered', reason: 'gateway down' });
    expect(await adapter.send({ to, channel: 'sms', idempotencyKey: 'e1' })).toEqual({ status: 'not delivered', reason: 'gateway down' });

    const slow = fakeGateway(() => new Promise<Response>(() => undefined));
    const hanging = (url: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        void slow.fetch(url, init);
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('aborted', 'AbortError'));
        });
      });
    expect(await smsGatewayAdapter(config(hanging, 20)).send({ to, channel: 'sms', idempotencyKey: 'e1' })).toEqual({
      status: 'not delivered',
      reason: 'gateway down',
    });
  });

  it('a WhatsApp request is not this adapter\'s channel', async () => {
    const gateway = fakeGateway(() => new Response('{}', { status: 200 }));
    expect(await smsGatewayAdapter(config(gateway.fetch)).send({ to, channel: 'whatsapp', idempotencyKey: 'e1' })).toEqual({
      status: 'not delivered',
      reason: 'channel not configured',
    });
    expect(gateway.calls).toHaveLength(0);
  });
});
