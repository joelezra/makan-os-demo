// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { defineRoutes } from '@makan/contracts/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Face } from '../brand.tsx';
import { StaffFrame } from '../frame.tsx';
import { GroupFaceProvider, type GroupFaceRead } from '../group-face.tsx';
import { navigate } from '../router.ts';
import { bindPages, composeRoutes } from '../routes.tsx';
import { strings } from '../strings.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const group = '0192a1b2-0000-7000-8000-0000000000e2';
const other = '0192a1b2-0000-7000-8000-0000000000e3';
const KAMPONG: Face = { name: 'Kampong Mala' };

/** A read whose answers come when the test calls `answer`, which answers the group's oldest unanswered read; `asked` lists every read, answered or not. */
function reading(): { readonly read: GroupFaceRead; readonly asked: () => readonly string[]; readonly answer: (groupId: string, face: Face | null | Error) => Promise<void> } {
  const waiting: { readonly groupId: string; readonly resolve: (face: Face | null) => void; readonly reject: (error: Error) => void }[] = [];
  const asked: string[] = [];
  return {
    read: (groupId) =>
      new Promise((resolve, reject) => {
        asked.push(groupId);
        waiting.push({ groupId, resolve, reject });
      }),
    asked: () => [...asked],
    answer: async (groupId, face) => {
      const at = waiting.findIndex((one) => one.groupId === groupId);
      const [read] = at === -1 ? [] : waiting.splice(at, 1);
      await act(async () => {
        if (face instanceof Error) read?.reject(face);
        else read?.resolve(face);
        await Promise.resolve();
      });
    },
  };
}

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

function draw(read: GroupFaceRead | null, groupId: string, page = 'a page'): void {
  const frame = (
    <StaffFrame staff={{ groupId, who: null }}>
      <main>{page}</main>
    </StaffFrame>
  );
  act(() => {
    root.render(read === null ? frame : <GroupFaceProvider read={read}>{frame}</GroupFaceProvider>);
  });
}

const head = () => host.querySelector('aside')?.firstElementChild;
const faceName = () => head()?.querySelector('[role="img"]')?.getAttribute('aria-label') ?? head()?.querySelector('img')?.getAttribute('alt') ?? null;
const product = () => head()?.textContent.includes(strings.staff.product) ?? false;

describe('the group face the frame draws', () => {
  it('is the product mark until the composed read answers, then the group: read once while the frame stays, whatever page it holds', async () => {
    const { read, asked, answer } = reading();
    draw(read, group, 'Home');
    expect(product()).toBe(true);
    expect(faceName()).toBeNull();
    await answer(group, KAMPONG);
    expect(faceName()).toBe('Kampong Mala');
    expect(product()).toBe(false);
    draw(read, group, 'Kitchen');
    draw(read, group, 'Feedback');
    expect(asked()).toEqual([group]);
    expect(faceName()).toBe('Kampong Mala');
  });

  it('draws the group logo, named by the group, when it set one', async () => {
    const { read, answer } = reading();
    draw(read, group);
    await answer(group, { name: 'Kampong Mala', logoUrl: 'https://example.com/logo.png' });
    const logo = head()?.querySelector('img');
    expect(logo?.getAttribute('src')).toBe('https://example.com/logo.png');
    expect(logo?.getAttribute('alt')).toBe('Kampong Mala');
  });

  it('stays the product mark when the group set no face, when the read fails, and with no feature owning the read', async () => {
    const none = reading();
    draw(none.read, group);
    await none.answer(group, null);
    expect(product()).toBe(true);

    const failing = reading();
    draw(failing.read, other);
    await failing.answer(other, new Error('no answer'));
    expect(product()).toBe(true);

    draw(null, group);
    expect(product()).toBe(true);
  });

  it('reads again on the next page move after a failed read, and never again once it answered', async () => {
    const { read, asked, answer } = reading();
    draw(read, group, 'Home');
    await answer(group, new Error('no answer'));
    expect(product()).toBe(true);
    draw(read, group, 'Home');
    expect(asked()).toEqual([group]);
    act(() => {
      navigate('/kitchen');
    });
    expect(asked()).toEqual([group, group]);
    await answer(group, KAMPONG);
    expect(faceName()).toBe('Kampong Mala');
    act(() => {
      navigate('/till');
    });
    expect(asked()).toEqual([group, group]);
    expect(faceName()).toBe('Kampong Mala');
  });

  it('reads another group again, and never draws a group the frame has moved off', async () => {
    const { read, asked, answer } = reading();
    draw(read, group);
    draw(read, other);
    expect(asked()).toEqual([group, other]);
    await answer(group, KAMPONG);
    expect(product()).toBe(true);
    await answer(other, { name: 'Another Group' });
    expect(faceName()).toBe('Another Group');
  });
});

describe('composeRoutes groupFace', () => {
  const page = () => Promise.resolve({ default: () => null });
  const home = bindPages(defineRoutes({ home: { path: '/home', access: 'staff', staffHome: true, intent: 'x' } }), { home: page });
  const owner = (name: string) => bindPages(defineRoutes({ [name]: { path: `/${name}`, access: 'staff', intent: 'x' } }), { [name]: page }, { groupFace: () => Promise.resolve({ name }) });

  it('is the one feature that owns the group face', async () => {
    await expect(composeRoutes([home, owner('names')], []).groupFace(group)).resolves.toEqual({ name: 'names' });
  });

  it('answers no face when no feature owns it', async () => {
    await expect(composeRoutes([home], []).groupFace(group)).resolves.toBeNull();
  });

  it('refuses two features that both read it: the group face has one owner', () => {
    expect(() => composeRoutes([home, owner('names'), owner('till')], [])).toThrow('one feature owns the group face; found 2');
  });
});
