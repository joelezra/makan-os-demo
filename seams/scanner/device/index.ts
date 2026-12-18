import { z } from 'zod';
import { defineAdapters, realAdapter } from '@makan/contracts';
import { keyCatcher } from '@makan/hardware-android';
import { scanner, type ScannerAdapter } from '../port/index.ts';
import { keyWedgeScanner } from './key-wedge.ts';

const keyWedge = realAdapter({
  env: z.object({}),
  build: (): ScannerAdapter => {
    const wedge = keyWedgeScanner({ now: () => Date.now() });
    const catcher = keyCatcher();
    // A laptop browser has no native catcher: the kit's hidden input hands the keys over instead.
    if (catcher === undefined) return wedge;
    // The station Android build catches the keys natively, so the kit draws no text field and no soft keyboard can rise.
    catcher.onKeys((text) => {
      wedge.keys(text);
    });
    return { watch: (onScan) => wedge.watch(onScan), probe: () => wedge.probe() };
  },
});

/**
 * The scanner's device adapters, by the name a station's binding picks
 * (`adapters.scanner`); packages/station composes this part (src/seams.gen.ts).
 * `key-wedge` is the iMin Crane 1's built-in reader. The emulator stays the
 * default everywhere else.
 */
export const device = defineAdapters(scanner, { 'key-wedge': keyWedge });
