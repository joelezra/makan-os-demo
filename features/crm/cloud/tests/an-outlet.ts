import { z } from 'zod';
import { OutletId, RecordId, type Actor, type GroupId } from '@makan/contracts';
import type { Cloud } from '@makan/cloud';
import { SetBrand, SetOutlet } from '../../../organisation/domain/index.ts';

/** A brand and an outlet of the group, set up by its owner through the runtime: what an outlet manager is given to run (staff-roles R1). */
export async function anOutlet(cloud: Pick<Cloud, 'runtime'>, groupId: GroupId, owner: Actor, name = 'KM Test'): Promise<OutletId> {
  const brand = await cloud.runtime.execute(groupId, owner, { kind: SetBrand.kind, body: { name: 'KampongMala' } });
  if (brand.outcome !== 'accepted') throw new Error(`setting the brand was answered ${JSON.stringify(brand)}`);
  const outlet = await cloud.runtime.execute(groupId, owner, { kind: SetOutlet.kind, body: { brandId: z.object({ brandId: RecordId }).parse(brand.events[0]?.payload).brandId, name, reportingHour: 0 } });
  if (outlet.outcome !== 'accepted') throw new Error(`setting the outlet was answered ${JSON.stringify(outlet)}`);
  return z.object({ outletId: OutletId }).parse(outlet.events[0]?.payload).outletId;
}
