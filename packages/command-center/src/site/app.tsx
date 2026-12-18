import { Suspense, useEffect } from 'react';
import { PlaceProvider, SiteBoundary, SiteScreen, composeSiteRoutes, siteStrings, usePlace, type RouteOfPath } from '../kit/site/index.ts';
import { siteParts } from '../site.gen.ts';

const routes = composeSiteRoutes(siteParts);

/** The site route pattern a path opens, for a page error report (kit/client-errors.ts): never the path. */
export const siteRouteOf: RouteOfPath = (path) => {
  const found = routes.match(path);
  return { pattern: found === undefined ? '(unmatched)' : found.route.path, staff: false };
};

/** The path the page was loaded on: the cloud chose this entry for it. */
const loadedOn = location.pathname;

export function SiteApp() {
  return (
    <PlaceProvider holds={() => false}>
      <Route />
    </PlaceProvider>
  );
}

function Route() {
  const { path, query } = usePlace();
  const found = routes.match(path);
  if (found !== undefined) {
    return (
      <SiteBoundary key={found.route.path}>
        <Suspense fallback={null}>
          <found.Page params={found.params} query={query} />
        </Suspense>
      </SiteBoundary>
    );
  }
  if (path !== loadedOn) return <ElsewhereInTheApp />;
  return <SiteScreen title={siteStrings.notHereTitle} lead={siteStrings.notHereLead} />;
}

/** A move inside the site to a path it has no page for (a member page, sign-in): loaded from the cloud, which serves that path's own entry. */
function ElsewhereInTheApp() {
  useEffect(() => {
    location.reload();
  }, []);
  return null;
}
