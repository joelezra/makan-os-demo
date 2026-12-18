// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEMO_SHOP, renderKiosk, type RenderedKiosk } from '@makan/station/testing';
import { copy } from '../copy.ts';

/** A member pass as the member page's QR carries it (crm MEMBER_PASS_PATTERN). */
const PASS = 'aB3dE5fG7hJ9kL1mN3pQ5rS7tU9v4318';
/** The RM10 poster's join QR: a link, not a member card. */
const JOIN_URL = 'https://member.kampongmalamy.com/join/0192a1b2-0000-7000-8000-00000000e001?s=km-rm10';

let kiosk: RenderedKiosk | undefined;
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
});

/** The kiosk with the iMin's built-in scanner: a keyboard wedge, which types what it reads and then Enter. */
async function onKeyWedge(): Promise<RenderedKiosk> {
  const u1 = DEMO_SHOP['u1'];
  if (u1 === undefined) throw new Error('the demo shop has u1');
  kiosk = await renderKiosk({ ...u1, adapters: { ...u1.adapters, scanner: 'key-wedge' } });
  return kiosk;
}

/** Every run of 4 characters of the pass: none may ever be drawn. */
const PASS_RUNS = Array.from({ length: PASS.length - 3 }, (_, at) => PASS.slice(at, at + 4));

/** The member chip is up, and no text on the screen carries any part of the scanned pass. */
function expectMemberWithoutPass(shown: RenderedKiosk): void {
  expect(shown.has('member-chip')).toBe(true);
  expect(shown.texts()).toContain('Member');
  const leaked = shown.texts().filter((text) => PASS_RUNS.some((run) => text.includes(run)));
  expect(leaked).toEqual([]);
}

describe('bill-and-receipt kiosk, the member scan on the iMin scanner (key wedge)', () => {
  it('a member QR scanned on the order page shows the member chip, with no test mark and no character of the pass', async () => {
    const shown = await onKeyWedge();
    expect(shown.station.adapters).toEqual({ ok: true });
    await shown.press('start');
    await shown.press('dining-dine-in');
    expect(shown.focused()).toBe('scan-keys');
    await shown.typeKeys(`${PASS}\n`);
    expect(shown.testIDs('base-').length).toBeGreaterThan(0);
    expectMemberWithoutPass(shown);
    expect(shown.texts()).not.toContain('Demo');
    expect(shown.texts()).not.toContain('演示');
  });

  it('the RM10 join QR is no member card: the order page adds no member and goes on', async () => {
    const shown = await onKeyWedge();
    await shown.press('start');
    await shown.press('dining-dine-in');
    await shown.typeKeys(`${JOIN_URL}\n`);
    expect(shown.testIDs('base-').length).toBeGreaterThan(0);
    expect(shown.has('member-chip')).toBe(false);
    await shown.typeKeys(`${PASS}\n`);
    expectMemberWithoutPass(shown);
  });

  it('the hidden input hands the scanner each new run of keys once, never what it already handed', async () => {
    const shown = await onKeyWedge();
    await shown.press('start');
    await shown.press('dining-dine-in');
    const keys = vi.spyOn(shown.station.scanner, 'keys');
    await shown.typeKeys(`${JOIN_URL}\n`);
    await shown.typeKeys(`${PASS}\n`);
    expect(keys.mock.calls).toEqual([[`${JOIN_URL}\n`], [`${PASS}\n`]]);
  });

  it('the line a scan gets speaks the language the diner picked', async () => {
    const shown = await onKeyWedge();
    await shown.press('language-zh');
    await shown.press('start');
    await shown.press('dining-dine-in');
    await shown.typeKeys('KM-BZ-DMBZ00000007\n');
    expect(shown.texts()).toContain(copy.zh.tagsAfterReview);
  });

  it('on the start screen the scanner has nowhere to type, so a scan does nothing', async () => {
    const shown = await onKeyWedge();
    expect(shown.has('scan-keys')).toBe(false);
    expect(shown.has('start')).toBe(true);
  });

  it('on the order page a buzzer scanned through the wedge gets the line that names its step', async () => {
    const shown = await onKeyWedge();
    await shown.press('start');
    await shown.press('dining-dine-in');
    await shown.typeKeys('KM-BZ-DMBZ00000007\n');
    expect(shown.texts()).toContain(copy.en.tagsAfterReview);
  });

  it('scanned twice fast, the member is set once and said once', async () => {
    const shown = await onKeyWedge();
    await shown.press('start');
    await shown.press('dining-dine-in');
    await shown.typeKeys(`${PASS}\n${PASS}\n`);
    expectMemberWithoutPass(shown);
    expect(shown.texts().filter((text) => text === copy.en.memberAdded)).toHaveLength(1);
  });
});

