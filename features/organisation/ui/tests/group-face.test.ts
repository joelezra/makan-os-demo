import { afterEach, expect, it, vi } from 'vitest';
import { ui } from '../index.ts';

/**
 * The frame reads the group face again on the next page move only when the
 * read throws (kit/group-face.tsx), and never again once it answered. So a
 * rate-limited read must throw, not answer "no face", or the product mark
 * stays on every staff page until a reload.
 */
const groupId = '0192a1b2-0000-7000-8000-0000000000e2';

function answering(result: unknown): void {
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(JSON.stringify({ result }), { status: 200, headers: { 'content-type': 'application/json' } })));
}

const groupFace = (id: string) => {
  if (ui.groupFace === undefined) throw new Error('organisation owns no group face');
  return ui.groupFace(id);
};

afterEach(() => {
  vi.unstubAllGlobals();
});

it('throws on a rate-limited answer, so the frame reads it again', async () => {
  answering({ outcome: 'rate limited', retryAfterSeconds: 5 });
  await expect(groupFace(groupId)).rejects.toThrow("the query answered 'rate limited'");
});

it('answers no face for a group not named yet', async () => {
  answering({ outcome: 'rows', rows: [] });
  await expect(groupFace(groupId)).resolves.toBeNull();
});

it("answers the group's name and logo from its row", async () => {
  answering({ outcome: 'rows', rows: [{ name: 'Kampong Mala', logoUrl: 'https://example.com/logo.png' }] });
  await expect(groupFace(groupId)).resolves.toEqual({ name: 'Kampong Mala', logoUrl: 'https://example.com/logo.png' });
});
