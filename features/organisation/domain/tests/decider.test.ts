import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { given } from '@makan/contracts/testing';
import { EventId, FIRST_TEST_EPOCH, OutletId, Sequence, Series, StationId, StationStream, type StationContext } from '@makan/contracts';
import { feature } from '../index.ts';
import { LegalEntitySet, OutletLegalEntitySet, StationBound } from '../events.ts';
import { SetLegalEntity, keptAsideIdOf } from '../commands.ts';
import { stationTokenHash } from '../projections.ts';
import { legalEntityPhone } from '../records.ts';

const groupId = '0192a1b2-0000-7000-8000-000000000001';
const b1 = '0192a1b2-0000-7000-8000-00000000b001';
const o1 = '0192a1b2-0000-7000-8000-00000000a001';
const staff = { actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000aa', role: 'owner' }, at: '2026-10-19T10:00:00+08:00' };
const brandSet = { kind: 'brand set', payload: { brandId: b1, name: 'Kampong Mala' } };

describe('organisation decider', () => {
  it('a brand takes its id from the command; renaming it keeps the id', () => {
    expect(given(feature, groupId).events([]).when({ kind: 'set brand', body: { name: 'Kampong Mala' }, commandId: b1 }, staff)).toAccept([brandSet]);
    expect(given(feature, groupId).events([brandSet]).when({ kind: 'set brand', body: { brandId: b1, name: 'KM' } }, staff)).toAccept([{ kind: 'brand set', payload: { brandId: b1, name: 'KM' } }]);
  });

  it("the group keeps its registration when a rename leaves it out", () => {
    const registration = { legalName: 'Kampong Mala Sdn. Bhd.', number: '202601000001', address: 'Lot 1, Jalan Contoh, 50000 Kuala Lumpur' };
    const named = { kind: 'group named', payload: { name: 'Kampong Mala', registration } };
    expect(given(feature, groupId).events([]).when({ kind: 'name group', body: { name: 'Kampong Mala', registration } }, staff)).toAccept([named]);
    expect(given(feature, groupId).events([named]).when({ kind: 'name group', body: { name: 'KM' } }, staff)).toAccept([{ kind: 'group named', payload: { name: 'KM', registration } }]);
  });

  it('an outlet belongs to a brand that exists and states its reporting hour', () => {
    expect(given(feature, groupId).events([brandSet]).when({ kind: 'set outlet', body: { brandId: b1, name: 'TRX', reportingHour: 4 }, commandId: o1 }, staff)).toAccept([
      { kind: 'outlet set', payload: { outletId: o1, brandId: b1, name: 'TRX', reportingHour: 4 } },
    ]);
  });

  const outletSet = { kind: 'outlet set', payload: { outletId: o1, brandId: b1, name: 'TRX', reportingHour: 4 } };
  const claimHash = 'c'.repeat(64);
  const tokenOne = 'trx-front-token-one-00000000000000';
  /** The time the command is issued (`staff.at`) plus 7 days, in UTC. */
  const uploadUntil = '2026-10-26T02:00:00.000+00:00';

  it('a token bind of a new station starts series 1, with the hash of its token as its login and no code', () => {
    const bind = { kind: 'bind station', body: { stationId: 'trx-front', outletId: o1, name: 'Front cashier', role: 'cashier', token: tokenOne } };
    expect(given(feature, groupId).events([brandSet, outletSet]).when(bind, staff)).toAccept([
      { kind: 'station bound', payload: { stationId: 'trx-front', outletId: o1, name: 'Front cashier', stationCode: null, role: 'cashier', claimHash: null, series: 1, previous: null, legacyTokenHash: stationTokenHash(tokenOne) } },
    ]);
    expect(given(feature, groupId).events([brandSet]).when(bind, staff)).toRefuse('unknown outlet');
  });

  const o2 = '0192a1b2-0000-7000-8000-00000000a002';
  const setU1 = { kind: 'set station', body: { stationId: 'u1', outletId: o1, name: 'Kiosk 1', role: 'unattended', stationCode: 'A' } };
  const u1Set = { kind: 'station set', payload: { stationId: 'u1', outletId: o1, name: 'Kiosk 1', role: 'unattended', stationCode: 'A' } };
  const scanU1 = { kind: 'bind station', body: { stationId: 'u1', outletId: o1, claimHash } };
  const u1Bound = { kind: 'station bound', payload: { stationId: 'u1', outletId: o1, name: 'Kiosk 1', stationCode: 'A', role: 'unattended', claimHash, series: 1, previous: null, legacyTokenHash: null } };

  it("the command center sets a station of an outlet with its receipt letters, before any device is bound to it; a change keeps the station's outlet", () => {
    expect(given(feature, groupId).events([brandSet, outletSet]).when(setU1, staff)).toAccept([u1Set]);
    expect(given(feature, groupId).events([brandSet]).when(setU1, staff)).toRefuse('unknown outlet');
    const renamed = { kind: 'set station', body: { ...setU1.body, name: 'Front kiosk', stationCode: 'F' } };
    expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u1Bound]).when(renamed, staff)).toAccept([{ kind: 'station set', payload: { ...u1Set.payload, name: 'Front kiosk', stationCode: 'F' } }]);
    const elsewhere = { kind: 'outlet set', payload: { outletId: o2, brandId: b1, name: 'Orchard', reportingHour: 4 } };
    expect(given(feature, groupId).events([brandSet, outletSet, elsewhere, u1Set]).when({ kind: 'set station', body: { ...setU1.body, outletId: o2 } }, staff)).toRefuse('station in another outlet');
  });

  it('refuses receipt letters another station of the outlet holds; a station keeps its own', () => {
    expect(given(feature, groupId).events([brandSet, outletSet, u1Set]).when({ kind: 'set station', body: { ...setU1.body, stationId: 'u2', name: 'Kiosk 2' } }, staff)).toRefuse('station code taken');
    expect(given(feature, groupId).events([brandSet, outletSet, u1Set]).when(setU1, staff)).toAccept([u1Set]);
  });

  it("a scan binds the station as set, starting series 1; every later scan is a reset that keeps the closed login for 7 days", () => {
    expect(given(feature, groupId).events([brandSet, outletSet, u1Set]).when(scanU1, staff)).toAccept([u1Bound]);
    // Never taken: the closed series has no login.
    expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u1Bound]).when(scanU1, staff)).toAccept([
      { kind: 'station bound', payload: { ...u1Bound.payload, series: 2, previous: { series: 1, loginHash: null, uploadUntil } } },
    ]);
    const loginHash = 'd'.repeat(64);
    const taken = { kind: 'series taken', payload: { stationId: 'u1', outletId: o1, series: 1, claimHash, holdsPrevious: null, loginHash } };
    const other = 'e'.repeat(64);
    expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u1Bound, taken]).when({ kind: 'bind station', body: { ...scanU1.body, claimHash: other } }, staff)).toAccept([
      { kind: 'station bound', payload: { ...u1Bound.payload, claimHash: other, series: 2, previous: { series: 1, loginHash, uploadUntil } } },
    ]);
  });

  it('a scan after an unbind starts the next series and gives the cut login no 7 days', () => {
    const taken = { kind: 'series taken', payload: { stationId: 'u1', outletId: o1, series: 1, claimHash, holdsPrevious: null, loginHash: 'd'.repeat(64) } };
    const unbound = { kind: 'station unbound', payload: { stationId: 'u1', outletId: o1, series: 1, reason: 'The kiosk was stolen overnight' } };
    const fresh = 'e'.repeat(64);
    expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u1Bound, taken, unbound]).when({ kind: 'bind station', body: { ...scanU1.body, claimHash: fresh } }, staff)).toAccept([
      { kind: 'station bound', payload: { ...u1Bound.payload, claimHash: fresh, series: 2, previous: { series: 1, loginHash: null, uploadUntil } } },
    ]);
  });

  it('a scan of a pairing QR already spent is refused, so a photo of an old QR never resets a working kiosk', () => {
    const taken = { kind: 'series taken', payload: { stationId: 'u1', outletId: o1, series: 1, claimHash, holdsPrevious: null, loginHash: 'd'.repeat(64) } };
    expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u1Bound, taken]).when(scanU1, staff)).toRefuse('pairing QR already used');
    const passed = { kind: 'series passed', payload: { stationId: 'u1', series: 1, claimHash, seenSeries: 5 } };
    expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u1Bound, passed]).when(scanU1, staff)).toRefuse('pairing QR already used');
    // Scanned again before any device took it: the same station, the next series.
    expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u1Bound]).when(scanU1, staff)).toAccept([
      { kind: 'station bound', payload: { ...u1Bound.payload, series: 2, previous: { series: 1, loginHash: null, uploadUntil } } },
    ]);
  });

  it('a scan that replaces a scan no device claimed yet frees the replaced pairing QR, so that device can be scanned onto the station it was meant for', () => {
    const u3Set = { kind: 'station set', payload: { stationId: 'u3', outletId: o1, name: 'Kiosk 3', role: 'unattended', stationCode: 'C' } };
    const right = 'e'.repeat(64);
    const u1Rescanned = { kind: 'station bound', payload: { ...u1Bound.payload, claimHash: right, series: 2, previous: { series: 1, loginHash: null, uploadUntil } } };
    const scanU3 = { kind: 'bind station', body: { stationId: 'u3', outletId: o1, claimHash } };
    expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u3Set, u1Bound, u1Rescanned]).when(scanU3, staff)).toAccept([
      { kind: 'station bound', payload: { stationId: 'u3', outletId: o1, name: 'Kiosk 3', stationCode: 'C', role: 'unattended', claimHash, series: 1, previous: null, legacyTokenHash: null } },
    ]);
    // Still pending on u1, or taken by a device and then replaced: refused.
    expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u3Set, u1Bound]).when(scanU3, staff)).toRefuse('pairing QR already used');
    const taken = { kind: 'series taken', payload: { stationId: 'u1', outletId: o1, series: 1, claimHash, holdsPrevious: null, loginHash: 'd'.repeat(64) } };
    const u1Reset = { kind: 'station bound', payload: { ...u1Rescanned.payload, previous: { series: 1, loginHash: 'd'.repeat(64), uploadUntil } } };
    expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u3Set, u1Bound, taken, u1Reset]).when(scanU3, staff)).toRefuse('pairing QR already used');
  });

  it('a token bind never moves a station to another outlet, with letters or without, so station codes never move between outlets', () => {
    const elsewhere = { kind: 'outlet set', payload: { outletId: o2, brandId: b1, name: 'Orchard', reportingHour: 4 } };
    const u2AtO2 = { kind: 'station set', payload: { stationId: 'u2', outletId: o2, name: 'Kiosk 2', role: 'unattended', stationCode: 'A' } };
    const moved = { kind: 'bind station', body: { stationId: 'u1', outletId: o2, name: 'Kiosk 1', role: 'unattended', token: tokenOne } };
    expect(given(feature, groupId).events([brandSet, outletSet, elsewhere, u1Set, u2AtO2]).when(moved, staff)).toRefuse('station in another outlet');
    // A v1 station bound by token has no letters; it stays at its outlet all the same.
    const codeLess = { kind: 'station bound', payload: { stationId: 'u1', outletId: o1, name: 'Kiosk 1', stationCode: null, role: 'unattended', claimHash: null, series: 1, previous: null, legacyTokenHash: stationTokenHash(tokenOne) } };
    expect(given(feature, groupId).events([brandSet, outletSet, elsewhere, codeLess]).when(moved, staff)).toRefuse('station in another outlet');
  });

  it('rename station names the outlet the station is at', () => {
    expect(given(feature, groupId).events([brandSet, outletSet]).when({ kind: 'rename station', body: { stationId: 'u1', outletId: o1, name: 'Front kiosk' } }, staff)).toRefuse('unknown station');
    expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u1Bound]).when({ kind: 'rename station', body: { stationId: 'u1', outletId: o2, name: 'Front kiosk' } }, staff)).toRefuse('station in another outlet');
  });

  it('a take may say it holds the previous stream with nothing written (0), as a closed stream does', () => {
    expect(given(feature, groupId).events([brandSet, outletSet]).when({ kind: 'take series', body: { stationId: 'u1', series: 2, loginHash: 'd'.repeat(64), holdsPrevious: 0, holdsSeries: 1 } }, { ...staff, actor: { kind: 'system', process: 'station-claim' } })).toRefuse('unknown station');
  });

  describe('take series', () => {
    const claim = { ...staff, actor: { kind: 'system', process: 'station-claim' } };
    const loginHash = 'd'.repeat(64);
    const take = (body: Record<string, unknown>) => ({ kind: 'take series', body: { stationId: 'u1', series: 1, loginHash, ...body } });
    const taken = { kind: 'series taken', payload: { stationId: 'u1', outletId: o1, series: 1, claimHash, holdsPrevious: null, loginHash } };
    const reset = { kind: 'station bound', payload: { ...u1Bound.payload, claimHash: 'e'.repeat(64), series: 2, previous: { series: 1, loginHash, uploadUntil } } };

    it('takes the series the latest scan started, once, with the pairing QR it spends and the login it made', () => {
      expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u1Bound]).when(take({}), claim)).toAccept([{ kind: 'series taken', payload: taken.payload }]);
      expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u1Bound, taken]).when(take({ loginHash: 'f'.repeat(64) }), claim)).toRefuse('series already taken');
    });

    it('refuses a series a later scan closed, so a wiped kiosk shows a new pairing QR', () => {
      expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u1Bound, reset]).when(take({}), claim)).toRefuse('series already taken');
      expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u1Bound, taken, reset]).when(take({ series: 2, loginHash: 'f'.repeat(64), holdsPrevious: 3, holdsSeries: 1 }), claim)).toAccept([
        { kind: 'series taken', payload: { ...taken.payload, series: 2, claimHash: 'e'.repeat(64), holdsPrevious: 3, loginHash: 'f'.repeat(64) } },
      ]);
    });

    it('passes a series not above one the kiosk or the cloud already saw, and a passed series is spent', () => {
      expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u1Bound]).when(take({ holdsPrevious: 9, holdsSeries: 3 }), claim)).toAccept([{ kind: 'series passed', payload: { stationId: 'u1', series: 1, claimHash, seenSeries: 3 } }]);
      expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u1Bound]).when(take({ uploadedSeries: 1 }), claim)).toAccept([{ kind: 'series passed', payload: { stationId: 'u1', series: 1, claimHash, seenSeries: 1 } }]);
      const passed = { kind: 'series passed', payload: { stationId: 'u1', series: 1, claimHash, seenSeries: 3 } };
      expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u1Bound, passed]).when(take({}), claim)).toRefuse('series already taken');
    });

    it('refuses a series a token bind closed after a scan', () => {
      const byToken = { kind: 'station bound', payload: { ...u1Bound.payload, claimHash: null, series: 2, previous: { series: 1, loginHash: null, uploadUntil }, legacyTokenHash: stationTokenHash(tokenOne) } };
      expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u1Bound, byToken]).when(take({}), claim)).toRefuse('series already taken');
    });

    it('throws for a series no scan started: the claim route finds a station only by its pairing QR', () => {
      expect(() => given(feature, groupId).events([brandSet, outletSet, u1Set, u1Bound]).when(take({ series: 2 }), claim)).toThrow();
    });

    it('refuses a take once the station was unbound, even of a scan no device claimed yet', () => {
      const unbound = { kind: 'station unbound', payload: { stationId: 'u1', outletId: o1, series: 1, reason: 'Scanned the wrong device onto u1' } };
      expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u1Bound, unbound]).when(take({}), claim)).toRefuse('station not bound');
    });
  });

  it('a station starts its new series with where its previous stream ends', () => {
    const previous = { series: 1, head: 7 };
    const stationContext: StationContext = { stationId: StationId.parse('u1'), kind: 'unattended', outletId: OutletId.parse(o1), trading: { mode: 'test', epoch: FIRST_TEST_EPOCH }, place: { utcOffsetMinutes: 480, timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 }, series: Series.parse(1), stationCode: null, businessDay: { date: '2026-11-06', timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 }, day: 'open', endsAt: null };
    const station = { actor: { kind: 'device', stationId: 'u1' }, at: '2026-11-06T12:00:00+08:00', stationContext };
    expect(given(feature, groupId).events([]).when({ kind: 'start series', body: { previous } }, station)).toAccept([{ kind: 'series started', payload: { previous } }]);
  });

  it('rename station changes only the name', () => {
    expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u1Bound]).when({ kind: 'rename station', body: { stationId: 'u1', outletId: o1, name: 'Front kiosk' } }, staff)).toAccept([{ kind: 'station renamed', payload: { stationId: 'u1', name: 'Front kiosk' } }]);
  });

  describe('unbind station', () => {
    const reason = 'The kiosk was stolen overnight';
    const unbind = (body: Record<string, unknown> = {}) => ({ kind: 'unbind station', body: { stationId: 'u1', outletId: o1, reason, ...body } });
    const loginHash = 'd'.repeat(64);
    const taken = { kind: 'series taken', payload: { stationId: 'u1', outletId: o1, series: 1, claimHash, holdsPrevious: null, loginHash } };
    const unbound = (series: number) => ({ kind: 'station unbound', payload: { stationId: 'u1', outletId: o1, series, reason } });

    it('cuts the login of the current series at once, with the reason, trimmed', () => {
      expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u1Bound, taken]).when(unbind({ reason: `  ${reason}  ` }), staff)).toAccept([unbound(1)]);
    });

    it('frees the pairing QR of a scan it cut, so the same device can be scanned onto the station it was meant for', () => {
      const u2Set = { kind: 'station set', payload: { stationId: 'u2', outletId: o1, name: 'Kiosk 2', role: 'unattended', stationCode: 'B' } };
      const scanU2 = { kind: 'bind station', body: { stationId: 'u2', outletId: o1, claimHash } };
      const u2Bound = { kind: 'station bound', payload: { stationId: 'u2', outletId: o1, name: 'Kiosk 2', stationCode: 'B', role: 'unattended', claimHash, series: 1, previous: null, legacyTokenHash: null } };
      expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u2Set, u1Bound]).when(scanU2, staff)).toRefuse('pairing QR already used');
      expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u2Set, u1Bound, unbound(1)]).when(scanU2, staff)).toAccept([u2Bound]);
      // A QR a device took is spent: the unbind frees nothing.
      expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u2Set, u1Bound, taken, unbound(1)]).when(scanU2, staff)).toRefuse('pairing QR already used');
    });

    it('refuses a reason under 10 characters once trimmed, an unknown station, and a station at another outlet', () => {
      expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u1Bound, taken]).when(unbind({ reason: '  stolen   ' }), staff)).toRefuse('reason missing');
      expect(given(feature, groupId).events([brandSet, outletSet]).when(unbind(), staff)).toRefuse('unknown station');
      expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u1Bound, taken]).when(unbind({ outletId: o2 }), staff)).toRefuse('station in another outlet');
    });

    it('cuts a scan no device claimed yet, and a token-bound station', () => {
      expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u1Bound]).when(unbind(), staff)).toAccept([unbound(1)]);
      const tokenBound = { kind: 'station bound', payload: { ...u1Bound.payload, claimHash: null, legacyTokenHash: stationTokenHash(tokenOne) } };
      expect(given(feature, groupId).events([brandSet, outletSet, u1Set, tokenBound]).when(unbind(), staff)).toAccept([unbound(1)]);
    });

    it('also ends the 7 days of an older replaced device of the station', () => {
      // Reset: series 1's login is upload only until `uploadUntil`, and no device took series 2 yet.
      const reset = { kind: 'station bound', payload: { ...u1Bound.payload, claimHash: 'e'.repeat(64), series: 2, previous: { series: 1, loginHash, uploadUntil } } };
      const secondTaken = { kind: 'series taken', payload: { ...taken.payload, series: 2, claimHash: 'e'.repeat(64), loginHash: 'f'.repeat(64) } };
      expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u1Bound, taken, reset, secondTaken]).when(unbind(), staff)).toAccept([unbound(2)]);
      // Series 2 was passed, so no device holds its login, but series 1's 7 days still run: the unbind ends them.
      const passed = { kind: 'series passed', payload: { stationId: 'u1', series: 2, claimHash: 'e'.repeat(64), seenSeries: 2 } };
      expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u1Bound, taken, reset, passed]).when(unbind(), staff)).toAccept([unbound(2)]);
    });

    it('records nothing for a station no device holds: never bound, already unbound, or a passed series whose closed logins ran out', () => {
      expect(given(feature, groupId).events([brandSet, outletSet, u1Set]).when(unbind(), staff)).toAccept([]);
      expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u1Bound, taken, unbound(1)]).when(unbind(), staff)).toAccept([]);
      const passed = { kind: 'series passed', payload: { stationId: 'u1', series: 1, claimHash, seenSeries: 1 } };
      expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u1Bound, passed]).when(unbind(), staff)).toAccept([]);
      const reset = { kind: 'station bound', payload: { ...u1Bound.payload, claimHash: 'e'.repeat(64), series: 2, previous: { series: 1, loginHash, uploadUntil } } };
      const passedTwo = { kind: 'series passed', payload: { stationId: 'u1', series: 2, claimHash: 'e'.repeat(64), seenSeries: 2 } };
      const eightDaysOn = { ...staff, at: '2026-10-27T10:00:00+08:00' };
      expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u1Bound, taken, reset, passedTwo]).when(unbind(), eightDaysOn)).toAccept([]);
    });

  });

  it('a scan binds only a station the command center set, at the outlet it was set at', () => {
    expect(given(feature, groupId).events([brandSet, outletSet]).when(scanU1, staff)).toRefuse('station not set');
    // Bound by token with no receipt letters: a scan has no letters to give it.
    const tokenBound = { kind: 'station bound', payload: { stationId: 'u1', outletId: o1, name: 'Kiosk 1', stationCode: null, role: 'unattended', claimHash: null, series: 1, previous: null, legacyTokenHash: stationTokenHash(tokenOne) } };
    expect(given(feature, groupId).events([brandSet, outletSet, tokenBound]).when(scanU1, staff)).toRefuse('station not set');
    const elsewhere = { kind: 'outlet set', payload: { outletId: o2, brandId: b1, name: 'Orchard', reportingHour: 4 } };
    expect(given(feature, groupId).events([brandSet, outletSet, elsewhere, u1Set]).when({ kind: 'bind station', body: { ...scanU1.body, outletId: o2 } }, staff)).toRefuse('station in another outlet');
  });

  it('the next series is past the highest series the station has seen, so a passed series is never given again', () => {
    const passed = { kind: 'series passed', payload: { stationId: 'u1', series: 1, claimHash, seenSeries: 5 } };
    // The passed series spent its QR, so the device shows a new one.
    const fresh = 'e'.repeat(64);
    expect(given(feature, groupId).events([brandSet, outletSet, u1Set, u1Bound, passed]).when({ kind: 'bind station', body: { ...scanU1.body, claimHash: fresh } }, staff)).toAccept([
      { kind: 'station bound', payload: { ...u1Bound.payload, claimHash: fresh, series: 6, previous: { series: 1, loginHash: null, uploadUntil } } },
    ]);
  });

  it('a v1 bind reads as series 1 with its token as the login: the next bind closes it upload only', () => {
    const v1 = { kind: 'station bound', payload: StationBound.upcast[1]?.({ stationId: 'trx-front', outletId: o1, name: 'Front cashier', role: 'cashier', tokenHash: stationTokenHash(tokenOne) }) };
    const rebind = { kind: 'bind station', body: { stationId: 'trx-front', outletId: o1, name: 'Front cashier', role: 'cashier', token: 'trx-front-token-two-00000000000000' } };
    expect(given(feature, groupId).events([brandSet, outletSet, v1]).when(rebind, staff)).toAccept([
      {
        kind: 'station bound',
        payload: { stationId: 'trx-front', outletId: o1, name: 'Front cashier', stationCode: null, role: 'cashier', claimHash: null, series: 2, previous: { series: 1, loginHash: stationTokenHash(tokenOne), uploadUntil }, legacyTokenHash: stationTokenHash('trx-front-token-two-00000000000000') },
      },
    ]);
  });

  it('a token bind of a set station keeps its letters, and refuses letters another station holds', () => {
    const bind = { kind: 'bind station', body: { stationId: 'u1', outletId: o1, name: 'Kiosk 1', role: 'unattended', token: tokenOne } };
    expect(given(feature, groupId).events([brandSet, outletSet, u1Set]).when(bind, staff)).toAccept([
      { kind: 'station bound', payload: { ...u1Bound.payload, claimHash: null, legacyTokenHash: stationTokenHash(tokenOne) } },
    ]);
    expect(given(feature, groupId).events([brandSet, outletSet, u1Set]).when({ kind: 'bind station', body: { ...bind.body, stationId: 'u2', stationCode: 'A' } }, staff)).toRefuse('station code taken');
  });

  it('a scan carries only the station, its outlet and the hash; a token bind names the station in full', () => {
    const at = (body: object) => () => given(feature, groupId).events([brandSet, outletSet, u1Set]).when({ kind: 'bind station', body }, staff);
    expect(at({ stationId: 'u1', outletId: o1 })).toThrow();
    expect(at({ ...scanU1.body, token: tokenOne })).toThrow();
    expect(at({ ...scanU1.body, name: 'Kiosk 1', role: 'unattended' })).toThrow();
    expect(at({ ...scanU1.body, stationCode: 'A' })).toThrow();
    expect(at({ stationId: 'u1', outletId: o1, token: tokenOne })).toThrow();
  });

  it('refuses an outlet of no brand, a brand or outlet id never set, and an hour past 23', () => {
    expect(given(feature, groupId).events([]).when({ kind: 'set outlet', body: { brandId: b1, name: 'TRX', reportingHour: 4 } }, staff)).toRefuse('unknown brand');
    expect(given(feature, groupId).events([brandSet]).when({ kind: 'set outlet', body: { outletId: o1, brandId: b1, name: 'TRX', reportingHour: 4 } }, staff)).toRefuse('unknown outlet');
    expect(given(feature, groupId).events([]).when({ kind: 'set brand', body: { brandId: b1, name: 'x' } }, staff)).toRefuse('unknown brand');
    expect(() => given(feature, groupId).events([brandSet]).when({ kind: 'set outlet', body: { brandId: b1, name: 'TRX', reportingHour: 24 } }, staff)).toThrow();
  });

  it('a market is set once, before the first brand; the same market again records nothing', () => {
    const setSg = { kind: 'set market', body: { market: 'SG' } };
    const sgSet = { kind: 'market set', payload: { market: 'SG' } };
    expect(given(feature, groupId).events([]).when(setSg, staff)).toAccept([sgSet]);
    expect(given(feature, groupId).events([sgSet]).when(setSg, staff)).toAccept([]);
    expect(given(feature, groupId).events([sgSet]).when({ kind: 'set market', body: { market: 'MY' } }, staff)).toRefuse('market already set');
    expect(given(feature, groupId).events([sgSet, brandSet]).when({ kind: 'set market', body: { market: 'MY' } }, staff)).toRefuse('market already set');
    expect(() => given(feature, groupId).events([]).when({ kind: 'set market', body: { market: 'ID' } }, staff)).toThrow();
  });

  it("an outlet may name another market than the group's, once; left out, a change keeps the one it named", () => {
    const o2 = '0192a1b2-0000-7000-8000-00000000a002';
    const sgOutlet = { kind: 'outlet set', payload: { outletId: o2, brandId: b1, name: 'Orchard', reportingHour: 4, market: 'SG' } };
    const myOutlet = { kind: 'outlet set', payload: { outletId: o1, brandId: b1, name: 'TRX', reportingHour: 4 } };
    expect(given(feature, groupId).events([brandSet]).when({ kind: 'set outlet', body: { brandId: b1, name: 'Orchard', reportingHour: 4, market: 'SG' }, commandId: o2 }, staff)).toAccept([sgOutlet]);
    expect(given(feature, groupId).events([brandSet, sgOutlet]).when({ kind: 'set outlet', body: { outletId: o2, brandId: b1, name: 'Orchard Road', reportingHour: 5 } }, staff)).toAccept([
      { kind: 'outlet set', payload: { outletId: o2, brandId: b1, name: 'Orchard Road', reportingHour: 5, market: 'SG' } },
    ]);
    expect(given(feature, groupId).events([brandSet, sgOutlet]).when({ kind: 'set outlet', body: { outletId: o2, brandId: b1, name: 'Orchard', reportingHour: 4, market: 'MY' } }, staff)).toRefuse('market already set');
    expect(given(feature, groupId).events([brandSet, myOutlet]).when({ kind: 'set outlet', body: { outletId: o1, brandId: b1, name: 'TRX', reportingHour: 4, market: 'SG' } }, staff)).toRefuse('market already set');
    expect(given(feature, groupId).events([brandSet, myOutlet]).when({ kind: 'set outlet', body: { outletId: o1, brandId: b1, name: 'TRX', reportingHour: 4, market: 'MY' } }, staff)).toAccept([{ kind: 'outlet set', payload: { ...myOutlet.payload, market: 'MY' } }]);
    expect(given(feature, groupId).events([brandSet, sgOutlet]).when({ kind: 'set market', body: { market: 'SG' } }, staff)).toRefuse('market already in use');
  });

  it('a group that has a brand trades as Malaysia when it set no market, and cannot move', () => {
    expect(given(feature, groupId).events([brandSet]).when({ kind: 'set market', body: { market: 'SG' } }, staff)).toRefuse('market already in use');
    expect(given(feature, groupId).events([brandSet]).when({ kind: 'set market', body: { market: 'MY' } }, staff)).toAccept([]);
  });
  it('an outlet is added live unless it says test, and its trading mode is fixed from then on', () => {
    const o2 = '0192a1b2-0000-7000-8000-00000000a002';
    const testOutlet = { kind: 'outlet set', payload: { outletId: o2, brandId: b1, name: 'KM Test', reportingHour: 0, trading: 'test' } };
    const liveOutlet = { kind: 'outlet set', payload: { outletId: o1, brandId: b1, name: 'TRX', reportingHour: 4 } };
    expect(given(feature, groupId).events([brandSet]).when({ kind: 'set outlet', body: { brandId: b1, name: 'KM Test', reportingHour: 0, trading: 'test' }, commandId: o2 }, staff)).toAccept([testOutlet]);
    expect(given(feature, groupId).events([brandSet]).when({ kind: 'set outlet', body: { brandId: b1, name: 'TRX', reportingHour: 4, trading: 'live' }, commandId: o1 }, staff)).toAccept([liveOutlet]);
    // Left out on a change, it keeps the mode the outlet was added with.
    expect(given(feature, groupId).events([brandSet, testOutlet]).when({ kind: 'set outlet', body: { outletId: o2, brandId: b1, name: 'KM Test 2', reportingHour: 0 } }, staff)).toAccept([
      { kind: 'outlet set', payload: { outletId: o2, brandId: b1, name: 'KM Test 2', reportingHour: 0, trading: 'test' } },
    ]);
    expect(given(feature, groupId).events([brandSet, testOutlet]).when({ kind: 'set outlet', body: { outletId: o2, brandId: b1, name: 'KM Test', reportingHour: 0, trading: 'test' } }, staff)).toAccept([testOutlet]);
    // A test outlet never turns live, and a live one never turns test.
    expect(given(feature, groupId).events([brandSet, testOutlet]).when({ kind: 'set outlet', body: { outletId: o2, brandId: b1, name: 'KM Test', reportingHour: 0, trading: 'live' } }, staff)).toRefuse('trading mode fixed');
    expect(given(feature, groupId).events([brandSet, liveOutlet]).when({ kind: 'set outlet', body: { outletId: o1, brandId: b1, name: 'TRX', reportingHour: 4, trading: 'test' } }, staff)).toRefuse('trading mode fixed');
    expect(given(feature, groupId).events([brandSet, liveOutlet]).when({ kind: 'set outlet', body: { outletId: o1, brandId: b1, name: 'TRX', reportingHour: 4, trading: 'live' } }, staff)).toAccept([liveOutlet]);
  });

  it('a device binds with a token as an unattended station or a kitchen display, as well as a cashier or voucher station, until the pairing scan reaches them (D-026 addendum 7)', () => {
    for (const role of ['unattended', 'kds'] as const) {
      const token = `u1-token-${role}-000000000000000000000000`;
      expect(given(feature, groupId).events([brandSet, outletSet]).when({ kind: 'bind station', body: { stationId: 'u1', outletId: o1, name: 'Station 1', role, token } }, staff)).toAccept([
        { kind: 'station bound', payload: { stationId: 'u1', outletId: o1, name: 'Station 1', stationCode: null, role, claimHash: null, series: 1, previous: null, legacyTokenHash: stationTokenHash(token) } },
      ]);
    }
  });
});

