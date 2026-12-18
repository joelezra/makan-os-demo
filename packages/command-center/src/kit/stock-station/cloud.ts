import type { AnyFeature, InputOf } from '@makan/contracts';
import { cliName } from '@makan/contracts/client';
import { Unanswered, command, type WireOutcome } from '../api.ts';
import type { Issued } from '../issuer.ts';
import type { BoundStockStation } from './binding.ts';

export { Unanswered, newCommandId, reader, rowsOf, type NoAnswer, type ProjectionName, type Reader, type Shown, type ShownRow, type ShowQuery, type WireOutcome } from '../api.ts';
export type { Issued, IssueRefusal } from '../issuer.ts';

type CommandName<F extends AnyFeature> = keyof F['commands'] & string;
type CommandInput<F extends AnyFeature, K extends CommandName<F>> = InputOf<F['commands'][K]['command']>;

export interface StockStationIssuer<F extends AnyFeature> {
  readonly feature: F['name'];
  /** POST /api/g/:groupId/:feature/:command in the station's group, as the station (its `station` header), under `commandId`, retried until answered. */
  issue<K extends CommandName<F>>(station: BoundStockStation, command: K, body: CommandInput<F, K>, commandId: string): Promise<Issued<F, K>>;
}

/**
 * How a page of the stock station app sends a command: as the station the
 * phone was bound as, never as staff (the cloud's actor is then the device,
 * `{ kind: 'device', stationId }`), in the group of its binding. Typed by
 * the manifest like the staff kit's issuer (`stockStationIssuer<typeof
 * feature>('wms')`). Unanswered within the kit's retry window, it resolves
 * the kit's Unanswered, never throws it. A station unbound since answers
 * `unauthenticated` (`unknown station`): the page asks to pair again.
 */
export function stockStationIssuer<F extends AnyFeature>(feature: F['name']): StockStationIssuer<F> {
  return {
    feature,
    issue: async <K extends CommandName<F>>(station: BoundStockStation, name: K, body: CommandInput<F, K>, commandId: string): Promise<Issued<F, K>> => {
      let answer: WireOutcome;
      try {
        answer = await command(station.binding.groupId, feature, cliName(name), body, commandId, station.as);
      } catch (error) {
        if (error instanceof Unanswered) return error;
        throw error;
      }
      return answer as Issued<F, K>;
    },
  };
}
