import { bindScreens } from '@makan/station/kit';
import { ReprintReceipt, feature } from '../domain/index.ts';
import { screens } from '../domain/values.ts';
import { Done } from './done.tsx';
import { Order } from './order.tsx';
import { endOpenDrafts } from './order-state.ts';
import { Pay } from './pay.tsx';
import { Start } from './start.tsx';
import { Tags } from './tags.tsx';
import { KioskDemo } from './demo.tsx';
import { readStationIdleTimes } from './idle-times.ts';

/** The self-serve kiosk's order screens (board: B with pictures) and what Start over and idle end. */
export const station = bindScreens(feature.name, screens, { start: Start, order: Order, tags: Tags, pay: Pay, done: Done }, {
  reset: endOpenDrafts,
  demo: KioskDemo,
  demoReprint: ReprintReceipt,
  idleTimes: readStationIdleTimes,
});
