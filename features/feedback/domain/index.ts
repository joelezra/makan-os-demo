/**
 * The domain surface's entry: what the domain shell registers (`feature`)
 * and the only file another surface may import, with values.ts.
 */
export { manifest as feature } from './manifest.ts';
export type { InboxRow, MineRow, SwitchRow } from './projections.ts';
