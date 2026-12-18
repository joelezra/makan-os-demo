// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WithdrawConsent } from '../consent.tsx';
import type { MemberRow } from '../member-filters.ts';
import { t } from '../strings.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const w = t.members.withdraw;
const member = { memberId: '0192a1b2-0000-7000-8000-0000000000a1', erasedAt: null, identity: { name: 'Aina' }, consent: { channels: { whatsapp: false, sms: true }, withdrawnAt: {} } } as unknown as MemberRow;

let root: Root;
let host: HTMLElement;
let everyTextShownSinceConfirm: string[] = [];

beforeEach(() => {
  history.replaceState(null, '', '/crm/members');
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  everyTextShownSinceConfirm = [];
  new MutationObserver(() => {
    everyTextShownSinceConfirm.push(host.textContent);
  }).observe(host, { subtree: true, childList: true, characterData: true });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
  vi.unstubAllGlobals();
});

function cloudAnswers(status: number, result: object) {
  vi.stubGlobal('fetch', (path: string) => (path.endsWith('/withdraw-consent') ? Promise.resolve(Response.json({ result }, { status })) : Promise.reject(new TypeError('Failed to fetch'))));
}

async function withdrawSms(onChanged: () => Promise<void>) {
  act(() => {
    root.render(<WithdrawConsent groupId="0192a1b2-0000-7000-8000-0000000000e2" member={member} onChanged={onChanged} />);
  });
  const button = (name: string) => [...host.querySelectorAll('button')].find((one) => one.textContent === name);
  act(() => {
    button(w.button('SMS'))?.click();
  });
  await act(async () => {
    button(w.yes('SMS'))?.click();
    await new Promise((settle) => setTimeout(settle, 0));
  });
}

describe('WithdrawConsent', () => {
  it('says an accepted withdraw is done though reading the members again failed, and closes the confirm', async () => {
    cloudAnswers(200, { outcome: 'accepted', events: [] });
    await withdrawSms(() => Promise.reject(new TypeError('Failed to fetch')));
    expect(host.textContent).toContain(w.stopped('SMS', 'Aina'));
    expect(host.querySelector('[data-confirm="yes"]')).toBeNull();
    expect(document.activeElement?.textContent).toBe(w.stopped('SMS', 'Aina'));
  });

  it('says nothing when the owner was signed out, and goes to sign-in', async () => {
    cloudAnswers(401, { outcome: 'unauthenticated', refusal: 'no session' });
    await withdrawSms(() => Promise.resolve());
    expect(location.pathname).toBe('/sign-in');
    expect(everyTextShownSinceConfirm.filter((text) => text.includes(w.failed))).toEqual([]);
  });

  it('reports a refusal it has no words for, as well as saying it failed, and keeps the confirm open', async () => {
    const reports: string[] = [];
    vi.stubGlobal('fetch', (path: string, init?: RequestInit) => {
      if (path === '/api/client-errors') {
        reports.push((JSON.parse(init?.body as string) as { readonly message: string }).message);
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      return path.endsWith('/withdraw-consent') ? Promise.resolve(Response.json({ result: { outcome: 'refused', refusal: 'channel closed' } }, { status: 200 })) : Promise.reject(new TypeError('Failed to fetch'));
    });
    await withdrawSms(() => Promise.resolve());
    expect(host.textContent).toContain(w.failed);
    expect(host.querySelector('[data-confirm="yes"]')).not.toBeNull();
    expect(reports).toEqual(['refused: channel closed']);
  });
});
