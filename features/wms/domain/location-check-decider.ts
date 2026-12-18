import { GROUP_ROW, accept, deciderFor, refuse, row } from '@makan/contracts';
import { StockStationLocationCheckSet, stockStationLocationCheck } from './location-check.ts';
import { STARTING_LOCATION_CHECK, WITHIN_METRES } from './location-check.values.ts';
import type { declared } from './manifest.ts';
import { StockLocationMapPointSet } from './map-point.ts';
import { locationFault } from './movement-decide.ts';
import { stockLocations } from './setup.ts';

const { on } = deciderFor<typeof declared>();

/** The stock station location check's handlers: the owner's setting, and each stock location's map point. */
export const locationCheckDecider = {
  'set stock station location check': on('set stock station location check', {
    load: () => ({ held: row(stockStationLocationCheck, GROUP_ROW) }),
    decide(state, command) {
      const { whenAway, withinMetres } = command.body;
      if (withinMetres < WITHIN_METRES.least || withinMetres > WITHIN_METRES.most) return refuse('distance out of range', { withinMetres, least: WITHIN_METRES.least, most: WITHIN_METRES.most });
      const was = state.held ?? STARTING_LOCATION_CHECK;
      return accept([StockStationLocationCheckSet.emit({ whenAway, withinMetres, was: { whenAway: was.whenAway, withinMetres: was.withinMetres } }, {})]);
    },
  }),

  'set stock location map point': on('set stock location map point', {
    load: (command) => ({ location: row(stockLocations, command.body.stockLocationId) }),
    decide(state, command) {
      const { stockLocationId, mapPoint } = command.body;
      const places = locationFault([{ stockLocationId, held: state.location }]);
      if (places !== undefined) return places;
      return accept([StockLocationMapPointSet.emit({ stockLocationId, mapPoint, was: state.location?.mapPoint ?? null }, {})]);
    },
  }),
};
