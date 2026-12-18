import type { OutletId, StockLocationsJoin } from '@makan/contracts';
import { stockLocations } from './setup.ts';

/**
 * Location scope (fnb-pos docs/spec/wms.md; journeys wms.location-scope and
 * staff.warehouse-manager-scope): the cloud holds an outlet manager to the
 * stock locations of their outlets and a warehouse manager to their own
 * warehouses, reading where each location is from the stock locations list.
 */
export const stockLocationsJoin: StockLocationsJoin = {
  projection: stockLocations,
  outletOf: (row) => {
    const { place } = stockLocations.row.parse(row);
    return place.kind === 'outlet' ? place.outletId : null;
  },
  atOutletFilter: (outletId: OutletId) => ({ place: { kind: 'outlet', outletId } }),
};
