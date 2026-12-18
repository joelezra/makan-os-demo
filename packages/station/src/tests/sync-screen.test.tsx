// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { DEMO_SHOP } from '../demo-shop.ts';
import { SHELL_WORDS } from '../kit/index.ts';
import { SyncScreen } from '../sync-screen.tsx';

/**
 * What a kiosk shows while station sync keeps it from selling (fnb-pos
 * docs/spec/station-sync.md 1.4, 1.6, 2): the diner is sent elsewhere, the
 * staff read one plain line of what to do, and no code or cause is shown.
 */
const found = DEMO_SHOP['u1'];
if (found === undefined) throw new Error('the demo shop has u1');
const u1 = found;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function mount(state: Parameters<typeof SyncScreen>[0]['state']): Promise<{ readonly host: HTMLElement; readonly unmount: () => Promise<void> }> {
  const host = document.createElement('div');
  const root = createRoot(host);
  await act(async () => {
    root.render(<SyncScreen binding={u1} state={state} language="en" />);
    await new Promise((done) => {
      setTimeout(done, 0);
    });
  });
  return {
    host,
    unmount: () =>
      act(() => {
        root.unmount();
        return Promise.resolve();
      }),
  };
}

async function render(state: Parameters<typeof SyncScreen>[0]['state']): Promise<string> {
  const { host, unmount } = await mount(state);
  const html = host.innerHTML;
  await unmount();
  return html.replaceAll('&#x27;', "'");
}

const en = SHELL_WORDS.en;

describe('the station sync screen', () => {
  it.each([
    ['getting ready', en.syncGettingReady],
    ['set up', en.syncSetUp],
    ['replaced', en.syncReplaced],
    ['update app', en.syncUpdateApp],
  ] as const)('%s: tells the diner to use another kiosk and the staff what to do', async (state, staffLine) => {
    const html = await render(state);
    expect(html).toContain(`data-testid="sync-${state.replace(' ', '-')}"`);
    expect(html).toContain(en.unavailableCustomer);
    expect(html).toContain(staffLine);
  });

  it('names the station so staff know which kiosk it is, and shows no code, id or cause', async () => {
    const html = await render('getting ready');
    expect(html).toContain('Station 1');
    expect(html).not.toContain(u1.stationId);
    expect(html).not.toMatch(/401|403|5\d\d|timeout|fetch/i);
  });

  it.each([
    ['getting ready', false],
    ['set up', false],
    ['replaced', true],
    ['update app', true],
  ] as const)('%s: the staff note is an alert only when staff must act (%s)', async (state, alert) => {
    const { host, unmount } = await mount(state);
    const note = Array.from(host.querySelectorAll<HTMLDivElement>('div')).find((element: HTMLDivElement) => element.firstElementChild?.textContent === en.diskFullStaff);
    const role = note?.getAttribute('role');
    await unmount();
    expect(note).toBeDefined();
    expect(role === 'alert').toBe(alert);
  });

  it('tells staff in a whole sentence that the kiosk opens by itself', async () => {
    const html = await render('getting ready');
    expect(html).toContain('It opens by itself once it is ready.');
  });
});
