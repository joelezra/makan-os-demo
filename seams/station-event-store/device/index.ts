import { z } from 'zod';
import { defineAdapters, realAdapter } from '@makan/contracts';
import { stationEventStore } from '../port/index.ts';
// By platform (seams/package.json imports): expo.ts in the kiosk app, expo.web.ts in Node, vitest and the browser.
import { expoSqlite } from '#station-event-store/sqlite';
import { sqliteStationEventStore } from './store.ts';

/**
 * The station event store on the kiosk's disk: `sqlite`, the SQLite store
 * (store.ts) on expo-sqlite (expo.ts). packages/station composes this part
 * (its generated src/seams.gen.ts). It reads no settings: the database file is
 * the app's own. The emulator stays the store of every test and of the laptop
 * browser.
 */
export const device = defineAdapters(stationEventStore, {
  sqlite: realAdapter({ env: z.object({}), build: () => sqliteStationEventStore(expoSqlite()) }),
});
