import { declareFeature, defineFeature, down } from '@makan/contracts';
import { ApplyDayOrder, CloseAtReportingHour, CloseBusinessDay, IgnoreBusinessDayOrder, OpenBusinessDay, ReopenBusinessDay, commands } from './commands.ts';
import { stationDay } from './day.ts';
import { decider } from './decider.ts';
import { BusinessDayClosed, BusinessDayCloseOrdered, BusinessDayOpened, BusinessDayReopened, BusinessDayReopenOrdered, DayOrderIgnored, events } from './events.ts';
import { projections } from './projections.ts';
import { OutletSet } from '../../organisation/domain/index.ts';

/** Refusals the cloud gives either manager order (business-day-close.md section 2). */
const ORDER_REFUSALS = ['unknown outlet', 'not the current day', 'close style fixed', 'reason required', 'reason too long'] as const;

export const declared = declareFeature(commands, events)({
  name: 'business-day',
  pillar: 'POS',
  intent: "An outlet's business day: at an outlet on flexible close a manager closes it by hand and may reopen it with a reason, at one on fixed close nobody does; each station stops selling while it is closed, closes it itself at the auto-close time and opens the next.",
  commands: {
    'close business day': { command: CloseBusinessDay, emits: ['business day close ordered'], refuses: [...ORDER_REFUSALS, 'already closed'] },
    'reopen business day': { command: ReopenBusinessDay, emits: ['business day reopen ordered'], refuses: [...ORDER_REFUSALS, 'not closed'] },
    'open business day': { command: OpenBusinessDay, emits: ['business day opened'], refuses: ['day still running'] },
    'close at reporting hour': { command: CloseAtReportingHour, emits: ['business day closed'], refuses: ['not the open day', 'day still running'] },
    'apply business day order': { command: ApplyDayOrder, emits: ['business day closed', 'business day reopened', 'business day order ignored'], refuses: [] },
    'ignore business day order': { command: IgnoreBusinessDayOrder, emits: ['business day order ignored'], refuses: [] },
  },
  events: {
    'business day close ordered': BusinessDayCloseOrdered,
    'business day reopen ordered': BusinessDayReopenOrdered,
    'business day opened': BusinessDayOpened,
    'business day closed': BusinessDayClosed,
    'business day reopened': BusinessDayReopened,
    'business day order ignored': DayOrderIgnored,
  },
});

export const manifest = defineFeature(declared, { decider, records: [], projections, processes: [], seams: [], consumes: [OutletSet], stationDay, toStations: [down(BusinessDayCloseOrdered), down(BusinessDayReopenOrdered)] });
