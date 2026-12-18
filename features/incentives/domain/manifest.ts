import { declareFeature, defineFeature } from '@makan/contracts';
import { BusinessDayClosed } from '../../business-day/domain/index.ts';
import { KdsTicketReceived, LineBumped } from '../../kitchen-display/domain/index.ts';
import { ClockedOut } from '../../roster/domain/index.ts';
import { CloseIncentiveMonth, RecordGoogleReview, ScoreDuty, SetIncentiveRules, SettleTeamResults, SignOffIncentiveMonth, commands } from './commands.ts';
import { decider } from './decider.ts';
import { DutyScored, GoogleReviewRecorded, IncentiveMonthClosed, IncentiveMonthSignedOff, IncentiveRulesSet, TeamResultsScored, events } from './events.ts';
import { scoreDuties, settleTeamResults } from './process.ts';
import { projections } from './projections.ts';

/**
 * The declaration (fnb-pos docs/spec/staff-app.md A8 to A11). An owner or
 * operations manager sets the rules in the command center; a duty is scored
 * when its crew member clocks out (individual: the KDS on-time rate of the
 * duty's department for its hours), and an outlet's team day when its
 * business day closes (the outlet's on-time rate that day, the Google
 * reviews of the day before). Each crew member's month never earns past the
 * cap; a closed month is listed for payroll, final at once or after a
 * manager's sign-off when that is on (off by default).
 */
export const declared = declareFeature(commands, events)({
  name: 'incentives',
  pillar: 'KDS',
  intent: "Crew incentives: rules set in the command center pay into each crew member's monthly wallet for their kitchen's on-time rate (their duty's department, and the outlet's for the team) and for days with no bad Google review, up to a monthly cap, shown on the staff app when they clock out and listed per month for payroll.",
  commands: {
    'set incentive rules': { command: SetIncentiveRules, emits: ['incentive rules set'], refuses: ['rule named twice', 'target does not fit the measure'] },
    'record google review': { command: RecordGoogleReview, emits: ['google review recorded'], refuses: ['unknown outlet', 'review already recorded', 'day not yet traded'] },
    'score duty': { command: ScoreDuty, emits: ['duty scored'], refuses: ['unknown attendance', 'attendance still open', 'duty already scored', 'wrong business day', 'incentive month closed'] },
    'settle team results': { command: SettleTeamResults, emits: ['team results scored'], refuses: [] },
    'close incentive month': { command: CloseIncentiveMonth, emits: ['incentive month closed'], refuses: ['incentive month already closed', 'month not over'] },
    'sign off incentive month': { command: SignOffIncentiveMonth, emits: ['incentive month signed off'], refuses: ['incentive month not closed', 'incentive month already final'] },
  },
  events: {
    'incentive rules set': IncentiveRulesSet,
    'google review recorded': GoogleReviewRecorded,
    'duty scored': DutyScored,
    'team results scored': TeamResultsScored,
    'incentive month closed': IncentiveMonthClosed,
    'incentive month signed off': IncentiveMonthSignedOff,
  },
});

export const manifest = defineFeature(declared, { decider, records: [], projections, processes: [scoreDuties, settleTeamResults], seams: [], consumes: [ClockedOut, BusinessDayClosed, KdsTicketReceived, LineBumped] });
