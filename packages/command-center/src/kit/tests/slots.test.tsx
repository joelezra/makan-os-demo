// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { defineRoutes } from '@makan/contracts/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { currentStaff, type SignedIn } from '../api.ts';
import { reportPageError } from '../client-errors.ts';
import { Slot, SlotsProvider, composeSlots, type AttentionLine, type SectionDecl } from '../slots.tsx';

vi.mock('../client-errors.ts', async (original) => ({ ...(await original<typeof import('../client-errors.ts')>()), reportPageError: vi.fn() }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const group = '0192a1b2-0000-7000-8000-0000000000e2';
const otherGroup = '0192a1b2-0000-7000-8000-0000000000e3';
const owner: SignedIn = { staffId: 's1', email: 'owner@example.com', groupId: group, role: 'owner', environment: 'local', commands: [], lists: [] };
const EMPTY = 'Nothing needs you right now.';

const routes = defineRoutes({
  gaps: { path: '/stock/gaps', access: 'staff', intent: 'x' },
  outlet: { path: '/stock/outlets/:outletId', access: 'staff', intent: 'x' },
});
type Routes = typeof routes;
type Line = AttentionLine<Routes>;
type Decl = SectionDecl<'needs attention', Routes>;
type Part = { readonly routes: Routes; readonly sections: { readonly 'needs attention': Decl } };

const line = (title: string): Line => ({ kind: 'gap', subject: title, title, line: 'x', action: { label: 'Open', route: 'gaps' } });
let features = 0;
/** A feature's section, of a feature of its own unless it says, labelled Stock unless it says, answering `read` each time the slot reads it. */
const section = (read: Decl['lines'], decl: Partial<Decl> = {}): Part => {
  features += 1;
  return { routes, sections: { 'needs attention': { feature: `feature-${String(features)}`, label: 'Stock', rank: 0, lines: read, ...decl } } };
};
/** A section that answers these lines (none: it has nothing to say). */
const says = (titles: readonly string[], decl: Partial<Decl> = {}): Part => section(() => Promise.resolve(titles.map(line)), decl);
const fails = (rank: number, label = 'Stock'): Part => section(() => Promise.reject(new Error('a section that breaks')), { rank, label });

/** A section whose answer to each read is whatever `answer` holds at that moment: titles, or 'fail'. */
function changing(first: readonly string[] | 'fail', decl: Partial<Decl> = {}): { readonly part: Part; readonly reads: () => number; set: (next: readonly string[] | 'fail') => void } {
  let now = first;
  let reads = 0;
  return {
    part: section(() => {
      reads += 1;
      return now === 'fail' ? Promise.reject(new Error('a section that breaks')) : Promise.resolve(now.map(line));
    }, decl),
    reads: () => reads,
    set: (next) => {
      now = next;
    },
  };
}

/** A section whose reads wait: each read's lines come when the test calls `answer`. */
function reading(decl: Partial<Decl> = {}): { readonly part: Part; readonly reads: () => number; readonly answer: (titles: readonly string[]) => Promise<void> } {
  const waiting: ((lines: readonly Line[]) => void)[] = [];
  return {
    part: section(
      () =>
        new Promise<readonly Line[]>((resolve) => {
          waiting.push(resolve);
        }),
      decl,
    ),
    reads: () => waiting.length,
    answer: async (titles) => {
      waiting.at(-1)?.(titles.map(line));
      await settle();
    },
  };
}

let root: Root | undefined;
let host: HTMLElement | undefined;

beforeAll(async () => {
  vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ staff: owner })));
  await currentStaff();
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.mocked(reportPageError).mockClear();
});

