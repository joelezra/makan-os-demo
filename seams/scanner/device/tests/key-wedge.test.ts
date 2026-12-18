import { describe, expect, it } from 'vitest';
import { scannerContract } from '../../port/tests/contract.ts';
import { KEY_GAP_MS } from '../../port/index.ts';
import { keyWedgeScanner } from '../key-wedge.ts';

const PASS = 'aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY';
const JOIN_URL = 'https://member.kampongmalamy.com/join/0192a1b2-0000-7000-8000-00000000e001?s=km-rm10';

/** A key-wedge scanner on a clock the test moves, with what its watchers got. */
function wedge() {
  let at = 1_000;
  const scanner = keyWedgeScanner({ now: () => at });
  const seen: string[] = [];
  const stop = scanner.watch((code) => seen.push(code));
  return {
    scanner,
    seen,
    stop,
    after: (ms: number) => {
      at += ms;
    },
    /** One character at a time, a few ms apart, as the iMin's service types them. */
    type: (text: string) => {
      for (const key of text) {
        at += 8;
        scanner.keys(key);
      }
    },
  };
}

describe('key-wedge scanner (the iMin Crane 1 types what it reads, then Enter)', () => {
  it('a member QR typed key by key, then Enter, reaches the watchers once, as typed', () => {
    const { seen, type } = wedge();
    type(`${PASS}\n`);
    expect(seen).toEqual([PASS]);
  });

  it('keys that arrive in runs (the input hands several at once) read the same', () => {
    const { scanner, seen } = wedge();
    scanner.keys(PASS.slice(0, 10));
    scanner.keys(PASS.slice(10));
    scanner.keys('\n');
    expect(seen).toEqual([PASS]);
  });

  it('Enter as CR LF ends one scan, not two', () => {
    const { seen, type } = wedge();
    type(`${JOIN_URL}\r\n`);
    expect(seen).toEqual([JOIN_URL]);
  });

  it('a partial scan that stops for longer than the key gap is dropped, so a stray key never sticks to the next scan', () => {
    const { seen, type, after } = wedge();
    type('x7');
    after(KEY_GAP_MS + 1);
    type(`${PASS}\n`);
    expect(seen).toEqual([PASS]);
  });

  it('an Enter that comes long after its keys reads nothing', () => {
    const { seen, type, after } = wedge();
    type(PASS);
    after(KEY_GAP_MS + 1);
    type('\n');
    expect(seen).toEqual([]);
  });

  it('two scans fast are two reads', () => {
    const { seen, type } = wedge();
    type(`${PASS}\n`);
    type(`${PASS}\n`);
    expect(seen).toEqual([PASS, PASS]);
  });

  it('Enter alone, or blanks around a code, read nothing extra', () => {
    const { seen, type } = wedge();
    type('\n');
    type(`  ${PASS} \n`);
    expect(seen).toEqual([PASS]);
  });

  it('keys while no screen watches are dropped, and do not leak into the next scan after a pause', () => {
    const { scanner, seen, stop, type, after } = wedge();
    stop();
    type('ab');
    const later: string[] = [];
    scanner.watch((code) => later.push(code));
    after(KEY_GAP_MS + 1);
    type(`${PASS}\n`);
    expect(seen).toEqual([]);
    expect(later).toEqual([PASS]);
  });

  it('a scan with no Enter yet reads nothing', () => {
    const { seen, type } = wedge();
    type(PASS);
    expect(seen).toEqual([]);
  });

  it('answers connected: the iMin service types into the app, and this adapter does not ask it whether the reader is attached', async () => {
    const { scanner } = wedge();
    expect(await scanner.probe()).toBe('connected');
  });
});

scannerContract('key-wedge (the iMin Crane 1 path)', (now) => {
  const scanner = keyWedgeScanner({ now });
  return {
    adapter: scanner,
    type: (text) => {
      scanner.keys(text);
    },
  };
});
