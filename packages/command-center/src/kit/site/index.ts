/**
 * `@makan/command-center/kit/site`: the lean kit of the customer ordering
 * site, what a feature's site pages (features/<f>/ui/site.ts and the pages it
 * binds) import in place of `@makan/command-center/kit`. It holds none of the
 * staff kit: no staff frame, no radix Select or Menu, no fflate, uqr or jsqr,
 * no Tailwind stylesheet, so the site's first load stays inside its budget
 * (tools/gate/src/site-budget.ts fails a build whose first load pulls one in).
 *
 * The 3D cabinet tier (U7b) joins as a lazy chunk: code under kit/site/3d/,
 * reached only by a dynamic `import()` after the page is interactive. The
 * budget counts those chunks apart, against the 3D budget, and fails the
 * build if one reaches the first load.
 */
export { bindSitePages, composeSiteRoutes, type ComposedSiteRoutes, type SiteUi } from './routes.ts';
export { SiteBoundary, SiteButton, SiteScreen } from './screen.tsx';
export { DonePanel, InfoCard, MenuItemTile, PickCard, SiteAction, SiteChoices, SiteFigures, SiteFrame, SiteGrid, SiteHeading, SiteHero, SiteNotice, SiteTabs, SiteTextField, SiteTopBar, SummaryCard, TotalBar, WeightMeter, type SiteActionState, type SiteChoice, type SitePicture, type SummaryLine, type TileLabels } from './parts.tsx';
export { Unanswered, marketFormat, newCommandId, publicMediaUrl, reader, rowsOf, seamsOff, siteIssuer, type BearerCode, type Issued, type IssueRefusal, type MarketFormat, type NoAnswer, type ProjectionName, type Reader, type Shown, type ShownRow, type ShowQuery, type SiteIssueOptions, type SiteIssuer, type WireOutcome } from './cloud.ts';
export { siteStrings, type SiteStrings } from './strings.ts';
export type { Page, PageProps, RouteMatch, SitePageLoaders } from '../pages.ts';
export { catchPageErrors, type RouteOfPath } from '../client-errors.ts';
export { byLocale, htmlLang, locale, type Locale } from '../locale.ts';
export { hostGroup, loadHost, publicLink, publicPath } from '../host.ts';
export { navigate, usePlace, type Place } from '../router.ts';
export { PlaceProvider } from '../place.tsx';
export { command, SignedOut } from '../api.ts';
