// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NavProvider, StaffFrame } from '../frame.tsx';
import { navigate } from '../router.ts';
import type { NavEntry } from '../routes.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const group = '0192a1b2-0000-7000-8000-0000000000e2';
const ENTRIES: readonly NavEntry[] = [
  { label: 'Home', icon: 'home', rank: 0, path: '/home', feature: 'organisation' },
  { label: 'Members', icon: 'people', rank: 10, path: '/crm/members', feature: 'crm', count: () => Promise.resolve('1,204') },
  { label: 'Crew', icon: 'users-three', rank: 12, path: '/crew/members', feature: 'crew' },
  { label: 'Kiosk', icon: 'kiosk', rank: 45, path: '/kiosk/buzzers-and-clips', feature: 'token-pool' },
  { label: 'Menu', icon: 'menu', rank: 49, path: '/menu', feature: 'menu-catalogue' },
  { label: 'Stock items', icon: 'package', rank: 65, path: '/stock/items', feature: 'wms' },
  { label: 'Stock on hand', icon: 'stack', rank: 73, path: '/stock/on-hand', feature: 'wms' },
];

let root: Root;
let host: HTMLElement;

beforeEach(() => {
  sessionStorage.clear();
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

function draw(): void {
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

const sidebar = () => host.querySelector('aside nav') as HTMLElement;
const sectionButton = (name: string) => Array.from(sidebar().querySelectorAll('button[aria-expanded]')).find((button) => button.textContent === name) as HTMLButtonElement;
const shownLinks = () =>
  Array.from(sidebar().querySelectorAll('a'))
    .filter((link) => link.closest('[hidden]') === null)
    .map((link) => link.querySelector('span')?.textContent);

describe('the sidebar by section', () => {
  it('shows Home, then each app as a button that folds its pages; Warehouse open at first, the section of the page shown opened when the page moves there', () => {
    act(() => {
      navigate('/home');
    });
    draw();
    expect(Array.from(sidebar().querySelectorAll('button[aria-expanded]')).map((button) => [button.textContent, button.getAttribute('aria-expanded')])).toEqual([
      ['Front of house (POS)', 'false'],
      ['Warehouse', 'true'],
      ['People', 'false'],
      ['Guests', 'false'],
      ['Finance', 'false'],
    ]);
    expect(shownLinks()).toEqual(['Home', 'Stock on hand', 'Stock items']);
    // Each button names the list it folds.
    const warehouse = sectionButton('Warehouse');
    expect(document.getElementById(warehouse.getAttribute('aria-controls') ?? '')?.tagName).toBe('UL');

    act(() => {
      sectionButton('Warehouse').click();
    });
    expect(sectionButton('Warehouse').getAttribute('aria-expanded')).toBe('false');
    expect(shownLinks()).toEqual(['Home']);

    act(() => {
      sectionButton('People').click();
    });
    expect(shownLinks()).toEqual(['Home', 'Crew']);

    act(() => {
      navigate('/menu');
    });
    expect(sectionButton('Front of house (POS)').getAttribute('aria-expanded')).toBe('true');
    expect(shownLinks()).toEqual(['Home', 'Kiosk', 'Menu', 'Crew']);
    expect(sidebar().querySelector('a[aria-current="page"]')?.getAttribute('href')).toBe('/menu');
  });

});
