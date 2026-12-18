/** What the decider, projection and process tests share: a group, two staff, an item as the toolkit sends it. */
export const groupId = '0192a1b2-0000-7000-8000-000000000001';
export const testerId = '0192a1b2-0000-7000-8000-0000000000aa';
export const ownerId = '0192a1b2-0000-7000-8000-0000000000bb';
export const feedbackId = '0192a1b2-0000-7000-8000-00000000d001';
const at = '2026-10-19T10:00:00+08:00';

/** An outlet owner who gives feedback while testing (any account may, R5). */
export const tester = { actor: { kind: 'staff', staffId: testerId, role: 'outlet-manager' }, access: { role: 'outlet-manager', outletIds: ['0192a1b2-0000-7000-8000-00000000a001'] }, at } as const;
export const owner = { actor: { kind: 'staff', staffId: ownerId, role: 'owner' }, at };
export const system = { actor: { kind: 'system', process: 'open-github-issue' }, at };

export const context = {
  path: '/g/0192a1b2-0000-7000-8000-000000000001/members-list?tab=all',
  at,
  language: 'en',
  market: 'MY',
  appVersion: '0.0.0-test',
  environment: 'staging',
  device: { browser: 'Chrome 141 on macOS', touch: false, width: 1440, height: 900, pixelRatio: 2 },
  steps: [
    { at, kind: 'navigate', label: '/g/0192a1b2-0000-7000-8000-000000000001/members-list', role: null },
    { at, kind: 'click', label: 'New voucher', role: 'button' },
  ],
  problems: [{ at, kind: 'request', text: 'GET /api/g/x/show/members-list', status: 500 }],
} as const;

export const screenshot = { mediaId: '0192a1b2-0000-7000-8000-00000000a001.png', slot: 'screenshot', contentType: 'image/png', bytes: 120_000, seconds: null } as const;

export const given = (overrides: Record<string, unknown> = {}) => ({
  kind: 'feedback given',
  payload: { feedbackId, by: testerId, role: 'outlet-manager', kind: 'bug', description: 'The members list is empty after I filter', media: [screenshot], context, ...overrides },
});

export const give = (body: Record<string, unknown> = {}) => ({
  kind: 'give feedback',
  commandId: feedbackId,
  body: { kind: 'bug', description: 'The members list is empty after I filter', media: [screenshot], context, ...body },
});
