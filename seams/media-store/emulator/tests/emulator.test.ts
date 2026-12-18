import { describe, expect, it } from 'vitest';
import { emulator, mediaStoreEmulator } from '../index.ts';

async function* bytes(...chunks: number[][]): AsyncIterable<Uint8Array> {
  for (const chunk of chunks) {
    await Promise.resolve();
    yield Uint8Array.from(chunk);
  }
}

async function collect(body: AsyncIterable<Uint8Array>): Promise<number[]> {
  const out: number[] = [];
  for await (const chunk of body) out.push(...chunk);
  return out;
}

describe('media store emulator', () => {
  it('keeps what is put and reads it back as bytes', async () => {
    const store = mediaStoreEmulator();
    expect(await store.put({ key: 'g/f/a.png', contentType: 'image/png', body: bytes([1, 2], [3]) })).toEqual({ bytes: 3 });
    const read = await store.read('g/f/a.png', { expiresInSeconds: 60 });
    expect(read).toMatchObject({ kind: 'bytes', contentType: 'image/png', bytes: 3 });
    expect(read?.kind === 'bytes' ? await collect(read.body) : []).toEqual([1, 2, 3]);
    expect(await store.read('g/f/none.png', { expiresInSeconds: 60 })).toBeNull();
    expect(store.observed()).toEqual([{ key: 'g/f/a.png', contentType: 'image/png', bytes: 3 }]);
  });

  it('copies an object to another key, and answers null for a key that holds nothing', async () => {
    const store = mediaStoreEmulator();
    await store.put({ key: 'g/f/a.jpg', contentType: 'image/jpeg', body: bytes([1, 2]) });
    expect(await store.copy({ from: 'g/f/a.jpg', to: 'g/f/x/photo-1.jpg' })).toEqual({ bytes: 2 });
    expect(await store.copy({ from: 'g/f/none.jpg', to: 'g/f/y.jpg' })).toBeNull();
    expect(store.observed().map((held) => held.key)).toEqual(['g/f/a.jpg', 'g/f/x/photo-1.jpg']);
  });

  it('writes a value as a JSON file', async () => {
    const store = mediaStoreEmulator();
    expect(await store.putJson({ key: 'g/f/x/entry.json', value: { layout: 1 } })).toEqual({ bytes: 18 });
    expect(store.observed()).toEqual([{ key: 'g/f/x/entry.json', contentType: 'application/json', bytes: 18 }]);
  });

  it('store-down fails every put, read and copy; reset empties it', async () => {
    const store = emulator.create();
    await store.put({ key: 'g/f/a.png', contentType: 'image/png', body: bytes([1]) });
    store.arm('store-down');
    await expect(store.put({ key: 'g/f/b.png', contentType: 'image/png', body: bytes([1]) })).rejects.toThrow('down');
    await expect(store.read('g/f/a.png', { expiresInSeconds: 60 })).rejects.toThrow('down');
    await expect(store.copy({ from: 'g/f/a.png', to: 'g/f/c.png' })).rejects.toThrow('down');
    store.reset();
    expect(store.observed()).toEqual([]);
    expect(emulator.state(store)).toEqual({ scenario: 'stored' });
  });
});
