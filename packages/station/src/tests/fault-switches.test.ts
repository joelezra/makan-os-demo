import { describe, expect, it } from 'vitest';
import { DEMO_SHOP } from '../demo-shop.ts';
import { faultSwitches } from '../fault-switches.ts';

const u1 = DEMO_SHOP['u1'];
if (u1 === undefined) throw new Error('the demo shop has u1');
const live = { ...u1, trading: { mode: 'live' } } as const;

/** Every fault the address bar can ask for, all at once. */
const allFaults = new URLSearchParams('random=broken&day-step=unreadable&station-event-store=disk-full&no-adapter=scanner&cloud=emulated&site-origin=http://localhost:4173');

/** The address bar's fault switches are a test outlet's only: nobody can talk a live kiosk into a fault. */
describe('the fault switches', () => {
  it('a kiosk bound to a test outlet honours each switch', () => {
    expect(faultSwitches(u1, new URLSearchParams('random=broken'))).toEqual({ brokenRandom: true, unreadableDay: false, diskFull: false, anotherStation: false, noAdapter: null, emulatedCloud: null, siteOrigin: null });
    expect(faultSwitches(u1, new URLSearchParams('day-step=unreadable'))).toEqual({ brokenRandom: false, unreadableDay: true, diskFull: false, anotherStation: false, noAdapter: null, emulatedCloud: null, siteOrigin: null });
    expect(faultSwitches(u1, new URLSearchParams('station-event-store=disk-full'))).toEqual({ brokenRandom: false, unreadableDay: false, diskFull: true, anotherStation: false, noAdapter: null, emulatedCloud: null, siteOrigin: null });
    expect(faultSwitches(u1, new URLSearchParams('no-adapter=scanner'))).toEqual({ brokenRandom: false, unreadableDay: false, diskFull: false, anotherStation: false, noAdapter: 'scanner', emulatedCloud: null, siteOrigin: null });
  });

  it('a kiosk bound to a test outlet boots on a store opened as another station when asked', () => {
    expect(faultSwitches(u1, new URLSearchParams('station-event-store=another-station')).anotherStation).toBe(true);
    expect(faultSwitches(live, new URLSearchParams('station-event-store=another-station')).anotherStation).toBe(false);
  });

  it('a kiosk bound to a test outlet syncs with an emulated cloud when asked, offline for 6 s by default', () => {
    expect(faultSwitches(u1, new URLSearchParams('cloud=emulated')).emulatedCloud).toEqual({ offlineMs: 6000 });
    expect(faultSwitches(u1, new URLSearchParams('cloud=emulated&offline-ms=0')).emulatedCloud).toEqual({ offlineMs: 0 });
  });

  it("a kiosk bound to a test outlet sends the cashback QR to the public site it is told, an http or https origin only", () => {
    expect(faultSwitches(u1, new URLSearchParams('site-origin=http://localhost:4173/anything')).siteOrigin).toBe('http://localhost:4173');
    expect(faultSwitches(u1, new URLSearchParams('site-origin=javascript:alert(1)')).siteOrigin).toBeNull();
  });

  it('a kiosk bound to a test outlet with no switch runs healthy', () => {
    expect(faultSwitches(u1, new URLSearchParams(''))).toEqual({ brokenRandom: false, unreadableDay: false, diskFull: false, anotherStation: false, noAdapter: null, emulatedCloud: null, siteOrigin: null });
  });

  it('a kiosk bound to a live outlet ignores every switch', () => {
    expect(faultSwitches(live, allFaults)).toEqual({ brokenRandom: false, unreadableDay: false, diskFull: false, anotherStation: false, noAdapter: null, emulatedCloud: null, siteOrigin: null });
  });
});
