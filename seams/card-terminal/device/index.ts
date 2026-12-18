import { z } from 'zod';
import { defineAdapters, realAdapter, unavailable } from '@makan/contracts';
import { usbSerial } from '@makan/hardware-android';
import { cardTerminal } from '../port/index.ts';
import { x990Terminal } from './x990-usb.ts';

/**
 * The outlet's Verifone X990 card terminal on its own USB cable to the kiosk:
 * vendor 33d9, product 9a05, plain bulk endpoints on interface 0 (interface 1
 * never answers), ECR protocol 4 (15 and 18 Nov, memory x990-usb-probe-app).
 * Only this vendor and product is opened, never another USB device.
 */
const X990_CABLE = { vendorId: 0x33d9, productId: 0x9a05, setup: 'none', interfaceIndex: 0 } as const;

const ghlX990 = realAdapter({
  env: z.object({}),
  build: () => {
    const line = usbSerial(X990_CABLE);
    return line === undefined ? unavailable('the card terminal runs ghl-x990, which needs the station Android build (no USB serial module here)') : x990Terminal(line);
  },
});

/**
 * The card terminal's device adapters, by the name a station's binding picks
 * (`adapters['card terminal']`); packages/station composes this part
 * (src/seams.gen.ts). One adapter, and it is live: there is none for GHL's
 * test host (T16). The emulator stays the default everywhere else.
 */
export const device = defineAdapters(cardTerminal, { 'ghl-x990': ghlX990 });
