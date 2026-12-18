import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScaleReading } from '../../port/index.ts';
import { aclasOs2Scale, type LinkOpen, type SerialLink } from '../aclas-os2.ts';

const hex = (text: string) => Uint8Array.from(text.split(' ').map((byte) => Number.parseInt(byte, 16)));
const STABLE_ZERO = hex('01 02 53 20 30 30 2e 30 30 30 6b 67 61 03 04 10');
const UNSTABLE_ZERO = hex('01 02 55 20 30 30 2e 30 30 30 6b 67 67 03 04 10');
const STABLE_460 = hex('01 02 53 20 30 30 2e 34 36 30 6b 67 63 03 04 00');
const NEGATIVE_460 = hex('01 02 53 2d 30 30 2e 34 36 30 6b 67 6e 03 04 00');
/** "  OL  " in the weight: a shape not captured, so refused. */
const OVERLOAD = hex('01 02 53 20 20 20 4f 4c 20 20 6b 67 7c 03 04 00');

/** A USB serial link the test plugs, unplugs and feeds. */
function fakeLink(answers: LinkOpen[] = ['open']) {
  const bytes = new Set<(chunk: Uint8Array) => void>();
  const closed = new Set<() => void>();
  let opens = 0;
  let isOpen = false;
  const link: SerialLink = {
    open() {
      const answer = answers[Math.min(opens, answers.length - 1)] ?? 'absent';
      opens += 1;
      isOpen = answer === 'open';
      return Promise.resolve(answer);
    },
    onBytes(listener) {
      bytes.add(listener);
      return () => bytes.delete(listener);
    },
    onClosed(listener) {
      closed.add(listener);
      return () => closed.delete(listener);
    },
  };
  return {
    link,
    opens: () => opens,
    isOpen: () => isOpen,
    send(chunk: Uint8Array) {
      for (const listener of bytes) listener(chunk);
    },
    unplug() {
      isOpen = false;
      for (const listener of closed) listener();
    },
  };
}

const SILENCE_MS = 1000;
const RETRY_MS = 2000;
const settle = () => vi.advanceTimersByTimeAsync(0);

