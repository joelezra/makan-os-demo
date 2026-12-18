import { defineWords } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { routes } from '../domain/values.ts';

export const words = defineWords(feature, routes, {
  title: 'Buzzers and clips',
  commands: {
    'make tokens': 'makes buzzers or clips for an outlet',
    'delete token': 'deletes a buzzer or clip',
    'print stickers': 'makes the stickers of buzzers or clips ready to print',
  },
  events: {
    'tokens made': 'Buzzers or clips were made',
    'token deleted': 'A buzzer or clip was deleted',
    'stickers printed': 'Stickers of buzzers or clips were made ready to print',
    'tokens added': 'Buzzers or clips were added (before codes)',
    'token retired': 'A buzzer or clip was retired (before codes)',
    'token restored': 'A buzzer or clip was back in use (before codes)',
  },
  projections: {
    'token-pool': { says: "looks at each outlet's buzzers and clips" },
    'sticker-prints': { says: 'looks at which stickers were asked for and made ready to print, by whom and when' },
  },
  fields: {},
  values: {},
});
