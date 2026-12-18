import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupId } from '@makan/contracts';
import { buildCloud, type Cloud } from '@makan/cloud';
import { FIXTURE_OWNER } from '@makan/contracts/testing';

vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/**
 * A tier's badge through the cloud: a manager uploads it to crm's public
 * tier-badge slot, as a PNG or a WebP, and anyone reads it back, as the
 * member page does with no sign-in.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const staffId = FIXTURE_OWNER;
const TOKEN = 'tier-badge-test-token-0000000000000000000';
const manager = { authorization: `Bearer ${TOKEN}` };
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
/** A WebP's first bytes: RIFF, the file's length, WEBP, then its first chunk. */
const WEBP = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20]);
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);

let cloud: Cloud;
beforeEach(async () => {
  cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('crm-tier-badge-test-secret'), staffDevToken: { token: TOKEN, staffId, groupId }, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
});
afterEach(async () => {
  await cloud.close();
});

const upload = async (bytes: Uint8Array, contentType: string, headers: Record<string, string> = manager) =>
  cloud.app.request(`/api/g/${groupId}/crm/media/tier-badge`, { method: 'POST', headers: { 'content-type': contentType, ...headers }, body: bytes });

describe("a tier's badge", () => {
  it('is uploaded as a PNG or a WebP and read back by anyone, with no sign-in', async () => {
    for (const [bytes, type, extension] of [[PNG, 'image/png', 'png'], [WEBP, 'image/webp', 'webp']] as const) {
      const uploaded = await upload(bytes, type);
      expect(uploaded.status).toBe(201);
      const { mediaId } = (await uploaded.json()) as { mediaId: string };
      expect(mediaId).toMatch(new RegExp(`^[0-9a-f-]{36}\\.${extension}$`));
      const read = await cloud.app.request(`/api/g/${groupId}/crm/media/tier-badge/${mediaId}`);
      expect(read.status).toBe(200);
      expect(read.headers.get('content-type')).toBe(type);
      expect(new Uint8Array(await read.arrayBuffer())).toEqual(bytes);
    }
  });

  it('is not uploaded without a session, as a JPEG, as bytes that are not the type they claim, nor past 512 KB', async () => {
    expect((await upload(PNG, 'image/png', {})).status).toBe(403);
    expect((await upload(JPEG, 'image/jpeg')).status).toBe(415);
    expect((await upload(PNG, 'image/webp')).status).toBe(415);
    const big = new Uint8Array(512 * 1024 + 1);
    big.set(PNG);
    expect((await upload(big, 'image/png')).status).toBe(413);
  });
});
