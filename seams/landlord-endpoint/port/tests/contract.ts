import { describe, expect, it } from 'vitest';
import type { LANDLORD_ENDPOINT_SCENARIOS, LandlordEndpointAdapter, Transmission } from '../index.ts';

type Scenario = (typeof LANDLORD_ENDPOINT_SCENARIOS)[number];

/** An adapter under test, with the controls the contract needs; the emulator and each real adapter build one their own way. */
export interface LandlordEndpointUnderTest {
  readonly adapter: LandlordEndpointAdapter;
  /** Make the landlord answer as the scenario says, for every transmission that follows. */
  arm(scenario: Scenario): void;
  /** A machine id the adapter holds a login for. */
  readonly machineId: string;
  /** The rows the landlord holds now for a machine id and date (`YYYYMMDD`). */
  held(machineId: string, date: string): readonly Readonly<Record<string, string>>[];
}

/** A Tangent SalesHourly body for whole days of one machine id: `hours` rows each (24 is a whole day), every value a string, 10.00 in hour 12 by Visa. */
export function tangentDays(machineId: string, dates: readonly string[], hours = 24, gto = '10.00'): string {
  const zero = '0.00';
  const sales = dates.flatMap((date) =>
    Array.from({ length: hours }, (_, hour) => {
      const amount = hour === 12 ? gto : zero;
      return { sale: { machineid: machineId, batchid: '1', date, hour: String(hour).padStart(2, '0'), receiptcount: hour === 12 ? '1' : '0', gto: amount, gst: zero, discount: zero, servicecharge: zero, noofpax: '0', cash: zero, tng: zero, visa: amount, mastercard: zero, amex: zero, voucher: zero, othersamount: zero, gstregistered: 'N' } };
    }),
  );
  return JSON.stringify({ sales });
}

const transmissionOf = (machineId: string, body: string, key = 't1'): Transmission => ({ protocol: 'tangent', machineId, contentType: 'application/json', body, idempotencyKey: key });

/**
 * The port's contract: the emulator (emulator/tests) and every real adapter
 * (adapters/tests) run these cases, so a check that passes on the emulator
 * holds against the landlord. The port's test entry (layout.json).
 */
export function landlordEndpointContract(name: string, make: () => LandlordEndpointUnderTest): void {
  describe(`${name}: the port's contract`, () => {
    it('accepted: a whole day is taken with both counts equal to the rows sent, and replaces what the landlord held', async () => {
      const subject = make();
      const { machineId } = subject;
      expect(await subject.adapter.transmit(transmissionOf(machineId, tangentDays(machineId, ['20261202'])))).toMatchObject({ status: 'accepted', received: 24, stored: 24 });
      expect(await subject.adapter.transmit(transmissionOf(machineId, tangentDays(machineId, ['20261201', '20261202'], 24, '12.50'), 't2'))).toMatchObject({ status: 'accepted', received: 48, stored: 48 });
      const day = subject.held(machineId, '20261202');
      expect(day).toHaveLength(24);
      expect(day[12]).toMatchObject({ hour: '12', gto: '12.50' });
    });

    it('accepted: what the landlord refuses comes back rejected in its words, and changes nothing it holds', async () => {
      const subject = make();
      const { machineId } = subject;
      const short = await subject.adapter.transmit(transmissionOf(machineId, tangentDays(machineId, ['20261202'], 23)));
      expect(short).toEqual({ status: 'rejected', code: 'TANGENT_GENERIC_EXCEPTION', message: 'Every day should have 24 Records. Hour 00 to 23' });
      const dashed = await subject.adapter.transmit(transmissionOf(machineId, tangentDays(machineId, ['2026-12-02'])));
      expect(dashed).toMatchObject({ status: 'rejected', message: expect.stringContaining('Invalid date pattern') as unknown });
      expect(subject.held(machineId, '20261202')).toEqual([]);
    });

    it('double-accepted: a transmission processed twice is accepted, and the landlord still holds one figure per hour', async () => {
      const subject = make();
      const { machineId } = subject;
      subject.arm('double-accepted');
      expect(await subject.adapter.transmit(transmissionOf(machineId, tangentDays(machineId, ['20261202'])))).toMatchObject({ status: 'accepted', received: 24, stored: 24 });
      expect(subject.held(machineId, '20261202')).toHaveLength(24);
    });

    it('rejected, and every way nothing reaches the landlord, say why and change nothing it holds', async () => {
      const subject = make();
      const { machineId } = subject;
      const body = tangentDays(machineId, ['20261202']);
      subject.arm('rejected');
      expect(await subject.adapter.transmit(transmissionOf(machineId, body))).toMatchObject({ status: 'rejected', code: 'TANGENT_GENERIC_EXCEPTION' });
      for (const [scenario, why] of [['timed-out', 'timed out'], ['unreachable', 'unreachable'], ['login-refused', 'login refused'], ['not-configured', 'not configured']] as const) {
        subject.arm(scenario);
        expect(await subject.adapter.transmit(transmissionOf(machineId, body))).toEqual({ status: 'not transmitted', why });
      }
      expect(subject.held(machineId, '20261202')).toEqual([]);
    });
  });
}
