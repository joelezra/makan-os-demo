// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Language } from '@makan/contracts/client';
import { emulators } from '@makan/emulators';
import { DEMO_SHOP } from '../demo-shop.ts';
import { SHELL_WORDS } from '../kit/words.ts';
import { renderKiosk, type RenderedKiosk } from '../testing.tsx';

let kiosk: RenderedKiosk | undefined;
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
  vi.useRealTimers();
});

const wait = async (ms: number) => {
  await act(() => vi.advanceTimersByTimeAsync(ms));
  await kiosk?.settle();
};

/** The language the kiosk speaks: the language pill that is chosen. */
const speaks = (shown: RenderedKiosk): Language | undefined => (['en', 'zh', 'ms'] as const).find((language) => shown.chosen(`language-${language}`));

const LANGUAGES = ['en', 'zh', 'ms'] as const;

/** The staff panel shows only the shell's own words: no line the runtime wrote (it reads English and engineering) reaches the screen. */
function expectNoRawLine(shown: RenderedKiosk, raw: readonly string[]) {
  const texts = shown.texts();
  for (const line of raw) expect(texts.some((text) => text.includes(line))).toBe(false);
  expect(texts.filter((text) => /refused|adapter|no new sale|station restarts/.test(text))).toEqual([]);
}

describe('the kiosk shell', () => {
  it('a diner who picks 中文 on Start and walks away leaves an English kiosk once it has sat idle 65 s, the 45 s idle time and its 20 s countdown', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    kiosk = await renderKiosk();
    await kiosk.press('language-zh');
    expect(speaks(kiosk)).toBe('zh');
    await wait(60_000);
    expect(speaks(kiosk)).toBe('zh');
    expect(kiosk.has('idle-prompt')).toBe(false);
    await wait(6_000);
    expect(speaks(kiosk)).toBe('en');
  });

  it('a scan counts as activity: the idle time starts again from it', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    kiosk = await renderKiosk();
    await kiosk.press('language-zh');
    await wait(60_000);
    kiosk.station.devices.scanner.scan('KM-BZ-DMBZ00000007');
    await wait(10_000);
    expect(speaks(kiosk)).toBe('zh');
    await wait(60_000);
    expect(speaks(kiosk)).toBe('en');
  });
});

describe('station-order.scale-out-of-order', () => {
  it('step 1 and 2: with the scale unplugged for two probes in a row (one silent probe is a kiosk still opening), a kiosk on its start screen starts no order and tells the diner, in English, Malay and Chinese, to use another kiosk or ask staff', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    kiosk = await renderKiosk();
    expect(kiosk.has('start')).toBe(true);
    kiosk.station.devices.scale.arm('disconnected');
    await wait(1_000);
    expect(kiosk.has('start')).toBe(true);
    await wait(1_000);
    expect(kiosk.has('start')).toBe(false);
    expect(kiosk.has('station-unavailable')).toBe(true);
    for (const language of LANGUAGES) {
      await kiosk.press(`language-${language}`);
      const words = SHELL_WORDS[language];
      expect(kiosk.texts()).toEqual(expect.arrayContaining([words.unavailableTitle, words.unavailableCustomer, words.scaleDownStaff]));
    }
  });

  it('step 3: once the scale is back, the kiosk returns to its start screen by itself', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    kiosk = await renderKiosk();
    kiosk.station.devices.scale.arm('disconnected');
    await wait(2_000);
    expect(kiosk.has('start')).toBe(false);
    kiosk.station.devices.scale.arm('stable');
    await wait(1_000);
    expect(kiosk.has('station-unavailable')).toBe(false);
    expect(kiosk.has('start')).toBe(true);
  });
});

