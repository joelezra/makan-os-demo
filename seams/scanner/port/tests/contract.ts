import { describe, expect, it } from 'vitest';
import { KEY_GAP_MS, type ScannerAdapter } from '../index.ts';
import { IMIN_CRANE_1_SCANS, QUICKEST_REPEAT_MS, type RecordedScan } from './imin-crane-1.ts';

/** An adapter under test, with the way keys reach it; the emulator and each device adapter build one their own way. */
export interface ScannerUnderTest {
  readonly adapter: ScannerAdapter;
  /** Hand the adapter keys as iMin's service types them into the app (the key catcher's text, Enter as "\n"). */
  type(text: string): void;
}

/** Milliseconds on the test's clock, which only the contract moves; an adapter that times keys reads it. */
export type TestClock = () => number;

/** A recorded scan's keys, each at its recorded time after `startMs`. */
const keysOf = (scan: RecordedScan, startMs = 0) => scan.keys.map(([atMs, text]) => ({ at: startMs + atMs, text }));

/** Typed text one key at a time, 10 ms apart from `startMs`: a pace inside the recorded 2 to 25 ms. */
const spaced = (text: string, startMs: number) => Array.from(text, (key, index) => ({ at: startMs + index * 10, text: key }));

function recorded(name: string): RecordedScan {
  const scan = IMIN_CRANE_1_SCANS.find((each) => each.name === name);
  if (scan === undefined) throw new Error(`no recorded scan '${name}'`);
  return scan;
}

const firstKeyMs = (scan: RecordedScan) => scan.keys[0]?.[0] ?? 0;
/** The last key that types a character, before the Enter. */
const lastCharacterMs = (scan: RecordedScan) => scan.keys.at(-2)?.[0] ?? 0;

/** The longest pause between two keys inside one recorded scan, Enter included: the key gap must be longer, or a real code splits. */
const LONGEST_PAUSE_IN_A_CODE_MS = Math.max(...IMIN_CRANE_1_SCANS.flatMap((scan) => scan.keys.slice(1).map(([atMs], index) => atMs - (scan.keys[index]?.[0] ?? atMs))));

/**
 * The two recorded scans that come closest when the reader repeats as quick as
 * it can (QUICKEST_REPEAT_MS between reads): the one that ends latest after its
 * read, then the one that starts soonest. From the first's last character to
 * the second's first key is the shortest pause between two real codes; the key
 * gap must be shorter, or a code that lost its Enter joins the next.
 */
const LATEST_ENDING = IMIN_CRANE_1_SCANS.reduce((latest, scan) => (lastCharacterMs(scan) > lastCharacterMs(latest) ? scan : latest));
const SOONEST_STARTING = IMIN_CRANE_1_SCANS.reduce((soonest, scan) => (firstKeyMs(scan) < firstKeyMs(soonest) ? scan : soonest));
const SHORTEST_PAUSE_BETWEEN_CODES_MS = QUICKEST_REPEAT_MS - lastCharacterMs(LATEST_ENDING) + firstKeyMs(SOONEST_STARTING);

/**
 * The port's contract: the emulator (emulator/tests) and every device
 * adapter (device/tests) read the scans recorded on the outlet's iMin
 * (tests/imin-crane-1.ts), key by key at their recorded timing, so a recipe
 * that passes on the emulator holds on the kiosk. The port's test entry
 * (layout.json).
 */
