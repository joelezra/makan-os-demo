import { describe, expect, it } from 'vitest';
import { StationId } from '@makan/contracts';
import { openStockLocation, standingOf, stationIdFor } from '../stations.tsx';

const never = { series: null, claimHash: null, claimedAt: null, loginHash: null, boundAt: null, unboundAt: null };
const scanned = { ...never, series: 1, claimHash: 'a'.repeat(64), boundAt: '2026-12-12T04:00:00.000Z' };

describe('where a station stands', () => {
  it('is not authorised until scanned, waits for its device after a scan, and is authorised once the device claims its login', () => {
    expect(standingOf(never)).toBe('unscanned');
    expect(standingOf(scanned)).toBe('waiting');
    expect(standingOf({ ...scanned, claimedAt: '2026-12-12T04:01:00.000Z', loginHash: 'b'.repeat(64) })).toBe('authorised');
  });

  it('is cut off after an unbind, until the next scan', () => {
    const held = { ...scanned, claimedAt: '2026-12-12T04:01:00.000Z', loginHash: 'b'.repeat(64) };
    expect(standingOf({ ...held, unboundAt: '2026-12-12T05:00:00.000Z' })).toBe('cutOff');
    expect(standingOf({ ...held, claimedAt: null, loginHash: null, unboundAt: '2026-12-12T05:00:00.000Z', boundAt: '2026-12-12T06:00:00.000Z', series: 2 })).toBe('waiting');
  });
});

describe('a new station id', () => {
  it('is a valid station id made from the name, with a random tail', () => {
    expect(stationIdFor('Kiosk 1', () => 0)).toBe('kiosk-1-0000');
    expect(stationIdFor('KDS: Soup & Noodles', () => 0.5)).toMatch(/^kds-soup-noodles-[0-9a-z]{4}$/);
    expect(stationIdFor('1st floor stock phone', () => 0)).toBe('st-floor-stock-phone-0000');
    expect(stationIdFor('收银台', () => 0)).toBe('station-0000');
    for (const name of ['Kiosk 1', 'A very long station name that goes on and on', '---', '9']) expect(StationId.safeParse(stationIdFor(name)).success).toBe(true);
  });
});

describe('the stock locations a stock phone may be set at', () => {
  it('keeps the ones still in use, by id and name', () => {
    expect(openStockLocation({ stockLocationId: 'l1', name: 'TRX store', endedAt: null, address: 'x' })).toEqual([{ stockLocationId: 'l1', name: 'TRX store' }]);
    expect(openStockLocation({ stockLocationId: 'l2', name: 'Old store', endedAt: '2026-12-01T00:00:00.000Z' })).toEqual([]);
    expect(openStockLocation(null)).toEqual([]);
  });
});
