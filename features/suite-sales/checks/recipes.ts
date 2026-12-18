import { cliName } from '@makan/contracts';
import { recipe } from '@makan/cli/kit';
import { paidOrderFiles, paidOrderSteps } from '../../bill-and-receipt/checks/index.ts';
import { BusinessDayCloseOrdered, CloseBusinessDay, feature as businessDay, openDay } from '../../business-day/domain/index.ts';
import { feature as wms, soldQuantities } from '../../wms/domain/index.ts';

const at = (time: string) => `--at 2026-11-18T${time}+08:00`;

/** A paid order and a close at KM Test, the demo shop's test outlet, that move no stock. */
export const testOutletMovesNoStock = recipe("a test outlet's paid order and close record no sales into stock", {
  intent:
    "At KM Test, the demo shop's test outlet, a diner pays an order by card at 12:05 and the manager closes 18 Nov at 22:00. The bridge reads live trading only, so the day holds no sales of our own POS and WMS records nothing: a test outlet never moves real stock. features/suite-sales/cloud/tests/bridge.test.ts proves a live outlet's close in the cloud.",
  files: paidOrderFiles,
  steps: [
    ...paidOrderSteps,
    { line: `${businessDay.name} ${cliName(CloseBusinessDay.kind)} --outlet-id {outletId} --business-day 2026-11-18 --reason "Done for the night" ${at('22:00:00')}`, expect: 'accepted', events: [BusinessDayCloseOrdered.kind] },
    { line: `${businessDay.name} show ${openDay.name} --station u1 ${at('22:01:00')}`, expect: 'rows', row: { businessDay: { date: '2026-11-18' }, day: 'closed' } },
    { line: `suite-sales show outlet-business-day-sales ${at('22:02:00')}`, expect: 'rows', noRow: { outletId: '{outletId}' } },
    { line: `${wms.name} show ${soldQuantities.name} ${at('22:02:00')}`, expect: 'rows', noRow: { outletId: '{outletId}' } },
  ],
});
