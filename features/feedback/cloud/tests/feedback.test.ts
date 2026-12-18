import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupId, type Actor } from '@makan/contracts';
import { buildCloud, type Cloud } from '@makan/cloud';
import { signedIn } from '@makan/cloud/testing';
import { anOutlet } from './an-outlet.ts';
import { MEDIA_SLOTS } from '../../domain/values.ts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';

vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/**
 * feedback through the cloud as the toolkit reaches it: the session the
 * toolkit decides on, the media routes its manifest's `media` mounts, and
 * the sender-only list (`staffField`), over HTTP with the media store and the
 * issue tracker on their emulators.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const otherGroup = '0192a1b2-0000-7000-8000-000000000002';
const ownerId = FIXTURE_OWNER;
const TOKEN = 'dev-token-0123456789abcdef';
/** The dev token: an owner of the group. */
const owner = { authorization: `Bearer ${TOKEN}` };
const ownerActor: Actor = { kind: 'staff', staffId: ownerId, role: 'owner' };
const PASSWORD = 'an outlet manager password for tests';
const at = '2026-10-19T10:00:00+08:00';
const item = (description: string) => ({
  kind: 'bug',
  description,
  media: [],
  context: { path: '/g/demo/members-list', at, language: 'en', market: 'MY', appVersion: 'test', environment: 'local', device: { browser: 'Chrome 141 on macOS', touch: false, width: 1440, height: 900, pixelRatio: 2 }, steps: [], problems: [] },
});
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52];

let cloud: Cloud;
/** An outlet manager, signed in: the staff member who is not the owner. */
let tester: { readonly cookie: string; readonly staffId: string };

beforeEach(async () => {
  cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('feedback-cloud-test-secret'), staffDevToken: { token: TOKEN, staffId: ownerId, groupId }, passwordCost: { N: 2 ** 10, r: 8, p: 1 }, environment: 'local' });
  const outletId = await anOutlet(cloud, groupId, ownerActor);
  tester = await signedIn(cloud, { email: 'tester@example.com', password: PASSWORD, groupId, role: 'outlet-manager', outletIds: [outletId], by: ownerActor });
});
afterEach(async () => {
  await cloud.close();
});

const upload = (slot: string, bytes: Uint8Array, contentType: string, headers: Record<string, string> = owner, group: string = groupId) =>
  cloud.app.request(`/api/g/${group}/feedback/media/${slot}`, { method: 'POST', headers: { 'content-type': contentType, ...headers }, body: bytes });
