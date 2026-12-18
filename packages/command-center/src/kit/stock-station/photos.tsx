import { useId } from 'react';
import { uploadMedia, type MediaUpload } from '../api.ts';
import type { BoundStockStation } from './binding.ts';

/** A photo the phone took for a record: its key on the page, and a local address to show it before and after it is sent. */
export interface TakenPhoto {
  readonly key: string;
  readonly url: string;
}

/**
 * The phone's camera, opened by a big button (a file input that asks for
 * the back camera), and the photos taken so far as thumbnails, each with a
 * button that drops it. `onTake` gets each picture as the camera gave it;
 * the page shrinks and sends it.
 */
export function PhotoTaker({ label, takeLabel, removeLabel, photos, most, busy, onTake, onRemove }: {
  readonly label: string;
  readonly takeLabel: string;
  readonly removeLabel: string;
  readonly photos: readonly TakenPhoto[];
  readonly most: number;
  readonly busy: boolean;
  readonly onTake: (picture: File) => void;
  readonly onRemove: (key: string) => void;
}) {
  const id = useId();
  const full = photos.length >= most;
  return (
    <div className="stock-station-photos" role="group" aria-label={label}>
      {photos.length > 0 ? (
        <ul className="stock-station-thumbs">
          {photos.map((photo, i) => (
            <li key={photo.key} className="stock-station-thumb">
              <img src={photo.url} alt={`${label} ${String(i + 1)}`} data-testid="taken-photo" />
              <button
                type="button"
                className="stock-station-thumb-remove"
                aria-label={`${removeLabel} ${String(i + 1)}`}
                onClick={() => {
                  onRemove(photo.key);
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {full ? null : (
        <label className={`site-action stock-station-camera${busy ? ' is-waiting' : ''}`} htmlFor={id}>
          {takeLabel}
          <input
            id={id}
            className="stock-station-camera-input"
            type="file"
            accept="image/*"
            capture="environment"
            disabled={busy}
            data-testid="take-photo"
            onChange={(event) => {
              const picture = event.target.files?.[0];
              event.target.value = '';
              if (picture !== undefined) onTake(picture);
            }}
          />
        </label>
      )}
    </div>
  );
}

const JPEG_QUALITY = 0.85;

/** A camera picture shrunk so its longest side is at most `longestSide` pixels, as a JPEG; the picture itself when the browser cannot draw it. */
export async function shrinkPhoto(picture: Blob, longestSide: number): Promise<Blob> {
  const bitmap = await createImageBitmap(picture).catch(() => null);
  if (bitmap === null) return picture;
  const scale = Math.min(1, longestSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  if (context === null) return picture;
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const shrunk = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY);
  });
  return shrunk ?? picture;
}

/** Sends a photo into a feature's media slot as the station (the slot must let a station upload), once: the medium's id, or the cloud's HTTP status. */
export function uploadStationPhoto(station: BoundStockStation, feature: string, slot: string, photo: Blob): Promise<MediaUpload> {
  return uploadMedia(station.binding.groupId, feature, slot, photo, station.as);
}
