/**
 * The domain surface's entry: what the domain shell registers (the fixed
 * export `feature`, read by its generated features.gen.ts) and the only
 * file another feature or another surface may import, with values.ts
 * (dependency-cruiser R01).
 */
export { manifest as feature } from './manifest.ts';
export { landlordDays } from './projections.ts';
export { DayFigures } from './figures.ts';
export { landlordSample, submissionsOf } from './submission.ts';
