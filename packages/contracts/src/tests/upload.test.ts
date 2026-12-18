import { describe, expect, it } from 'vitest';
import { Instant, OutletId, Series, StationId, StationStream, uploadRight, type UploadGrant } from '../index.ts';

// fnb-pos docs/spec/station-stream-epoch.md 1.4 and 3.1: what a station login may send.

const u1 = StationId.parse('u1');
const outletId = OutletId.parse('0192a1b2-0000-7000-8000-0000000de301');
const now = Instant.parse('2026-11-25T09:00:00+08:00');
const current: UploadGrant = { stationId: u1, outletId, series: Series.parse(2), login: 'current' };
const uploadOnly = (until: string): UploadGrant => ({ stationId: u1, outletId, series: Series.parse(1), login: 'upload only', until: Instant.parse(until) });
const stream = (text: string) => StationStream.parse(text);

describe('uploadRight: which streams a login sends', () => {
  it('lets a current login send its own series and every earlier one: a rolled kiosk drains its closed stream', () => {
    expect(uploadRight(current, stream('u1@2'), now)).toEqual({ ok: true });
    expect(uploadRight(current, stream('u1@1'), now)).toEqual({ ok: true });
  });

  it('refuses a current login a later series than its own, and another station', () => {
    expect(uploadRight(current, stream('u1@3'), now)).toEqual({ ok: false, refused: 'later series' });
    expect(uploadRight(current, stream('u2@1'), now)).toEqual({ ok: false, refused: 'another station' });
  });

  it('lets an upload-only login send its own closed series until its 7 days are up', () => {
    expect(uploadRight(uploadOnly('2026-11-26T09:00:00+08:00'), stream('u1@1'), now)).toEqual({ ok: true });
  });

  it('refuses an upload-only login any other stream, replaced', () => {
    expect(uploadRight(uploadOnly('2026-11-26T09:00:00+08:00'), stream('u1@2'), now)).toEqual({ ok: false, refused: 'replaced' });
    expect(uploadRight(uploadOnly('2026-11-26T09:00:00+08:00'), stream('u2@1'), now)).toEqual({ ok: false, refused: 'replaced' });
  });

  it('expires an upload-only login at its uploadUntil by the cloud clock, not a second after', () => {
    expect(uploadRight(uploadOnly('2026-11-25T09:00:00+08:00'), stream('u1@1'), now)).toEqual({ ok: false, refused: 'login expired' });
    expect(uploadRight(uploadOnly('2026-11-25T09:00:01+08:00'), stream('u1@1'), now)).toEqual({ ok: true });
  });
});
