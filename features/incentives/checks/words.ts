import { defineWords } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { routes } from '../domain/values.ts';

export const words = defineWords(feature, routes, {
  title: 'Incentives',
  commands: {
    'set incentive rules': 'sets the incentive rules and the monthly cap',
    'record google review': "enters a Google review's stars",
    'score duty': "scores a crew member's shift",
    'settle team results': "scores the team's results for a day",
    'close incentive month': "closes a month's incentives for payroll",
    'sign off incentive month': "signs off a month's incentives",
  },
  events: {
    'incentive rules set': 'The incentive rules changed',
    'google review recorded': 'A Google review was entered',
    'duty scored': 'A shift earned its incentives',
    'team results scored': "The team's results for a business day earned their incentives",
    'incentive month closed': 'A month of incentives closed',
    'incentive month signed off': 'A month of incentives was signed off',
  },
  projections: {
    'incentive-rules': { says: 'looks at the incentive rules' },
    'department-bumps': { says: "looks at each department's kitchen times" },
    'google-reviews': { says: 'looks at the Google reviews entered' },
    'incentive-days': { says: 'looks at who worked each day' },
    'incentive-wallets': { says: 'looks at their incentive wallet' },
    'incentive-months': { says: "looks at each month's incentive totals" },
  },
  fields: {
    'rules.ruleId': "the rule's id",
    'rules.name': "the rule's name, as crew read it",
    'rules.measure': 'what the rule measures',
    'rules.targetPercent': 'the on-time percentage the rule asks for',
    'rules.amountSen': 'what the rule earns when met, in sen',
    'rules.outletIds': 'the outlets the rule applies at, or all',
    monthlyCapSen: 'the most a crew member can earn in a month, in sen',
    badReviewStars: 'the stars below which a Google review is bad',
    payoutSignOff: "whether a month's totals wait for a manager's sign-off",
  },
  values: {
    'department on time': "their department's orders on time during the shift",
    'outlet on time': "the outlet's orders on time that business day",
    'no bad review': 'no bad Google review that business day',
  },
});
