import { CalendarDate, GROUP_ROW, calendarDateAt, cliName, defineProcess, marketAt } from '@makan/contracts';
import { BusinessDayClosed } from '../../business-day/domain/index.ts';
import { market, outlets } from '../../organisation/domain/index.ts';
import { AttendanceCorrected, ClockedOut, attendance, duties } from '../../roster/domain/index.ts';
import { ScoreDuty, SettleTeamResults } from './commands.ts';

/**
 * When a crew member clocks out, their attendance is scored on the
 * individual rules (A9, A10): its business day is the duty's, or the
 * first-recorded clock-in's date with no duty. A manager's correction
 * scores it again on the corrected times, while the month is open, so pay
 * matches the corrected record; a correction that leaves it open scores
 * nothing. A test outlet's duty earns nothing, so a rehearsal never pays
 * real money. The command id comes from the event, so a repeat is the same
 * command.
 */
export const scoreDuties = defineProcess({
  name: cliName(ScoreDuty.kind),
  intent: "When a crew member clocks out at a live outlet, or a manager corrects that attendance, score the duty on the individual incentive rules in force that business day.",
  on: [ClockedOut, AttendanceCorrected],
  seam: null,
  issues: [ScoreDuty],
  async react(event, { projections }) {
    const { attendanceId, outletId } = event.payload;
    const [held, outlet, group] = await Promise.all([projections.get(attendance, event.groupId, attendanceId), projections.get(outlets, event.groupId, outletId), projections.get(market, event.groupId, GROUP_ROW)]);
    if (held === undefined || outlet === undefined || outlet.trading === 'test') return [];
    if (held.correction !== null && held.correction.clockedOutAt === null) return [];
    const duty = held.dutyId === null ? undefined : await projections.get(duties, event.groupId, held.dutyId);
    const businessDate = duty?.businessDate ?? CalendarDate.parse(calendarDateAt(held.clockedInAt, marketAt(outlet, group?.market).utcOffsetMinutes));
    return [{ kind: ScoreDuty.kind, body: { attendanceId, outletId, dutyId: held.dutyId, businessDate } }];
  },
  fallback: () => [],
});

/**
 * When a station of a live outlet closes its business day, the team rules
 * are settled (A9, A10): that day's outlet on-time rate, and the day
 * before's Google reviews, entered by now. A day already settled is left
 * as it is, so the outlet's other stations closing the same day change
 * nothing.
 */
export const settleTeamResults = defineProcess({
  name: cliName(SettleTeamResults.kind),
  intent: "When a station of a live outlet closes its business day, settle the team incentive rules: that day's outlet on-time rate and the day before's Google reviews.",
  on: [BusinessDayClosed],
  seam: null,
  issues: [SettleTeamResults],
  react: (event) => Promise.resolve([{ kind: SettleTeamResults.kind, body: { outletId: event.outletId, businessDate: event.payload.businessDay } }]),
  fallback: () => [],
});
