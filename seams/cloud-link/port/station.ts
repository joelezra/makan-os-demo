import { defineStationPort } from '@makan/contracts';
import { cloudLink, cloudLinkTraits, type CloudLinkAdapter } from './index.ts';

const CAUSE = 'this station runs no cloud link: its adapter did not start';

const offline: CloudLinkAdapter = {
  pull: () => Promise.resolve({ outcome: 'failed', cause: CAUSE }),
  photo: () => Promise.resolve(null),
  command: () => Promise.resolve({ outcome: 'failed', cause: CAUSE }),
  show: () => Promise.resolve({ outcome: 'failed', cause: CAUSE }),
  upload: () => Promise.resolve({ status: 'unreachable', cause: CAUSE }),
  claim: () => Promise.resolve({ claim: 'failed', cause: CAUSE }),
};

/** The link to the cloud on a station; offline, every call fails as with no network, so the kiosk keeps to what it holds. */
export const stationPort = defineStationPort({
  seam: cloudLink,
  traits: cloudLinkTraits,
  offline,
});
