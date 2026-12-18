// @vitest-environment happy-dom
import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import type { Language } from '@makan/contracts/client';
import { KioskHeader, LanguagePills, type MemberChip } from '../kiosk.tsx';
import { LanguageProvider } from '../language.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function chipIn(language: Language, member: MemberChip = { number: null }): Promise<string> {
  const host = document.createElement('div');
  const root = createRoot(host);
  await act(() => {
    root.render(
      <LanguageProvider initial={language}>
        <KioskHeader member={member} />
      </LanguageProvider>,
    );
    return Promise.resolve();
  });
  const runs = Array.from(host.querySelector('[data-testid="member-chip"]')?.querySelectorAll('*') ?? []).map((element) => element.textContent).filter((text) => text !== '');
  await act(() => {
    root.unmount();
    return Promise.resolve();
  });
  return runs.join(' | ');
}

/** The chip never shows a character of the scanned pass (Joel C1, 8 Nov 2026), and a test outlet's lookup carries no mark: a test kiosk looks like a live one (Joel, 29 Nov 2026). */
describe('the member chip', () => {
  it.each([
    ['en', 'Member'],
    ['zh', '会员'],
    ['ms', 'Ahli'],
  ] as const)('in %s, for a member with no number (a test lookup), shows the word alone, nothing of the pass and no test mark', async (language, shown) => {
    expect(await chipIn(language)).toBe(shown);
  });

  it.each([
    ['en', 'Member 100014'],
    ['zh', '会员 100014'],
    ['ms', 'Ahli 100014'],
  ] as const)('in %s, for a member the cloud identified, shows the word and the member number', async (language, shown) => {
    expect(await chipIn(language, { number: 100014 })).toBe(shown);
  });
});

async function pillsIn(language: Language): Promise<string[]> {
  const host = document.createElement('div');
  const root = createRoot(host);
  await act(() => {
    root.render(
      <LanguageProvider initial={language}>
        <LanguagePills />
      </LanguageProvider>,
    );
    return Promise.resolve();
  });
  const pills = Array.from(host.querySelectorAll('[role="radio"]')).map((element) => element.textContent);
  await act(() => {
    root.unmount();
    return Promise.resolve();
  });
  return pills;
}

/** Joel 2026-11-08 at the outlet: "change Melayu to Malay and put it in the middle". Each pill names its language the same way whichever is chosen. */
describe('the language pills', () => {
  it.each(['en', 'zh', 'ms'] as const)('read English, Malay, 中文 in that order with %s chosen', async (language) => {
    expect(await pillsIn(language)).toEqual(['English', 'Malay', '中文']);
  });
});

async function logoIn(element: ReactElement): Promise<{ readonly label: string | null; readonly source: string | undefined }> {
  const host = document.createElement('div');
  const root = createRoot(host);
  await act(() => {
    root.render(<LanguageProvider>{element}</LanguageProvider>);
    return Promise.resolve();
  });
  const logo = host.querySelector('[data-testid="brand-logo"]');
  const shown = { label: logo?.getAttribute('aria-label') ?? null, source: logo?.querySelector('img')?.getAttribute('src') ?? undefined };
  await act(() => {
    root.unmount();
    return Promise.resolve();
  });
  return shown;
}

/** The brand is Joel's logo file (2026-11-08), not typed text: the header draws the picture, named for a screen reader. */
describe('the brand', () => {
  it('in the header is the logo picture, labelled Kampong Mala', async () => {
    const shown = await logoIn(<KioskHeader />);
    expect(shown.label).toBe('Kampong Mala');
    expect(shown.source).toMatch(/kampong-mala.*\.png/);
  });
});
