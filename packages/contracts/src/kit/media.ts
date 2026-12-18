import { z } from 'zod';
import type { Seam } from './seam.ts';
import type { MediaSlotSpec } from '../client.ts';
import type { AnyCommandKind } from './command.ts';
import type { AnyProjection } from './projection.ts';

export { ASPECT_TOLERANCE, sizeNeeded, sizeProblem, type MediaSize, type MediaSlotSpec } from '../client.ts';

/**
 * Media: pictures, recordings and voice that a feature's items point at,
 * kept out of the event log in a media store (a seam: an emulator, local
 * disk, a cloud bucket). A feature declares its slots on the manifest
 * (`media`); the cloud serves the uploads into them and the reads out of
 * them for every feature that declares one (cloud/src/http/media.ts), so it
 * names no feature and no store.
 *
 * An upload streams through the cloud: the cloud checks the type twice, the
 * declared content type against the slot and the first bytes against that
 * type, and stops the stream past the slot's `maxBytes`. The log holds the
 * medium's id, never its bytes.
 */
/**
 * An image's width and height read from its first bytes: PNG from its IHDR,
 * WebP from its VP8, VP8L or VP8X header, JPEG from its first start-of-frame
 * marker. `more` while the bytes so far do not reach it; null for bytes that
 * are not one of the three or carry no size.
 */
export function imageSizeOf(contentType: string, head: Uint8Array): { readonly width: number; readonly height: number } | 'more' | null {
  const at = (i: number) => head[i] ?? 0;
  const be16 = (i: number) => (at(i) << 8) | at(i + 1);
  const be32 = (i: number) => ((at(i) << 24) >>> 0) + (at(i + 1) << 16) + (at(i + 2) << 8) + at(i + 3);
  const le24 = (i: number) => at(i) | (at(i + 1) << 8) | (at(i + 2) << 16);
  const ascii = (i: number, length: number) => String.fromCharCode(...head.subarray(i, i + length));
  switch (contentType) {
    case 'image/png':
      if (head.length < 24) return 'more';
      return ascii(12, 4) === 'IHDR' ? { width: be32(16), height: be32(20) } : null;
    case 'image/webp': {
      if (head.length < 30) return 'more';
      const chunk = ascii(12, 4);
      if (chunk === 'VP8 ') return { width: (at(26) | (at(27) << 8)) & 0x3fff, height: (at(28) | (at(29) << 8)) & 0x3fff };
      if (chunk === 'VP8L') return { width: 1 + (((at(22) & 0x3f) << 8) | at(21)), height: 1 + (((at(24) & 0x0f) << 10) | (at(23) << 2) | ((at(22) & 0xc0) >> 6)) };
      if (chunk === 'VP8X') return { width: 1 + le24(24), height: 1 + le24(27) };
      return null;
    }
    case 'image/jpeg': {
      let i = 2;
      for (;;) {
        if (i + 4 > head.length) return 'more';
        if (at(i) !== 0xff) return null;
        const marker = at(i + 1);
        if (marker === 0xff) {
          i += 1;
          continue;
        }
        if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
          i += 2;
          continue;
        }
        if (marker === 0xd9 || marker === 0xda) return null;
        const length = be16(i + 2);
        if (length < 2) return null;
        const frame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
        if (frame) return i + 9 > head.length ? 'more' : { width: be16(i + 7), height: be16(i + 5) };
        i += 2 + length;
      }
    }
    default:
      return null;
  }
}

/** A stored medium's id: a UUIDv7 and its type's extension (MEDIA_EXTENSIONS), as the cloud answers an upload. */
export const MEDIA_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.[a-z0-9]{2,4}$/;
export const MediaId = z.string().regex(MEDIA_ID_PATTERN).brand<'MediaId'>();
export type MediaId = z.infer<typeof MediaId>;

/** A feature's name as a command names it (`set media slot`'s `feature`): lower case words joined by dashes. */
export const FeatureName = z.string().max(64).regex(/^[a-z][a-z0-9-]*$/).brand<'FeatureName'>();
export type FeatureName = z.infer<typeof FeatureName>;

/** A media slot's name within its feature (`site-logo`): lower case words joined by dashes. */
export const MediaSlotName = z.string().max(64).regex(/^[a-z][a-z0-9-]*$/).brand<'MediaSlotName'>();
export type MediaSlotName = z.infer<typeof MediaSlotName>;

/** The body of the command that points a single slot at an upload, or at none: the slot by its feature and name. */
export const SetMediaSlotBody = z.object({ feature: FeatureName, slot: MediaSlotName, mediaId: MediaId.nullable() });
export type SetMediaSlotBody = z.infer<typeof SetMediaSlotBody>;

/**
 * Where a group's single slots are set (`single` on a slot): declared by one
 * feature only. Its `set` command takes a SetMediaSlotBody, and the cloud
 * answers `invalid` before the decider when the body names no single slot
 * of the registry, so the feature that holds the slots names no other.
 */
