// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { StationNotStarted } from '../closed.tsx';
import { DEMO_SHOP } from '../demo-shop.ts';
import { SHELL_WORDS } from '../kit/index.ts';
import { NoSecureRandom } from '../runtime/ids.ts';

const found = DEMO_SHOP['u1'];
if (found === undefined) throw new Error('the demo shop has u1');
const u1 = found;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function render(reason?: 'not started' | 'store refused'): Promise<string> {
  const host = document.createElement('div');
  const root = createRoot(host);
  await act(async () => {
    root.render(reason === undefined ? <StationNotStarted binding={u1} /> : <StationNotStarted binding={u1} reason={reason} />);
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

describe('a station whose boot failed', () => {
  it('opens no sales: it sends the diner elsewhere and tells the staff in plain words what to do, with no test mark', async () => {
    const html = await render();
    const words = SHELL_WORDS.en;
    expect(html).toContain('data-testid="station-unavailable"');
    expect(html).not.toContain('data-testid="test-band"');
    expect(html).toContain(words.unavailableTitle);
    expect(html).toContain(words.unavailableCustomer);
    expect(html).toContain(words.closedForSales);
    expect(html).toContain(words.notStartedStaff);
    // The boot's own error (English, engineering) goes to the log only.
    expect(html).not.toContain(new NoSecureRandom().message);
  });

  it('whose store refused to open as this station tells the staff to call support and keep its storage, never to restart it', async () => {
    const html = await render('store refused');
    const words = SHELL_WORDS.en;
    expect(html).toContain(words.unavailableCustomer);
    expect(html).toContain(words.storeRefusedStaff);
    expect(html).not.toContain(words.notStartedStaff);
  });
});
