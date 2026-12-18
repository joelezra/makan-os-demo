import { bindStockStationPages } from '@makan/command-center/kit/stock-station';
import { routes } from '../domain/values.ts';

/** WMS's pages on the stock station app (the stock phone): its home and the four things it records, each a lazy page. */
export const stockStation = bindStockStationPages(routes, {
  stockStation: () => import('./stock-station/home.tsx'),
  stockStationSupplierDelivery: () => import('./stock-station/supplier-delivery.tsx'),
  stockStationSendTransfer: () => import('./stock-station/send-transfer.tsx'),
  stockStationReceiveTransfer: () => import('./stock-station/receive-transfer.tsx'),
  stockStationWaste: () => import('./stock-station/waste.tsx'),
});
