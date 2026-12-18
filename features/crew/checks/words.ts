import { defineWords } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { routes } from '../domain/values.ts';

export const words = defineWords(feature, routes, {
  title: 'Crew',
  commands: {
    'add crew sign-up link': 'adds a sign-up link for new crew',
    'end crew sign-up link': 'closes a sign-up link',
    'register crew member': 'signs up as crew through a link',
    'admit crew member': 'lets a new crew member in',
    'decline crew member': 'turns a sign-up away',
    'end crew member': 'ends a crew member who left',
    'sign in crew member': 'signs in to the staff app',
    'unlock crew member': 'unlocks a crew member locked out by wrong PINs',
  },
  events: {
    'crew sign-up link added': 'A sign-up link was added',
    'crew sign-up link ended': 'A sign-up link was closed',
    'crew sign-up pin rejected': 'A wrong sign-up PIN was entered',
    'crew member registered': 'Someone signed up and waits for approval',
    'crew member admitted': 'A crew member was let in',
    'crew member declined': 'A sign-up was turned away',
    'crew member ended': 'A crew member was ended',
    'crew member signed in': 'A crew member signed in',
    'crew member unlocked': 'A locked crew member was unlocked',
  },
  projections: {
    'crew-sign-up-links': { says: 'looks at the sign-up links' },
    'crew-members': { says: 'looks at the crew' },
    'crew-colleagues': { says: 'looks at who works at each outlet' },
  },
  fields: {},
  values: {},
});
