import { defineSeam, type SeamTraits } from '@makan/contracts';

/** The port (docs/design/2026-11-06-pos-architecture/RATIONALE.md 3.6); its emulator is seams/scanner/emulator, its device adapters seams/scanner/device. */

/**
 * The station's own code scanner: a member pass, a voucher, a buzzer. What a
 * code means is the domain's call.
 *
 * Measured on the outlet's iMin Crane 1 (built-in Totinfo TOT2D, AF99:8003,
 * a USB serial device, not a keyboard) on 6 Dec 2026 (board task 258):
 * iMin's system service reads the reader's serial line, broadcasts each code
 * (`com.imin.scanner.api.RESULT_ACTION`, unprotected, so the station does not
 * use it) and types it into the app in front as key events: the code
 * exactly, no prefix, no CR, LF or tab, then one Enter, 2 to 25 ms a key
 * (a 70-character URL in 0.3 to 0.7 s). It reads all the time, no trigger;
 * a code held still reads once; a read that fails sends nothing. The
 * service answers whether the reader is attached (broadcast
 * `com.imin.scanner.api.DEVICE_IS_CONNECTION`, reply
 * `com.imin.scanner.api.CONNECTION_RESULT` with `com.imin.scanner.api.status`
 * 1 or 0); the key-wedge adapter does not ask it yet. The recordings are
 * tests/imin-crane-1.ts; every adapter reads them (tests/contract.ts).
 */
export interface ScannerAdapter {
  watch(onScan: (code: string) => void): () => void;
  probe(): Promise<'connected' | 'disconnected'>;
  /**
   * A keyboard-wedge scanner reads keys, not a port: the station's kit hands
   * it what its hidden input receives while a screen watches. Absent on a
   * scanner that reads its codes itself (the emulator).
   */
  keys?(text: string): void;
}

/**
 * The longest pause between two keys of one scan. iMin's service types a
 * code 2 to 25 ms a key (tests/imin-crane-1.ts, measured 6 Dec 2026); a pause
 * this long means the keys before it were not a scan (a stray key, a scan cut
 * short), so a key-reading adapter drops them. Its range, held by every
 * adapter's contract against the recordings: above the longest pause inside
 * one code (25 ms), or a code splits; below the shortest pause between two
 * codes, or a code that lost its Enter joins the next. That pause is derived,
 * not measured: 1080 - 688 + 3 = 395 ms, from the reader's quickest repeat of
 * the same QR shown again (1.08 s between reads, no key trace) less the
 * 70-character URL's last character (688 ms) plus the soonest recorded first
 * key (3 ms). Two different codes back to back are not measured.
 */
export const KEY_GAP_MS = 300;

export interface KeyReaderOptions {
  /** The clock, in milliseconds, that times the gap between keys. */
  readonly now: () => number;
  /** The key gap; KEY_GAP_MS unless a test sets its own. */
  readonly gapMs?: number;
  /** Whether the scanner reads at all, besides someone watching (the emulator's armed scenario); asked at every key. */
  readonly isReading?: () => boolean;
  /** Each code read, before its watchers get it (the emulator's record of reads). */
  readonly onRead?: (code: string) => void;
}

export interface KeyReader {
  readonly watch: ScannerAdapter['watch'];
  /** Keys as iMin's service types them into the app (Enter as "\n" or "\r"). */
  readonly keys: (text: string) => void;
  /** Hand a code to every watcher, as read. */
  readonly read: (code: string) => void;
  /** Forget the scan in progress. */
  readonly reset: () => void;
}

/**
 * Codes read from keys as iMin's service types them, for every adapter that
 * reads keys (the emulator and the key-wedge adapter): one code is the keys
 * up to Enter, read once, without the blanks around it. Keys left waiting
 * longer than the key gap are dropped, so they never stick to the next scan.
 * A scan not read whole (a key while no one watched or the scanner did not
 * read, or its last watcher stopped in its middle) is dropped up to its Enter
 * or a key gap, so a screen that starts watching in its middle does not read
 * its tail as a code. Whether a key is read is asked at that key, so a
 * watcher that stops on a code stops the keys after it in the same run.
 */
export function keyReader({ now, gapMs = KEY_GAP_MS, isReading = () => true, onRead }: KeyReaderOptions): KeyReader {
  const watchers = new Set<(code: string) => void>();
  let held = '';
  /** The scan in progress had a key no one read: its keys up to Enter or a key gap are dropped. */
  let cut = false;
  let lastKeyAt = Number.NEGATIVE_INFINITY;
  const reading = () => watchers.size > 0 && isReading();
  const read = (code: string) => {
    onRead?.(code);
    for (const watcher of [...watchers]) watcher(code);
  };
  return {
    watch(onScan) {
      watchers.add(onScan);
      return () => {
        watchers.delete(onScan);
        if (watchers.size > 0) return;
        if (held !== '') cut = true;
        held = '';
      };
    },
    keys(text) {
      const at = now();
      if (at - lastKeyAt > gapMs) {
        held = '';
        cut = false;
      }
      lastKeyAt = at;
      for (const key of text) {
        if (key !== '\n' && key !== '\r') {
          if (!reading()) cut = true;
          held = cut ? '' : held + key;
          continue;
        }
        const code = held.trim();
        held = '';
        cut = false;
        if (code !== '' && reading()) read(code);
      }
    },
    read,
    reset() {
      held = '';
      cut = false;
      lastKeyAt = Number.NEGATIVE_INFINITY;
    },
  };
}

/** `unreadable`: what is held cannot be read (a QR on a phone at low brightness, recorded on the iMin): nothing arrives, the reader stays connected. */
export const SCANNER_SCENARIOS = ['scan', 'unreadable', 'no-scanner'] as const;
export const scanner = defineSeam<ScannerAdapter>()('scanner', SCANNER_SCENARIOS);
export const scannerTraits = { pays: false, runsOn: 'device' } as const satisfies SeamTraits;
