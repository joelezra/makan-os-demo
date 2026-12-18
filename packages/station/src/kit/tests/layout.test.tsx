// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Text } from 'react-native';
import { afterEach, describe, expect, it } from 'vitest';
import { KioskLayout } from '../layout.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;

afterEach(async () => {
  await act(() => {
    root?.unmount();
    return Promise.resolve();
  });
  root = undefined;
});

async function layoutAt(width: number): Promise<HTMLElement> {
  // react-native-web reads the window's size from the root element, which happy-dom lays out at 0 x 0.
  Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: width });
  Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: 844 });
  window.dispatchEvent(new Event('resize'));
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(() => {
    root?.render(<KioskLayout kiosk={<Text>kiosk</Text>} panel={<Text testID="panel">panel</Text>} onActivity={() => undefined} />);
    return Promise.resolve();
  });
  return host;
}

const panelShown = (host: HTMLElement) => host.querySelector('[data-testid="panel"]') !== null;
const toggle = (host: HTMLElement) => host.querySelector<HTMLElement>('[data-testid="demo-toggle"]');

/** Joel 2026-11-07: "make the demo controls collapsible so i can view on mobile". */
describe('the demo panel', () => {
  it('stands beside the kiosk on a laptop, with nothing to fold', async () => {
    const host = await layoutAt(1280);
    expect(panelShown(host)).toBe(true);
    expect(toggle(host)).toBeNull();
  });

  it('is folded away on a phone until Demo controls opens it, and folds again', async () => {
    const host = await layoutAt(390);
    expect(panelShown(host)).toBe(false);
    expect(toggle(host)?.textContent).toContain('Demo controls');
    await act(() => {
      toggle(host)?.click();
      return Promise.resolve();
    });
    expect(panelShown(host)).toBe(true);
    expect(toggle(host)?.textContent).toContain('Hide demo controls');
    await act(() => {
      toggle(host)?.click();
      return Promise.resolve();
    });
    expect(panelShown(host)).toBe(false);
  });
});
