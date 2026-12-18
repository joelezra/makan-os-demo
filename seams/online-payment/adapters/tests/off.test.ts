import { describe, expect, it } from 'vitest';
import { sen } from '@makan/contracts';
import { adapters } from '../index.ts';

const off = () => {
  const built = adapters.real['off']?.fromEnv({ MAKAN_ENV: 'production' });
  if (built?.ok !== true) throw new Error('off did not build');
  return built.adapter;
};

describe('online payment off', () => {
  it('builds from no settings, and is the adapter a staging or live cloud runs when none is named', () => {
    expect(adapters.real['off']?.fromEnv({})).toMatchObject({ ok: true });
    expect(adapters.outsideDev).toBe('off');
  });

  it('opens no checkout: it answers online payment off, every time, and takes no money', async () => {
    const adapter = off();
    const request = { paymentId: 'sp-1', amount: sen(2_350), idempotencyKey: 'k-0001' };
    expect(await adapter.open(request)).toEqual({ status: 'online payment off' });
    expect(await adapter.open(request)).toEqual({ status: 'online payment off' });
    expect(adapter.railBrand).toBe('off');
  });

  it("skips the port's contract, whose every case but the rail's id opens a checkout first: with none opened there is nothing to resolve, capture, release or refund, and no webhook it signs", async () => {
    const adapter = off();
    expect(adapter.railBrand).toMatch(/^[a-z][a-z0-9.-]{0,31}$/);
    expect(await adapter.resolve('any-ref')).toEqual({ status: 'unresolved' });
    expect(await adapter.capture({ railRef: 'any-ref', amount: sen(100), idempotencyKey: 'k' })).toEqual({ status: 'unresolved' });
    expect(await adapter.release({ railRef: 'any-ref', idempotencyKey: 'k' })).toEqual({ status: 'unresolved' });
    expect(await adapter.refund({ railRef: 'any-ref', amount: sen(100), idempotencyKey: 'k' })).toEqual({ status: 'refused' });
    expect(adapter.hear({ headers: { get: () => null }, rawBody: '{}' })).toBeNull();
  });
});
