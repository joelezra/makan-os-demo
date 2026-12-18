import { defineWords } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { routes } from '../domain/values.ts';

export const words = defineWords(feature, routes, {
  title: 'Staff',
  commands: {
    'add staff': 'adds a staff account, as an owner, an operations manager, an outlet manager or a warehouse manager',
    'set staff role': "changes a staff account's role",
    'set staff outlets': "sets the outlets an outlet manager runs",
    'set staff stock locations': 'sets the warehouses a warehouse manager holds',
    'reset staff password': "resets a staff account's password",
    'end staff': 'ends a staff account',
    'add first owner': "opens the group with its first owner",
    'carry staff over': 'records an account from before staff roles',
  },
  events: {
    'staff added': 'A staff account was added',
    'staff role set': "A staff account's role changed",
    'staff outlets set': "An outlet manager's outlets changed",
    'staff password reset': "A staff account's password was reset",
    'staff ended': 'A staff account was ended',
    'staff stock locations set': "A warehouse manager's warehouses changed",
  },
  projections: { 'staff-list': { says: 'looks at the staff accounts and their roles' }, 'staff-owners': { says: "looks at the group's owners" } },
  fields: {},
  values: {},
});
