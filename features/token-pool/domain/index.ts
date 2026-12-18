/**
 * The domain surface's entry: what the domain shell registers (the fixed
 * export `feature`, read by its generated features.gen.ts) and the only
 * file another feature or another surface may import, with values.ts
 * (dependency-cruiser R01).
 */
export { manifest as feature } from './manifest.ts';
export { TokenDeleted, TokensMade } from './events.ts';
export { poolKey, tokenPool } from './projections.ts';
