// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import type { StoredEvent } from '@makan/contracts';
import { fill, heldEvents } from '@makan/station/kit';
import { renderSyncedKiosk, type SyncedKiosk } from '@makan/station/testing';
import { TokenDeleted, TokensMade } from '../../../token-pool/domain/index.ts';
import { copy } from '../copy.ts';
import { reviewOrder } from './fixtures.ts';

let kiosk: SyncedKiosk | undefined;
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
});

const text = (testID: string) => document.querySelector(`[data-testid="${testID}"]`)?.textContent ?? '';

/** The kiosk app's own sample buzzer 1: held on the laptop only, never by a kiosk synced from a cloud. */
const SAMPLE_ONE = 'DMBZ00000001';
/** Buzzer 1 as the cloud made it, and the buzzer 1 the manager makes after deleting it: the same number, a new code. */
const CLOUD_ONE = 'K3V8C1W6PZ2D';
const NEW_ONE = 'R7Q2M9XA4T0B';

/** The cloud holds the sample menu and the rest, but no buzzers or clips: those are only ever made there. */
const noSamplePool = (sample: readonly StoredEvent[]) => sample.filter((event) => !event.kind.startsWith('token'));

/** A synced kiosk walked to the buzzer and clip step; `noScanner` opens typing at once. */
async function onTagsStep(noScanner = false): Promise<SyncedKiosk> {
  kiosk = await renderSyncedKiosk(undefined, undefined, noSamplePool);
  const shown = kiosk;
  if (noScanner) shown.station.devices.scanner.arm('no-scanner');
  await shown.press('start');
  await shown.press('dining-dine-in');
  const [base] = shown.testIDs('base-');
  if (base === undefined) throw new Error('the sample menu has no base');
  await shown.press(base);
  const [spice] = shown.testIDs('spice-');
  if (spice === undefined) throw new Error('the sample menu has no spice');
  await shown.press(spice);
  shown.station.devices.scale.place(486);
  await shown.settle();
  await reviewOrder(shown);
  await shown.press('continue');
  return shown;
}

/** The cloud's down events for the kiosk's outlet, next in its stream. */
async function fromCloud(shown: SyncedKiosk, events: (outlet: { outletId: string; businessDay: NonNullable<ReturnType<SyncedKiosk['station']['context']>['businessDay']> }) => Parameters<typeof heldEvents>[3]): Promise<void> {
  const { outletId, businessDay } = shown.station.context();
  if (businessDay === null) throw new Error('the kiosk has no open business day');
  shown.publish(heldEvents(shown.station.binding.groupId, '2026-11-29T09:00:00+08:00', 9, events({ outletId, businessDay }), shown.head() + 1));
  await shown.rounds();
}

/** Buzzers 2 to 20 as the cloud made them, each its own code. */
const others = Array.from({ length: 19 }, (_, at) => ({ number: at + 2, code: `C${String(at + 2).padStart(11, '0')}` }));

async function scan(shown: SyncedKiosk, code: string): Promise<void> {
  shown.station.devices.scanner.scan(code);
  await shown.settle();
}

/**
 * The cloud makes buzzers, then deletes buzzer 1 and makes a new buzzer 1 (journey
 * token-pool.delete, fnb-pos docs/spec/token-pool-page.md T2 and section 5):
 * on its next sync round the kiosk refuses the old sticker and takes the new
 * one, showing number 1.
 */
describe('bill-and-receipt kiosk, the token pool synced from its cloud', () => {
  it('holds no sample buzzers: only what the cloud made; refuses a deleted buzzer\'s sticker, also after its number is made again, and takes the new sticker', async () => {
    const shown = await onTagsStep();
    await scan(shown, `KM-BZ-${SAMPLE_ONE}`);
    expect(shown.texts()).toContain(copy.en.buzzerNotHere);
    await fromCloud(shown, (outlet) => [{ event: TokensMade, payload: { kind: 'buzzer', tokens: [{ number: 1, code: CLOUD_ONE }, ...others] }, outlet }]);
    await scan(shown, `KM-BZ-${CLOUD_ONE}`);
    expect(text('buzzer-number')).toBe('1');
    await shown.press('buzzer-change');
    await fromCloud(shown, (outlet) => [
      { event: TokenDeleted, payload: { kind: 'buzzer', number: 1, code: CLOUD_ONE }, outlet },
      { event: TokensMade, payload: { kind: 'buzzer', tokens: [{ number: 1, code: NEW_ONE }] }, outlet },
    ]);
    await scan(shown, `KM-BZ-${CLOUD_ONE}`);
    expect(shown.texts()).toContain(copy.en.buzzerNotHere);
    expect(shown.has('buzzer-number')).toBe(false);
    await scan(shown, `KM-BZ-${NEW_ONE}`);
    expect(text('buzzer-number')).toBe('1');
    expect(shown.texts()).not.toContain(copy.en.buzzerNotHere);
  });

  it('takes a typed number only when it is a live one of the outlet\'s, and says so only once no live number starts with what is typed', async () => {
    const shown = await onTagsStep(true);
    await fromCloud(shown, (outlet) => [{ event: TokensMade, payload: { kind: 'buzzer', tokens: [{ number: 1, code: CLOUD_ONE }, { number: 7, code: 'C00000000007' }, { number: 21, code: 'C00000000021' }] }, outlet }]);
    await shown.press('tag-type');
    await shown.press('pad-3');
    expect(shown.texts()).toContain(fill(copy.en.buzzerNumberNotHere, { n: 3 }));
    await shown.press('tag-use');
    expect(shown.has('tag-digits')).toBe(true);
    await shown.press('pad-back');
    // 2 is no buzzer here, but 21 is: nothing is said yet, and 2 alone is not taken.
    await shown.press('pad-2');
    expect(shown.texts()).not.toContain(fill(copy.en.buzzerNumberNotHere, { n: 2 }));
    await shown.press('tag-use');
    expect(shown.has('tag-digits')).toBe(true);
    await shown.press('pad-1');
    await shown.press('tag-use');
    expect(text('buzzer-number')).toBe('21');
  });
});
