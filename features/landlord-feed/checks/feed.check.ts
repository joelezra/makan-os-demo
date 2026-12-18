import { defineChecks, payloadOf, type CheckContext } from '@makan/cli/kit';
import { feature as organisation } from '../../organisation/domain/index.ts';
import { aKiosk, anOutlet } from '../../organisation/checks/index.ts';
import { DayFigures, feature } from '../domain/index.ts';
import { TRX_GROSS_TURNOVER, TRX_TENDER_CODES, TRX_WITHOUT_MYDEBIT } from './trx.ts';

/** A new landlord on the TRX terms: every check sets its own, so machine ids never meet an earlier run's on a kept target. */
async function aLandlord(t: CheckContext<typeof feature>): Promise<string> {
  const set = await t.run('set landlord', { name: 'TRX', protocol: 'tangent', tenderCodes: TRX_TENDER_CODES, grossTurnover: TRX_GROSS_TURNOVER });
  return String(payloadOf(set, 'landlord set')['landlordId']);
}

/**
 * The feed's checks, typed by the manifest: the settings an owner gives, and
 * the business days as a landlord sees them. They run on any target, so they
 * read the state in force instead of assuming it.
 */
export const feedChecks = defineChecks(feature, (check) => [
  check('a landlord is set only with a tender code for every tender scheme', { writes: true }, async (t) => {
    const refused = await t.run('set landlord', { name: 'TRX', protocol: 'tangent', tenderCodes: TRX_WITHOUT_MYDEBIT, grossTurnover: TRX_GROSS_TURNOVER });
    t.expect(refused).toBeRefused('tender code missing');
    const landlordId = await aLandlord(t);
    const [held] = await t.show('landlords', { landlordId });
    t.expect(held).toMatchObject({ landlordId, name: 'TRX', protocol: 'tangent', sendAt: '01:00', deadline: { hoursAfterDayEnds: 24 }, windowDays: 7, correctionDays: 30, tenderCodes: { cards: { mydebit: 'othersamount' }, cashback: 'othersamount' } });
    const renamed = await t.run('set landlord', { landlordId, name: 'TRX Mall', protocol: 'tangent', tenderCodes: TRX_TENDER_CODES, grossTurnover: TRX_GROSS_TURNOVER, windowDays: 5 });
    t.expect(payloadOf(renamed, 'landlord set')).toMatchObject({ landlordId, name: 'TRX Mall', windowDays: 5 });
  }),

  check('an outlet reports under one machine id per landlord, in the landlord\'s form, until its feed ends', { writes: true }, async (t) => {
    const outletId = await anOutlet(t.alongside(organisation));
    const otherOutletId = await anOutlet(t.alongside(organisation));
    const landlordId = await aLandlord(t);
    const machines = { kind: 'outlet' as const, machineId: '50100023' };
    t.expect(await t.run('set landlord sales feed', { outletId, landlordId, machines: { kind: 'outlet', machineId: 'TRX-1' }, fromDay: '2026-12-01' })).toBeRefused("machine id not in the landlord's form");
    const set = await t.run('set landlord sales feed', { outletId, landlordId, machines, fromDay: '2026-12-01' });
    t.expect(payloadOf(set, 'landlord sales feed set')).toMatchObject({ landlordId, machines, fromDay: '2026-12-01' });
    t.expect(await t.run('set landlord sales feed', { outletId: otherOutletId, landlordId, machines, fromDay: '2026-12-01' })).toBeRefused('machine id taken');
    const [row] = await t.show('landlord-sales-feeds');
    t.expect((row?.['feeds'] as readonly Record<string, unknown>[] | undefined)?.find((feed) => feed['outletId'] === outletId)).toMatchObject({ landlordId, machines, lastDay: null });
    t.expect(await t.run('end landlord sales feed', { outletId, lastDay: '2026-12-31', reason: '   ' })).toBeRefused('reason required');
    const ended = await t.run('end landlord sales feed', { outletId, lastDay: '2026-12-31', reason: 'The outlet left the mall' });
    t.expect(payloadOf(ended, 'landlord sales feed ended')).toMatchObject({ lastDay: '2026-12-31' });
    t.expect(await t.run('end landlord sales feed', { outletId, lastDay: '2026-12-31', reason: 'Again' })).toBeRefused('no feed');
    // Ended, its machine id is free for the outlet that took the unit over.
    t.expect(payloadOf(await t.run('set landlord sales feed', { outletId: otherOutletId, landlordId, machines, fromDay: '2027-01-01' }), 'landlord sales feed set')).toMatchObject({ machines });
  }),

  check('where the landlord gives a machine id per terminal, each is a station of the outlet', { writes: true }, async (t) => {
    const kiosk = await aKiosk(t.alongside(organisation), 'landlord-check-kiosk-token-0000000000');
    const landlordId = await aLandlord(t);
    const elsewhere = await t.run('set landlord sales feed', { outletId: kiosk.outletId, landlordId, machines: { kind: 'per station', stations: [{ stationId: kiosk.stationId, machineId: '50100031' }, { stationId: 'nowhere-station', machineId: '50100032' }], defaultMachineId: '50100031' }, fromDay: '2026-12-01' });
    t.expect(elsewhere).toBeRefused('station not at outlet');
    const twice = await t.run('set landlord sales feed', { outletId: kiosk.outletId, landlordId, machines: { kind: 'per station', stations: [{ stationId: kiosk.stationId, machineId: '50100031' }, { stationId: kiosk.stationId, machineId: '50100032' }], defaultMachineId: '50100031' }, fromDay: '2026-12-01' });
    t.expect(twice.outcome).toBe('invalid');
    const set = await t.run('set landlord sales feed', { outletId: kiosk.outletId, landlordId, machines: { kind: 'per station', stations: [{ stationId: kiosk.stationId, machineId: '50100031' }], defaultMachineId: '50100031' }, fromDay: '2026-12-01' });
    t.expect(payloadOf(set, 'landlord sales feed set')).toMatchObject({ machines: { kind: 'per station' } });
  }),

  check('a feed names a landlord and an outlet the group has', { writes: true }, async (t) => {
    const outletId = await anOutlet(t.alongside(organisation));
    const landlordId = await aLandlord(t);
    const machines = { kind: 'outlet' as const, machineId: '50100041' };
    t.expect(await t.run('set landlord sales feed', { outletId, landlordId: '01930000-0000-7000-8000-00000000dead', machines, fromDay: '2026-12-01' })).toBeRefused('unknown landlord');
    t.expect(await t.run('set landlord sales feed', { outletId: '01930000-0000-7000-8000-00000000beef', landlordId, machines, fromDay: '2026-12-01' })).toBeRefused('unknown outlet');
    t.expect(await t.run('set landlord', { landlordId: '01930000-0000-7000-8000-00000000dead', name: 'TRX', protocol: 'tangent', tenderCodes: TRX_TENDER_CODES, grossTurnover: TRX_GROSS_TURNOVER })).toBeRefused('unknown landlord');
  }),

  check("an outlet's business days hold whole hours, each tender scheme's share summing to its bills", { writes: false }, async (t) => {
    // Kiosk sales reach the cloud with the kiosk upload stack; until then a target may hold none, and every day it holds must be whole.
    for (const shown of await t.show('landlord-days', { limit: 50 })) {
      const day = DayFigures.parse(shown);
      for (const hour of day.stations.flatMap((station) => station.hours)) {
        t.expect(hour.tax).toBe(hour.tenders.reduce((sum, tender) => sum + tender.tax, 0));
        t.expect(hour.serviceCharge).toBe(hour.tenders.reduce((sum, tender) => sum + tender.serviceCharge, 0));
      }
    }
  }),
]);
