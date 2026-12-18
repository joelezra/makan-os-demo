import { bindScreens } from '@makan/station/kit';
import { feature } from '../domain/index.ts';
import { screens } from '../domain/values.ts';

/** The station surface: no screens yet; its tests drive the station runtime's day steps on the real registry. */
export const station = bindScreens(feature.name, screens, {});
