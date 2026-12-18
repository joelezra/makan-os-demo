import type { ZodType } from 'zod';
import type { OutletId } from '../ids.ts';
import type { MediaId } from './media.ts';
import type { AnyEventKind } from './event.ts';

/**
 * An event kind the cloud sends down to stations (fnb-pos
 * docs/spec/station-sync.md 1.2). A feature lists its own; nothing is down by
 * default, so a new kind never reaches a kiosk by accident. An outlet-scoped
 * kind goes only to the outlet its envelope names; a group kind goes to every
 * outlet, or, given `outletOf`, only to the outlet its payload names.
 */
export interface DownKind {
  readonly event: AnyEventKind;
  /** For a group kind about one outlet: the outlet its payload (as read, upcast to the latest version) names. */
  readonly outletOf?: (payload: unknown) => OutletId;
  /** The public photo the event points at, which a kiosk keeps for when it is offline (station-sync.md 3): a slot of the feature's media and the media id, or null for none. */
  readonly photo?: (payload: unknown) => DownPhoto | null;
}

/** A photo a down event points at, in one of its feature's public media slots. */
export interface DownPhoto {
  readonly slot: string;
  readonly mediaId: MediaId;
}

type PayloadOf<E extends AnyEventKind> = E['payload'] extends ZodType<infer P> ? P : never;

/**
 * Send this kind down to stations: `down(ItemCreated)`; `down(OutletSet, { outletOf: (payload) => payload.outletId })`
 * for a group kind about one outlet; `photo` for a kind that points at a public photo a kiosk keeps.
 */
export function down<E extends AnyEventKind>(event: E, options: { readonly outletOf?: (payload: PayloadOf<E>) => OutletId; readonly photo?: (payload: PayloadOf<E>) => DownPhoto | null } = {}): DownKind {
  return Object.freeze({
    event,
    ...(options.outletOf !== undefined && { outletOf: options.outletOf as (payload: unknown) => OutletId }),
    ...(options.photo !== undefined && { photo: options.photo as (payload: unknown) => DownPhoto | null }),
  });
}
