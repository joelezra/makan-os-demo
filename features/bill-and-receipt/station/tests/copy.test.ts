// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LANGUAGES, type Language } from '@makan/contracts/client';
import { SHELL_WORDS, fill } from '@makan/station/kit';
import { renderKiosk, terminalByHand, type RenderedKiosk } from '@makan/station/testing';
import { reviewOrder } from './fixtures.ts';
import { DEFAULT_MINIMUM_GRAMS, DEFAULT_FAILED_PAYMENT_LIMIT } from '../../domain/values.ts';
import { WHY_NOT, copy } from '../copy.ts';

let kiosk: RenderedKiosk | undefined;
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
  vi.useRealTimers();
});

/** Every word the kiosk says in a language, its holes aside: the screens' copy and the shell's (but the language pills, which name each language in its own). */
const wordsOf = (language: Language): readonly string[] =>
  [...Object.values(copy[language]), ...Object.entries(SHELL_WORDS[language]).filter(([key]) => key !== 'languageName').map(([, word]) => word)]
    .flatMap((word: string) => word.split(/\{\w+\}/))
    .map((part) => part.trim())
    .filter((part) => part.length > 1);
/** A run of text spells a word when it is that word, or holds it as a phrase (a space, or 中文), so a stored name such as 'Mala Soup' spells no 'Soup'. */
const spells = (text: string, word: string) => text === word || ((/\s|[\u3000-\u9fff]/.test(word) || word.length > 12) && text.includes(word));
const holes = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((hole) => hole[1]).sort();

/**
 * The kiosk's words come only from its copy table, in every language: an
 * order walked in one language shows no word of another (Mods on 2026-11-07,
 * for 'scale reading failed').
 */
describe('bill-and-receipt kiosk copy', () => {
  it("says 'scale reading failed' as 'Lift the bowl and put it back' in English, 中文 and Melayu", () => {
    expect(WHY_NOT['scale reading failed']).toBe('needReading');
    expect(copy.en.needReading).toBe('Lift the bowl and put it back.');
    expect(copy.zh.needReading).toBe('请拿起碗，再放回电子秤上。');
    expect(copy.ms.needReading).toBe('Sila angkat mangkuk dan letakkan semula di atas penimbang.');
  });

  it('every language has every word, with the same holes as English', () => {
    for (const [key, english] of Object.entries(copy.en)) {
      for (const language of ['zh', 'ms'] as const) {
        const said: string = copy[language][key as keyof typeof copy.en];
        expect(said.trim(), `${language}.${key}`).not.toBe('');
        expect(holes(said), `${language}.${key}`).toEqual(holes(english));
      }
    }
  });

  it.each(LANGUAGES)('in %s, every screen of an order shows its own words and none of another language', async (language) => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const hand = terminalByHand();
    kiosk = await renderKiosk(undefined, { devices: hand.devices });
    const shown = kiosk;
    const own = new Set(wordsOf(language));
    const foreign = new Set(LANGUAGES.filter((other) => other !== language).flatMap(wordsOf).filter((word) => !own.has(word)));
    const seen: string[] = [];
    const look = (screen: string) => {
      const texts = shown.texts();
      seen.push(...texts);
      for (const text of texts) {
        for (const word of foreign) expect(spells(text, word), `${screen} in ${language} shows '${word}'`).toBe(false);
      }
    };
    await shown.press(`language-${language}`);
    look('Start');
    await shown.press('start');
    look('Dining');
    await shown.press('dining-dine-in');
    look('Member');
    look('Order, no bowl');
    // A tap on a soup opens the bowl's sheet, which holds the spice levels.
    const [base] = shown.testIDs('base-');
    if (base === undefined) throw new Error('the sample menu has no base');
    await shown.press(base);
    look('Order, the bowl sheet');
    const [spice] = shown.testIDs('spice-');
    if (spice === undefined) throw new Error('the sample menu has no spice');
    await shown.press(spice);
    shown.station.devices.scale.place(150);
    await shown.settle();
    look('Order, a light bowl');
    shown.station.devices.scale.arm('checksum-error');
    shown.station.devices.scale.place(486);
    await shown.settle();
    look('Order, a bad reading');
    shown.station.devices.scale.arm('stable');
    shown.station.devices.scale.place(486);
    await shown.settle();
    await reviewOrder(shown);
    look('Bill');
    await shown.press('continue');
    look('Buzzer and clip');
    shown.station.devices.scanner.scan('KM-BZ-DMBZ00000007');
    await shown.settle();
    look('Buzzer and clip, a buzzer set');
    shown.station.devices.scanner.scan('KM-CL-DMCC00000003');
    await shown.settle();
    await shown.press('pay');
    look('Pay');
    // The terminal's next answer: no QR scanned in time; then it approves the card.
    hand.terminal.arm('card-not-presented');
    await shown.press('pay-qr');
    look('Pay by QR');
    hand.answer();
    await shown.station.effectsIdle();
    await shown.settle();
    look('QR not scanned');
    await shown.press('pay-other');
    look('Pay, another way');
    hand.terminal.arm('approve');
    await shown.press('pay-card');
    look('Pay by card');
    hand.answer();
    await shown.station.effectsIdle();
    await shown.settle();
    look('Paid');
    for (const key of ['tapStart', 'warnEmpty', 'minIs', 'needReading', 'yourOrder', 'tagsTitle', 'buzzerDone', 'clipWhy', 'payTitle', 'qrTerminalWait', 'nothingPresented', 'failedLimit', 'tryAgain', 'otherWay', 'cardWait', 'endTitle', 'yourBuzzer'] as const) {
      expect(seen.some((text) => spells(text, fill(copy[language][key], { min: DEFAULT_MINIMUM_GRAMS, max: DEFAULT_FAILED_PAYMENT_LIMIT, left: DEFAULT_FAILED_PAYMENT_LIMIT - 1 }))), `${language}.${key} shown`).toBe(true);
    }
  });
});
