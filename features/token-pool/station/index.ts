import { bindScreens, heldEvents } from '@makan/station/kit';
import { TokensMade, feature } from '../domain/index.ts';

/** A test outlet's sample pool: the code of sample buzzer or clip `number`, 12 Crockford base32 characters, so the demo panel and the tests can scan one (`KM-BZ-` + this). */
export const sampleTokenCode = (kind: 'buzzer' | 'clip', number: number): string => `DM${kind === 'buzzer' ? 'BZ' : 'CC'}${String(number).padStart(8, '0')}`;

const run = (kind: 'buzzer' | 'clip', count: number) => ({ kind, tokens: Array.from({ length: count }, (_, at) => ({ number: at + 1, code: sampleTokenCode(kind, at + 1) })) });

/**
 * No screens: the kiosk's buzzer and clip step is bill-and-receipt's. The
 * sample, buzzers 1 to 20 and clips 1 to 40, is held only by a test outlet's
 * kiosk with no cloud of its own: the laptop app, or its emulated cloud
 * (`?cloud=emulated`). A kiosk synced from a cloud reads the cloud's copy only
 * (boot.ts), so it accepts just the buzzers and clips made there, and a live
 * binding holds no sample at all.
 */
export const station = bindScreens(feature.name, {}, {}, {
  sample: (groupId, { outlet, from }) =>
    heldEvents(groupId, '2026-11-06T09:00:00+08:00', 3, [
      { event: TokensMade, payload: run('buzzer', 20), outlet },
      { event: TokensMade, payload: run('clip', 40), outlet },
    ], from),
});
