import type { SqlDatabase } from './sql.ts';

/**
 * The stand-in for expo.ts in Node (the CLI), the tests and the laptop browser
 * (seams/package.json `imports`, its default condition): they run the emulator store, so loading
 * expo-sqlite there, which needs WebAssembly and its own bundler set-up, buys
 * nothing. Choosing the SQLite store off the kiosk is a set-up mistake, said
 * plainly.
 */
export function expoSqlite(): SqlDatabase {
  throw new Error('the SQLite station event store runs on the kiosk only: the laptop browser and the tests run its emulator');
}
