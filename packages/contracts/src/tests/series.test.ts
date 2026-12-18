import { describe, expect, it } from 'vitest';
import { FIRST_SERIES, StationId, StationStream, Series, StreamId, partsOf, stationStream } from '../index.ts';

// fnb-pos docs/spec/station-stream-epoch.md 1.1: a station's stream is keyed
// by (station, series), written `u1@2`, so a reset kiosk never reuses a sequence.

const u1 = StationId.parse('u1');

describe('station stream: (station, series), one spelling', () => {
  it('writes the first series as u1@1, never a bare u1', () => {
    expect(stationStream(u1, FIRST_SERIES)).toBe('u1@1');
    expect(StationStream.safeParse('u1').success).toBe(false);
  });

  it('reads the station and the series back out of the stream', () => {
    expect(partsOf(stationStream(StationId.parse('kds-1'), Series.parse(12)))).toEqual({ station: 'kds-1', series: 12 });
  });

  it('refuses a series of 0, a leading zero, or no station', () => {
    expect(StationStream.safeParse('u1@0').success).toBe(false);
    expect(StationStream.safeParse('u1@02').success).toBe(false);
    expect(StationStream.safeParse('@2').success).toBe(false);
    expect(Series.safeParse(0).success).toBe(false);
  });
});

describe('stream id: the group stream or one station stream', () => {
  it('takes u1@1 and a group id, and refuses a bare u1', () => {
    expect(StreamId.safeParse('u1@1').success).toBe(true);
    expect(StreamId.safeParse('0192a1b2-0000-7000-8000-00000000e001').success).toBe(true);
    expect(StreamId.safeParse('u1').success).toBe(false);
  });
});
