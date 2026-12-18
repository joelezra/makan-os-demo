import { defineWords } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { routes } from '../domain/values.ts';

export const words = defineWords(feature, routes, {
  title: 'Business day',
  commands: {
    'close business day': 'closes the business day',
    'reopen business day': 'reopens the closed business day',
    'open business day': { who: 'The station', does: 'opens its business day' },
    'close at reporting hour': { who: 'The station', does: 'closes the day itself at the auto-close time' },
    'apply business day order': { who: 'The station', does: "answers the manager's close or reopen" },
    'ignore business day order': { who: 'The station', does: 'records an order it cannot take: from no manager, or unreadable' },
  },
  events: {
    'business day close ordered': 'The manager closed the day',
    'business day reopen ordered': 'The manager reopened the day',
    'business day opened': 'The station opened its day',
    'business day closed': 'The station stopped selling for the day',
    'business day reopened': 'The station sells again',
    'business day order ignored': "The station did not apply the manager's order, and says why",
  },
  projections: {
    'business-day-orders': { says: "looks at the outlet's days and the manager's closes and reopens" },
    'open-business-day': { says: "looks at the station's open day" },
    'business-day-answers': { says: "looks at each of the station's days and its answers" },
    'business-day-reporting-hours': { says: "looks at each outlet's auto-close time as it changed" },
  },
  fields: {},
  values: {},
});
