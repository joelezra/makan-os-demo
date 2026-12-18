// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { LANGUAGES, type Language } from '@makan/contracts/client';
import { DEMO_SHOP } from '../demo-shop.ts';
import { FullDiskScreen } from '../full-disk.tsx';
import { SHELL_WORDS } from '../kit/index.ts';

const found = DEMO_SHOP['u1'];
if (found === undefined) throw new Error('the demo shop has u1');
const u1 = found;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The screen's markup once the frame has its faces (it draws nothing before). */
async function render(language: Language, onFreeSpace: (() => void) | null = () => undefined): Promise<string> {
  const host = document.createElement('div');
  const root = createRoot(host);
  await act(async () => {
    root.render(<FullDiskScreen binding={u1} language={language} {...(onFreeSpace !== null && { onFreeSpace })} />);
    await new Promise((done) => {
      setTimeout(done, 0);
    });
  });
  const html = host.innerHTML;
  await act(() => {
    root.unmount();
    return Promise.resolve();
  });
  return html;
}

/** Every piece of text the screen draws, in order. */
const texts = (html: string): string[] =>
  [...html.replaceAll(/<[^>]+>/g, '\n').split('\n')]
    .map((t) => t.replaceAll('&#x27;', "'").replaceAll('&amp;', '&').trim())
    .filter((t) => t !== '');

describe('the full-disk screen', () => {
  it.each(LANGUAGES)('in %s says only the kiosk words of that language, and the station it is', async (language) => {
    const words = SHELL_WORDS[language];
    const drawn = texts(await render(language));
    expect(drawn).toEqual(
      expect.arrayContaining([words.unavailableTitle, words.unavailableCustomer, words.diskFullStaff, words.diskFullDetail, words.diskFullTrying, words.freeSpace]),
    );
    // No hardcoded copy: every text is one of the shell's words (the band joins two), a language's own name, or the binding's names.
    const allowed = new Set<string>([...Object.values(words), ...LANGUAGES.map((each) => SHELL_WORDS[each].languageName), u1.outletName, `${u1.stationName} (${u1.stationId})`]);
    expect(drawn.filter((text) => !allowed.has(text))).toEqual([]);
  });

  it("on the kiosk's real disk shows no emulator button: staff free space and it opens by itself", async () => {
    const words = SHELL_WORDS.en;
    const drawn = texts(await render('en', null));
    expect(drawn).toEqual(expect.arrayContaining([words.diskFullStaff, words.diskFullTrying]));
    expect(drawn).not.toContain(words.freeSpace);
    expect(drawn).not.toContain(words.emulator);
  });

  it('carries no test band on a test outlet', async () => {
    const html = await render('en');
    expect(html).not.toContain('data-testid="test-band"');
    expect(html).toContain('data-testid="disk-full"');
  });
});