describe('organisation: close style (business-day-close.md B15)', () => {
  const outletSet = { kind: 'outlet set', payload: { outletId: o1, brandId: b1, name: 'TRX', reportingHour: 0 } };
  const groupFixed = { kind: 'group closing set', payload: { closeStyle: 'fixed' } };

  it('the group sets fixed or flexible close; the same style again is no change', () => {
    expect(given(feature, groupId).events([]).when({ kind: 'set group closing', body: { closeStyle: 'fixed' } }, staff)).toAccept([groupFixed]);
    expect(given(feature, groupId).events([groupFixed]).when({ kind: 'set group closing', body: { closeStyle: 'fixed' } }, staff)).toAccept([]);
    expect(given(feature, groupId).events([]).when({ kind: 'set group closing', body: { closeStyle: 'flexible' } }, staff)).toAccept([]);
  });

  it('an outlet follows the group or names its own style; an outlet the group does not have is refused', () => {
    const set = (closeStyle: string) => ({ kind: 'set outlet closing', body: { outletId: o1, closeStyle } });
    expect(given(feature, groupId).events([brandSet, outletSet]).when(set('flexible'), staff)).toAccept([{ kind: 'outlet closing set', payload: { outletId: o1, closeStyle: 'flexible' } }]);
    expect(given(feature, groupId).events([brandSet, outletSet]).when(set('group'), staff)).toAccept([]);
    expect(given(feature, groupId).events([brandSet]).when(set('fixed'), staff)).toRefuse('unknown outlet');
  });

  it('close style is set by the owner alone (staff roles R5): an outlet manager and a station may not set it', () => {
    const kiosk = { actor: { kind: 'device', stationId: 'u1' }, at: '2026-10-19T10:00:00+08:00' };
    const outletManager = { actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000ab', role: 'outlet-manager' }, access: { role: 'outlet-manager', outletIds: [o1] } as const, at: '2026-10-19T10:00:00+08:00' };
    const fixed = { kind: 'set group closing', body: { closeStyle: 'fixed' } };
    expect(given(feature, groupId).events([]).when(fixed, staff)).toAccept([groupFixed]);
    expect(() => given(feature, groupId).events([]).when(fixed, kiosk)).toThrow(/may not be issued by a device/);
    expect(() => given(feature, groupId).events([]).when(fixed, outletManager)).toThrow(/may not be issued by an outlet-manager/);
  });
});

describe('organisation: appends kept aside and the safety stop (station-stream-epoch.md 10.9)', () => {
  const outletSet = { kind: 'outlet set', payload: { outletId: o1, brandId: b1, name: 'TRX', reportingHour: 4 } };
  const u1Bound = { kind: 'station bound', payload: { stationId: 'u1', outletId: o1, name: 'Kiosk 1', stationCode: 'A', role: 'unattended', claimHash: 'c'.repeat(64), series: 1, previous: null, legacyTokenHash: null } };
  const system = { actor: { kind: 'system', process: 'station ingest' }, at: '2026-11-19T10:00:00+08:00' };
  const owner = { actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000aa', role: 'owner' }, at: '2026-11-19T11:00:00+08:00' };
  const eventAt = (n: number) => `0192a1b2-0000-7000-8000-00000000e${String(n).padStart(3, '0')}`;
  const keep = (sequence: number, why = 'does not fit') => ({ kind: 'keep stream events aside', body: { stream: 'u1@1', fromSequence: sequence, throughSequence: sequence, eventIds: [eventAt(sequence)], why, money: { sen: 1250, currency: 'MYR' }, soldOn: '2026-11-19' } });
  const keptAside = (sequence: number, why = 'does not fit') => ({
    kind: 'stream events kept aside',
    payload: { keptAsideId: keptAsideIdOf(StationStream.parse('u1@1'), Sequence.parse(sequence), EventId.parse(eventAt(sequence))), stationId: 'u1', stream: 'u1@1', fromSequence: sequence, throughSequence: sequence, eventIds: [eventAt(sequence)], why, money: { sen: 1250, currency: 'MYR' }, shelvedOn: '2026-11-19', soldOn: '2026-11-19' },
  });
  const shop = [brandSet, outletSet, u1Bound];
  const three = [...shop, keptAside(1), keptAside(2), keptAside(3)];
  const heldBack = { kind: 'stream held back', payload: { stationId: 'u1', stream: 'u1@1', sequence: 4, keptAsideToday: 3, shelvedOn: '2026-11-19' } };
  const resume = (reason: string) => ({ kind: 'resume held stream', body: { stream: 'u1@1', reason } });

  it('keeps an append aside whole, on the business day of its outlet, and a resend of it records nothing', () => {
    expect(given(feature, groupId).events(shop).when(keep(6), system)).toAccept([keptAside(6)]);
    expect(given(feature, groupId).events([...shop, keptAside(6)]).when(keep(6), system)).toAccept([]);
  });

  it('refuses a stream of a station the group never bound', () => {
    expect(given(feature, groupId).events([brandSet, outletSet]).when(keep(1), system)).toRefuse('unknown station');
  });

  it('the fourth misfit of one business day holds the stream back instead, once; later misfits record nothing until the owner resumes it', () => {
    expect(given(feature, groupId).events(three).when(keep(4), system)).toAccept([heldBack]);
    expect(given(feature, groupId).events([...three, heldBack]).when(keep(4), system)).toAccept([]);
    const resumed = { kind: 'held stream resumed', payload: { stationId: 'u1', stream: 'u1@1', reason: 'The outlet stamp is fixed' } };
    expect(given(feature, groupId).events([...three, heldBack]).when(resume('  The outlet stamp is fixed '), owner)).toAccept([resumed]);
    // The day's count starts again from 0: the next misfit is kept aside.
    expect(given(feature, groupId).events([...three, heldBack, resumed]).when(keep(4), system)).toAccept([keptAside(4)]);
  });

  it('a new business day starts the count again', () => {
    const nextDay = { ...system, at: '2026-11-20T10:00:00+08:00' };
    expect(given(feature, groupId).events(three).when(keep(4), nextDay)).toAccept([{ ...keptAside(4), payload: { ...keptAside(4).payload, shelvedOn: '2026-11-20' } }]);
  });

  it('an append kept aside after a clash never counts toward the safety stop', () => {
    expect(given(feature, groupId).events(three).when(keep(4, 'after conflict'), system)).toAccept([keptAside(4, 'after conflict')]);
  });

  it('resumes only a stream held back, with a reason of 10 characters or more', () => {
    expect(given(feature, groupId).events(shop).when(resume('The outlet stamp is fixed'), owner)).toRefuse('not held back');
    expect(given(feature, groupId).events([...shop, heldBack]).when(resume('fixed'), owner)).toRefuse('reason missing');
  });

});

describe('organisation: legal entities', () => {
  const outletSet = { kind: 'outlet set', payload: { outletId: o1, brandId: b1, name: 'TRX', reportingHour: 5 } };
  const o2 = '0192a1b2-0000-7000-8000-00000000a002';
  const e1 = '0192a1b2-0000-7000-8000-00000000e001';
  const e2 = '0192a1b2-0000-7000-8000-00000000e002';
  const details = { registeredName: 'KM Demo Sdn. Bhd.', ssmNumber: '202601000123', oldSsmNumber: null, tin: 'C1000000000', sst: null, msicCode: '56101', businessActivity: 'Restaurant', address: { lines: ['Lot 1, Jalan Contoh 1'], postcode: '50000', city: 'Kuala Lumpur', state: '14', country: 'MY' } };
  const phone = '+60123450100';
  const body = { ...details, contactNumber: phone };
  const sst = { number: 'W10-2701-32000001', from: '2027-01-01', until: null };
  const owner = (at: string) => ({ ...staff, at });
  const created = (from: string, at = '2026-12-08T02:00:00.000Z') => ({ kind: 'legal entity set', at, payload: { legalEntityId: e1, ...details, from, contactNumberChanged: false } });
  const phoneRecord = (from = '2026-12-01') => ({ record: legalEntityPhone, id: e1, data: { phone, versions: [{ from, phone }] } });
  const trxOn = (from: string, at = '2026-12-08T02:00:00.000Z') => ({ kind: 'outlet legal entity set', at, payload: { outletId: o1, legalEntityId: e1, from } });

  it('created and set at 10:00: both apply from that business day, so a read at 11:00 finds them', () => {
    const at = owner('2026-12-08T10:00:00+08:00');
    expect(given(feature, groupId).events([brandSet, outletSet]).when({ kind: 'set legal entity', body, commandId: e1 }, at)).toAccept([{ kind: 'legal entity set', payload: created('2026-12-08').payload }]);
    expect(given(feature, groupId).events([brandSet, outletSet]).when({ kind: 'set legal entity', body, commandId: e1 }, at)).toWriteRecord(legalEntityPhone, e1, { phone, versions: [{ from: '2026-12-08', phone }] });
    expect(given(feature, groupId).events([brandSet, outletSet, created('2026-12-08')]).when({ kind: 'set outlet legal entity', body: { outletId: o1, legalEntityId: e1 } }, at)).toAccept([{ kind: 'outlet legal entity set', payload: trxOn('2026-12-08').payload }]);
  });

  it("created and set at 01:00 with a 05:00 reporting hour: business day 7 December, still open, finds the legal entity", () => {
    const at = owner('2026-12-08T01:00:00+08:00');
    expect(given(feature, groupId).events([brandSet, outletSet]).when({ kind: 'set legal entity', body, commandId: e1 }, at)).toAccept([{ kind: 'legal entity set', payload: created('2026-12-07').payload }]);
    expect(given(feature, groupId).events([brandSet, outletSet, created('2026-12-07', '2026-12-07T17:00:00.000Z')]).when({ kind: 'set outlet legal entity', body: { outletId: o1, legalEntityId: e1 } }, at)).toAccept([{ kind: 'outlet legal entity set', payload: trxOn('2026-12-07').payload }]);
  });

  it('a change at 01:00 applies to the business day after the one TRX still has open: 8 December gets the new values, not 9 December', () => {
    const at = owner('2026-12-08T01:00:00+08:00');
    const shop = [brandSet, outletSet, created('2026-12-01'), trxOn('2026-12-01')];
    expect(given(feature, groupId).records([phoneRecord()]).events(shop).when({ kind: 'set legal entity', body: { ...body, sst, legalEntityId: e1 } }, at)).toAccept([
      { kind: 'legal entity set', payload: { legalEntityId: e1, ...details, sst, from: '2026-12-08', contactNumberChanged: false } },
    ]);
    const second = { kind: 'legal entity set', payload: { legalEntityId: e2, ...details, ssmNumber: '202601000124', from: '2026-12-01', contactNumberChanged: false } };
    expect(given(feature, groupId).events([...shop, second]).when({ kind: 'set outlet legal entity', body: { outletId: o1, legalEntityId: e2 } }, at)).toAccept([
      { kind: 'outlet legal entity set', payload: { outletId: o1, legalEntityId: e2, from: '2026-12-08' } },
    ]);
  });

  it('a change dates by the outlets set to the legal entity, the latest business day open among them', () => {
    const orchard = { kind: 'outlet set', payload: { outletId: o2, brandId: b1, name: 'Orchard', reportingHour: 0 } };
    const shop = [brandSet, outletSet, orchard, created('2026-12-01'), trxOn('2026-12-01')];
    const at = owner('2026-12-08T03:00:00+08:00');
    const change = { kind: 'set legal entity', body: { ...body, sst, legalEntityId: e1 } } as const;
    expect(given(feature, groupId).records([phoneRecord()]).events(shop).when(change, at)).toAccept([{ kind: 'legal entity set', payload: { legalEntityId: e1, ...details, sst, from: '2026-12-08', contactNumberChanged: false } }]);
    const orchardOn = { kind: 'outlet legal entity set', payload: { outletId: o2, legalEntityId: e1, from: '2026-12-01' } };
    expect(given(feature, groupId).records([phoneRecord()]).events([...shop, orchardOn]).when(change, at)).toAccept([{ kind: 'legal entity set', payload: { legalEntityId: e1, ...details, sst, from: '2026-12-09', contactNumberChanged: false } }]);
    const second = { kind: 'legal entity set', payload: { legalEntityId: e2, ...details, ssmNumber: '202601000124', from: '2026-12-01', contactNumberChanged: false } };
    const orchardLeaves = (from: string) => ({ kind: 'outlet legal entity set', payload: { outletId: o2, legalEntityId: e2, from } });
    expect(given(feature, groupId).records([phoneRecord()]).events([...shop, orchardOn, second, orchardLeaves('2026-12-09')]).when(change, at)).toAccept([{ kind: 'legal entity set', payload: { legalEntityId: e1, ...details, sst, from: '2026-12-09', contactNumberChanged: false } }]);
    expect(given(feature, groupId).records([phoneRecord()]).events([...shop, orchardOn, second, orchardLeaves('2026-12-03')]).when(change, at)).toAccept([{ kind: 'legal entity set', payload: { legalEntityId: e1, ...details, sst, from: '2026-12-08', contactNumberChanged: false } }]);
    expect(given(feature, groupId).records([phoneRecord()]).events([brandSet, outletSet, orchard, created('2026-12-01'), orchardOn, second, orchardLeaves('2026-12-08')]).when(change, at)).toAccept([{ kind: 'legal entity set', payload: { legalEntityId: e1, ...details, sst, from: '2026-12-08', contactNumberChanged: false } }]);
    const third = { kind: 'legal entity set', payload: { legalEntityId: '0192a1b2-0000-7000-8000-00000000e003', ...details, ssmNumber: '202601000126', from: '2026-12-01', contactNumberChanged: false } };
    const orchardOnward = { kind: 'outlet legal entity set', payload: { outletId: o2, legalEntityId: '0192a1b2-0000-7000-8000-00000000e003', from: '2026-12-10' } };
    expect(given(feature, groupId).records([phoneRecord()]).events([brandSet, outletSet, orchard, created('2026-12-01'), orchardOn, second, third, orchardLeaves('2026-12-09'), orchardOnward]).when(change, owner('2026-12-09T01:00:00+08:00'))).toAccept([{ kind: 'legal entity set', payload: { legalEntityId: e1, ...details, sst, from: '2026-12-09', contactNumberChanged: false } }]);
  });

  it('a new legal entity covers every business day still open in the group; with no outlet yet, the date in Malaysia', () => {
    const orchard = { kind: 'outlet set', payload: { outletId: o2, brandId: b1, name: 'Orchard', reportingHour: 0 } };
    expect(given(feature, groupId).events([brandSet, outletSet, orchard]).when({ kind: 'set legal entity', body, commandId: e1 }, owner('2026-12-08T03:00:00+08:00'))).toAccept([{ kind: 'legal entity set', payload: created('2026-12-07').payload }]);
    expect(given(feature, groupId).events([]).when({ kind: 'set legal entity', body, commandId: e1 }, owner('2026-12-08T00:30:00+08:00'))).toAccept([{ kind: 'legal entity set', payload: created('2026-12-08').payload }]);
  });

  it("an outlet's first legal entity never applies before the legal entity's own first business day", () => {
    const early = created('2026-12-08', '2026-12-07T16:30:00.000Z');
    expect(given(feature, groupId).events([brandSet, early, outletSet]).when({ kind: 'set outlet legal entity', body: { outletId: o1, legalEntityId: e1 } }, owner('2026-12-08T01:00:00+08:00'))).toAccept([
      { kind: 'outlet legal entity set', payload: trxOn('2026-12-08').payload },
    ]);
  });

  it('a change made while one waits replaces it, and the values before both stay in force until it applies', () => {
    const shop = [brandSet, outletSet, created('2026-12-01'), trxOn('2026-12-01')];
    const registered = { kind: 'legal entity set', payload: { legalEntityId: e1, ...details, sst, from: '2026-12-09', contactNumberChanged: false } };
    expect(given(feature, groupId).records([phoneRecord()]).events([...shop, registered]).when({ kind: 'set legal entity', body: { ...body, sst, tin: 'C2000000000', legalEntityId: e1 } }, owner('2026-12-08T23:45:00+08:00'))).toAccept([
      { kind: 'legal entity set', payload: { legalEntityId: e1, ...details, sst, tin: 'C2000000000', from: '2026-12-09', contactNumberChanged: false } },
    ]);
    expect(given(feature, groupId).records([phoneRecord()]).events([...shop, registered]).when({ kind: 'set legal entity', body: { ...body, tin: 'C2000000000', legalEntityId: e1 } }, owner('2026-12-09T09:00:00+08:00'))).toAccept([
      { kind: 'legal entity set', payload: { legalEntityId: e1, ...details, tin: 'C2000000000', from: '2026-12-10', contactNumberChanged: false } },
    ]);
  });

  it('the contact number follows the same dates in its record, never the log; setting what is held records nothing', () => {
    const shop = [brandSet, outletSet, created('2026-12-01'), trxOn('2026-12-01')];
    const at = owner('2026-12-08T10:00:00+08:00');
    const newPhone = '+60123450101';
    expect(given(feature, groupId).records([phoneRecord()]).events(shop).when({ kind: 'set legal entity', body: { ...body, contactNumber: newPhone, legalEntityId: e1 } }, at)).toWriteRecord(legalEntityPhone, e1, { phone: newPhone, versions: [{ from: '2026-12-01', phone }, { from: '2026-12-09', phone: newPhone }] });
    expect(given(feature, groupId).records([phoneRecord()]).events(shop).when({ kind: 'set legal entity', body: { ...body, contactNumber: newPhone, legalEntityId: e1 } }, at)).toAccept([{ kind: 'legal entity set', payload: { legalEntityId: e1, ...details, from: '2026-12-09', contactNumberChanged: true } }]);
    expect(given(feature, groupId).records([phoneRecord()]).events(shop).when({ kind: 'set legal entity', body: { ...body, legalEntityId: e1 } }, at)).toAccept([]);
    const phoneWaits = { kind: 'legal entity set', payload: { legalEntityId: e1, ...details, from: '2026-12-09', contactNumberChanged: true } };
    const changedPhone = { record: legalEntityPhone, id: e1, data: { phone: newPhone, versions: [{ from: '2026-12-01', phone }, { from: '2026-12-09', phone: newPhone }] } };
    expect(given(feature, groupId).records([changedPhone]).events([...shop, phoneWaits]).when({ kind: 'set legal entity', body: { ...body, legalEntityId: e1 } }, at)).toAccept([{ kind: 'legal entity set', payload: { legalEntityId: e1, ...details, from: '2026-12-09', contactNumberChanged: false } }]);
    expect(given(feature, groupId).records([phoneRecord('2026-12-08')]).events([created('2026-12-08')]).when({ kind: 'set legal entity', body: { ...body, contactNumber: newPhone, legalEntityId: e1 } }, owner('2026-12-08T10:05:00+08:00'))).toAccept([{ kind: 'legal entity set', payload: { legalEntityId: e1, ...details, from: '2026-12-08', contactNumberChanged: false } }]);
    expect(given(feature, groupId).events(shop).when({ kind: 'set legal entity', body: { ...body, legalEntityId: e2 } }, at)).toRefuse('unknown legal entity');
    expect(given(feature, groupId).events(shop).when({ kind: 'reveal legal entity phone', body: { legalEntityId: e1 } }, at)).toAccept([{ kind: 'legal entity phone revealed', payload: { legalEntityId: e1 } }]);
    expect(given(feature, groupId).events(shop).when({ kind: 'reveal legal entity phone', body: { legalEntityId: e2 } }, at)).toRefuse('unknown legal entity');
  });

  it('one SSM number, in either form, is one legal entity of the group', () => {
    const old = { kind: 'legal entity set', payload: { legalEntityId: e1, ...details, oldSsmNumber: '1478758-K', from: '2026-12-01', contactNumberChanged: false } };
    const at = owner('2026-12-08T10:00:00+08:00');
    const other = { ...body, registeredName: 'KM Other Sdn. Bhd.' };
    expect(given(feature, groupId).events([old]).when({ kind: 'set legal entity', body: other, commandId: e2 }, at)).toRefuse('legal entity already recorded');
    expect(given(feature, groupId).events([old]).when({ kind: 'set legal entity', body: { ...other, ssmNumber: '202601000124', oldSsmNumber: '1478758-K' }, commandId: e2 }, at)).toRefuse('legal entity already recorded');
    expect(given(feature, groupId).events([old]).when({ kind: 'set legal entity', body: { ...other, ssmNumber: '202601000124', oldSsmNumber: '1478759-A' }, commandId: e2 }, at)).toAccept([
      { kind: 'legal entity set', payload: { legalEntityId: e2, ...details, registeredName: 'KM Other Sdn. Bhd.', ssmNumber: '202601000124', oldSsmNumber: '1478759-A', from: '2026-12-08', contactNumberChanged: false } },
    ]);
  });

  it('an SSM number a change gives up is not free until that change applies', () => {
    const shop = [brandSet, outletSet, created('2026-12-01'), trxOn('2026-12-01'), { kind: 'legal entity set', payload: { legalEntityId: e1, ...details, ssmNumber: '202601000125', from: '2026-12-09', contactNumberChanged: false } }];
    const other = { ...body, registeredName: 'KM Other Sdn. Bhd.' };
    expect(given(feature, groupId).events(shop).when({ kind: 'set legal entity', body: other, commandId: e2 }, owner('2026-12-08T10:30:00+08:00'))).toRefuse('legal entity already recorded');
    expect(given(feature, groupId).events(shop).when({ kind: 'set legal entity', body: other, commandId: e2 }, owner('2026-12-09T10:00:00+08:00'))).toAccept([
      { kind: 'legal entity set', payload: { legalEntityId: e2, ...details, registeredName: 'KM Other Sdn. Bhd.', from: '2026-12-09', contactNumberChanged: false } },
    ]);
  });

  it("takes a non-individual's TIN as MyInvois does, and refuses an individual's or one not of its form", () => {
    for (const tin of ['C1000000000', 'CS2000000000', 'LE30000000', 'D12345678900']) {
      expect(given(feature, groupId).events([]).when({ kind: 'set legal entity', body: { ...body, tin }, commandId: e1 }, owner('2026-12-08T10:00:00+08:00'))).toAccept([{ kind: 'legal entity set', payload: { ...created('2026-12-08').payload, tin } }]);
    }
    for (const tin of ['IG10000000000', 'C123456789', 'C0123456780', 'X1000000000', 'C10000000000000']) {
      expect(given(feature, groupId).events([]).when({ kind: 'set legal entity', body: { ...body, tin }, commandId: e1 }, owner('2026-12-08T10:00:00+08:00'))).toRefuse('tin not valid');
    }
  });

  it("an outlet's change applies from its next business day; setting the one it trades under records nothing; back before the move applies keeps it", () => {
    const shop = [brandSet, outletSet, created('2026-12-01'), trxOn('2026-12-01')];
    expect(given(feature, groupId).events(shop).when({ kind: 'set outlet legal entity', body: { outletId: o1, legalEntityId: e1 } }, owner('2026-12-08T10:00:00+08:00'))).toAccept([]);
    const second = { kind: 'legal entity set', payload: { legalEntityId: e2, ...details, ssmNumber: '202601000124', from: '2026-12-01', contactNumberChanged: false } };
    const moved = { kind: 'outlet legal entity set', payload: { outletId: o1, legalEntityId: e2, from: '2026-12-09' } };
    expect(given(feature, groupId).events([...shop, second]).when({ kind: 'set outlet legal entity', body: { outletId: o1, legalEntityId: e2 } }, owner('2026-12-08T10:00:00+08:00'))).toAccept([{ kind: moved.kind, payload: moved.payload }]);
    expect(given(feature, groupId).events([...shop, second, moved]).when({ kind: 'set outlet legal entity', body: { outletId: o1, legalEntityId: e1 } }, owner('2026-12-08T11:00:00+08:00'))).toAccept([
      { kind: 'outlet legal entity set', payload: { outletId: o1, legalEntityId: e1, from: '2026-12-09' } },
    ]);
  });

  it('refuses an outlet or a legal entity the group never set, an outlet of another market, and moving an outlet with a legal entity to another market', () => {
    const at = owner('2026-12-08T10:00:00+08:00');
    expect(given(feature, groupId).events([brandSet, created('2026-12-01')]).when({ kind: 'set outlet legal entity', body: { outletId: o1, legalEntityId: e1 } }, at)).toRefuse('unknown outlet');
    expect(given(feature, groupId).events([brandSet, outletSet]).when({ kind: 'set outlet legal entity', body: { outletId: o1, legalEntityId: e1 } }, at)).toRefuse('unknown legal entity');
    const orchard = { kind: 'outlet set', payload: { outletId: o1, brandId: b1, name: 'Orchard', reportingHour: 4, market: 'SG' } };
    expect(given(feature, groupId).events([brandSet, orchard, created('2026-12-01')]).when({ kind: 'set outlet legal entity', body: { outletId: o1, legalEntityId: e1 } }, at)).toRefuse('legal entity in another market');
    expect(given(feature, groupId).events([brandSet, outletSet, created('2026-12-01'), trxOn('2026-12-01')]).when({ kind: 'set outlet', body: { outletId: o1, brandId: b1, name: 'TRX', reportingHour: 5, market: 'SG' } }, at)).toRefuse('market already set');
  });
  it("refuses a reporting-hour change at a moment the old and the new hour disagree on the business day open, with or without a legal entity (D-063 1)", () => {
    const set = (reportingHour: number) => ({ kind: 'set outlet', body: { outletId: o1, brandId: b1, name: 'TRX', reportingHour } }) as const;
    expect(given(feature, groupId).events([brandSet, outletSet]).when(set(0), owner('2026-12-08T03:00:00+08:00'))).toRefuse('business day would move');
    expect(given(feature, groupId).events([brandSet, outletSet, created('2026-12-01'), trxOn('2026-12-01')]).when(set(0), owner('2026-12-08T03:00:00+08:00'))).toRefuse('business day would move');
    const midnight = { kind: 'outlet set', payload: { ...outletSet.payload, reportingHour: 0 } };
    expect(given(feature, groupId).events([brandSet, midnight]).when(set(5), owner('2026-12-08T04:59:00+08:00'))).toRefuse('business day would move');
    expect(given(feature, groupId).events([brandSet, outletSet]).when(set(0), owner('2026-12-08T10:00:00+08:00'))).toAccept([{ kind: 'outlet set', payload: { ...outletSet.payload, reportingHour: 0 } }]);
    expect(given(feature, groupId).events([brandSet, midnight]).when(set(5), owner('2026-12-08T23:30:00+08:00'))).toAccept([{ kind: 'outlet set', payload: { ...outletSet.payload, reportingHour: 5 } }]);
    expect(given(feature, groupId).events([brandSet, outletSet]).when({ kind: 'set outlet', body: { outletId: o1, brandId: b1, name: 'TRX Exchange', reportingHour: 5 } }, owner('2026-12-08T03:00:00+08:00'))).toAccept([{ kind: 'outlet set', payload: { ...outletSet.payload, name: 'TRX Exchange' } }]);
    expect(given(feature, groupId).events([brandSet]).when({ kind: 'set outlet', body: { brandId: b1, name: 'Orchard', reportingHour: 0 }, commandId: o2 }, owner('2026-12-08T03:00:00+08:00'))).toAccept([{ kind: 'outlet set', payload: { outletId: o2, brandId: b1, name: 'Orchard', reportingHour: 0 } }]);
  });

  it('a command applied after a later one never dates a version on or before a held one: a 04:59 command after a 05:00 one (D-063 1)', () => {
    const second = { kind: 'legal entity set', payload: { legalEntityId: e2, ...details, ssmNumber: '202601000124', from: '2026-12-01', contactNumberChanged: false } };
    const moved = { kind: 'outlet legal entity set', at: '2026-12-07T21:00:00.000Z', payload: { outletId: o1, legalEntityId: e2, from: '2026-12-09' } };
    const late = owner('2026-12-08T04:59:00+08:00');
    expect(given(feature, groupId).events([brandSet, outletSet, created('2026-12-01'), trxOn('2026-12-01'), second, moved]).when({ kind: 'set outlet legal entity', body: { outletId: o1, legalEntityId: e1 } }, late)).toAccept([
      { kind: 'outlet legal entity set', payload: { outletId: o1, legalEntityId: e1, from: '2026-12-09' } },
    ]);
    const changed = { kind: 'legal entity set', at: '2026-12-07T21:00:00.000Z', payload: { legalEntityId: e1, ...details, tin: 'C2000000000', from: '2026-12-09', contactNumberChanged: false } };
    expect(given(feature, groupId).records([phoneRecord()]).events([brandSet, outletSet, created('2026-12-01'), trxOn('2026-12-01'), changed]).when({ kind: 'set legal entity', body: { ...body, tin: 'C3000000000', legalEntityId: e1 } }, late)).toAccept([
      { kind: 'legal entity set', payload: { legalEntityId: e1, ...details, tin: 'C3000000000', from: '2026-12-09', contactNumberChanged: false } },
    ]);
  });

  it('an SSM number has one form: upper case, no spaces, and the older form without the zeros before its number (D-063 3)', () => {
    const old = { kind: 'legal entity set', payload: { legalEntityId: e1, ...details, oldSsmNumber: '1478758-K', from: '2026-12-01', contactNumberChanged: false } };
    const at = owner('2026-12-08T10:00:00+08:00');
    const other = { ...body, registeredName: 'KM Other Sdn. Bhd.', ssmNumber: '202601000124' };
    expect(given(feature, groupId).events([old]).when({ kind: 'set legal entity', body: { ...other, oldSsmNumber: ' 01478758-k' }, commandId: e2 }, at)).toRefuse('legal entity already recorded');
    expect(given(feature, groupId).events([old]).when({ kind: 'set legal entity', body: { ...other, ssmNumber: '2026 0100 0123', oldSsmNumber: null }, commandId: e2 }, at)).toRefuse('legal entity already recorded');
    expect(given(feature, groupId).events([]).when({ kind: 'set legal entity', body: { ...body, ssmNumber: '2026 0100 0123', oldSsmNumber: '001478758 - k' }, commandId: e1 }, at)).toAccept([
      { kind: 'legal entity set', payload: { ...created('2026-12-08').payload, oldSsmNumber: '1478758-K' } },
    ]);
    expect(SetLegalEntity.schema.safeParse({ ...body, ssmNumber: '000000000000' }).success).toBe(false);
    expect(SetLegalEntity.schema.safeParse({ ...body, oldSsmNumber: '0000000-K' }).success).toBe(false);
    for (const ssmNumber of ['202607000123', '202600000123', '202601000000']) expect(SetLegalEntity.schema.safeParse({ ...body, ssmNumber }).success, ssmNumber).toBe(false);
    for (const ssmNumber of ['196101000151', '201906000001']) expect(SetLegalEntity.schema.safeParse({ ...body, ssmNumber }).success, ssmNumber).toBe(true);
  });

  it('refuses an impossible date at its boundary: in the command and in a kept event (D-063 4)', () => {
    expect(SetLegalEntity.schema.safeParse({ ...body, sst: { ...sst, from: '2026-02-30' } }).success).toBe(false);
    expect(SetLegalEntity.schema.safeParse({ ...body, sst: { ...sst, until: '2027-04-31' } }).success).toBe(false);
    expect(SetLegalEntity.schema.safeParse({ ...body, sst: { ...sst, from: '2028-02-29' } }).success).toBe(true);
    expect(LegalEntitySet.payload.safeParse({ ...created('2026-02-30').payload }).success).toBe(false);
    expect(OutletLegalEntitySet.payload.safeParse({ ...trxOn('2026-02-30').payload }).success).toBe(false);
    expect(OutletLegalEntitySet.payload.safeParse({ ...trxOn('2028-02-29').payload }).success).toBe(true);
  });
});
