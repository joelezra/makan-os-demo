import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App, routeOfPath } from './app.tsx';
import { catchPageErrors, htmlLang, loadHost } from './kit/index.ts';
import './kit/kit.css';
import './styles.css';

catchPageErrors({ routeOf: routeOfPath });
document.documentElement.lang = htmlLang();
const root = document.getElementById('root');
if (root === null) throw new Error('index.html has no #root');
await loadHost();
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
