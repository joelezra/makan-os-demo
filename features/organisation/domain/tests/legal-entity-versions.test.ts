import { describe, expect, it } from 'vitest';
import { addDaysToDate, addMilliseconds, businessDayAt, GROUP_ROW, Instant, marketAt, rebuild } from '@makan/contracts';
import { fixtureStream, given, type FixtureEvent, type FixtureRecord } from '@makan/contracts/testing';
import { feature } from '../index.ts';
import { legalEntities, outletLegalEntities, outlets, ssmNumberHolders } from '../projections.ts';
import { legalEntityPhone } from '../records.ts';
import { legalEntityDates, legalEntityOn, versionOn } from '../values.ts';

const groupId = '0192a1b2-0000-7000-8000-000000000001';
const b1 = '0192a1b2-0000-7000-8000-00000000b001';
const owner = { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000aa', role: 'owner' } as const;
const brandSet = { kind: 'brand set', payload: { brandId: b1, name: 'Kampong Mala' } };
const outletId = (n: number) => `0192a1b2-0000-7000-8000-00000000a00${String(n)}`;
const legalEntityId = (n: number) => `0192a1b2-0000-7000-8000-00000000e00${String(n)}`;
const details = { registeredName: 'KM Demo Sdn. Bhd.', ssmNumber: '202601000123', oldSsmNumber: null, tin: 'C1000000000', sst: null, msicCode: '56101', businessActivity: 'Restaurant', address: { lines: ['Lot 1, Jalan Contoh 1'], postcode: '50000', city: 'Kuala Lumpur', state: '14', country: 'MY' }, contactNumber: '+60123450100' };

interface Shop {
  readonly events: readonly FixtureEvent[];
  readonly records: readonly FixtureRecord[];
}

function issue(shop: Shop, kind: string, body: object, at: string, commandId?: string): { readonly shop: Shop; readonly refusal?: string } {
  const { decision } = given(feature, groupId)
    .records(shop.records)
    .events(shop.events)
    .when({ kind, body, ...(commandId !== undefined && { commandId }) }, { actor: owner, at });
  if (decision.outcome === 'refused') return { shop, refusal: decision.refusal };
  const records = decision.records.reduce<readonly FixtureRecord[]>((held, written) => {
    if (written.op !== 'set') throw new Error('a legal entity command never erases');
    const before = held.find((r) => r.record.name === written.record.name && r.id === written.id);
    const data = { ...(before?.data as object | undefined), ...written.set };
    return [...held.filter((r) => r !== before), { record: written.record, id: written.id, data }];
  }, shop.records);
  return { shop: { events: [...shop.events, ...decision.events.map((event) => ({ kind: event.kind, payload: event.payload, at }))], records } };
}

const accepted = (step: ReturnType<typeof issue>): Shop => {
  expect(step.refusal).toBeUndefined();
  return step.shop;
};

function reader(shop: Shop, stream = fixtureStream(feature, groupId, shop.events)) {
  const byOutlet = rebuild(outlets, stream);
  const entities = [...rebuild(legalEntities, stream).values()];
  return (outlet: string, date: string) => {
    const versions = byOutlet.get(outlet)?.legalEntity?.versions ?? [];
    const found = legalEntityOn(versions, entities, date);
    if (found === null) return null;
    const phone = shop.records.find((r) => r.record.name === legalEntityPhone.name && r.id === found.legalEntity.legalEntityId)?.data as { versions: { from: string; phone: string }[] } | undefined;
    return { legalEntityId: found.legalEntity.legalEntityId, values: found.version.values, contactNumber: phone === undefined ? undefined : versionOn(phone.versions, date)?.phone };
  };
}

const readOn = (shop: Shop, outlet: string, date: string) => reader(shop)(outlet, date);

describe('organisation: legal entity versions (D-054)', () => {
  it('the walk: changed at 23:00 and again at 00:30, TRX (05:00) still reads the values of its open 7 December, Orchard (00:00) its 8th, and the SSM number given up stays held', () => {
    const [trx, orchard, e1, e2] = [outletId(1), outletId(2), legalEntityId(1), legalEntityId(2)];
    let shop: Shop = {
      events: [brandSet, { kind: 'outlet set', payload: { outletId: trx, brandId: b1, name: 'TRX', reportingHour: 5 } }, { kind: 'outlet set', payload: { outletId: orchard, brandId: b1, name: 'Orchard', reportingHour: 0 } }],
      records: [],
    };
    shop = accepted(issue(shop, 'set legal entity', details, '2026-12-01T10:00:00+08:00', e1));
    shop = accepted(issue(shop, 'set outlet legal entity', { outletId: trx, legalEntityId: e1 }, '2026-12-01T10:00:00+08:00'));
    shop = accepted(issue(shop, 'set outlet legal entity', { outletId: orchard, legalEntityId: e1 }, '2026-12-01T10:00:00+08:00'));
    const first = { ...details, legalEntityId: e1, tin: 'C2000000000', ssmNumber: '202601000125', contactNumber: '+60123450101' };
    shop = accepted(issue(shop, 'set legal entity', first, '2026-12-07T23:00:00+08:00'));
    shop = accepted(issue(shop, 'set legal entity', { ...first, tin: 'C3000000000' }, '2026-12-08T00:30:00+08:00'));

    expect(readOn(shop, trx, '2026-12-07')).toEqual({ legalEntityId: e1, values: expect.objectContaining({ tin: 'C1000000000', ssmNumber: '202601000123' }) as unknown, contactNumber: '+60123450100' });
    expect(readOn(shop, orchard, '2026-12-08')).toEqual({ legalEntityId: e1, values: expect.objectContaining({ tin: 'C2000000000', ssmNumber: '202601000125' }) as unknown, contactNumber: '+60123450101' });
    expect(readOn(shop, trx, '2026-12-09')).toEqual({ legalEntityId: e1, values: expect.objectContaining({ tin: 'C3000000000', ssmNumber: '202601000125' }) as unknown, contactNumber: '+60123450101' });
    expect(issue(shop, 'set legal entity', { ...details, registeredName: 'KM Other Sdn. Bhd.' }, '2026-12-08T00:45:00+08:00', e2).refusal).toBe('legal entity already recorded');
    expect(issue(shop, 'set legal entity', { ...details, registeredName: 'KM Other Sdn. Bhd.' }, '2026-12-08T05:30:00+08:00', e2).refusal).toBeUndefined();
  });

  it('a change dates after the days an outlet traded under it: Orchard left e1 from 8 December, so on 10 December a change to e1 applies now; while TRX trades under it, the day after', () => {
    const [e1, e2] = [legalEntityId(1), legalEntityId(2)];
    const orchard = { versions: [{ from: '2026-12-01', legalEntityId: e1 }, { from: '2026-12-08', legalEntityId: e2 }], open: '2026-12-10' };
    const trx = { versions: [{ from: '2026-12-01', legalEntityId: e2 }], open: '2026-12-10' };
    expect(legalEntityDates([orchard, trx], e1, '2026-12-10', undefined)).toEqual({ earliest: '2026-12-10', from: '2026-12-10' });
    expect(legalEntityDates([orchard, trx], e2, '2026-12-10', undefined)).toEqual({ earliest: '2026-12-10', from: '2026-12-11' });
    expect(legalEntityDates([{ ...orchard, versions: [{ from: '2026-12-01', legalEntityId: e1 }, { from: '2026-12-09', legalEntityId: e2 }], open: '2026-12-09' }, { ...trx, open: '2026-12-08' }], e1, '2026-12-09', undefined)).toEqual({ earliest: '2026-12-08', from: '2026-12-09' });
    expect(legalEntityDates([], e1, '2026-12-10', undefined)).toEqual({ earliest: '2026-12-10', from: '2026-12-10' });
  });

  it('every business day has one answer, no accepted command changes a closed day or an open one once it has one, hour changes included, and the rebuilt rows hold', () => {
    for (let seed = 1; seed <= 60; seed += 1) {
      const random = mulberry32(seed);
      const firstHours = [0, 1, 2, 3].map(() => Math.floor(random() * 24));
      const ids = firstHours.map((_, n) => outletId(n + 1));
      let shop: Shop = { events: [brandSet, ...ids.map((id, n) => ({ kind: 'outlet set', payload: { outletId: id, brandId: b1, name: `Outlet ${String(n + 1)}`, reportingHour: firstHours[n] } }))], records: [] };
      let at = Instant.parse('2026-12-01T12:00:00.000+08:00');
      const known: string[] = [];
      const seen = new Map<string, unknown>();
      for (let step = 0; step < 40; step += 1) {
        at = addMilliseconds(at, Math.floor(random() * 4 * 24) * 15 * 60 * 1000 * (random() < 0.7 ? 0.25 : 1), 480);
        const when = at;
        const roll = random();
        if (known.length === 0 || roll < 0.4) {
          const which = known.length === 0 || (known.length < 3 && random() < 0.3) ? null : pick(random, known);
          const body = { ...details, ...(which !== null && { legalEntityId: which }), tin: pick(random, ['C1000000000', 'C2000000000', 'C3000000000']), ssmNumber: pick(random, ['202601000123', '202601000124', '202601000125', '202601000126']), contactNumber: pick(random, ['+60123450100', '+60123450101']) };
          const id = which ?? legalEntityId(known.length + 1);
          const step = issue(shop, 'set legal entity', body, when, id);
          if (step.refusal === undefined && which === null) known.push(id);
          shop = step.shop;
        } else if (roll < 0.8) {
          shop = issue(shop, 'set outlet legal entity', { outletId: pick(random, ids), legalEntityId: pick(random, known) }, when).shop;
        } else {
          const n = Math.floor(random() * ids.length);
          shop = issue(shop, 'set outlet', { outletId: ids[n], brandId: b1, name: `Outlet ${String(n + 1)}`, reportingHour: Math.floor(random() * 24) }, when).shop;
        }

        const stream = fixtureStream(feature, groupId, shop.events);
        const byOutlet = rebuild(outlets, stream);
        const read = reader(shop, stream);
        const opens: string[] = [];
        for (const id of ids) {
          const open = businessDayAt(when, { ...marketAt({}, undefined), reportingHour: byOutlet.get(id)?.reportingHour ?? 0 }).date;
          opens.push(open);
          const first = byOutlet.get(id)?.legalEntity?.versions[0]?.from;
          for (let date = '2026-11-30'; date <= addDaysToDate(open, 2); date = addDaysToDate(date, 1)) {
            const answer = read(id, date);
            if (first !== undefined && date >= first) expect(answer, `seed ${String(seed)} ${id} ${date}`).toMatchObject({ legalEntityId: expect.any(String) as unknown, values: expect.any(Object) as unknown, contactNumber: expect.any(String) as unknown });
            else expect(answer, `seed ${String(seed)} ${id} ${date}`).toBeNull();
            const key = `${id} ${date}`;
            if (seen.has(key)) expect(answer, `seed ${String(seed)} step ${String(step)} ${date < open ? 'closed' : 'open'} ${key}`).toEqual(seen.get(key));
            else if (date < open || (date === open && answer !== null)) seen.set(key, answer);
          }
        }
        const rows = [...rebuild(legalEntities, stream).values()];
        const last = opens.reduce((a, b) => (a > b ? a : b));
        for (let date = '2026-11-30'; date <= addDaysToDate(last, 2); date = addDaysToDate(date, 1)) {
          const numbers = rows.flatMap((row) => {
            const version = versionOn(row.versions, date);
            return version === undefined ? [] : [version.values.ssmNumber, version.values.oldSsmNumber].filter((number) => number !== null);
          });
          expect(new Set(numbers).size, `seed ${String(seed)} step ${String(step)} ${date} SSM numbers ${numbers.join(' ')}`).toBe(numbers.length);
        }
      }

      const stream = fixtureStream(feature, groupId, shop.events);
      for (const row of rebuild(legalEntities, stream).values()) {
        row.versions.slice(1).forEach((version, at) => {
          const before = row.versions[at];
          expect(version.from > (before?.from ?? ''), `seed ${String(seed)} ${row.legalEntityId} rising`).toBe(true);
          if (!version.contactNumberChanged) expect(version.values, `seed ${String(seed)} ${row.legalEntityId} neighbours`).not.toEqual(before?.values);
        });
      }
      const byOutlet = rebuild(outlets, stream);
      for (const held of rebuild(outletLegalEntities, stream).get(GROUP_ROW)?.outlets ?? []) {
        expect(held.versions, `seed ${String(seed)} ${held.outletId} versions`).toEqual(byOutlet.get(held.outletId)?.legalEntity?.versions ?? []);
      }
      expect(rebuild(ssmNumberHolders, stream).get(GROUP_ROW)?.holders.length ?? 0).toBe(known.length);
    }
  }, 30_000);
});

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(random: () => number, from: readonly T[]): T {
  return from[Math.floor(random() * from.length)] as T;
}
