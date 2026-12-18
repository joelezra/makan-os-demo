import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { catchPageErrors, htmlLang } from '../kit/stock-station/index.ts';
import '../kit/site/site.css';
import '../kit/stock-station/stock-station.css';
import { StockStationApp, stockStationRouteOf } from './app.tsx';

catchPageErrors({ routeOf: stockStationRouteOf });
document.documentElement.lang = htmlLang();
const root = document.getElementById('root');
if (root === null) throw new Error('stock-station.html has no #root');
createRoot(root).render(
  <StrictMode>
    <StockStationApp />
  </StrictMode>,
);