describe('Aclas OS2 scale adapter', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('gives each frame the scale sends as a reading, and the latest as what it reads now', async () => {
    const line = fakeLink();
    const scale = aclasOs2Scale(line.link, { silenceMs: SILENCE_MS, retryMs: RETRY_MS });
    await settle();
    const seen: ScaleReading[] = [];
    scale.watch((reading) => seen.push(reading));
    line.send(STABLE_ZERO);
    line.send(UNSTABLE_ZERO);
    line.send(STABLE_460);
    expect(seen).toEqual([
      { netGrams: 0, stable: true, checksumOk: true },
      { netGrams: 0, stable: false, checksumOk: true },
      { netGrams: 460, stable: true, checksumOk: true },
    ]);
    expect(scale.reading()).toEqual({ netGrams: 460, stable: true, checksumOk: true });
    expect(await scale.probe()).toBe('connected');
  });

  it('reads nothing before the first frame', async () => {
    const line = fakeLink();
    const scale = aclasOs2Scale(line.link, { silenceMs: SILENCE_MS, retryMs: RETRY_MS });
    await settle();
    expect(scale.reading()).toBeUndefined();
    expect(await scale.probe()).toBe('disconnected');
  });

  it('never gives a stale weight: silence on the wire past the interval reads as no reading and disconnected', async () => {
    const line = fakeLink();
    const scale = aclasOs2Scale(line.link, { silenceMs: SILENCE_MS, retryMs: RETRY_MS });
    await settle();
    line.send(STABLE_460);
    await vi.advanceTimersByTimeAsync(SILENCE_MS);
    expect(scale.reading()).toEqual({ netGrams: 460, stable: true, checksumOk: true });
    await vi.advanceTimersByTimeAsync(1);
    expect(scale.reading()).toBeUndefined();
    expect(await scale.probe()).toBe('disconnected');
    line.send(STABLE_460);
    expect(scale.reading()).toEqual({ netGrams: 460, stable: true, checksumOk: true });
  });

  it('drops the weight the moment the cable is pulled, and opens the scale again once it is back', async () => {
    const line = fakeLink(['open', 'absent', 'absent', 'open']);
    const scale = aclasOs2Scale(line.link, { silenceMs: SILENCE_MS, retryMs: RETRY_MS });
    await settle();
    line.send(STABLE_460);
    line.unplug();
    expect(scale.reading()).toBeUndefined();
    expect(await scale.probe()).toBe('disconnected');
    expect(line.opens()).toBe(1);
    await vi.advanceTimersByTimeAsync(RETRY_MS);
    expect(line.opens()).toBe(2);
    await vi.advanceTimersByTimeAsync(RETRY_MS * 2);
    expect(line.opens()).toBe(4);
    expect(line.isOpen()).toBe(true);
    // Open again but no frame yet: still not connected, never the weight from before the unplug.
    expect(scale.reading()).toBeUndefined();
    expect(await scale.probe()).toBe('disconnected');
    line.send(STABLE_ZERO);
    expect(scale.reading()).toEqual({ netGrams: 0, stable: true, checksumOk: true });
    await vi.advanceTimersByTimeAsync(RETRY_MS * 3);
    expect(line.opens()).toBe(4);
  });

  it('keeps trying while the scale is absent at start or its permission is not given', async () => {
    const line = fakeLink(['absent', 'no-permission', 'failed', 'open']);
    const scale = aclasOs2Scale(line.link, { silenceMs: SILENCE_MS, retryMs: RETRY_MS });
    await settle();
    expect(await scale.probe()).toBe('disconnected');
    await vi.advanceTimersByTimeAsync(RETRY_MS * 3);
    expect(line.opens()).toBe(4);
    line.send(STABLE_460);
    expect(await scale.probe()).toBe('connected');
  });

  it('keeps trying when opening the line throws, as the native module may (no context, no USB permission)', async () => {
    let opens = 0;
    const line = fakeLink();
    const link: SerialLink = {
      ...line.link,
      open() {
        opens += 1;
        return opens === 1 ? Promise.reject(new Error('the React context is gone')) : line.link.open();
      },
    };
    const scale = aclasOs2Scale(link, { silenceMs: SILENCE_MS, retryMs: RETRY_MS });
    await settle();
    expect(await scale.probe()).toBe('disconnected');
    await vi.advanceTimersByTimeAsync(RETRY_MS);
    expect(opens).toBe(2);
    line.send(STABLE_460);
    expect(await scale.probe()).toBe('connected');
  });

  it('a frame of a shape it does not know clears the weight it held, and is never given as a reading', async () => {
    const line = fakeLink();
    const scale = aclasOs2Scale(line.link, { silenceMs: SILENCE_MS, retryMs: RETRY_MS });
    await settle();
    const seen: ScaleReading[] = [];
    scale.watch((reading) => seen.push(reading));
    line.send(STABLE_460);
    line.send(OVERLOAD);
    expect(seen).toEqual([{ netGrams: 460, stable: true, checksumOk: true }]);
    expect(scale.reading()).toBeUndefined();
  });

  it('a weight under zero reads as under range while it lasts: connected, no weight, never told as a reading', async () => {
    const line = fakeLink();
    const scale = aclasOs2Scale(line.link, { silenceMs: SILENCE_MS, retryMs: RETRY_MS });
    await settle();
    const seen: ScaleReading[] = [];
    scale.watch((reading) => seen.push(reading));
    line.send(STABLE_460);
    line.send(NEGATIVE_460);
    expect(scale.reading()).toEqual({ underRange: true });
    expect(await scale.probe()).toBe('connected');
    expect(seen).toEqual([{ netGrams: 460, stable: true, checksumOk: true }]);
    line.send(STABLE_ZERO);
    expect(scale.reading()).toEqual({ netGrams: 0, stable: true, checksumOk: true });
  });

  it('under range then silence on the wire reads as not connected', async () => {
    const line = fakeLink();
    const scale = aclasOs2Scale(line.link, { silenceMs: SILENCE_MS, retryMs: RETRY_MS });
    await settle();
    line.send(NEGATIVE_460);
    expect(scale.reading()).toEqual({ underRange: true });
    await vi.advanceTimersByTimeAsync(SILENCE_MS + 1);
    expect(scale.reading()).toBeUndefined();
    expect(await scale.probe()).toBe('disconnected');
  });

  it('passes a bad checksum on as checksum not ok, for the weight lock to refuse', async () => {
    const line = fakeLink();
    const scale = aclasOs2Scale(line.link, { silenceMs: SILENCE_MS, retryMs: RETRY_MS });
    await settle();
    const bad = STABLE_460.slice();
    bad[12] = 0x00;
    line.send(bad);
    expect(scale.reading()).toEqual({ netGrams: 460, stable: true, checksumOk: false });
  });

  it('starts every frame afresh after a reconnect: half a frame from before the unplug is dropped', async () => {
    const line = fakeLink(['open', 'open']);
    const scale = aclasOs2Scale(line.link, { silenceMs: SILENCE_MS, retryMs: RETRY_MS });
    await settle();
    line.send(STABLE_460.slice(0, 10));
    line.unplug();
    await vi.advanceTimersByTimeAsync(RETRY_MS);
    line.send(STABLE_ZERO.slice(10));
    expect(scale.reading()).toBeUndefined();
    line.send(STABLE_ZERO);
    expect(scale.reading()).toEqual({ netGrams: 0, stable: true, checksumOk: true });
  });

  it('stops telling a watcher once it stops watching', async () => {
    const line = fakeLink();
    const scale = aclasOs2Scale(line.link, { silenceMs: SILENCE_MS, retryMs: RETRY_MS });
    await settle();
    const seen: ScaleReading[] = [];
    const stop = scale.watch((reading) => seen.push(reading));
    line.send(STABLE_ZERO);
    stop();
    line.send(STABLE_460);
    expect(seen).toHaveLength(1);
  });

  it('reads the plate as not emptied at start, since a restored order\'s bowl may still be on it', async () => {
    const line = fakeLink();
    const scale = aclasOs2Scale(line.link, { silenceMs: SILENCE_MS, retryMs: RETRY_MS });
    await settle();
    expect(scale.emptiedSinceTaken()).toBe(false);
    line.send(STABLE_460);
    expect(scale.emptiedSinceTaken()).toBe(false);
  });

  it('a bowl lifted off its tare reads under range, and that empties the plate though no watcher hears it', async () => {
    const line = fakeLink();
    const scale = aclasOs2Scale(line.link, { silenceMs: SILENCE_MS, retryMs: RETRY_MS });
    await settle();
    const seen: ScaleReading[] = [];
    scale.watch((reading) => seen.push(reading));
    line.send(STABLE_460);
    scale.taken();
    expect(scale.emptiedSinceTaken()).toBe(false);
    line.send(NEGATIVE_460);
    expect(scale.reading()).toEqual({ underRange: true });
    expect(seen).toEqual([{ netGrams: 460, stable: true, checksumOk: true }]);
    expect(scale.emptiedSinceTaken()).toBe(true);
  });

  it('a 0 g frame empties the plate; taking the next weight waits for the plate to read empty again', async () => {
    const line = fakeLink();
    const scale = aclasOs2Scale(line.link, { silenceMs: SILENCE_MS, retryMs: RETRY_MS });
    await settle();
    line.send(STABLE_ZERO);
    expect(scale.emptiedSinceTaken()).toBe(true);
    line.send(STABLE_460);
    expect(scale.emptiedSinceTaken()).toBe(true);
    scale.taken();
    line.send(STABLE_460);
    line.send(OVERLOAD);
    expect(scale.emptiedSinceTaken()).toBe(false);
    line.send(UNSTABLE_ZERO);
    expect(scale.emptiedSinceTaken()).toBe(true);
  });
});
