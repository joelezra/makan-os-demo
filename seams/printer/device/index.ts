import { z } from 'zod';
import { defineAdapters, realAdapter, unavailable } from '@makan/contracts';
import { usbSerial } from '@makan/hardware-android';
import { printer } from '../port/index.ts';
import { escposUsbPrinter } from './usb-printer.ts';

const PRINTER_80 = { vendorId: 0x0483, productId: 0x5743, setup: 'none', interfaceIndex: 0 } as const;
const PRINTER_80_PAPER = { columns: 48 } as const;

/**
 * The printer's device adapters, by the name a station's binding picks
 * (`adapters.printer`); packages/station composes this part (src/seams.gen.ts).
 * The emulator stays the default everywhere else.
 */
export const device = defineAdapters(printer, {
  'escpos-usb': realAdapter({
    env: z.object({}),
    build: () => {
      const line = usbSerial(PRINTER_80);
      return line === undefined ? unavailable('the printer runs escpos-usb, which needs the station Android build (no USB serial module here)') : escposUsbPrinter(line, PRINTER_80_PAPER);
    },
  }),
});
