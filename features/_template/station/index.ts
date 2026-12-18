import { bindScreens } from '@makan/station/kit';
import { feature } from '../domain/index.ts';
import { screens } from '../domain/values.ts';
import { Tally } from './tally.tsx';

/** The station surface entry, read by the station's generated features.gen.ts: a component per screen of the values entry (bindScreens, rule T10). */
export const station = bindScreens(feature.name, screens, { tally: Tally });
