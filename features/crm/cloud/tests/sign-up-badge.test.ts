import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupId } from '@makan/contracts';
import { buildCloud, type Cloud } from '@makan/cloud';
import { FIXTURE_OWNER } from '@makan/contracts/testing';

vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/**
 * The sign-up badge's slot through the cloud: a single slot that takes a
 * square PNG or WebP at least 240 px wide, listed with where the ordering
 * site shows it, and refusing any other size in the owner's words.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const TOKEN = 'sign-up-badge-test-token-000000000000000';
const asOwner = { authorization: `Bearer ${TOKEN}` };

/** The first bytes of a PNG of this size: its signature and IHDR, all the cloud reads of it. */
const png = (width: number, height: number) => {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  return bytes;
};

let cloud: Cloud;
beforeEach(async () => {
  cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('crm-sign-up-badge-test-secret'), staffDevToken: { token: TOKEN, staffId: FIXTURE_OWNER, groupId }, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
});
afterEach(async () => {
  await cloud.close();
});

const upload = async (bytes: Uint8Array, contentType = 'image/png') =>
  cloud.app.request(`/api/g/${groupId}/crm/media/sign-up-badge`, { method: 'POST', headers: { 'content-type': contentType, ...asOwner }, body: bytes });

describe('the sign-up badge slot', () => {
  it('is a single slot that says where the ordering site shows it', async () => {
    const { slots } = (await (await cloud.app.request('/api/media-slots')).json()) as { slots: { feature: string; slot: string; usedOn: string[]; size: unknown }[] };
    expect(slots).toContainEqual(expect.objectContaining({ feature: 'crm', slot: 'sign-up-badge', title: 'Sign-up badge', usedOn: ['Ordering site: top-right of the pay button', 'Ordering site: order status page'], size: { aspect: { width: 1, height: 1 }, minWidth: 240 } }));
  });

  it('takes a square picture at least 240 px wide and refuses another, saying what it needs', async () => {
    expect((await upload(png(240, 240))).status).toBe(201);
    expect((await upload(png(1024, 1024))).status).toBe(201);
    const small = await upload(png(200, 200));
    expect(small.status).toBe(422);
    expect(await small.json()).toEqual({ refused: 'wrong size: needs a square image at least 240 px wide, this one is 200x200' });
    expect((await upload(png(480, 240))).status).toBe(422);
    expect((await upload(png(240, 240), 'image/jpeg')).status).toBe(415);
  });
});
