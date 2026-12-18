import { describe, expect, it } from 'vitest';
import { adapters } from '../index.ts';

describe('personalise adapters', () => {
  it('rules builds from no settings and answers with the rule-based policy', async () => {
    const built = adapters.real['rules']?.fromEnv({});
    expect(built).toMatchObject({ ok: true });
    if (built?.ok !== true) return;
    expect(await built.adapter.choose({ benefit: { kind: 'free grams', grams: 100 }, maxSen: 0, features: {} })).toMatchObject({ reasons: ['default offer'], policy: { name: 'rules' } });
  });
});
