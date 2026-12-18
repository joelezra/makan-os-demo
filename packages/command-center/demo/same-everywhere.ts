import { AsyncLocalStorage } from 'node:async_hooks';
import { createRequire, syncBuiltinESMExports } from 'node:module';

type NodeCrypto = typeof import('node:crypto');

export async function sameOnEveryInstance<T>(seed: string, run: () => Promise<T>): Promise<T> {
  const nodeCrypto = createRequire(import.meta.url)('node:crypto') as NodeCrypto & Record<string, unknown>;
  let a = 0x9e3779b9;
  let b = 0x243f6a88;
  let c = 0xb7e15162;
  let d = 0;
  for (const char of seed) d = (Math.imul(d ^ char.charCodeAt(0), 0x5bd1e995) + 1) >>> 0;
  const next = (): number => {
    a >>>= 0;
    b >>>= 0;
    c >>>= 0;
    d >>>= 0;
    const t = (a + b + d) >>> 0;
    d = (d + 1) >>> 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) >>> 0;
    c = ((c << 21) | (c >>> 11)) >>> 0;
    c = (c + t) >>> 0;
    return t >>> 0;
  };
  for (let i = 0; i < 20; i += 1) next();
  const fill = <A extends ArrayBufferView | null>(view: A): A => {
    if (view === null) return view;
    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = next() & 0xff;
    return view;
  };
  const bytes = (size: number): Buffer => fill(Buffer.alloc(size));
  const uuid = (): `${string}-${string}-${string}-${string}-${string}` => {
    const raw = bytes(16);
    raw[6] = ((raw[6] ?? 0) & 0x0f) | 0x40;
    raw[8] = ((raw[8] ?? 0) & 0x3f) | 0x80;
    const hex = raw.toString('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  };

  const realNow = Date.now.bind(Date);
  const myt = realNow() + 8 * 3_600_000;
  const startOfDay = myt - (myt % 86_400_000) - 8 * 3_600_000;
  let steps = 0;
  let fixed = true;
  const scope = new AsyncLocalStorage<true>();
  const inBoot = (): boolean => fixed && scope.getStore() === true;
  Date.now = () => (inBoot() ? startOfDay + (steps += 1) : realNow());

  const held = { randomBytes: nodeCrypto.randomBytes, randomUUID: nodeCrypto.randomUUID, web: globalThis.crypto.getRandomValues.bind(globalThis.crypto), random: Math.random };
  nodeCrypto.randomBytes = ((size: number, callback?: (error: Error | null, buffer: Buffer) => void) => {
    if (!inBoot()) return callback === undefined ? held.randomBytes(size) : held.randomBytes(size, callback);
    const buffer = bytes(size);
    if (callback === undefined) return buffer;
    queueMicrotask(() => callback(null, buffer));
    return undefined;
  }) as NodeCrypto['randomBytes'];
  nodeCrypto.randomUUID = ((options?: Parameters<NodeCrypto['randomUUID']>[0]) => (inBoot() ? uuid() : held.randomUUID(options))) as NodeCrypto['randomUUID'];
  globalThis.crypto.getRandomValues = (<A extends ArrayBufferView | null>(view: A): A => (inBoot() ? fill(view) : (held.web(view as never) as A))) as Crypto['getRandomValues'];
  Math.random = () => (inBoot() ? next() / 0x1_0000_0000 : held.random());
  syncBuiltinESMExports();
  try {
    return await scope.run(true, run);
  } finally {
    fixed = false;
    nodeCrypto.randomBytes = held.randomBytes;
    nodeCrypto.randomUUID = held.randomUUID;
    globalThis.crypto.getRandomValues = held.web;
    Math.random = held.random;
    syncBuiltinESMExports();
  }
}
