import { describe, expect, it } from 'vitest';
import type { TEMPLATE_SCENARIOS, TemplateAdapter } from '../index.ts';

type Scenario = (typeof TEMPLATE_SCENARIOS)[number];

/** An adapter under test, with the controls the contract needs; the emulator and each device adapter build one their own way. */
export interface TemplateUnderTest {
  readonly adapter: TemplateAdapter;
  /** Make the device answer as the scenario says, for every request that follows. */
  arm(scenario: Scenario): void;
  /** The keys of the requests the device carried out, oldest first. */
  done(): readonly string[];
}

/**
 * The port's contract: the emulator (emulator/tests) and every device
 * adapter (device/tests) run these cases, so a recipe that passes on the
 * emulator holds on the device. The port's test entry (layout.json).
 */
export function templateContract(name: string, make: () => TemplateUnderTest): void {
  describe(`${name}: the port's contract`, () => {
    it('done: carries out each request once under its key, and a repeat answers done again', async () => {
      const subject = make();
      expect(await subject.adapter.send({ text: 'a' }, 'e1')).toBe('done');
      expect(await subject.adapter.send({ text: 'a' }, 'e1')).toBe('done');
      expect(await subject.adapter.send({ text: 'b' }, 'e2')).toBe('done');
      expect(subject.done()).toEqual(['e1', 'e2']);
    });

    it('busy and offline: carries out nothing and says why', async () => {
      const subject = make();
      subject.arm('busy');
      expect(await subject.adapter.send({ text: 'a' }, 'e1')).toBe('busy');
      subject.arm('offline');
      expect(await subject.adapter.send({ text: 'a' }, 'e2')).toBe('offline');
      expect(subject.done()).toEqual([]);
    });

    it('probe: connected unless offline', async () => {
      const subject = make();
      expect(await subject.adapter.probe()).toBe('connected');
      subject.arm('offline');
      expect(await subject.adapter.probe()).toBe('disconnected');
    });
  });
}
