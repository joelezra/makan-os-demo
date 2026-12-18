import { cliName, defineProcess } from '@makan/contracts';
import { BusinessDayClosed } from '../../business-day/domain/index.ts';
import { RecordOutletSales } from '../../wms/domain/index.ts';
import { outletBusinessDayKey, outletBusinessDaySales } from './projections.ts';

/**
 * The suite's bridge from our own POS into stock (contract section 7): when
 * any station of an outlet closes its business day, the outlet's sales that
 * day so far are recorded at its stock location. A refund moves no stock,
 * since what it takes back was already made. Every close records, so a
 * station that is offline or never closes holds nothing up; a close that finds the same figures is refused as
 * unchanged, and one after a reopen replaces the day (WMS gives the earlier
 * figures' stock back first). The command id comes from the close event, so
 * a retried close is the same command.
 */
export const recordOutletSales = defineProcess({
  name: cliName(RecordOutletSales.kind),
  intent: "When a station of an outlet closes its business day, record the outlet's sales that day so far on our own POS at its stock location. Refunds move no stock.",
  on: [BusinessDayClosed],
  seam: null,
  issues: [RecordOutletSales],
  async react(event, { projections }) {
    const { outletId } = event;
    const day = await projections.get(outletBusinessDaySales, event.groupId, outletBusinessDayKey(outletId, event.payload.businessDay));
    if (day === undefined) return [];
    return day.sold.length === 0 ? [] : [{ kind: RecordOutletSales.kind, body: { outletId, day: day.day, lines: day.sold } }];
  },
  fallback: () => [],
});
