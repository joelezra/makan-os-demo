import { isEmpty, type ScaleAdapter, type ScaleHealth, type ScaleNow, type ScaleReading } from '../port/index.ts';
import { aclasFrames, type AclasFrames } from './frames.ts';

/** How opening the scale's USB serial line went. */
export type LinkOpen = 'open' | 'absent' | 'no-permission' | 'failed';

/** The scale's USB serial line, as the station's native module gives it (packages/hardware-android usbSerial). */
export interface SerialLink {
  open(): Promise<LinkOpen>;
  onBytes(listener: (chunk: Uint8Array) => void): () => void;
  /** The line closed under it: the cable was pulled or the read failed. */
  onClosed(listener: () => void): () => void;
}

export interface AclasOs2Timing {
  /** Silence on the wire past this reads as no reading and a disconnected scale (ADR 0004: the failure signal of a continuous instrument; it streams about 26 frames a second). */
  readonly silenceMs: number;
  /** How often it tries to open the line again while it is not open. */
  readonly retryMs: number;
}

export const ACLAS_OS2_TIMING: AclasOs2Timing = { silenceMs: 1000, retryMs: 2000 };

/**
 * The Aclas OS2 over its USB serial line: every frame it streams becomes a
 * reading (frames.ts), the scale's net grams as sent; a frame under zero reads
 * as under range, never a weight. What it reads now is the last frame only
 * while it is fresh: a pulled cable, silence past `silenceMs`
 * or a frame it cannot read leaves it reading nothing, so the kiosk never shows
 * or locks an earlier weight. While the line is not open it tries again every
 * `retryMs`, so a replugged scale comes back by itself.
 */
export function aclasOs2Scale(link: SerialLink, timing: AclasOs2Timing = ACLAS_OS2_TIMING): ScaleAdapter {
  const watchers = new Set<(reading: ScaleReading) => void>();
  let latest: { readonly reading: ScaleNow; readonly at: number } | undefined;
  let frames: AclasFrames = aclasFrames();
  let open = false;
  // Whether the plate has read empty since the station last took a weight: set from the frames themselves, an under-range frame included.
  let emptied = false;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const fresh = (): ScaleNow | undefined => (latest !== undefined && Date.now() - latest.at <= timing.silenceMs ? latest.reading : undefined);

  const tryOpen = async () => {
    retry = undefined;
    const answer = await link.open().catch((): LinkOpen => 'failed');
    if (answer === 'open') {
      open = true;
      return;
    }
    retry = setTimeout(() => void tryOpen(), timing.retryMs);
  };

  link.onBytes((chunk) => {
    for (const frame of frames.push(chunk)) {
      if (frame.kind === 'refused') {
        latest = undefined;
        continue;
      }
      if (frame.kind === 'under-range') {
        latest = { reading: { underRange: true }, at: Date.now() };
        emptied = true;
        continue;
      }
      latest = { reading: frame.reading, at: Date.now() };
      if (isEmpty(frame.reading)) emptied = true;
      for (const watcher of watchers) watcher(frame.reading);
    }
  });
  link.onClosed(() => {
    open = false;
    latest = undefined;
    frames = aclasFrames();
    if (retry === undefined) retry = setTimeout(() => void tryOpen(), timing.retryMs);
  });
  void tryOpen();

  return {
    watch(onReading) {
      watchers.add(onReading);
      return () => {
        watchers.delete(onReading);
      };
    },
    reading: fresh,
    emptiedSinceTaken: () => emptied,
    taken() {
      emptied = false;
    },
    probe: (): Promise<ScaleHealth> => Promise.resolve(open && fresh() !== undefined ? 'connected' : 'disconnected'),
  };
}
