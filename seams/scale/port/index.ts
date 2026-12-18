import { defineSeam, type SeamTraits } from '@makan/contracts';

/** The port (docs/design/2026-11-06-pos-architecture/RATIONALE.md 3.6); its emulator is seams/scale/emulator, its device adapter the Aclas OS2 (seams/scale/device). */

/**
 * The weighing scale of an unattended station (ADR 0004): a stream of
 * readings, net of the bowl's preset tare. A weight lock reads the latest
 * stable reading with a good checksum; the domain decides, the scale only reports.
 */
export interface ScaleReading {
  readonly netGrams: number;
  readonly stable: boolean;
  readonly checksumOk: boolean;
}

/**
 * The scale is under range: it shows dashes, the weight under zero past what
 * it reports (the bowl lifted after a tare). Staff re-zero it; it is never a
 * weight and never a price.
 */
export interface ScaleUnderRange {
  readonly underRange: true;
}

/** What a scale reads now: a reading, or under range. */
export type ScaleNow = ScaleReading | ScaleUnderRange;

export type ScaleHealth = 'connected' | 'disconnected';

export interface ScaleAdapter {
  /** Readings as they arrive until the returned function is called. */
  watch(onReading: (reading: ScaleReading) => void): () => void;
  /** What the scale reads now, or undefined while it gives none (unplugged, silent, or a frame it cannot read): never an earlier weight. Under range is not a reading: watchers are not told it. */
  reading(): ScaleNow | undefined;
  probe(): Promise<ScaleHealth>;
  /**
   * Whether the plate has read empty (0 g or less, or under range: a lifted
   * bowl is under zero net of its tare) since the station last took a weight
   * from it (`taken`), or since the adapter started: false at start, as a
   * bowl of an order the station restored may still be on the plate. A next
   * bowl is never weighed while this is false, so one bowl is never added twice.
   */
  emptiedSinceTaken(): boolean;
  /** The station took the weight on the plate (a bowl was added): `emptiedSinceTaken` is false until the plate next reads empty. */
  taken(): void;
}

/** Whether a scale's reading now is an empty plate: 0 g or less, or under range. Nothing read (unplugged, silent) is not empty. */
export const isEmpty = (now: ScaleNow | undefined): boolean => now !== undefined && ('underRange' in now || now.netGrams <= 0);

export const SCALE_SCENARIOS = ['stable', 'unstable', 'disconnected', 'checksum-error', 'under-range'] as const;
export const scale = defineSeam<ScaleAdapter>()('scale', SCALE_SCENARIOS);
export const scaleTraits = { pays: false, runsOn: 'device' } as const satisfies SeamTraits;
