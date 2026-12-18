import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupId } from '@makan/contracts';
import { buildCloud, type Cloud } from '@makan/cloud';
import { MEDIA_SLOTS, ORGANISATION } from '../../domain/values.ts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';

vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/**
 * The group's header photo through the cloud: an owner uploads a JPEG to
 * organisation's public header-photo slot, names the group with its URL, and
 * anyone reads it back, as the member page's band does with no sign-in.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const staffId = FIXTURE_OWNER;
const TOKEN = 'header-photo-test-token-00000000000000000';
const asOwner = { authorization: `Bearer ${TOKEN}` };
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1]);
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
const SLOT = 'header-photo';

let cloud: Cloud;
beforeEach(async () => {
  cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('organisation-header-photo-test-secret'), staffDevToken: { token: TOKEN, staffId, groupId }, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
});
afterEach(async () => {
  await cloud.close();
});

const upload = async (bytes: Uint8Array, contentType: string, headers: Record<string, string> = asOwner) =>
  cloud.app.request(`/api/g/${groupId}/${ORGANISATION.feature}/media/${SLOT}`, { method: 'POST', headers: { 'content-type': contentType, ...headers }, body: bytes });
const publicPath = (mediaId: string) => `/api/g/${groupId}/${ORGANISATION.feature}/media/${SLOT}/${mediaId}`;

describe("the group's header photo", () => {
  it('is a JPEG uploaded by an owner, set on the group by its URL, and read back by anyone', async () => {
    const uploaded = await upload(JPEG, 'image/jpeg');
    expect(uploaded.status).toBe(201);
    const { mediaId } = (await uploaded.json()) as { mediaId: string };
    expect(mediaId).toMatch(/^[0-9a-f-]{36}\.jpg$/);

    const headerPhotoUrl = `https://member.kampongmalamy.com${publicPath(mediaId)}`;
    const named = await cloud.app.request(`/api/g/${groupId}/${ORGANISATION.feature}/${ORGANISATION.nameGroup}`, { method: 'POST', headers: { 'content-type': 'application/json', ...asOwner }, body: JSON.stringify({ name: 'Kampong Mala', headerPhotoUrl }) });
    expect(((await named.json()) as { result: { outcome: string } }).result.outcome).toBe('accepted');
    const group = (await (await cloud.app.request(`/api/g/${groupId}/${ORGANISATION.feature}/show/${ORGANISATION.groupName}`)).json()) as { result: { rows: { headerPhotoUrl?: string }[] } };
    expect(group.result.rows).toMatchObject([{ headerPhotoUrl }]);

    const read = await cloud.app.request(publicPath(mediaId));
    expect(read.status).toBe(200);
    expect(read.headers.get('content-type')).toBe('image/jpeg');
    expect(read.headers.get('x-content-type-options')).toBe('nosniff');
    expect(new Uint8Array(await read.arrayBuffer())).toEqual(JPEG);
  });

  it('takes a PNG too, but never an SVG, bytes that are not what they claim, an upload with no session, or past the cap', async () => {
    expect((await upload(PNG, 'image/png')).status).toBe(201);
    expect((await upload(SVG, 'image/svg+xml')).status).toBe(415);
    expect((await upload(PNG, 'image/jpeg')).status).toBe(415);
    expect((await upload(JPEG, 'image/jpeg', {})).status).toBe(403);
    const big = new Uint8Array(MEDIA_SLOTS[SLOT].maxBytes + 1);
    big.set(JPEG);
    expect((await upload(big, 'image/jpeg')).status).toBe(413);
  });
});
