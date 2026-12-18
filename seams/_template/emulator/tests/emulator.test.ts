import { describe, expect, it } from 'vitest';
import { templateContract } from '../../port/tests/contract.ts';
import { emulator, templateEmulator } from '../index.ts';

templateContract('the emulator', () => {
  const device = templateEmulator();
  return { adapter: device, arm: (scenario) => { device.arm(scenario); }, done: () => device.observed().map((done) => done.key) };
});

describe('the emulator', () => {
  it('refuses a scenario the port does not declare', () => {
    expect(() => {
      templateEmulator().arm('jammed' as never);
    }).toThrow("no script for 'jammed'");
  });

  it('continues from its state, and reset clears it', async () => {
    const first = templateEmulator();
    await first.send({ text: 'a' }, 'kept');
    first.arm('busy');
    const again = templateEmulator(emulator.state(first));
    expect(again.state()).toEqual({ scenario: 'busy', done: ['kept'] });
    again.reset();
    expect(again.state()).toEqual({ scenario: 'done', done: [] });
  });
});
