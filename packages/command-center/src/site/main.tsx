import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { catchPageErrors, htmlLang, loadHost } from '../kit/site/index.ts';
import '../kit/site/site.css';
import { SiteApp, siteRouteOf } from './app.tsx';

/**
 * The customer ordering site's entry (site.html): the second Vite entry
 * beside the staff app's (src/main.tsx). It imports only the site kit
 * (`kit/site`) and the features' site pages (site.gen.ts), never the staff
 * kit, and the cloud serves it for the `entry: 'site'` paths
 * (cloud/src/http/statics.ts), so a customer's phone loads this bundle
 * alone. The first-load budget holds it (tools/gate/src/site-budget.ts).
 */
catchPageErrors({ routeOf: siteRouteOf });
document.documentElement.lang = htmlLang();
const root = document.getElementById('root');
if (root === null) throw new Error('site.html has no #root');
await loadHost();
createRoot(root).render(
  <StrictMode>
    <SiteApp />
  </StrictMode>,
);
