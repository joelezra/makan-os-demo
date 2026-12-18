import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ScannerAdapter } from '../../port/index.ts';
import { device } from '../index.ts';

const PASS = 'aB3dE5fG7hJ9kL1mN3pQ5rS7tU9v4318';

type Holder = { expo?: { modules?: Record<string, unknown> } };

/** The station Android build's key catcher (MakanKeyWedge, packages/hardware-android) as a test plays it. */
function nativeKeyCatcher() {
  const listeners = new Set<(event: { readonly text: string }) => void>();
  let starts = 0;
  const module = {
    start() {
      starts += 1;
    },
    addListener(_event: 'onKeys', listener: (event: { readonly text: string }) => void) {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    },
  };
  (globalThis as Holder).expo = { modules: { MakanKeyWedge: module } };
  return {
    starts: () => starts,
    type: (text: string) => {
      for (const listener of listeners) listener({ text });
    },
  };
}

function build(): ScannerAdapter {
  const built = device.real['key-wedge']?.fromEnv({});
  if (built?.ok !== true) throw new Error('key-wedge did not build');
  return built.adapter;
}

afterEach(() => {
  delete (globalThis as Holder).expo;
});

describe('key-wedge on the station Android build (a native key catcher, no text field)', () => {
  it('reads the keys the native catcher hands it, and asks the kit for no input to type into', () => {
    const catcher = nativeKeyCatcher();
    const scanner = build();
    const seen: string[] = [];
    scanner.watch((code) => seen.push(code));
    catcher.type(`${PASS}\n`);
    expect(seen).toEqual([PASS]);
    expect('keys' in scanner).toBe(false);
    expect(catcher.starts()).toBe(1);
  });
});

describe('key-wedge never logs a scanned code (a member pass is a credential)', () => {
  it('a scan read, refused or cut short writes nothing to the console', () => {
    const logged = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => undefined));
    const catcher = nativeKeyCatcher();
    const scanner = build();
    scanner.watch(() => undefined);
    catcher.type(`${PASS}\n`);
    catcher.type('https://member.kampongmalamy.com/join/x\n');
    catcher.type(PASS.slice(0, 9));
    for (const spy of logged) expect(spy).not.toHaveBeenCalled();
  });
});

describe('key-wedge with no native catcher (a laptop browser)', () => {
  it('takes its keys from the kit, so the kit draws its hidden input', () => {
    const scanner = build();
    expect('keys' in scanner).toBe(true);
  });
});
