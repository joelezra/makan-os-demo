// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { DEMO_SHOP } from '../demo-shop.ts';
import { SHELL_WORDS } from '../kit/index.ts';
import { Entry } from '../station-entry.tsx';

vi.mock('expo-crypto', () => ({ getRandomValues: () => { throw new Error('no station boots here'); } }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function render(): Promise<string> {
  const host = document.createElement('div');
  const root = createRoot(host);
  await act(async () => {
    root.render(<Entry />);
    await new Promise((done) => {
      setTimeout(done, 0);
    });
  });
  const html = host.innerHTML;
  await act(() => {
    root.unmount();
    return Promise.resolve();
  });
  return html;
}

describe('the installed app built with no station named', () => {
  it('shows the set-up screen: it sells nothing, tells the staff it is not set up, and is never the demo shop', async () => {
    const html = await render();
    const words = SHELL_WORDS.en;
    expect(html).toContain('data-testid="set-up"');
    expect(html).toContain(words.unavailableTitle);
    expect(html).toContain(words.notSetUpStaff);
    for (const station of Object.values(DEMO_SHOP)) {
      expect(html).not.toContain(station.outletName);
      expect(html).not.toContain(station.stationName);
    }
  });
});