/** F16 on the kiosk: a station whose adapter check fails shows why and opens no sales, as the status screen does (#136 review). */
describe('the kiosk, adapter check failed', () => {
  it('a kiosk with no adapter chosen for a seam tells the staff in plain words, logs the raw line, sends the diner elsewhere, and offers no Start', async () => {
    const u1 = DEMO_SHOP['u1'];
    if (u1 === undefined) throw new Error('the demo shop has u1');
    const warned: string[] = [];
    kiosk = await renderKiosk({ ...u1, adapters: { scale: 'emulator', scanner: 'emulator', 'station login': 'emulator', 'card terminal': 'emulator', printer: 'emulator', 'cloud link': 'emulator', 'peer transport': 'emulator' } }, { warn: (line) => warned.push(line) });
    expect(kiosk.station.adapters).toEqual({ ok: false, problems: ['station event store has no adapter chosen'] });
    expect(kiosk.has('start')).toBe(false);
    expect(kiosk.has('demo-panel')).toBe(false);
    for (const language of LANGUAGES) {
      await kiosk.press(`language-${language}`);
      const words = SHELL_WORDS[language];
      expect(kiosk.texts()).toEqual(expect.arrayContaining([words.unavailableTitle, words.unavailableCustomer, words.closedForSales, words.notSetUpStaff]));
      expectNoRawLine(kiosk, ['station event store has no adapter chosen']);
    }
    // The raw line goes to the log, never to the screen.
    expect(warned).toEqual(['station event store has no adapter chosen']);
  });
});

/** A day step the station holds (refused, or owed again after it ran) stops new sales: the kiosk shows the unavailable screen, as it does for a failed adapter check (#147 review). */
describe('the kiosk, a day step held', () => {
  it('a kiosk whose day step was refused sends the diner elsewhere, offers no Start, and tells the staff in plain words, never the runtime line', async () => {
    kiosk = await renderKiosk(undefined, {
      warn: () => undefined,
      registry: (generated) => {
        const join = generated.stationDay();
        if (join === undefined) throw new Error('the registry keeps a station day');
        // Every step this station owes is unreadable, so the station refuses it ('invalid body').
        return { ...generated, stationDay: () => ({ ...join, next: (at) => { const step = join.next(at); return step === null ? null : { ...step, body: 'unreadable' }; } }) };
      },
    });
    expect(kiosk.station.executor.held()).toHaveLength(1);
    expect(kiosk.has('start')).toBe(false);
    expect(kiosk.has('station-unavailable')).toBe(true);
    expect(kiosk.station.executor.held()[0]).toMatch(/^the day step '.+' was refused: invalid body; no new sale until the station restarts$/);
    for (const language of LANGUAGES) {
      await kiosk.press(`language-${language}`);
      const words = SHELL_WORDS[language];
      expect(kiosk.texts()).toEqual(expect.arrayContaining([words.unavailableTitle, words.unavailableCustomer, words.closedForSales, words.dayHeldStaff]));
      expectNoRawLine(kiosk, kiosk.station.executor.held());
    }
  });
});

/** The demo panel drives the emulated scale and scanner: it stands beside a kiosk whose scale and scanner are emulators, whatever keeps its store and its login. */
describe('the demo panel', () => {
  const u1 = DEMO_SHOP['u1'];
  if (u1 === undefined) throw new Error('the demo shop has u1');
  /** The panel beside the kiosk, or folded behind its toggle in a narrow window. */
  const offersDemo = (shown: RenderedKiosk) => shown.has('demo-panel') || shown.has('demo-toggle');

  it('stands beside a test kiosk on its disk store and keystore whose scale and scanner are still emulated', async () => {
    kiosk = await renderKiosk({ ...u1, adapters: { ...u1.adapters, 'station event store': 'sqlite', 'station login': 'keystore' } }, { store: emulators()['station event store'] });
    expect(kiosk.station.adapters).toEqual({ ok: true });
    expect(kiosk.has('start')).toBe(true);
    expect(offersDemo(kiosk)).toBe(true);
  });

  it('is not shown on a kiosk whose scanner is a real device: it drives the scale and the scanner, both emulated, or nothing', async () => {
    kiosk = await renderKiosk({ ...u1, adapters: { ...u1.adapters, scanner: 'key-wedge' } });
    expect(kiosk.station.adapters).toEqual({ ok: true });
    expect(kiosk.has('start')).toBe(true);
    expect(offersDemo(kiosk)).toBe(false);
  });
});
