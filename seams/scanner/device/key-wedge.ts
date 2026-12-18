import { keyReader, type KeyReaderOptions, type ScannerAdapter } from '../port/index.ts';

export type KeyWedgeOptions = Pick<KeyReaderOptions, 'now' | 'gapMs'>;

/**
 * A keyboard-wedge scanner: the iMin Crane 1's built-in reader (Totinfo TOT2D,
 * AF99:8003) whose system service types each code it reads into the app in
 * front, then Enter (pos-scanner-adapter facts, 2026-11-08). The station's kit
 * hands it the keys its hidden input receives while a screen watches
 * (`keys`); the port's `keyReader` reads them into codes.
 */
export function keyWedgeScanner(options: KeyWedgeOptions): ScannerAdapter & { keys(text: string): void } {
  const reader = keyReader(options);
  return {
    watch: reader.watch,
    // The service types into the app and the app never opens the reader. iMin's service can say whether the reader is attached (port/index.ts), but this adapter does not ask it yet.
    probe: () => Promise.resolve('connected'),
    keys: reader.keys,
  };
}
