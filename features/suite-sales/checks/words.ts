import { defineWords } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { routes } from '../domain/values.ts';

/** How the CLI and the showroom name the bridge's parts. */
export const words = defineWords(feature, routes, {
  title: 'Sales from our own POS',
  commands: {},
  events: {},
  projections: {
    'outlet-business-day-sales': { says: 'looks at what each outlet sold on our own POS each business day, by menu item' },
  },
  fields: {},
  values: {},
});