afterEach(async () => {
  await unmount();
  host?.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Lets every read that can answer answer, and `ms` pass on the clock. */
async function settle(ms = 0): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/** What a person reads in the slot now: each row's words, top to bottom, and whether it says nothing needs them. */
function seen(): { readonly lines: readonly string[]; readonly saysEmpty: boolean } {
  const rows = Array.from(host?.querySelectorAll('li') ?? [], (row) => row.querySelector('span')?.textContent ?? '');
  return { lines: rows, saysEmpty: host?.textContent.includes(EMPTY) ?? false };
}

/** Each list of parts composed once, as the shell composes its features once at start. */
const composed = new WeakMap<readonly Part[], ReturnType<typeof composeSlots>>();

/** Draws a needs-attention slot filled by `parts`, read for `groupId`, and lets every section that answers at once answer; drawn again, it keeps the slot and hands it the new props. */
async function draw(parts: readonly Part[], groupId = group): Promise<ReturnType<typeof seen>> {
  const slots = composed.get(parts) ?? composeSlots(parts);
  composed.set(parts, slots);
  if (root === undefined) {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  }
  const made = root;
  await act(async () => {
    made.render(
      <SlotsProvider slots={slots}>
        <Slot
          name="needs attention"
          props={{ staff: owner, groupId }}
          label="Needs attention"
          empty={EMPTY}
        />
      </SlotsProvider>,
    );
    await vi.advanceTimersByTimeAsync(0);
  });
  return seen();
}

/** Takes the slot off the page. */
async function unmount(): Promise<void> {
  await act(() => {
    root?.unmount();
    return Promise.resolve();
  });
  root = undefined;
}

async function tap(words: string): Promise<void> {
  const button = Array.from(host?.querySelectorAll('button') ?? []).find((each) => each.textContent === words);
  if (button === undefined) throw new Error(`no button "${words}"`);
  await act(async () => {
    button.click();
    await vi.advanceTimersByTimeAsync(0);
  });
}

function setVisibility(state: 'visible' | 'hidden'): void {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
}

describe('Slot', () => {
  it("draws every feature's lines by rank, in one list named for the slot", async () => {
    expect(await draw([says(['Two alerts'], { rank: 2 }), says(['One voucher', 'Another'], { rank: 1, feature: 'bar' })])).toEqual({ lines: ['One voucher', 'Another', 'Two alerts'], saysEmpty: false });
    expect(host?.querySelectorAll('ul')).toHaveLength(1);
    expect(host?.querySelector('ul')?.getAttribute('aria-label')).toBe('Needs attention');
  });

  it('skips a section that does not show to this staff member', async () => {
    expect(await draw([says(['For a cashier'], { shows: (staff) => staff.role !== 'owner' }), says(['For all'])])).toEqual({ lines: ['For all'], saysEmpty: false });
  });

  it("skips a section of a feature the group's edition does not run", async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ staff: { ...owner, features: ['alpha'] } })));
    await currentStaff();
    try {
      expect(await draw([says(['Stock to count'], { feature: 'alpha' }), says(['Sales to close'], { feature: 'beta' })])).toEqual({ lines: ['Stock to count'], saysEmpty: false });
    } finally {
      vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ staff: owner })));
      await currentStaff();
    }
  });

  it('says nothing needs you when no feature fills the slot, or every section has nothing to say', async () => {
    expect(await draw([])).toEqual({ lines: [], saysEmpty: true });
    await unmount();
    expect(await draw([says([]), says(['Hidden'], { shows: () => false })])).toEqual({ lines: [], saysEmpty: true });
  });

  it('never says nothing needs you while a section is still reading', async () => {
    const slow = reading({ rank: 1 });
    expect(await draw([slow.part, says([], { rank: 2 })])).toEqual({ lines: [], saysEmpty: false });
    await slow.answer([]);
    expect(seen()).toEqual({ lines: [], saysEmpty: true });
  });

  it("shows a section's lines as soon as it answers, in their place by rank", async () => {
    const slow = reading({ rank: 1 });
    expect(await draw([slow.part, says(['Later'], { rank: 2 })])).toEqual({ lines: ['Later'], saysEmpty: false });
    await slow.answer(['Sooner']);
    expect(seen()).toEqual({ lines: ['Sooner', 'Later'], saysEmpty: false });
  });

  it('says which section it could not read, in its place, and never that nothing needs you', async () => {
    expect(await draw([says(['First'], { rank: 0 }), fails(1), says(['Still here'], { rank: 2 })])).toEqual({ lines: ['First', 'Could not read Stock', 'Still here'], saysEmpty: false });
    await unmount();
    expect(await draw([fails(1)])).toEqual({ lines: ['Could not read Stock'], saysEmpty: false });
    await unmount();
    expect(await draw([fails(1), says([], { rank: 2 })])).toEqual({ lines: ['Could not read Stock'], saysEmpty: false });
  });

  it('reads a section it could not read again on Try again', async () => {
    const stock = changing('fail');
    expect(await draw([stock.part])).toEqual({ lines: ['Could not read Stock'], saysEmpty: false });
    stock.set(['3 gaps']);
    await tap('Try again');
    expect(seen()).toEqual({ lines: ['3 gaps'], saysEmpty: false });
  });

  it('reads every section again each minute, so a line clears by itself', async () => {
    const stock = changing(['A']);
    expect(await draw([stock.part])).toEqual({ lines: ['A'], saysEmpty: false });
    stock.set([]);
    await settle(59_000);
    expect(seen()).toEqual({ lines: ['A'], saysEmpty: false });
    await settle(1_000);
    expect(seen()).toEqual({ lines: [], saysEmpty: true });
  });

  it('reads again when the window gets focus or the page becomes visible', async () => {
    const stock = changing(['A']);
    await draw([stock.part]);
    stock.set(['B']);
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(seen().lines).toEqual(['B']);
    stock.set(['C']);
    setVisibility('visible');
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(seen().lines).toEqual(['C']);
  });

  it('does not read on the minute while the page is hidden', async () => {
    const stock = changing(['A']);
    await draw([stock.part]);
    setVisibility('hidden');
    await settle(60_000);
    setVisibility('visible');
    expect(stock.reads()).toBe(1);
  });

  it('keeps the lines on screen while it reads them again, and reads a section once at a time', async () => {
    const slow = reading();
    await draw([slow.part]);
    await slow.answer(['A']);
    await settle(60_000);
    expect(slow.reads()).toBe(2);
    expect(seen()).toEqual({ lines: ['A'], saysEmpty: false });
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(slow.reads()).toBe(2);
    await slow.answer(['B']);
    expect(seen()).toEqual({ lines: ['B'], saysEmpty: false });
  });

  it('says a section it could not read again could not be read, in place of its old lines', async () => {
    const stock = changing(['A']);
    await draw([stock.part, says(['Other'], { rank: 1, feature: 'bar' })]);
    stock.set('fail');
    await settle(60_000);
    expect(seen()).toEqual({ lines: ['Could not read Stock', 'Other'], saysEmpty: false });
  });

  it("gives each line an id of its feature, kind and subject, links it to its route's page, and shows a line once", async () => {
    const lines: readonly Line[] = [
      { kind: 'gap', subject: 'outlet-1', title: '3 gaps', line: 'Counter count', action: { label: 'Open', route: 'outlet', params: { outletId: 'outlet-1' } } },
      { kind: 'gap', subject: 'outlet-1', title: 'Same again', line: 'Counter count', action: { label: 'Open', route: 'outlet', params: { outletId: 'outlet-1' } } },
      { kind: 'transfer', subject: 't 9', title: '1 transfer', line: 'Not received', action: { label: 'Open', route: 'gaps' } },
    ];
    expect(await draw([section(() => Promise.resolve(lines), { feature: 'stock' })])).toEqual({ lines: ['3 gaps', '1 transfer'], saysEmpty: false });
    const rows = Array.from(host?.querySelectorAll('li') ?? []);
    expect(rows.map((row) => row.getAttribute('data-testid'))).toEqual(['stock/gap/outlet-1', 'stock/transfer/t 9']);
    expect(rows.map((row) => row.querySelector('a')?.getAttribute('href'))).toEqual(['/stock/outlets/outlet-1', '/stock/gaps']);
  });

  it('says a section that has not answered in 15 s could not be read, and reads it again on Try again', async () => {
    const slow = reading();
    expect(await draw([slow.part, says(['Other'], { rank: 1 })])).toEqual({ lines: ['Other'], saysEmpty: false });
    await settle(14_999);
    expect(seen()).toEqual({ lines: ['Other'], saysEmpty: false });
    await settle(1);
    expect(seen()).toEqual({ lines: ['Could not read Stock', 'Other'], saysEmpty: false });
    expect(reportPageError).toHaveBeenCalledWith(expect.any(Error), 'slot section');
    await tap('Try again');
    expect(slow.reads()).toBe(2);
    await slow.answer(['A']);
    expect(seen()).toEqual({ lines: ['A', 'Other'], saysEmpty: false });
  });

  it('writes and reports nothing once the slot is gone, though a section was still reading', async () => {
    const slow = reading();
    await draw([slow.part]);
    await unmount();
    await settle(60_000);
    await slow.answer(['A']);
    expect(console.error).not.toHaveBeenCalled();
    expect(reportPageError).not.toHaveBeenCalled();
  });

  it('never shows an answer read with props the page no longer hands it', async () => {
    const waiting = new Map<string, (lines: readonly Line[]) => void>();
    const byGroup = section(
      ({ groupId }) =>
        new Promise((resolve) => {
          waiting.set(groupId, resolve);
        }),
    );
    const parts = [byGroup];
    await draw(parts);
    expect(await draw(parts, otherGroup)).toEqual({ lines: [], saysEmpty: false });
    await act(async () => {
      waiting.get(group)?.([line('Old group')]);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(seen()).toEqual({ lines: [], saysEmpty: false });
    await act(async () => {
      waiting.get(otherGroup)?.([line('This group')]);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(seen()).toEqual({ lines: ['This group'], saysEmpty: false });
  });

  it('says nothing needs you once a section it could not read answers nothing on Try again', async () => {
    const stock = changing('fail');
    expect(await draw([stock.part, says([], { rank: 1 })])).toEqual({ lines: ['Could not read Stock'], saysEmpty: false });
    stock.set([]);
    await tap('Try again');
    expect(seen()).toEqual({ lines: [], saysEmpty: true });
  });

  it('refuses two sections of one feature in a slot when it composes them, before anything is drawn', () => {
    expect(() => composeSlots([says(['A'], { feature: 'stock' }), says(['B'], { feature: 'stock', rank: 1 })])).toThrow(/stock.*needs attention/);
  });

  it('says a section could not be read, and reports it, when a line links to a route its feature does not declare', async () => {
    const lost = { kind: 'gap', subject: 'x', title: 'Lost', line: 'x', action: { label: 'Open', route: 'nowhere' } } as unknown as Line;
    expect(await draw([section(() => Promise.resolve([line('Fine'), lost])), says(['Other'], { rank: 1 })])).toEqual({ lines: ['Could not read Stock', 'Other'], saysEmpty: false });
    expect(reportPageError).toHaveBeenCalledWith(expect.any(Error), 'slot section');
  });

  it('shows every line of a slip, two with the same label included', async () => {
    host = document.createElement('div');
    document.body.append(host);
    const made = createRoot(host);
    root = made;
    const slip: SectionDecl<'close slip'> = {
      feature: 'stock',
      label: 'Stock',
      rank: 0,
      lines: () =>
        Promise.resolve([
          { label: 'Card', value: 'RM 120.00' },
          { label: 'Card', value: 'RM 35.00' },
        ]),
    };
    await act(async () => {
      made.render(
        <SlotsProvider slots={composeSlots([{ routes, sections: { 'close slip': slip } }])}>
          <Slot name="close slip" props={{ groupId: group, outletId: 'outlet-1', businessDay: '2026-12-06' }} label="Close slip" empty={EMPTY} />
        </SlotsProvider>,
      );
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(Array.from(host.querySelectorAll('dd'), (value) => value.textContent)).toEqual(['RM 120.00', 'RM 35.00']);
  });
  it("draws the staff app's lines read as the crew member, whatever a staff section's filter says", async () => {
    host = document.createElement('div');
    document.body.append(host);
    const made = createRoot(host);
    root = made;
    const asked: unknown[] = [];
    const wallet: SectionDecl<'staff app'> = {
      feature: 'stock',
      label: 'Wallet',
      rank: 0,
      shows: () => false,
      lines: (props) => {
        asked.push(props.as);
        return Promise.resolve([{ label: 'This month', value: 'RM 6.00' }]);
      },
    };
    await act(async () => {
      made.render(
        <SlotsProvider slots={composeSlots([{ routes, sections: { 'staff app': wallet } }])}>
          <Slot name="staff app" props={{ groupId: group, as: { crewPass: 'pass-1' } }} label="Staff app" empty={EMPTY} />
        </SlotsProvider>,
      );
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(Array.from(host.querySelectorAll('dd'), (value) => value.textContent)).toEqual(['RM 6.00']);
    expect(asked).toEqual([{ crewPass: 'pass-1' }]);
  });
});
