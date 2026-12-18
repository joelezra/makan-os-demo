import { describe, expect, it } from 'vitest';
import { templateContract } from '../../port/tests/contract.ts';
import { template } from '../../port/index.ts';
import { device } from '../index.ts';
import { templateOn, type TemplateLine } from '../line.ts';

/** A line that answers as the armed scenario says, and records what reached the device. */
function fakeLine(): { readonly line: TemplateLine; arm(scenario: 'done' | 'busy' | 'offline'): void; readonly written: string[] } {
  let scenario: 'done' | 'busy' | 'offline' = 'done';
  const written: string[] = [];
  return {
    line: {
      write: (text) => {
        if (scenario === 'busy') return Promise.resolve('busy');
        written.push(text);
        return Promise.resolve('ok');
      },
      connected: () => scenario !== 'offline',
    },
    arm: (armed) => {
      scenario = armed;
    },
    written,
  };
}

templateContract('the line device adapter', () => {
  const fake = fakeLine();
  const keys: string[] = [];
  const adapter = templateOn(fake.line);
  return {
    adapter: {
      send: async (request, key) => {
        const before = fake.written.length;
        const outcome = await adapter.send(request, key);
        if (fake.written.length > before) keys.push(key);
        return outcome;
      },
      probe: () => adapter.probe(),
    },
    arm: (scenario) => {
      fake.arm(scenario);
    },
    done: () => keys,
  };
});

describe('the device part', () => {
  const line = device.real['line'];
  if (line === undefined) throw new Error('the device part offers line');

  it('names the setting it needs', () => {
    expect(line.fromEnv({})).toEqual({ ok: false, problems: ['needs TEMPLATE_ADDRESS'] });
  });

  it('off the station Android build its hardware is not here: a problem, never an adapter', () => {
    expect(line.fromEnv({ TEMPLATE_ADDRESS: 'usb:1' })).toEqual({ ok: false, problems: [`the ${template.name} runs line, which needs the station Android build`] });
  });
});
