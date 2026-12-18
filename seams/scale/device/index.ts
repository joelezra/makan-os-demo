import { z } from 'zod';
import { defineAdapters, realAdapter, unavailable } from '@makan/contracts';
import { usbSerial } from '@makan/hardware-android';
import { scale } from '../port/index.ts';
import { aclasOs2Scale } from './aclas-os2.ts';

/**
 * The Aclas OS2's cable at the Kampong Mala outlet: a WCH CH340 USB serial
 * adapter (1a86:7523), 9600 8N1 (pos-scale-adapter facts, 2026-11-08). Only
 * this vendor and product is opened, never another USB device.
 */
const ACLAS_OS2_CABLE = { vendorId: 0x1a86, productId: 0x7523, setup: 'ch340', baudRate: 9600 } as const;

const aclasOs2 = realAdapter({
  env: z.object({}),
  build: () => {
    const line = usbSerial(ACLAS_OS2_CABLE);
    return line === undefined ? unavailable('scale runs aclas-os2, which needs the station Android build (no USB serial module here)') : aclasOs2Scale(line);
  },
});

/**
 * The scale's device adapters, by the name a station's binding picks
 * (`adapters.scale`); packages/station composes this part (src/seams.gen.ts).
 * The emulator stays the default everywhere else.
 */
export const device = defineAdapters(scale, { 'aclas-os2': aclasOs2 });
