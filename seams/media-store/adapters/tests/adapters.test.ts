import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { diskAdapter } from '../disk.ts';
import { gcsAdapter, type GcsBucket } from '../gcs.ts';
import { adapters } from '../index.ts';

async function* bytes(...chunks: number[][]): AsyncIterable<Uint8Array> {
  for (const chunk of chunks) {
    await Promise.resolve();
    yield Uint8Array.from(chunk);
  }
}
async function* failing(): AsyncIterable<Uint8Array> {
  await Promise.resolve();
  yield Uint8Array.from([1]);
  throw new Error('the browser went away');
}
async function collect(body: AsyncIterable<Uint8Array>): Promise<number[]> {
  const out: number[] = [];
  for await (const chunk of body) out.push(...chunk);
  return out;
}

describe('media store adapters: settings', () => {
  it('disk needs nothing (MEDIA_DIR defaults), and is the default outside local and test', () => {
    expect(adapters.real['disk']?.fromEnv({})).toMatchObject({ ok: true });
    expect(adapters.outsideDev).toBe('disk');
  });

  it('gcs names a missing or malformed bucket', () => {
    expect(adapters.real['gcs']?.fromEnv({})).toEqual({ ok: false, problems: ['needs MEDIA_BUCKET'] });
    expect(adapters.real['gcs']?.fromEnv({ MEDIA_BUCKET: 'gs://makan' })).toEqual({ ok: false, problems: ['MEDIA_BUCKET must be a bucket name, without gs://'] });
    expect(adapters.real['gcs']?.fromEnv({ MEDIA_BUCKET: 'makan-feedback-staging' })).toMatchObject({ ok: true });
  });
});

describe('disk adapter', () => {
  let root = '';
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('writes the object at its key and reads it back with its type', async () => {
    root = await mkdtemp(join(tmpdir(), 'media-'));
    const store = diskAdapter(root);
    expect(await store.put({ key: 'g/notes/a.png', contentType: 'image/png', body: bytes([1, 2], [3]) })).toEqual({ bytes: 3 });
    const read = await store.read('g/notes/a.png', { expiresInSeconds: 60 });
    expect(read).toMatchObject({ kind: 'bytes', contentType: 'image/png', bytes: 3 });
    expect(read?.kind === 'bytes' ? await collect(read.body) : []).toEqual([1, 2, 3]);
    expect(await store.read('g/notes/none.png', { expiresInSeconds: 60 })).toBeNull();
  });

  it('a stream cut off halfway leaves nothing, and a key may not leave the root', async () => {
    root = await mkdtemp(join(tmpdir(), 'media-'));
    const store = diskAdapter(root);
    await expect(store.put({ key: 'g/notes/b.webm', contentType: 'video/webm', body: failing() })).rejects.toThrow('went away');
    expect(await readdir(join(root, 'g', 'notes'))).toEqual([]);
    await expect(store.put({ key: '../escape.png', contentType: 'image/png', body: bytes([1]) })).rejects.toThrow('leaves the store');
  });

  it('copies an object to another key with its type, and answers null for a key that holds nothing', async () => {
    root = await mkdtemp(join(tmpdir(), 'media-'));
    const store = diskAdapter(root);
    await store.put({ key: 'g/till/a.jpg', contentType: 'image/jpeg', body: bytes([1, 2, 3]) });
    expect(await store.copy({ from: 'g/till/a.jpg', to: 'g/till/stock/l/2026-12-20/waste/m/photo-1.jpg' })).toEqual({ bytes: 3 });
    const read = await store.read('g/till/stock/l/2026-12-20/waste/m/photo-1.jpg', { expiresInSeconds: 60 });
    expect(read).toMatchObject({ kind: 'bytes', contentType: 'image/jpeg', bytes: 3 });
    expect(await store.copy({ from: 'g/till/none.jpg', to: 'g/till/b.jpg' })).toBeNull();
    await expect(store.copy({ from: 'g/till/a.jpg', to: '../escape.jpg' })).rejects.toThrow('leaves the store');
  });

  it('writes a value as an indented JSON file ending in a newline', async () => {
    root = await mkdtemp(join(tmpdir(), 'media-'));
    const store = diskAdapter(root);
    expect(await store.putJson({ key: 'g/till/x/entry.json', value: { layout: 1, name: 'Bak kut teh' } })).toEqual({ bytes: 43 });
    expect(await readFile(join(root, 'g', 'till', 'x', 'entry.json'), 'utf8')).toBe('{\n  "layout": 1,\n  "name": "Bak kut teh"\n}\n');
  });
});

