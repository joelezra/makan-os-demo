import { NotHere, PlaceProvider, StockStationBoundary, StockStationShell, composeStockStationRoutes, usePlace, type RouteOfPath } from '../kit/stock-station/index.ts';
import { stockStationParts } from '../stock-station.gen.ts';

const routes = composeStockStationRoutes(stockStationParts);

/** The stock station route pattern a path opens, for a page error report (kit/client-errors.ts): never the path. */
export const stockStationRouteOf: RouteOfPath = (path) => {
  const found = routes.match(path);
  return { pattern: found === undefined ? '(unmatched)' : found.route.path, staff: false };
};

export function StockStationApp() {
  return (
    <PlaceProvider holds={() => false}>
      <StockStationShell>
        <Route />
      </StockStationShell>
    </PlaceProvider>
  );
}

function Route() {
  const { path, query } = usePlace();
  const found = routes.match(path);
  if (found === undefined) return <NotHere />;
  return (
    <StockStationBoundary key={found.route.path}>
      <found.Page params={found.params} query={query} />
    </StockStationBoundary>
  );
}
