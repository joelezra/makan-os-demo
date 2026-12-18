import { defineWords } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { routes } from '../domain/values.ts';

export const words = defineWords(feature, routes, {
  title: 'Tally',
  commands: { 'add to template tally': 'adds to the tally' },
  events: { 'template tally added': 'The tally went up' },
  projections: { 'template-tally': { says: 'looks at the tally', screen: 'tally' } },
  fields: {},
  values: {},
});
