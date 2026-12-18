import { describe, expect, it } from 'vitest';
import { ledgerContract, SAMPLE_BATCH } from '../../port/tests/contract.ts';
import { adapters, importFileAdapter } from '../index.ts';

ledgerContract('import-file adapter', () => {
  const held = new Map<string, readonly string[]>();
  const file = importFileAdapter();
  return {
    adapter: {
      async deliver(batch, key) {
        const delivery = await file.deliver(batch, key);
        if (delivery.status === 'file made') held.set(key, delivery.documentNumbers);
        return delivery;
      },
    },
    plays: ['file-made'],
    arm: () => undefined,
    held: () => [...held.values()].flat(),
  };
});

describe('ledger adapters: settings', () => {
  it('import-file needs nothing and is the default outside local and test', () => {
    expect(adapters.outsideDev).toBe('import-file');
    expect(adapters.real['import-file']?.fromEnv({})).toMatchObject({ ok: true });
  });

  it('off answers not configured', async () => {
    const off = adapters.real['off']?.fromEnv({});
    expect(off?.ok === true ? await off.adapter.deliver(SAMPLE_BATCH, 'e1') : undefined).toEqual({ status: 'not delivered', reason: 'not configured' });
  });
});
