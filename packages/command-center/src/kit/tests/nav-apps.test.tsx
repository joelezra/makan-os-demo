// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NavProvider, StaffFrame } from '../frame.tsx';
import { navigate } from '../router.ts';
import type { NavEntry } from '../routes.tsx';
import { strings } from '../strings.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const group = '0192a1b2-0000-7000-8000-0000000000e4';

const ENTRIES: readonly NavEntry[] = [
  { label: 'Home', icon: 'home', rank: 0, path: '/' },
  { label: 'Members', icon: 'people', app: 'guests', rank: 10, path: '/members' },
  { label: 'Crew', icon: 'users-three', app: 'people', rank: 12, path: '/team' },
  { label: 'Kiosk', icon: 'kiosk', app: 'pos', rank: 45, path: '/kiosk' },
  { label: 'Sold out', icon: 'sold-out', app: 'pos', rank: 50, path: '/sold-out' },
  { label: 'Stock counts', icon: 'clipboard', app: 'warehouse', rank: 75, path: '/stock/counts' },
];

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  localStorage.clear();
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

function draw(at: string): void {
  act(() => {
    navigate(at, { replace: true });
  });
  act(() => {
    root.render(
      <NavProvider entries={ENTRIES}>
        <StaffFrame staff={{ groupId: group, who: null }}>
          <main>a page</main>
        </StaffFrame>
      </NavProvider>,
    );
  });
}

const menu = () => host.querySelector(`nav[aria-label="${strings.shell.menu}"]`);
const headings = () => Array.from(menu()?.querySelectorAll('button[aria-expanded]') ?? []);
const heading = (app: string) => headings().find((button) => button.textContent === app);
const shownLinks = () =>
  Array.from(menu()?.querySelectorAll('a') ?? [])
    .filter((link) => link.closest('[hidden]') === null)
    .map((link) => link.textContent);

describe('the sidebar grouped by app', () => {
  it('draws Home first, then each app with entries in the one order, only the app of the page on screen open', () => {
    draw('/kiosk');
    expect(headings().map((button) => button.textContent)).toEqual([strings.shell.apps.pos, strings.shell.apps.warehouse, strings.shell.apps.people, strings.shell.apps.guests, strings.shell.apps.finance]);
    expect(heading(strings.shell.apps.pos)?.getAttribute('aria-expanded')).toBe('true');
    expect(heading(strings.shell.apps.guests)?.getAttribute('aria-expanded')).toBe('false');
    expect(shownLinks()).toEqual(['Home', 'Kiosk', 'Sold out']);
  });

  it('opens and folds an app on a tap, and keeps that choice on the device for the next visit', () => {
    draw('/');
    expect(shownLinks()).toEqual(['Home']);
    act(() => {
      (heading(strings.shell.apps.guests) as HTMLButtonElement).click();
    });
    expect(shownLinks()).toEqual(['Home', 'Members']);
    act(() => {
      root.unmount();
    });
    root = createRoot(host);
    draw('/kiosk');
    expect(shownLinks()).toEqual(['Home', 'Kiosk', 'Sold out', 'Members']);
    act(() => {
      (heading(strings.shell.apps.pos) as HTMLButtonElement).click();
    });
    expect(shownLinks()).toEqual(['Home', 'Members']);
  });
});