describe('gcs adapter', () => {
  const fakeBucket = () => {
    const objects = new Map<string, { contentType: string; data: number[]; resumable: boolean }>();
    const bucket: GcsBucket = {
      file: (name) => ({
        createWriteStream: ({ contentType, resumable }) => {
          const data: number[] = [];
          return new Writable({
            write(chunk: Uint8Array, _encoding, done) {
              data.push(...chunk);
              done();
            },
            final(done) {
              objects.set(name, { contentType, data, resumable });
              done();
            },
          });
        },
        exists: () => Promise.resolve([objects.has(name)] as [boolean]),
        getSignedUrl: ({ expires }) => Promise.resolve([`https://storage.googleapis.com/b/${name}?X-Goog-Expires=${String(expires)}`] as [string]),
        copy: (destination) => {
          const held = objects.get(name);
          if (held === undefined) return Promise.reject(new Error('no such object'));
          objects.set(destination, { ...held, data: [...held.data] });
          return Promise.resolve();
        },
        getMetadata: () => Promise.resolve([{ size: String(objects.get(name)?.data.length ?? 0) }] as [{ size: string }]),
      }),
    };
    return { objects, bucket };
  };

  it('streams a put into the object, resumable for a recording only', async () => {
    const { objects, bucket } = fakeBucket();
    const store = gcsAdapter(() => Promise.resolve(bucket));
    expect(await store.put({ key: 'g/notes/a.png', contentType: 'image/png', body: bytes([1, 2], [3]) })).toEqual({ bytes: 3 });
    await store.put({ key: 'g/notes/b.webm', contentType: 'video/webm', body: bytes([1]) });
    expect(objects.get('g/notes/a.png')).toEqual({ contentType: 'image/png', data: [1, 2, 3], resumable: false });
    expect(objects.get('g/notes/b.webm')?.resumable).toBe(true);
  });

  it('reads as a V4 signed link that expires when asked, or null', async () => {
    const { bucket } = fakeBucket();
    const store = gcsAdapter(() => Promise.resolve(bucket), { now: () => 1_000 });
    await store.put({ key: 'g/notes/a.png', contentType: 'image/png', body: bytes([1]) });
    expect(await store.read('g/notes/a.png', { expiresInSeconds: 300 })).toEqual({ kind: 'link', url: 'https://storage.googleapis.com/b/g/notes/a.png?X-Goog-Expires=301000' });
    expect(await store.read('g/notes/none.png', { expiresInSeconds: 300 })).toBeNull();
  });

  it('copies inside the bucket and answers the size of the copy, or null for a key that holds nothing', async () => {
    const { objects, bucket } = fakeBucket();
    const store = gcsAdapter(() => Promise.resolve(bucket));
    await store.put({ key: 'g/till/a.jpg', contentType: 'image/jpeg', body: bytes([1, 2]) });
    expect(await store.copy({ from: 'g/till/a.jpg', to: 'g/till/stock/l/d/waste/m/photo-1.jpg' })).toEqual({ bytes: 2 });
    expect(objects.get('g/till/stock/l/d/waste/m/photo-1.jpg')).toMatchObject({ contentType: 'image/jpeg', data: [1, 2] });
    expect(await store.copy({ from: 'g/till/none.jpg', to: 'g/till/b.jpg' })).toBeNull();
  });
});
