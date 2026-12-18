import type { StaffPlaceLine } from '@makan/command-center/kit';
import { everyRow } from './stock.ts';

/** The group's warehouses in use, as a warehouse manager's warehouses on the Staff page: never an outlet's stock location, which an outlet manager holds through the outlet. */
export async function warehousePlaces(groupId: string): Promise<readonly StaffPlaceLine[]> {
  const locations = await everyRow(groupId, 'stock-locations', (location) => location.stockLocationId);
  return locations.filter((location) => location.place.kind === 'warehouse' && location.endedAt === null).map((location) => ({ role: 'warehouse-manager', placeId: location.stockLocationId, placeName: location.name }));
}