const command = async (name: string, body: unknown, headers: Record<string, string>) =>
  (await (await cloud.app.request(`/api/g/${groupId}/feedback/${name}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })).json()) as { result: { outcome: string; events?: { payload: Record<string, unknown> }[] } };
const rows = async (projection: string, headers: Record<string, string>) =>
  (await (await cloud.app.request(`/api/g/${groupId}/feedback/show/${projection}`, { headers })).json()) as { result: { outcome: string; rows?: Record<string, unknown>[] } };

describe('the session the toolkit decides on', () => {
  it('says who is signed in by staff id, and where the cloud runs', async () => {
    const session = (await (await cloud.app.request('/api/auth/session', { headers: { cookie: tester.cookie } })).json()) as { staff: Record<string, unknown> };
    expect(session.staff).toMatchObject({ staffId: tester.staffId, role: 'outlet-manager', environment: 'local' });
  });

  it('lets an outlet manager read the switch, and no customer', async () => {
    expect((await rows('feedback-switch', { cookie: tester.cookie })).result.outcome).toBe('rows');
    expect((await rows('feedback-switch', {})).result.outcome).toBe('not allowed');
  });
});

describe('media', () => {
  it('keeps a screenshot off the public media route: its slot is not public', async () => {
    const { mediaId } = (await (await upload('screenshot', Uint8Array.from(PNG), 'image/png')).json()) as { mediaId: string };
    expect((await cloud.app.request(`/api/g/${groupId}/feedback/media/screenshot/${mediaId}`)).status).toBe(404);
    expect((await cloud.app.request(`/api/g/${groupId}/feedback/media/${mediaId}`)).status).toBe(403);
  });

  it('stores a picture a staff member uploads, and an owner reads it back', async () => {
    const response = await upload('screenshot', Uint8Array.from(PNG), 'image/png', { cookie: tester.cookie });
    expect(response.status).toBe(201);
    const { mediaId, bytes } = (await response.json()) as { mediaId: string; bytes: number };
    expect(mediaId).toMatch(/^[0-9a-f-]{36}\.png$/);
    expect(bytes).toBe(PNG.length);

    const read = await cloud.app.request(`/api/g/${groupId}/feedback/media/${mediaId}`, { headers: owner });
    expect(read.status).toBe(200);
    expect(read.headers.get('content-type')).toBe('image/png');
    expect(read.headers.get('cache-control')).toBe('private, no-store');
    expect([...new Uint8Array(await read.arrayBuffer())]).toEqual(PNG);
  });

  it('refuses an outlet manager reading a private slot (an owner reads it, staff-roles section 2), a customer reading, another group reading, and a customer uploading', async () => {
    const { mediaId } = (await (await upload('screenshot', Uint8Array.from(PNG), 'image/png')).json()) as { mediaId: string };
    expect((await cloud.app.request(`/api/g/${groupId}/feedback/media/${mediaId}`, { headers: { cookie: tester.cookie } })).status).toBe(403);
    expect((await cloud.app.request(`/api/g/${groupId}/feedback/media/${mediaId}`, { headers: owner })).status).toBe(200);
    expect((await cloud.app.request(`/api/g/${groupId}/feedback/media/${mediaId}`)).status).toBe(403);
    expect((await cloud.app.request(`/api/g/${otherGroup}/feedback/media/${mediaId}`, { headers: owner })).status).toBe(401);
    expect((await upload('screenshot', Uint8Array.from(PNG), 'image/png', {})).status).toBe(403);
  });

  it('refuses a type the slot does not take, bytes that are not their type, and more than the slot holds', async () => {
    expect((await upload('screenshot', Uint8Array.from(PNG), 'video/webm')).status).toBe(415);
    expect((await upload('screenshot', new TextEncoder().encode('<svg onload=alert(1)>'), 'image/png')).status).toBe(415);
    const tooBig = new Uint8Array(MEDIA_SLOTS.screenshot.maxBytes + 1);
    tooBig.set(PNG);
    expect((await upload('screenshot', tooBig, 'image/png')).status).toBe(413);
    expect((await upload('nonsense', Uint8Array.from(PNG), 'image/png')).status).toBe(404);
  });

  it('answers 503 when the store is down', async () => {
    await cloud.app.request('/__emulator/media-store/arm', { method: 'POST', body: JSON.stringify({ scenario: 'store-down' }) });
    expect((await upload('screenshot', Uint8Array.from(PNG), 'image/png')).status).toBe(503);
  });
});

describe('my feedback', () => {
  it('lists only the items the reader sent, whatever their role', async () => {
    const mine = await command('give-feedback', item('From the outlet manager'), { cookie: tester.cookie });
    expect(mine.result.outcome).toBe('accepted');
    expect(mine.result.events?.[0]?.payload['role']).toBe('outlet-manager');
    await command('give-feedback', item('From the owner'), owner);

    const testerRows = (await rows('my-feedback', { cookie: tester.cookie })).result.rows ?? [];
    expect(testerRows.map((row) => row['description'])).toEqual(['From the outlet manager']);
    const ownerRows = (await rows('my-feedback', owner)).result.rows ?? [];
    expect(ownerRows.map((row) => row['description'])).toEqual(['From the owner']);
    expect((await rows('feedback-inbox', { cookie: tester.cookie })).result.outcome).toBe('not allowed');
    expect((await rows('feedback-inbox', owner)).result.rows).toHaveLength(2);
  });
});