describe('bill-and-receipt kiosk, a scanner key never presses a button', () => {
  it('after a scan, Enter or Space on Start over does not start the order over, and a touch still does', async () => {
    const shown = await onKeyWedge();
    await shown.press('start');
    await shown.press('dining-dine-in');
    await shown.typeKeys(`${PASS}\n`);
    expect(shown.testIDs('base-').length).toBeGreaterThan(0);
    for (const key of ['Enter', ' ']) {
      await shown.key('start-over', key);
      expect(shown.testIDs('base-').length).toBeGreaterThan(0);
      expect(shown.has('member-chip')).toBe(true);
    }
    await shown.press('start-over');
    expect(shown.has('start')).toBe(true);
  });

  it('neither the start tap area, its prompt band, the dining cards, the rail head nor the order rail take the key focus', async () => {
    const shown = await onKeyWedge();
    for (const tap of ['start', 'start-prompt']) expect([tap, shown.takesKeyFocus(tap)]).toEqual([tap, false]);
    await shown.press('start');
    for (const card of ['dining-dine-in', 'dining-takeaway']) expect([card, shown.takesKeyFocus(card)]).toEqual([card, false]);
    await shown.press('dining-dine-in');
    await shown.typeKeys(`${PASS}\n`);
    const rail = shown.testIDs('rail-');
    expect(rail.length).toBeGreaterThan(0);
    for (const button of ['start-over', 'dining-toggle', ...rail]) expect([button, shown.takesKeyFocus(button)]).toEqual([button, false]);
  });

  it('no button on the order page takes the key focus', async () => {
    const shown = await onKeyWedge();
    await shown.press('start');
    await shown.press('dining-dine-in');
    await shown.typeKeys(`${PASS}\n`);
    for (const button of ['start-over', ...shown.testIDs('base-')]) expect([button, shown.takesKeyFocus(button)]).toEqual([button, false]);
  });
});

describe('bill-and-receipt kiosk, the member scan on the emulated scanner (laptop, tests)', () => {
  it('the emulator adds no member for a join link the same way, and a member pass passes', async () => {
    kiosk = await renderKiosk();
    const shown = kiosk;
    await shown.press('start');
    await shown.press('dining-dine-in');
    shown.station.devices.scanner.scan(JOIN_URL);
    await shown.settle();
    expect(shown.has('member-chip')).toBe(false);
    shown.station.devices.scanner.scan(PASS);
    await shown.settle();
    expectMemberWithoutPass(shown);
  });

  it('the emulator draws no key input: the default kiosk has no scan-keys field', async () => {
    kiosk = await renderKiosk();
    await kiosk.press('start');
    await kiosk.press('dining-dine-in');
    expect(kiosk.has('scan-keys')).toBe(false);
  });
});

describe('bill-and-receipt kiosk, the member scan on the iMin with the native key catcher', () => {
  type Holder = { expo?: { modules?: Record<string, unknown> } };
  afterEach(() => {
    delete (globalThis as Holder).expo;
  });

  it('draws no text field on any step (so no soft keyboard can rise), and a scan still reads on the order page', async () => {
    const listeners = new Set<(event: { readonly text: string }) => void>();
    (globalThis as Holder).expo = {
      modules: {
        MakanKeyWedge: {
          start: () => undefined,
          addListener: (_event: string, listener: (event: { readonly text: string }) => void) => {
            listeners.add(listener);
            return { remove: () => listeners.delete(listener) };
          },
        },
      },
    };
    const shown = await onKeyWedge();
    expect(document.querySelector('textarea, input')).toBeNull();
    await shown.press('start');
    await shown.press('dining-dine-in');
    expect(document.querySelector('textarea, input')).toBeNull();
    for (const listener of listeners) listener({ text: `${PASS}\n` });
    await shown.settle();
    expectMemberWithoutPass(shown);
  });
});
