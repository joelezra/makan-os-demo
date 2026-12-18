import type { MediaSlotSpec } from '@makan/contracts/client';

/**
 * The group's waste reasons until the owner sets them (wms.md 4.4, R-007): a
 * setting (J02), so each is a key the records keep and a name the owner may
 * change. Trimming and draining are waste with the reason trimmed while
 * Q-WMS-8 is open.
 */
export const STARTING_WASTE_REASONS = [
  { reason: 'expired', name: 'Expired' },
  { reason: 'spoiled', name: 'Spoiled' },
  { reason: 'dropped', name: 'Dropped' },
  { reason: 'overproduced', name: 'Overproduced' },
  { reason: 'trimmed', name: 'Trimmed' },
  { reason: 'returned', name: 'Returned' },
] as const;

/** The most waste reasons the group keeps, and the longest name one takes, in characters. */
export const MOST_WASTE_REASONS = 30;
export const MOST_WASTE_REASON_CHARS = 40;

/** Why a waste record's folder was not written: a photo the media store no longer holds, the store failing, or the filing process timing out. */
export const WASTE_FILING_FAULTS = ['photo missing', 'store failed', 'timed out'] as const;

/** The longest side, in pixels, the stock phone shrinks a photo of waste on the scale to before it uploads it, and the most bytes the slot takes. */
export const WASTE_PHOTO_LONGEST_SIDE = 1600;
const WASTE_PHOTO_MOST_BYTES = 8 * 1024 * 1024;

/** WMS's media: the stock phone's photos of waste on the scale, uploaded by a stock station and read by the managers who sign the night off. */
export const WMS_MEDIA_SLOTS = {
  'waste-photo': { types: ['image/jpeg', 'image/png', 'image/webp'], maxBytes: WASTE_PHOTO_MOST_BYTES, uploadBy: 'station', usedOn: ['Stock phone: waste', 'Waste sign-off'] },
} as const satisfies Readonly<Record<string, MediaSlotSpec>>;

/** A quantity a manager types to correct waste as they sign it off: whole base units, zero for waste that was never thrown away; null for anything else. */
export function wasteQuantityTyped(typed: string): number | null {
  const trimmed = typed.trim();
  return /^\d{1,9}$/.test(trimmed) ? Number(trimmed) : null;
}
