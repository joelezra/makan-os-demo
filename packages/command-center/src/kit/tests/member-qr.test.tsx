// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemberStanding, type MemberQrView } from '../guest.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A pass as the page mints one (kit/api.ts newSecret): 43 characters. */
const PASS = 'q0W9e8R7t6Y5u4I3o2P1a0S9d8F7g6H5j4K3l2Z1x0C';

const QR: MemberQrView = {
  value: PASS,
  label: 'Your member QR code',
  testId: 'member-qr',
  number: { label: 'Member no.', value: '1000123' },
  scan: { open: 'Show my member code bigger', hint: 'Tap the code to make it bigger', title: 'Your member code', brightness: 'Turn your screen brightness up, then hold the code still under the scanner.' },
};

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
});

function atViewport(width: number, height: number): void {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: height, configurable: true });
}

/** The card drawn, and the member code opened by its button: the scan view's svg. */
function openScan(): SVGSVGElement {
  act(() => {
    root.render(<MemberStanding title="My tier and cashback" tier={null} cashback={null} qr={QR} face={{ name: 'Kampong Mala' }} />);
  });
  const open = [...host.querySelectorAll('button')].find((button) => button.getAttribute('aria-label') === QR.scan.open);
  expect(open, 'a button opens the member code').toBeDefined();
  act(() => {
    open?.click();
  });
  const svg = document.querySelector<SVGSVGElement>(`[data-testid="${QR.testId}-scan"]`);
  expect(svg, 'the scan view shows the code').not.toBeNull();
  if (svg === null) throw new Error('no scan code');
  return svg;
}

/** The dark modules the svg draws, as "x,y", from its path (a run of `M x y h w v1 h-w z` per subpath). */
function darkModules(svg: SVGSVGElement): ReadonlySet<string> {
  const d = svg.querySelector('path')?.getAttribute('d') ?? '';
  const dark = new Set<string>();
  for (const [, x, y, w] of d.matchAll(/M(\d+) (\d+)h(\d+)/g)) for (let at = 0; at < Number(w); at++) dark.add(`${String(Number(x) + at)},${y ?? ''}`);
  return dark;
}

describe("the member code's scan view", () => {
  for (const [width, height, least] of [
    [360, 780, 8],
    [390, 844, 9],
    [844, 390, 9],
  ] as const) {
    it(`at ${String(width)} by ${String(height)} px draws each module a whole number of pixels, ${String(least)} or more, black on white inside a 4-module quiet zone`, () => {
      atViewport(width, height);
      const svg = openScan();
      const size = Number(svg.getAttribute('viewBox')?.split(' ')[2]);
      const drawn = Number(svg.getAttribute('width'));
      expect(Number(svg.getAttribute('height'))).toBe(drawn);
      const modulePx = drawn / size;
      expect(Number.isInteger(modulePx), `${String(drawn)} px over ${String(size)} modules`).toBe(true);
      expect(modulePx).toBeGreaterThanOrEqual(least);

      expect(svg.querySelector('rect')?.getAttribute('fill')).toBe('#fff');
      expect(svg.querySelector('path')?.getAttribute('fill')).toBe('#000');
      expect(svg.getAttribute('shape-rendering')).toBe('crispEdges');

      const dark = darkModules(svg);
      expect(dark.size).toBeGreaterThan(0);
      const inQuiet = [...dark].filter((at) => {
        const [x = 0, y = 0] = at.split(',').map(Number);
        return x < 4 || y < 4 || x >= size - 4 || y >= size - 4;
      });
      expect(inQuiet, 'dark modules in the quiet zone').toEqual([]);
      // The top-left finder's outer ring starts at module 4,4: its top row is seven dark modules.
      for (let x = 4; x < 11; x++) expect(dark.has(`${String(x)},4`), `module ${String(x)},4`).toBe(true);
    });
  }
});

describe("the scan view's words", () => {
  it('gives the brightness line as the description a screen reader reads with the title', () => {
    atViewport(390, 844);
    openScan();
    const view = document.querySelector('[role="dialog"]');
    const describedBy = view?.getAttribute('aria-describedby') ?? '';
    expect(describedBy).not.toBe('');
    expect(document.getElementById(describedBy)?.textContent).toBe(QR.scan.brightness);
  });
});

/** A browser's Screen Wake Lock, held in hand: each request answers when the test says, and each lock it hands out is let go by the page, or by the test as the browser does when the page is hidden. */
function fakeWakeLock() {
  const locks: { released: boolean; release: () => Promise<void> }[] = [];
  const pending: (() => void)[] = [];
  let asked = 0;
  const wakeLock = {
    request: (type: string) => {
      expect(type).toBe('screen');
      asked += 1;
      return new Promise((resolve) => {
        pending.push(() => {
          const lock = {
            released: false,
            release: () => {
              lock.released = true;
              return Promise.resolve();
            },
          };
          locks.push(lock);
          resolve(lock);
        });
      });
    },
  };
  Object.defineProperty(navigator, 'wakeLock', { value: wakeLock, configurable: true });
  return {
    locks,
    asked: () => asked,
    /** The browser answers the requests made so far, in order. */
    async answer() {
      await act(async () => {
        for (const grant of pending.splice(0)) grant();
        await Promise.resolve();
      });
    },
    held: () => locks.filter((lock) => !lock.released).length,
  };
}

function shown(state: 'visible' | 'hidden'): void {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

function closeScan(): void {
  const close = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((button) => button.textContent === 'Close');
  expect(close, 'the scan view has a Close button').toBeDefined();
  act(() => {
    close?.click();
  });
}

describe('the screen kept awake while the scan view is open', () => {
  beforeEach(() => {
    atViewport(390, 844);
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  });
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'wakeLock');
  });

  it('takes a screen lock when the view opens and lets it go when the view closes', async () => {
    const wake = fakeWakeLock();
    act(() => {
      root.render(<MemberStanding title="My tier and cashback" tier={null} cashback={null} qr={QR} face={{ name: 'Kampong Mala' }} />);
    });
    expect(wake.asked(), 'no lock while the card alone is shown').toBe(0);
    openScan();
    expect(wake.asked()).toBe(1);
    await wake.answer();
    expect(wake.held()).toBe(1);
    closeScan();
    expect(wake.held()).toBe(0);
  });

  it('lets the lock go when the page goes away with the view open', async () => {
    const wake = fakeWakeLock();
    openScan();
    await wake.answer();
    expect(wake.held()).toBe(1);
    act(() => {
      root.unmount();
    });
    root = createRoot(host);
    expect(wake.held()).toBe(0);
  });

  it('takes the lock again when the page is shown again, after the browser let it go on hiding it', async () => {
    const wake = fakeWakeLock();
    openScan();
    await wake.answer();
    for (const lock of wake.locks) lock.released = true;
    shown('hidden');
    expect(wake.asked(), 'nothing asked while hidden').toBe(1);
    shown('visible');
    expect(wake.asked()).toBe(2);
    await wake.answer();
    expect(wake.held()).toBe(1);
    closeScan();
    expect(wake.held()).toBe(0);
  });

  it('lets every lock go when the page was hidden and shown again before the first one came', async () => {
    const wake = fakeWakeLock();
    openScan();
    shown('hidden');
    shown('visible');
    expect(wake.asked()).toBe(2);
    await wake.answer();
    expect(wake.locks).toHaveLength(2);
    closeScan();
    expect(wake.held(), 'locks still held after closing').toBe(0);
  });

  it('lets a lock go that comes after the view has closed', async () => {
    const wake = fakeWakeLock();
    openScan();
    closeScan();
    await wake.answer();
    expect(wake.held()).toBe(0);
  });
});
