/**
 * The domain surface's entry: what the domain shell registers (the fixed
 * export `feature`, read by its generated features.gen.ts) and the only
 * file another feature or another surface may import, with values.ts
 * (dependency-cruiser R01).
 */
export { manifest as feature } from './manifest.ts';
export { businessDays, openDay, stationDays } from './projections.ts';
export { BusinessDayClosed, BusinessDayCloseOrdered, BusinessDayOpened, BusinessDayReopened, BusinessDayReopenOrdered } from './events.ts';
export { CloseBusinessDay, ReopenBusinessDay } from './commands.ts';
