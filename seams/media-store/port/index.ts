import { defineSeam, type MediaStoreAdapter } from '@makan/contracts';

/**
 * The media store seam: keep the bytes of a picture, a recording or a voice
 * note under a key, and hand them back. Adapters: the emulator (memory,
 * ../emulator), local disk and Google Cloud Storage (../adapters), picked by
 * MEDIA_STORE. The adapter interface is the kit's `MediaStoreAdapter`
 * (contracts kit/media.ts), because the cloud calls it for every feature that
 * declares media, not a process of one feature.
 */
export const MEDIA_STORE_SCENARIOS = ['stored', 'store-down'] as const;

export const mediaStore = defineSeam<MediaStoreAdapter>()('media store', MEDIA_STORE_SCENARIOS);
export type MediaStoreSeam = typeof mediaStore;
