import { Suspense, useEffect } from 'react';
import { ButtonLink, GroupFaceProvider, LayerBoundary, Layers, NavProvider, PageBoundary, PlaceProvider, Reconnecting, SlotsProvider, Screen, StaffBar, StaffLayout, composeRoutes, currentStaff, hostGroup, navigate, readStaffSession, runsFeature, sayNoAnswer, strings, toSignIn, usePlace, useStaffSession, type NoAnswer, type OldLink, type Place, type RouteMatch, type RouteOfPath, type StaffSession } from './kit/index.ts';
import { uiFeatures, uiParts } from './features.gen.ts';
import { siteParts } from './site.gen.ts';
import { SignInPage } from './sign-in.tsx';

const routes = composeRoutes(uiParts, siteParts, uiFeatures);

/** The route pattern a path opens, for a page error report (kit/client-errors.ts): a feature's route, the shell's own, or `(unmatched)`; never the path. */
export const routeOfPath: RouteOfPath = (path) => {
  const found = routes.match(path);
  if (found !== undefined) return { pattern: found.route.path, staff: found.route.access === 'staff' };
  if (path === '/' || path === '/sign-in') return { pattern: path, staff: false };
  const old = routes.oldLink(path);
  return old === undefined ? { pattern: '(unmatched)', staff: false } : { pattern: '/g/:groupId/:staffPage', staff: true };
};

/** The path the page was loaded on: the cloud chose this entry for it, so a site path here is never loaded again (no reload loop). */
const loadedOn = location.pathname;

export function App() {
  return (
    <PlaceProvider holds={staffToStaff}>
      <SlotsProvider slots={routes.slots}>
        <GroupFaceProvider read={routes.groupFace}>
          <Route />
        </GroupFaceProvider>
      </SlotsProvider>
      <LayerBoundary>
        <Layers layers={routes.layers} />
      </LayerBoundary>
      <Reconnecting />
    </PlaceProvider>
  );
}

function staffToStaff(from: Place, to: Place): boolean {
  return routes.match(from.path)?.route.access === 'staff' && routes.match(to.path)?.route.access === 'staff';
}

function Route() {
  const { path, query } = usePlace();
  const found = routes.match(path);
  if (routes.ofSite(path) && path !== loadedOn) return <ToSite />;
  if (found !== undefined) {
    return (
      <NavProvider entries={routes.nav}>
        {found.route.access === 'staff' ? (
          <StaffPage found={found} query={query} />
        ) : (
          <PageBoundary key={found.route.path} kind="guest">
            <Suspense fallback={null}>
              <found.Page params={found.params} query={query} />
            </Suspense>
          </PageBoundary>
        )}
      </NavProvider>
    );
  }
  if (hostGroup() !== null) {
    if (path === '/' && routes.hostHome !== undefined) return <HostHome to={routes.hostHome} />;
  } else {
    const old = routes.oldLink(path);
    if (old !== undefined) return <OldStaffLink link={old} query={query} />;
    if (path === '/sign-in') return <SignInPage staffHome={routes.staffHome} />;
    if (path === '/') return <Home />;
  }
  return (
    <Screen kind="office" title={strings.common.notFound} bar={<StaffBar />}>
      {null}
    </Screen>
  );
}

/** A move inside the app to a page of the ordering site: loaded from the cloud, which serves the site's own entry (site.html) for it. */
function ToSite() {
  useEffect(() => {
    location.reload();
  }, []);
  return null;
}

function HostHome(props: { readonly to: string }) {
  useEffect(() => {
    navigate(props.to + location.search, { replace: true });
  }, [props.to]);
  return null;
}

function Home() {
  useEffect(() => {
    currentStaff()
      .then((staff) => {
        navigate(staff === null ? '/sign-in' : routes.staffHome, { replace: true });
      })
      .catch(() => {
        navigate('/sign-in', { replace: true });
      });
  }, []);
  return null;
}

function useSession(): StaffSession {
  const session = useStaffSession();
  const { path } = usePlace();
  useEffect(() => {
    void readStaffSession();
  }, [path]);
  const signedOut = session.state === 'signed out';
  useEffect(() => {
    if (signedOut) toSignIn();
  }, [signedOut]);
  return session;
}

function StaffPage({ found, query }: { readonly found: RouteMatch; readonly query: URLSearchParams }) {
  const session = useSession();
  if (session.state === 'offline') return <OfflineScreen why={session.why} />;
  if (session.state !== 'signed in') return null;
  if (!runsFeature(session.staff, routes.featureOf(found.route))) {
    return (
      <Screen kind="office" title={strings.common.notFound} bar={<StaffBar />}>
        {null}
      </Screen>
    );
  }
  return (
    <StaffLayout who={session.staff} onShown={routes.preloadStaffPages}>
      <PageBoundary key={found.route.path} kind="office">
        <found.Page params={found.params} query={query} groupId={session.staff.groupId} />
      </PageBoundary>
    </StaffLayout>
  );
}

function OldStaffLink({ link, query }: { readonly link: OldLink; readonly query: URLSearchParams }) {
  const session = useSession();
  const own = session.state === 'signed in' && session.staff.groupId.toLowerCase() === link.groupId;
  const search = query.toString();
  useEffect(() => {
    if (own) navigate(search === '' ? link.path : `${link.path}?${search}`, { replace: true });
  }, [own, link.path, search]);
  if (session.state === 'offline') return <OfflineScreen why={session.why} />;
  if (session.state !== 'signed in' || own) return null;
  return (
    <Screen kind="office" title={strings.staff.otherGroup} lead={strings.staff.otherGroupBody} bar={<StaffBar />}>
      <ButtonLink href={routes.staffHome}>{strings.staff.toOwnGroup}</ButtonLink>
    </Screen>
  );
}

function OfflineScreen({ why }: { readonly why: NoAnswer }) {
  return (
    <Screen kind="office" title={sayNoAnswer({ why })} bar={<StaffBar />}>
      {null}
    </Screen>
  );
}
