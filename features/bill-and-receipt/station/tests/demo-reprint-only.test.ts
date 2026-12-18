import { describe, expect, it } from 'vitest';
import { stationParts } from '@makan/station/testing';
import { ReprintReceipt } from '../../domain/index.ts';
import { station } from '../index.ts';

describe('the demo panel acts as staff for one command only', () => {
  it("exactly one feature declares a demo reprint, and it is this feature's reprint receipt: the shell runs nothing else as the demo owner", () => {
    const declaring = stationParts.filter((part) => part.demoReprint !== undefined);
    expect(declaring).toHaveLength(1);
    expect(declaring[0]).toBe(station);
    expect(station.demoReprint).toBe(ReprintReceipt);
  });
});
