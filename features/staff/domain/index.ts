/**
 * The domain surface's entry: what the domain shell registers (the fixed
 * export `feature`, read by its generated features.gen.ts) and the only
 * file another feature or another surface may import, with values.ts
 * (dependency-cruiser R01).
 */
export { manifest as feature } from './manifest.ts';
export { StaffAdded, StaffStockLocationsSet } from './events.ts';
export { staffList } from './projections.ts';
export { AddStaff, EndStaff, ResetStaffPassword } from './commands.ts';
