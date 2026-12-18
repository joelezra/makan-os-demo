// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { heldEvents } from '@makan/station/kit';
import { DEMO_SHOP, renderSyncedKiosk, sampleData, type SyncedKiosk } from '@makan/station/testing';
import { IdentifyMember, MemberIdentified } from '../../../crm/domain/index.ts';

/**
 * A test outlet's kiosk that syncs with a real cloud (its bundle names one:
 * the HTTPS cloud link) is no demo shop: no phone entry (no cloud command looks
 * a phone up yet), no demo vouchers after a member QR, and only the member
 * number its cloud answers. The emulated link stands in for the HTTPS one.
 */
const PASS = 'aB3dE5fG7hJ9kL1mN3pQ5rS7tU9v4318';

let kiosk: SyncedKiosk | undefined;
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
});

const u1 = DEMO_SHOP['u1'];
if (u1 === undefined) throw new Error('the demo shop has u1');
const cloudBound = {
  ...u1,
  adapters: { ...u1.adapters, 'cloud link': 'https' },
  settings: { 'cloud link': { STATION_CLOUD_ORIGIN: 'https://cloud.example', STATION_GROUP: u1.groupId, STATION_LOGIN: 'made-up-station-login-for-a-test-0000' } },
};

async function aCloudBoundKiosk(): Promise<SyncedKiosk> {
  const shown = await renderSyncedKiosk(cloudBound);
  kiosk = shown;
  // The client's menu, as its cloud sends it down (here the sample's: a cloud-bound kiosk holds none of its own).
  shown.publish(sampleData(DEMO_SHOP['u1'] ?? cloudBound));
  await shown.rounds();
  const { station } = shown;
  shown.cloud.answerCommands((request) => {
    if (request.kind !== IdentifyMember.kind || (request.body as { readonly pass?: string }).pass !== PASS) return { outcome: 'refused', refusal: 'unknown member pass' };
    const { outletId, businessDay } = station.context();
    if (businessDay === null) throw new Error('the kiosk has no open business day');
    const payload = { identificationId: request.commandId, memberId: '0192a1b2-0000-7000-8000-00000000a001', memberNumber: 100014, stationId: station.binding.stationId, draftId: (request.body as { readonly draftId?: string }).draftId ?? null };
    return { outcome: 'accepted', events: heldEvents(station.binding.groupId, '2026-11-18T09:00:00+08:00', 11, [{ event: MemberIdentified, payload, outlet: { outletId, businessDay } }]) };
  });
  await shown.press('start');
  await shown.press('dining-dine-in');
  return shown;
}

describe('bill-and-receipt kiosk, synced with a real cloud', () => {
  it('goes from the dining answer straight to the order page, with no phone entry', async () => {
    const shown = await aCloudBoundKiosk();
    expect(shown.testIDs('base-').length).toBeGreaterThan(0);
    expect(shown.has('phone-open')).toBe(false);
  });

  it('takes the member its cloud answers, and offers no demo voucher', async () => {
    const shown = await aCloudBoundKiosk();
    shown.station.devices.scanner.scan(PASS);
    await shown.rounds();
    expect(shown.texts()).toContain('Member 100014');
    expect(shown.testIDs('base-').length).toBeGreaterThan(0);
    expect(shown.testIDs('voucher-')).toEqual([]);
  });
});