export function scannerContract(name: string, make: (now: TestClock) => ScannerUnderTest): void {
  /** A subject on a clock at 0, and a player that types keys in time order, moving the clock to each. */
  function setUp() {
    let at = 0;
    const subject = make(() => at);
    return {
      subject,
      play: (keys: readonly { readonly at: number; readonly text: string }[]) => {
        for (const key of [...keys].sort((a, b) => a.at - b.at)) {
          at = key.at;
          subject.type(key.text);
        }
      },
    };
  }

  describe(`${name}: the port's contract, on the scans recorded on the iMin Crane 1`, () => {
    it('the recordings are whole: each types its code exactly, then one Enter', () => {
      for (const scan of IMIN_CRANE_1_SCANS) expect(scan.keys.map(([, text]) => text).join('')).toBe(`${scan.code}\n`);
    });

    for (const scan of IMIN_CRANE_1_SCANS) {
      it(`${scan.name}: reads ${String(scan.code.length)} characters as one code, once, at its Enter`, () => {
        const { subject, play } = setUp();
        const seen: string[] = [];
        subject.adapter.watch((code) => seen.push(code));
        const keys = keysOf(scan);
        play(keys.slice(0, -1));
        expect(seen).toEqual([]);
        play(keys.slice(-1));
        expect(seen).toEqual([scan.code]);
      });
    }

    it('scans shown one after another, as quick as the reader repeats, each read in order; the same code shown twice reads twice', () => {
      const { subject, play } = setUp();
      const seen: string[] = [];
      subject.adapter.watch((code) => seen.push(code));
      play(IMIN_CRANE_1_SCANS.flatMap((scan, index) => keysOf(scan, index * QUICKEST_REPEAT_MS)));
      expect(seen).toEqual(IMIN_CRANE_1_SCANS.map((scan) => scan.code));
    });

    it('a scan cut short while a screen watches, then the whole code after a pause longer than the key gap, reads the whole code alone', () => {
      const { subject, play } = setUp();
      const scan = recorded('qr-buzzer');
      const seen: string[] = [];
      subject.adapter.watch((code) => seen.push(code));
      const cut = keysOf(scan).slice(0, 3);
      play(cut);
      expect(seen).toEqual([]);
      play(keysOf(scan, (cut.at(-1)?.at ?? 0) + KEY_GAP_MS));
      expect(seen).toEqual([scan.code]);
    });

    it('keys while no one watches read nothing, not even for a screen that watches later, and none of them stick to its scan', () => {
      const { subject, play } = setUp();
      const whole = recorded('code128-label');
      const scan = recorded('qr-buzzer');
      play(keysOf(whole));
      const cut = keysOf(scan, QUICKEST_REPEAT_MS).slice(0, 3);
      play(cut);
      const seen: string[] = [];
      subject.adapter.watch((code) => seen.push(code));
      // The next scan comes no sooner than real codes follow one another.
      play(keysOf(scan, (cut.at(-1)?.at ?? 0) + SHORTEST_PAUSE_BETWEEN_CODES_MS - firstKeyMs(scan)));
      expect(seen).toEqual([scan.code]);
    });

    it('a scan that began while no one watched reads nothing for a screen that starts watching in its middle, and the next scan reads whole', () => {
      const { subject, play } = setUp();
      const scan = recorded('qr-buzzer');
      const keys = keysOf(scan);
      const seen: string[] = [];
      play(keys.slice(0, 4));
      subject.adapter.watch((code) => seen.push(code));
      play(keys.slice(4));
      expect(seen).toEqual([]);
      play(keysOf(scan, QUICKEST_REPEAT_MS));
      expect(seen).toEqual([scan.code]);
    });

    it('blanks around a code are not part of it, and Enter alone reads nothing', () => {
      const { subject, play } = setUp();
      const seen: string[] = [];
      subject.adapter.watch((code) => seen.push(code));
      play(spaced('\n', 0));
      play(spaced('  KM-BZ-001 \n', QUICKEST_REPEAT_MS));
      expect(seen).toEqual(['KM-BZ-001']);
    });

    it(`the key gap (${String(KEY_GAP_MS)} ms) is longer than every pause inside a recorded code and shorter than the shortest pause between two`, () => {
      expect(LONGEST_PAUSE_IN_A_CODE_MS).toBeLessThan(KEY_GAP_MS);
      expect(KEY_GAP_MS).toBeLessThan(SHORTEST_PAUSE_BETWEEN_CODES_MS);
    });

    it('a code typed with every key as far apart as the longest recorded pause reads whole', () => {
      const { subject, play } = setUp();
      const scan = recorded('qr-long-url');
      const seen: string[] = [];
      subject.adapter.watch((code) => seen.push(code));
      play(scan.keys.map(([, text], index) => ({ at: index * LONGEST_PAUSE_IN_A_CODE_MS, text })));
      expect(seen).toEqual([scan.code]);
    });

    it('a code that lost its Enter, then the next as soon as real codes follow one another, reads the next code alone', () => {
      const { subject, play } = setUp();
      const seen: string[] = [];
      subject.adapter.watch((code) => seen.push(code));
      play(keysOf(LATEST_ENDING).slice(0, -1));
      play(keysOf(SOONEST_STARTING, QUICKEST_REPEAT_MS));
      expect(seen).toEqual([SOONEST_STARTING.code]);
    });

    it('a watcher that stops in the middle of a code gets none of it, and a watcher that starts then does not get its tail', () => {
      const { subject, play } = setUp();
      const scan = recorded('qr-long-url');
      const keys = keysOf(scan);
      const half = Math.floor(keys.length / 2);
      const first: string[] = [];
      const next: string[] = [];
      const stop = subject.adapter.watch((code) => first.push(code));
      play(keys.slice(0, half));
      stop();
      subject.adapter.watch((code) => next.push(code));
      play(keys.slice(half));
      expect(first).toEqual([]);
      expect(next).toEqual([]);
      play(keysOf(scan, QUICKEST_REPEAT_MS));
      expect(next).toEqual([scan.code]);
    });

    it('keys handed over in one run, whose watcher stops on its first code: the keys after it are a scan no one watched, so a screen that starts watching before its Enter does not read it', () => {
      const { subject, play } = setUp();
      const first: string[] = [];
      const next: string[] = [];
      const stop = subject.adapter.watch((code) => {
        first.push(code);
        stop();
      });
      play([{ at: 0, text: 'A\nB' }]);
      subject.adapter.watch((code) => next.push(code));
      play([{ at: 10, text: '\n' }]);
      expect(first).toEqual(['A']);
      expect(next).toEqual([]);
    });

    it('a watcher that stopped watching reads nothing more', () => {
      const { subject, play } = setUp();
      const [scan] = IMIN_CRANE_1_SCANS;
      if (scan === undefined) throw new Error('a recorded scan');
      const seen: string[] = [];
      const stop = subject.adapter.watch((code) => seen.push(code));
      stop();
      play(keysOf(scan));
      expect(seen).toEqual([]);
    });
  });
}
