import { describe, expect, it } from 'vitest';
import { landlordEndpointContract, tangentDays } from '../../port/tests/contract.ts';
import { emulator, landlordEndpointEmulator } from '../index.ts';

const MACHINE = '50100023';
const transmit = (body: string, machineId = MACHINE) => ({ protocol: 'tangent' as const, machineId, contentType: 'application/json', body, idempotencyKey: 't1' });

landlordEndpointContract('the emulator', () => {
  const landlord = landlordEndpointEmulator();
  return { adapter: landlord, machineId: MACHINE, arm: (scenario) => { landlord.arm(scenario); }, held: (machineId, date) => landlord.heldDay(machineId, date) };
});

describe('the emulator: Tangent rules', () => {
  it('refuses rows of another machine id than the login, as Tangent does', async () => {
    expect(await landlordEndpointEmulator().transmit(transmit(tangentDays('50100099', ['20261202'])))).toEqual({ status: 'rejected', code: 'TANGENT_GENERIC_EXCEPTION', message: 'The access Machine ID not tally with the sales data Machine ID' });
  });

  it('refuses a number where Tangent wants a string, and a batch id that is not an integer', async () => {
    const numbers = tangentDays(MACHINE, ['20261202']).replace('"receiptcount":"0"', '"receiptcount":0');
    expect(await landlordEndpointEmulator().transmit(transmit(numbers))).toMatchObject({ status: 'rejected', message: expect.stringContaining('StringExpected') as unknown });
    const letters = tangentDays(MACHINE, ['20261202']).replace('"batchid":"1"', '"batchid":"A1"');
    expect(await landlordEndpointEmulator().transmit(transmit(letters))).toMatchObject({ status: 'rejected', message: expect.stringContaining('BatchID pattern not matched') as unknown });
  });

  it('takes what Tangent does not check: a negative gross turnover, and tenders that do not sum to it', async () => {
    const negative = tangentDays(MACHINE, ['20261202'], 24, '-5.00');
    expect(await landlordEndpointEmulator().transmit(transmit(negative))).toMatchObject({ status: 'accepted', received: 24 });
    const unsummed = tangentDays(MACHINE, ['20261202']).replace('"visa":"10.00"', '"visa":"3.00"');
    expect(await landlordEndpointEmulator().transmit(transmit(unsummed))).toMatchObject({ status: 'accepted', received: 24 });
  });

  it('refuses a scenario the port does not declare', () => {
    expect(() => {
      landlordEndpointEmulator().arm('jammed' as never);
    }).toThrow("no script for 'jammed'");
  });

  it('logs each transmission with its answer, twice when double-accepted', async () => {
    const landlord = landlordEndpointEmulator();
    landlord.arm('double-accepted');
    await landlord.transmit(transmit(tangentDays(MACHINE, ['20261202'])));
    expect(landlord.observed()).toEqual([
      { key: 't1', machineId: MACHINE, status: 'accepted', rows: 24 },
      { key: 't1', machineId: MACHINE, status: 'accepted', rows: 24 },
    ]);
  });

  it('continues from its state, and reset clears it', async () => {
    const first = landlordEndpointEmulator();
    await first.transmit(transmit(tangentDays(MACHINE, ['20261202'])));
    first.arm('timed-out');
    const again = landlordEndpointEmulator(emulator.state(first));
    expect(again.state().scenario).toBe('timed-out');
    expect(again.heldDay(MACHINE, '20261202')).toHaveLength(24);
    again.reset();
    expect(again.state()).toEqual({ scenario: 'accepted', received: [], held: {} });
  });
});
