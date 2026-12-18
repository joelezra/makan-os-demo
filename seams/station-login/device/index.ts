import { z } from 'zod';
import { defineAdapters, realAdapter } from '@makan/contracts';
import { stationLogin } from '../port/index.ts';
// By platform (seams/package.json imports): keystore.ts in the kiosk app, keystore.web.ts in Node, vitest and the browser.
import { keystore } from '#station-login/keystore';
import { keystoreStationLogin } from './store.ts';

/**
 * The station login on the kiosk: `keystore`, Android's keystore through
 * expo-secure-store. packages/station composes this part (its generated
 * src/seams.gen.ts). It reads no settings. The emulator stays the login of
 * every test and of the laptop browser.
 */
export const device = defineAdapters(stationLogin, {
  keystore: realAdapter({ env: z.object({}), build: () => keystoreStationLogin(keystore) }),
});
