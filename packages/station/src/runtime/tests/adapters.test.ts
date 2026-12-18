import { describe, expect, it } from 'vitest';
import { Instant, STATION_KINDS } from '@makan/contracts';
import { registry } from '@makan/domain';
import { emulators } from '@makan/emulators';
import { DEMO_SHOP } from '../../demo-shop.ts';
import { deviceParts } from '../../seams.gen.ts';
import { EVERY_KIND, pickAdapter, stationSeams } from '../adapters.ts';
import { bootStation } from '../boot.ts';

const at = () => Instant.parse('2026-11-07T03:00:00+08:00');
const kiosk = DEMO_SHOP['u1'];
const kitchen = DEMO_SHOP['kds-1'];
if (kiosk === undefined || kitchen === undefined) throw new Error('the demo shop has u1 and kds-1');

describe('the seams a station runs', () => {
  it('every kind runs its store, its login, the cloud link and the shop LAN, whatever its own list says', () => {
    for (const kind of STATION_KINDS) expect(stationSeams(kind, registry.stationEffects()).seams).toEqual(expect.arrayContaining([...EVERY_KIND]));
  });

  it('every seam with a device adapter is run by some kind, so a binding can pick it and F16 checks it', () => {
    const run = new Set(STATION_KINDS.flatMap((kind) => stationSeams(kind, registry.stationEffects()).seams));
    expect(deviceParts.map((part) => part.seam.name).filter((seam) => !run.has(seam))).toEqual([]);
  });
});

describe('one adapter picker', () => {
  it('hands a device adapter its own settings from the binding', () => {
    const picked = pickAdapter('cloud link', { adapters: { 'cloud link': 'https' }, settings: { 'cloud link': { STATION_CLOUD_ORIGIN: 'https://cloud.example', STATION_GROUP: '0192a1b2-0000-7000-8000-00000000e001', STATION_LOGIN: 'x'.repeat(32) } } }, emulators());
    expect('problems' in picked).toBe(false);
    expect(pickAdapter('cloud link', { adapters: { 'cloud link': 'https' } }, emulators())).toMatchObject({ problems: ['needs STATION_CLOUD_ORIGIN, STATION_GROUP, STATION_LOGIN'] });
  });

  // The store is the one seam a station cannot boot without (boot.test.ts); every other seam it runs fails into the adapter check.
  for (const binding of [kiosk, kitchen]) {
    const seams = stationSeams(binding.kind, registry.stationEffects()).seams.filter((seam) => seam !== 'station event store');
    for (const seam of seams) {
      it(`${binding.kind}: an adapter for the ${seam} that does not start opens no sales and never crashes the boot`, async () => {
        const station = await bootStation({ ...binding, adapters: { ...binding.adapters, [seam]: 'floppy' } }, { clock: at });
        expect(station.adapters.ok).toBe(false);
        expect(station.adapters.ok ? [] : station.adapters.problems).toContain(`${seam} names the adapter 'floppy', which this station does not have`);
      });
    }
  }
});
