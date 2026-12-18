import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupId, type Actor } from '@makan/contracts';
import { buildCloud, type Cloud } from '@makan/cloud';
import { signedIn } from '@makan/cloud/testing';
import { FIXTURE_OWNER } from '@makan/contracts/testing';
import { anOutlet } from './an-outlet.ts';
import { SetMediaSlot } from '../../domain/index.ts';
import { ORGANISATION } from '../../domain/values.ts';

vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/**
 * A single media slot through the cloud (design 3.14): it lists where it is
 * used and the size it needs, an upload of another size is refused in the
 * owner's words, and once an owner points the slot at a picture anyone reads
 * it in `media slots`, where every page that uses the slot looks.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const TOKEN = 'media-slots-test-token-00000000000000000';
const asOwner = { authorization: `Bearer ${TOKEN}` };
const owner: Actor = { kind: 'staff', staffId: FIXTURE_OWNER, role: 'owner' };
const SLOT = 'site-logo';

/** The first bytes of a PNG of this size: its signature and IHDR, all the cloud reads of it. */
const png = (width: number, height: number) => {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  return bytes;
};

let cloud: Cloud;
let outletManager: Record<string, string>;
beforeEach(async () => {
  cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('organisation-media-slots-test-secret'), staffDevToken: { token: TOKEN, staffId: FIXTURE_OWNER, groupId }, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
  const outletId = await anOutlet(cloud, groupId, owner);
  outletManager = { ...(await signedIn(cloud, { email: 'km@example.com', password: 'media-slots-outlet-manager-password', groupId, role: 'outlet-manager', outletIds: [outletId], by: owner })).headers };
});
afterEach(async () => {
  await cloud.close();
});

const upload = async (bytes: Uint8Array, contentType = 'image/png', slot = SLOT) =>
  cloud.app.request(`/api/g/${groupId}/${ORGANISATION.feature}/media/${slot}`, { method: 'POST', headers: { 'content-type': contentType, ...asOwner }, body: bytes });
const setSlot = async (body: object, headers: Record<string, string> = asOwner) => {
  const answer = await cloud.app.request(`/api/g/${groupId}/${ORGANISATION.feature}/set-media-slot`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return ((await answer.json()) as { result: { outcome: string; events?: { kind: string; payload: unknown }[]; issues?: { path: string }[] } }).result;
};
const shown = async () => ((await (await cloud.app.request(`/api/g/${groupId}/${ORGANISATION.feature}/show/media-slots`)).json()) as { result: { rows: object[] } }).result.rows;

describe('a single media slot', () => {
  it('is listed for anyone with where it is used, its shape, least width and formats', async () => {
    const answer = await cloud.app.request('/api/media-slots');
    expect(answer.status).toBe(200);
    const { slots } = (await answer.json()) as { slots: { feature: string; slot: string; usedOn: string[]; size: unknown; types: string[] }[] };
    expect(slots).toContainEqual({ feature: ORGANISATION.feature, slot: SLOT, title: 'Site logo', usedOn: ['Ordering site: header'], size: { aspect: { width: 3, height: 1 }, minWidth: 480 }, types: ['image/png', 'image/webp'], maxBytes: 512 * 1024 });
    expect(slots.map((listed) => listed.slot)).not.toContain('brand-logo');
    for (const listed of slots) {
      expect(listed.usedOn.length).toBeGreaterThan(0);
      expect(listed.size).not.toBeNull();
    }
  });

  it('refuses an upload of another shape or under its least width, saying what it needs', async () => {
    const square = await upload(png(600, 600));
    expect(square.status).toBe(422);
    expect(await square.json()).toEqual({ refused: 'wrong size: needs a 3:1 image (wide) at least 480 px wide, this one is 600x600' });
    expect((await upload(png(300, 100))).status).toBe(422);
    expect((await upload(png(1200, 400))).status).toBe(201);
    expect((await upload(png(482, 160))).status).toBe(201);
  });

  it('is pointed at an upload by an owner, and anyone reads the picture it shows; cleared, it shows none', async () => {
    const { mediaId } = (await (await upload(png(1200, 400))).json()) as { mediaId: string };
    const set = await setSlot({ feature: ORGANISATION.feature, slot: SLOT, mediaId });
    expect(set.outcome).toBe('accepted');
    expect(set.events?.[0]).toMatchObject({ kind: 'media slot set', payload: { feature: ORGANISATION.feature, slot: SLOT, before: null, after: mediaId } });
    expect(await shown()).toEqual([expect.objectContaining({ feature: ORGANISATION.feature, slot: SLOT, mediaId })]);
    expect((await cloud.app.request(`/api/g/${groupId}/${ORGANISATION.feature}/media/${SLOT}/${mediaId}`)).status).toBe(200);

    const again = await setSlot({ feature: ORGANISATION.feature, slot: SLOT, mediaId });
    expect(again).toMatchObject({ outcome: 'accepted', events: [] });

    const cleared = await setSlot({ feature: ORGANISATION.feature, slot: SLOT, mediaId: null });
    expect(cleared.events?.[0]?.payload).toMatchObject({ before: mediaId, after: null });
    expect(await shown()).toEqual([expect.objectContaining({ slot: SLOT, mediaId: null })]);
  });

  it('is never a slot that is not single, nor one no feature declares', async () => {
    const { mediaId } = (await (await upload(png(1200, 400))).json()) as { mediaId: string };
    expect(await setSlot({ feature: ORGANISATION.feature, slot: 'brand-logo', mediaId })).toMatchObject({ outcome: 'invalid', issues: [{ path: 'slot' }] });
    expect(await setSlot({ feature: 'no-such-feature', slot: SLOT, mediaId })).toMatchObject({ outcome: 'invalid', issues: [{ path: 'slot' }] });
    expect(await shown()).toEqual([]);
  });

  it('is set by an owner only', async () => {
    const outcome = await cloud.runtime.execute(groupId, { kind: 'staff', staffId: FIXTURE_OWNER, role: 'owner' }, { kind: SetMediaSlot.kind, body: { feature: ORGANISATION.feature, slot: SLOT, mediaId: null } });
    expect(outcome.outcome).toBe('accepted');
    expect(await setSlot({ feature: ORGANISATION.feature, slot: SLOT, mediaId: null }, outletManager)).toEqual({ outcome: 'refused', refusal: 'owner only' });
  });
});
