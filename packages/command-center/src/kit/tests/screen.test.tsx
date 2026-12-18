// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Screen } from '../screen.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLElement;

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

const mainOf = (wide: boolean): string => {
  act(() => {
    root.render(
      <Screen kind="guest" title="Your orders" wide={wide}>
        <p>rows</p>
      </Screen>,
    );
  });
  return host.querySelector('main')?.className ?? '';
};

describe('Screen outside the staff frame', () => {
  it('draws a wide guest screen, a table of records, at the page width, not the reading column', () => {
    expect(mainOf(true)).toContain('max-w-page-wide');
    expect(mainOf(true)).not.toContain('max-w-[30rem]');
  });

  it('keeps a guest screen that is not wide in its reading column', () => {
    expect(mainOf(false)).toContain('max-w-[30rem]');
  });
});
