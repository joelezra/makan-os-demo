/**
 * The kiosk's database file, in the app's own storage: kept across app
 * updates and reboots, gone only with Clear storage or an uninstall. v2 keys
 * the stream by series (fnb-pos station-stream-epoch.md 2): a kiosk
 * updating from v1 starts on an empty v2 file (test outlets only, ruled 18 Nov),
 * and its v1 file, station-events.db, is never opened again nor deleted (V11).
 */
export const STATION_DATABASE = 'station-v2.db';
