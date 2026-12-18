import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupId } from '@makan/contracts';
import { buildCloud, type Cloud } from '@makan/cloud';
import { FIXTURE_OWNER } from '@makan/contracts/testing';

vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/**
 * An offer's picture through the cloud: a manager uploads it to crm's public
 * offer-image slot, and anyone reads it back, as the member page does with no
 * sign-in.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const otherGroup = '0192a1b2-0000-7000-8000-000000000002';
const staffId = FIXTURE_OWNER;
const TOKEN = 'offer-image-test-token-000000000000000000';
const manager = { authorization: `Bearer ${TOKEN}` };
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);

let cloud: Cloud;
beforeEach(async () => {
  cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('crm-offer-image-test-secret'), staffDevToken: { token: TOKEN, staffId, groupId }, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
});
afterEach(async () => {
  await cloud.close();
});

const upload = async (slot: string, bytes: Uint8Array, contentType: string, headers: Record<string, string> = manager) =>
  cloud.app.request(`/api/g/${groupId}/crm/media/${slot}`, { method: 'POST', headers: { 'content-type': contentType, ...headers }, body: bytes });

describe("an offer's picture", () => {
  it('is uploaded by staff and read back by anyone, with no sign-in, cached as the bytes never change', async () => {
    const uploaded = await upload('offer-image', PNG, 'image/png');
    expect(uploaded.status).toBe(201);
    const { mediaId } = (await uploaded.json()) as { mediaId: string };
    expect(mediaId).toMatch(/^[0-9a-f-]{36}\.png$/);

    const read = await cloud.app.request(`/api/g/${groupId}/crm/media/offer-image/${mediaId}`);
    expect(read.status).toBe(200);
    expect(read.headers.get('content-type')).toBe('image/png');
    expect(read.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(new Uint8Array(await read.arrayBuffer())).toEqual(PNG);
  });

  it('is not uploaded without a session, nor as a video', async () => {
    expect((await upload('offer-image', PNG, 'image/png', {})).status).toBe(403);
    expect((await upload('offer-image', PNG, 'video/mp4')).status).toBe(415);
  });

  it("is read only under its own group: another group's path and an unknown id answer 404", async () => {
    const { mediaId } = (await (await upload('offer-image', PNG, 'image/png')).json()) as { mediaId: string };
    expect((await cloud.app.request(`/api/g/${otherGroup}/crm/media/offer-image/${mediaId}`)).status).toBe(404);
    expect((await cloud.app.request(`/api/g/${groupId}/crm/media/offer-image/0192a1b2-0000-7000-8000-00000000abcd.png`)).status).toBe(404);
  });
});
