import type { BundledImage } from '@makan/station/kit';
import banner from './ads/banner.webp';
import start from './ads/start.webp';

/** One ad the kiosk shows: a picture today; a video is the same slot with another kind, when the kit plays one. */
interface KioskAd {
  readonly kind: 'image';
  readonly image: BundledImage;
}

/**
 * The kiosk's ad slots, as the manager's settings will hold them (Joel
 * 2026-11-15: "start page with ad space ... top banner for ads/promos"): the
 * start page's full-screen ad and the order page's top banner. Until those
 * settings exist (a command-centre page, set from CRM campaigns and media),
 * every station shows these, made of Kampong Mala's own logo and pictures.
 */
export interface KioskAds {
  /** The start page, full screen: portrait, 4 by 5. */
  readonly start: KioskAd;
  /** The order page's top banner: 5 by 1. */
  readonly banner: KioskAd;
}

export const DEFAULT_ADS: KioskAds = {
  start: { kind: 'image', image: start },
  banner: { kind: 'image', image: banner },
};
