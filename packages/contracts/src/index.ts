// @makan/contracts: the vocabulary every feature folder, the cloud, the CLI and
// the tools share. Nothing here names a feature. Feature schemas live beside
// their decider in @makan/domain (see RATIONALE.md, "where the zod schemas live").
import { z } from 'zod';
import { LANGUAGES } from './client.ts';
import { MARKET_CODES } from './market.ts';

export * from './ids.ts';
export * from './derive.ts';
export * from './actor.ts';
export * from './staff-access.ts';
export * from './personal.ts';
export * from './envelope.ts';
export * from './instant.ts';
export * from './market.ts';
export { BASE_UNITS, ENVIRONMENTS, LANGUAGES, RECEIPT_NUMBER_PATTERN, STATION_CODE_PATTERN, STATION_KINDS, TOKEN_NUMBER_MOST, foldKey, sen, type BaseUnitName, type Environment, type Language, type Sen, type StationKindName } from './client.ts';
export * from './shared.ts';
export * from './schema-shape.ts';
export * from './kit/index.ts';

/** The country a group trades in (market.ts, zod-free): a literal union, so a payload or command field carrying it keeps T02. */
export const MarketCode = z.enum(MARKET_CODES);

/** A language a page is written in (client.ts): a literal union, so a payload or command field carrying it keeps T02. */
export const LanguageCode = z.enum(LANGUAGES);
