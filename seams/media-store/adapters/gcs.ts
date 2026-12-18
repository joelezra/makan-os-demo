import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Writable } from 'node:stream';
import type { MediaStoreAdapter } from '@makan/contracts';
import { bodyOf, jsonFileBytes } from './json.ts';

/**
 * The media store in a private Google Cloud Storage bucket. Puts stream into
 * the object (a recording resumable, so 100 MB survives a dropped chunk); reads answer a V4 signed URL that expires after the seconds the
 * cloud asks for (minutes), so the browser fetches the bytes from Google and
 * no object is ever public.
 *
 * Credentials are Application Default Credentials: the Cloud Run service
 * account, or GOOGLE_APPLICATION_CREDENTIALS locally. Signing a URL without a
 * key file goes through the IAM signBlob API, so that account needs
 * roles/iam.serviceAccountTokenCreator on itself besides
 * roles/storage.objectAdmin on the bucket.
 *
 * Deletion is the bucket's job, not this code's: a lifecycle rule deletes
 * objects 90 days old (FEATURE.md of features/feedback has the bucket set-up).
 */
interface GcsFile {
  createWriteStream(options: { readonly contentType: string; readonly resumable: boolean; readonly metadata: { readonly cacheControl: string } }): Writable;
  exists(): Promise<[boolean]>;
  getSignedUrl(options: { readonly version: 'v4'; readonly action: 'read'; readonly expires: number }): Promise<[string]>;
  copy(destination: string): Promise<unknown>;
  getMetadata(): Promise<readonly [{ readonly size?: string | number }, ...unknown[]]>;
}

export interface GcsBucket {
  file(name: string): GcsFile;
}

/** `bucket` is asked for on first use, so a cloud that never stores media never loads the storage client. */
export function gcsAdapter(bucket: () => Promise<GcsBucket>, options: { readonly now?: () => number } = {}): MediaStoreAdapter {
  const now = options.now ?? Date.now;
  const adapter: MediaStoreAdapter = {
    async put({ key, contentType, body }) {
      const file = (await bucket()).file(key);
      const { counted, total } = counting(body);
      // The size is unknown until the stream ends: a recording (up to 100 MB) goes resumable, a picture or voice note in one request.
      const resumable = contentType.startsWith('video/');
      await pipeline(Readable.from(counted), file.createWriteStream({ contentType, resumable, metadata: { cacheControl: 'private, max-age=0, no-store' } }));
      return { bytes: total() };
    },
    async read(key, { expiresInSeconds }) {
      const file = (await bucket()).file(key);
      const [exists] = await file.exists();
      if (!exists) return null;
      const [url] = await file.getSignedUrl({ version: 'v4', action: 'read', expires: now() + expiresInSeconds * 1000 });
      return { kind: 'link', url };
    },
    async copy({ from, to }) {
      const store = await bucket();
      const source = store.file(from);
      const [exists] = await source.exists();
      if (!exists) return null;
      const target = store.file(to);
      await source.copy(to);
      const [metadata] = await target.getMetadata();
      return { bytes: Number(metadata.size ?? 0) };
    },
    putJson: ({ key, value }) => adapter.put({ key, contentType: 'application/json', body: bodyOf(jsonFileBytes(value)) }),
  };
  return adapter;
}

function counting(body: AsyncIterable<Uint8Array>): { readonly counted: AsyncIterable<Uint8Array>; readonly total: () => number } {
  let bytes = 0;
  async function* pass() {
    for await (const chunk of body) {
      bytes += chunk.length;
      yield chunk;
    }
  }
  return { counted: pass(), total: () => bytes };
}
