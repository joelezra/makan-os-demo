import { z } from 'zod';
import { GROUP_KIND, OPERATIONS_GATE, StockLocationId, defineCommand, defineEvent } from '@makan/contracts';

/** A point on the map: degrees north and east, as a phone's location reads them. */
export const MapPoint = z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) });

const SetStockLocationMapPoint = defineCommand({
  kind: 'set stock location map point',
  intent:
    "A manager sets where a stock location is on the map, the point its stock station's readings are measured from, or clears it (`mapPoint` null), which stops the location check there. A stock location the group does not have or has ended is refused, with nothing recorded.",
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({ stockLocationId: StockLocationId, mapPoint: MapPoint.nullable() }),
});

export const mapPointCommands = [SetStockLocationMapPoint] as const;

export const StockLocationMapPointSet = defineEvent({
  kind: 'stock location map point set',
  version: 1,
  intent: "A stock location's map point as it now stands (null: none, so it is never checked), and what it was.",
  payload: z.object({ stockLocationId: StockLocationId, mapPoint: MapPoint.nullable(), was: MapPoint.nullable() }),
  traits: GROUP_KIND,
});

export const mapPointEvents = [StockLocationMapPointSet] as const;

export const mapPointCommandEntries = {
  'set stock location map point': { command: SetStockLocationMapPoint, emits: ['stock location map point set'], refuses: ['unknown stock location', 'stock location ended'] },
} as const;

export const mapPointEventEntries = { 'stock location map point set': StockLocationMapPointSet } as const;
