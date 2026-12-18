import { describe, expect, it } from 'vitest';
import { personaliseEmulator } from '../index.ts';

const request = { benefit: { kind: 'amount off', sen: 500 }, maxSen: 800, features: { 'days since last visit': 45, 'visits in 90 days': 4 } } as const;

describe('personalise emulator', () => {
  it('answers with the rule-based policy and records each call', async () => {
    const emulator = personaliseEmulator();
    expect(await emulator.choose(request)).toMatchObject({ benefit: { kind: 'amount off', sen: 800 }, reasons: ['lapsing regular'] });
    expect(emulator.observed()).toHaveLength(1);
  });

  it('policy-down fails every choice until re-armed, and the scenario survives a restore', async () => {
    const emulator = personaliseEmulator();
    emulator.arm('policy-down');
    await expect(emulator.choose(request)).rejects.toThrow(/down/);
    const restored = personaliseEmulator(emulator.state());
    await expect(restored.choose(request)).rejects.toThrow(/down/);
    restored.arm('rules');
    expect((await restored.choose(request)).reasons).toEqual(['lapsing regular']);
  });
});
