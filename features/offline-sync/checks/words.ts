import { defineWords } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { routes } from '../domain/values.ts';

/** How the CLI and the showroom name offline sync's parts. */
export const words = defineWords(feature, routes, {
  title: 'Selling without internet',
  commands: {},
  events: {},
  projections: {},
  fields: {},
  values: {},
});
