/**
 * The domain surface's entry: what the domain shell registers (the fixed
 * export `feature`, read by its generated features.gen.ts) and the only
 * file another feature or another surface may import, with values.ts when
 * there is one (dependency-cruiser R01).
 */
export { manifest as feature } from './manifest.ts';
export { tally } from './projections.ts';
