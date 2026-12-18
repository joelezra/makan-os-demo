import { describe, expect, it } from 'vitest';
import { scannerContract } from '../../port/tests/contract.ts';
import { scannerEmulator } from '../index.ts';

describe('scanner emulator', () => {
  it('hands each scanned code to every watcher', async () => {
    const scanner = scannerEmulator();
    const seen: string[] = [];
    scanner.watch((code) => seen.push(code));
    scanner.scan('KM-PASS-1');
    expect(seen).toEqual(['KM-PASS-1']);
    expect(scanner.observed()).toEqual([{ code: 'KM-PASS-1' }]);
    expect(await scanner.probe()).toBe('connected');
  });

  it('unreadable (a QR on a dim phone, recorded on the iMin): nothing arrives, and the reader still answers connected', async () => {
    const scanner = scannerEmulator();
    const seen: string[] = [];
    scanner.watch((code) => seen.push(code));
    scanner.arm('unreadable');
    scanner.scan('KM-PASS-1');
    expect(seen).toEqual([]);
    expect(await scanner.probe()).toBe('connected');
    scanner.arm('scan');
    scanner.scan('KM-PASS-2');
    expect(seen).toEqual(['KM-PASS-2']);
  });

  it('a recorded scan typed key by key reads nothing while unreadable or with no scanner', () => {
    const scanner = scannerEmulator();
    const seen: string[] = [];
    scanner.watch((code) => seen.push(code));
    for (const armed of ['unreadable', 'no-scanner'] as const) {
      scanner.arm(armed);
      scanner.type('KM-PASS-1\n');
    }
    expect(seen).toEqual([]);
    expect(scanner.observed()).toEqual([]);
    scanner.arm('scan');
    scanner.type('KM-PASS-2\n');
    expect(seen).toEqual(['KM-PASS-2']);
  });

  it('an Enter that comes once the reader is unreadable or gone reads nothing of the keys before it', () => {
    for (const armed of ['unreadable', 'no-scanner'] as const) {
      const scanner = scannerEmulator();
      const seen: string[] = [];
      scanner.watch((code) => seen.push(code));
      scanner.type('ABC');
      scanner.arm(armed);
      scanner.type('\n');
      expect(seen).toEqual([]);
      expect(scanner.observed()).toEqual([]);
    }
  });

  it('a scan while no one watches reaches no later watcher, and still shows as the last read (pos seam scanner read)', () => {
    const scanner = scannerEmulator();
    scanner.scan('KM-PASS-1');
    expect(scanner.observed()).toEqual([{ code: 'KM-PASS-1' }]);
    const seen: string[] = [];
    scanner.watch((code) => seen.push(code));
    scanner.scan('KM-PASS-2');
    expect(seen).toEqual(['KM-PASS-2']);
  });

  it('keys handed over in one run, whose watcher stops on its first code, read nothing after it', () => {
    const scanner = scannerEmulator();
    const seen: string[] = [];
    const stop = scanner.watch((code) => {
      seen.push(code);
      stop();
    });
    scanner.type('A\nB\n');
    expect(seen).toEqual(['A']);
    expect(scanner.observed()).toEqual([{ code: 'A' }]);
  });

  it('with no scanner, a scan reaches no one', async () => {
    const scanner = scannerEmulator();
    const seen: string[] = [];
    scanner.watch((code) => seen.push(code));
    scanner.arm('no-scanner');
    scanner.scan('KM-PASS-1');
    expect(seen).toEqual([]);
    expect(await scanner.probe()).toBe('disconnected');
    expect(scannerEmulator(scanner.state()).observed()).toEqual([]);
  });
});

scannerContract('scanner emulator', (now) => {
  const scanner = scannerEmulator(undefined, { now });
  return {
    adapter: scanner,
    type: (text) => {
      scanner.type(text);
    },
  };
});
