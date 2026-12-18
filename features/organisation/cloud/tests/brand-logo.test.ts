import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupId, type Actor } from '@makan/contracts';
import { buildCloud, type Cloud } from '@makan/cloud';
import { signedIn } from '@makan/cloud/testing';
import { anOutlet } from './an-outlet.ts';
import { MEDIA_SLOTS, ORGANISATION } from '../../domain/values.ts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';

vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/**
 * A brand's logo through the cloud: an owner uploads it to organisation's
 * public brand-logo slot, sets the brand with its URL, and anyone reads it
 * back, as the member page's header does with no sign-in. An outlet manager
 * cannot change the brand's face.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const staffId = FIXTURE_OWNER;
const TOKEN = 'brand-logo-test-token-0000000000000000000';
const asOwner = { authorization: `Bearer ${TOKEN}` };
const owner: Actor = { kind: 'staff', staffId, role: 'owner' };
const PASSWORD = 'brand-logo-outlet-manager-password';
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
const WEBP = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 26, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c]);
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
const SLOT = 'brand-logo';

let cloud: Cloud;
let outletManager: Record<string, string>;
beforeEach(async () => {
  cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('organisation-brand-logo-test-secret'), staffDevToken: { token: TOKEN, staffId, groupId }, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
  const outletId = await anOutlet(cloud, groupId, owner);
  outletManager = { ...(await signedIn(cloud, { email: 'km@example.com', password: PASSWORD, groupId, role: 'outlet-manager', outletIds: [outletId], by: owner })).headers };
});
afterEach(async () => {
  await cloud.close();
});

const upload = async (bytes: Uint8Array, contentType: string, headers: Record<string, string> = asOwner) =>
  cloud.app.request(`/api/g/${groupId}/${ORGANISATION.feature}/media/${SLOT}`, { method: 'POST', headers: { 'content-type': contentType, ...headers }, body: bytes });
const publicPath = (mediaId: string) => `/api/g/${groupId}/${ORGANISATION.feature}/media/${SLOT}/${mediaId}`;

describe("a brand's logo", () => {
  it('is uploaded by an owner, set on the brand by its URL, and read back by anyone, cached as the bytes never change', async () => {
    const uploaded = await upload(PNG, 'image/png');
    expect(uploaded.status).toBe(201);
    const { mediaId } = (await uploaded.json()) as { mediaId: string };
    expect(mediaId).toMatch(/^[0-9a-f-]{36}\.png$/);

    const logoUrl = `https://member.kampongmalamy.com${publicPath(mediaId)}`;
    const set = await cloud.app.request(`/api/g/${groupId}/${ORGANISATION.feature}/${ORGANISATION.setBrand}`, { method: 'POST', headers: { 'content-type': 'application/json', ...asOwner }, body: JSON.stringify({ name: 'Kampong Mala', mark: 'KM', logoUrl }) });
    expect(((await set.json()) as { result: { outcome: string } }).result.outcome).toBe('accepted');
    const brands = (await (await cloud.app.request(`/api/g/${groupId}/${ORGANISATION.feature}/show/${ORGANISATION.brands}`)).json()) as { result: { rows: { logoUrl?: string }[] } };
    expect(brands.result.rows).toContainEqual(expect.objectContaining({ name: 'Kampong Mala', logoUrl }));

    const read = await cloud.app.request(publicPath(mediaId));
    expect(read.status).toBe(200);
    expect(read.headers.get('content-type')).toBe('image/png');
    expect(read.headers.get('x-content-type-options')).toBe('nosniff');
    expect(read.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(new Uint8Array(await read.arrayBuffer())).toEqual(PNG);
  });

  it("may be embedded by another origin, the group's own hosts; every other route stays same-origin", async () => {
    const uploaded = await upload(PNG, 'image/png');
    const { mediaId } = (await uploaded.json()) as { mediaId: string };
    const read = await cloud.app.request(publicPath(mediaId));
    expect(read.headers.get('cross-origin-resource-policy')).toBe('cross-origin');
    expect(read.headers.get('x-content-type-options')).toBe('nosniff');
    const missing = await cloud.app.request(`/api/g/${groupId}/${ORGANISATION.feature}/media/${mediaId}`, { headers: asOwner });
    expect(missing.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    const brands = await cloud.app.request(`/api/g/${groupId}/${ORGANISATION.feature}/show/${ORGANISATION.brands}`);
    expect(brands.headers.get('cross-origin-resource-policy')).toBe('same-origin');
  });

  it('takes a WebP too', async () => {
    const uploaded = await upload(WEBP, 'image/webp');
    expect(uploaded.status).toBe(201);
    const { mediaId } = (await uploaded.json()) as { mediaId: string };
    expect(mediaId).toMatch(/\.webp$/);
    expect((await cloud.app.request(publicPath(mediaId))).headers.get('content-type')).toBe('image/webp');
  });

  it('is not uploaded by an outlet manager, nor with no session', async () => {
    expect((await upload(PNG, 'image/png', outletManager)).status).toBe(403);
    expect((await upload(PNG, 'image/png', {})).status).toBe(403);
  });

  it('is never an SVG, a JPEG, bytes that are not what they claim, or past the cap', async () => {
    expect((await upload(SVG, 'image/svg+xml')).status).toBe(415);
    expect((await upload(PNG, 'image/jpeg')).status).toBe(415);
    expect((await upload(PNG, 'image/webp')).status).toBe(415);
    expect((await upload(WEBP, 'image/png')).status).toBe(415);
    const big = new Uint8Array(MEDIA_SLOTS[SLOT].maxBytes + 1);
    big.set(PNG);
    expect((await upload(big, 'image/png')).status).toBe(413);
  });
});
