/**
 * The port's contract, for every station event store adapter: the emulator
 * (emulator/tests/emulator.test.ts) and the SQLite device store
 * (device/tests/device.test.ts) run every case here, so an adapter is right
 * when they hold. The port's test entry (tools/features/layout.json): an
 * adapter's tests reach the cases only through it.
 */
export { storeContract, type MakeStore, type StoreUnderTest } from './cases.ts';
export { cloudCopyCases } from './cloud-copy.ts';
export { effectMarkCases } from './effect-marks.ts';
export { retentionCases } from './retention.ts';
export { kiosk, neverDeletes, type Subject } from './never-deletes.ts';
