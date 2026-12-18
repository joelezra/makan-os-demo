import { describe, expect, it } from 'vitest';
import { outboundMessageContract, SAMPLE_ADDRESS } from '../../port/tests/contract.ts';
import { adapters } from '../index.ts';

const built = (name: string) => {
  const result = adapters.real[name]?.fromEnv({});
  if (result?.ok !== true) throw new Error(`${name} did not build`);
  return result.adapter;
};

outboundMessageContract('off adapter', () => ({ adapter: built('off'), plays: ['not-configured'], arm: () => undefined, sent: () => 0 }));

outboundMessageContract('staging adapter', () => {
  const staging = built('staging');
  let sent = 0;
  const keys = new Set<string>();
  return {
    adapter: {
      async sendInvitation(request) {
        const delivery = await staging.sendInvitation(request);
        if (delivery.status === 'sent' && !keys.has(request.idempotencyKey)) sent += 1;
        keys.add(request.idempotencyKey);
        return delivery;
      },
      async sendSignInLink(request) {
        const delivery = await staging.sendSignInLink(request);
        if (delivery.status === 'sent' && !keys.has(request.idempotencyKey)) sent += 1;
        keys.add(request.idempotencyKey);
        return delivery;
      },
      async sendOrderMessage(request) {
        const delivery = await staging.sendOrderMessage(request);
        if (delivery.status === 'sent' && !keys.has(request.idempotencyKey)) sent += 1;
        keys.add(request.idempotencyKey);
        return delivery;
      },
      async sendWhatsApp(request) {
        const delivery = await staging.sendWhatsApp(request);
        if (delivery.status === 'sent' && !keys.has(request.idempotencyKey)) sent += 1;
        keys.add(request.idempotencyKey);
        return delivery;
      },
    },
    plays: ['delivered'],
    arm: () => undefined,
    sent: () => sent,
  };
});

describe('outbound message adapters: settings', () => {
  it('off needs nothing and is the default outside local and test', () => {
    expect(adapters.outsideDev).toBe('off');
    expect(adapters.real['off']?.fromEnv({})).toMatchObject({ ok: true });
  });

  it('staging answers the same token to any address', async () => {
    expect(await built('staging').sendSignInLink({ to: SAMPLE_ADDRESS, path: '/p', idempotencyKey: 'a' })).toEqual({ status: 'sent', token: 'emulatorsignintoken0000000000000' });
  });
});