export interface MediaSlotsJoin {
  readonly set: AnyCommandKind;
}

/** A single slot as the registry lists it: its feature, its name, its title (which a single slot always states) and what it declares. */
export interface SingleSlot {
  readonly feature: string;
  readonly slot: string;
  readonly title: string;
  readonly spec: MediaSlotSpec;
}

/** The content types a slot may state a size for: the ones imageSizeOf reads. */
export const SIZED_TYPES: readonly string[] = ['image/png', 'image/webp', 'image/jpeg'];

/** A stored object's key: `<group>/<feature>/<media id>`, or `<group>/<feature>/<slot>/<media id>` for a public slot's, where the media id is a UUIDv7 and its type's extension. */
export type MediaKey = string;

/** Where the store keeps a private upload of a feature: `<group>/<feature>/<media id>`, what a process copies from when it files a medium elsewhere. */
export const mediaKeyOf = (groupId: string, feature: string, mediaId: string): MediaKey => `${groupId}/${feature}/${mediaId}`;

/** What a store answers a read: a short-lived link to fetch it from (a signed URL), or its bytes for the cloud to stream on. */
export type MediaRead =
  | { readonly kind: 'link'; readonly url: string }
  | { readonly kind: 'bytes'; readonly contentType: string; readonly bytes: number; readonly body: AsyncIterable<Uint8Array> };

/** The interface every media store adapter implements; the cloud calls it, never a feature. */
export interface MediaStoreAdapter {
  /** Store the bytes under `key`. The cloud has checked the type and counts the bytes as they pass; a store that throws leaves nothing readable under the key. */
  put(object: { readonly key: MediaKey; readonly contentType: string; readonly body: AsyncIterable<Uint8Array> }): Promise<{ readonly bytes: number }>;
  /** The object under `key`, or null. A link expires after `expiresInSeconds`. */
  read(key: MediaKey, options: { readonly expiresInSeconds: number }): Promise<MediaRead | null>;
  /** Copy the object under `from` to `to` inside the store, replacing what `to` held, without its bytes passing through the cloud; null, and nothing written, when `from` holds nothing. */
  copy(object: { readonly from: MediaKey; readonly to: MediaKey }): Promise<{ readonly bytes: number } | null>;
  /** Store `value` under `key` as JSON (application/json, UTF-8, two-space indented, ending in a newline): a record a feature files beside its media, serialised here, at the exit, never in domain code (E06). */
  putJson(object: { readonly key: MediaKey; readonly value: unknown }): Promise<{ readonly bytes: number }>;
}

export type MediaStoreSeam = Seam<string, MediaStoreAdapter, string>;

/** What a manifest declares: the store's seam, and the slots by name. Uploads are staff's (a station's too where a slot says so); reads are an owner's (another staff member's where `readThrough` lets them), but a public slot's. */
export interface FeatureMedia {
  readonly seam: MediaStoreSeam;
  readonly slots: Readonly<Record<string, MediaSlotSpec>>;
  /**
   * Who besides an owner reads the feature's private media: a staff member
   * to whom a query of `projection` naming the medium (`queryOf`) answers a
   * row, so the projection's own `staffReads` scopes the medium as it scopes
   * the row that names it (a waste photo to the managers of the stock
   * location the waste was thrown away at). Left out, or with no row, only
   * an owner. A public slot's is read by anyone.
   */
  readonly readThrough?: { readonly projection: AnyProjection; readonly queryOf: (mediaId: MediaId) => unknown };
}

/** The extension a stored medium's id ends in, by content type. */
export const MEDIA_EXTENSIONS: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'video/webm': 'webm',
  'video/mp4': 'mp4',
  'audio/webm': 'webm',
  'audio/mp4': 'm4a',
  'audio/ogg': 'ogg',
};

/**
 * Whether the first bytes of an upload are what its content type says: PNG
 * and JPEG by signature, WebP by RIFF and `WEBP` at offset 8, WebM by its
 * EBML header, MP4 by `ftyp` at offset 4, Ogg by `OggS`. A type with no known
 * signature is refused.
 */
export function sniffMatches(contentType: string, head: Uint8Array): boolean {
  const starts = (bytes: readonly number[], at = 0) => bytes.every((byte, i) => head[at + i] === byte);
  switch (contentType) {
    case 'image/png':
      return starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'image/jpeg':
      return starts([0xff, 0xd8, 0xff]);
    case 'image/webp':
      return starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8);
    case 'video/webm':
    case 'audio/webm':
      return starts([0x1a, 0x45, 0xdf, 0xa3]);
    case 'video/mp4':
    case 'audio/mp4':
      return starts([0x66, 0x74, 0x79, 0x70], 4);
    case 'audio/ogg':
      return starts([0x4f, 0x67, 0x67, 0x53]);
    default:
      return false;
  }
}

/** The bytes sniffMatches needs to decide. */
export const SNIFF_BYTES = 12;
