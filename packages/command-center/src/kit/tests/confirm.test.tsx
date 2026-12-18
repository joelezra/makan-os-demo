// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Confirm, type ConfirmAct, type Confirmed } from '../confirm.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ASK = 'Close the till? Nothing more can be rung up today.';
const CLOSE: ConfirmAct<'close'> = { key: 'close', label: 'Close the till', ask: ASK, yes: 'Close it' };
const button = (name: string) => [...host.querySelectorAll('button')].find((one) => one.textContent === name);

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

describe('Confirm', () => {
  it('says its question once when it opens: the confirm focused is named by it, and no live line says it again', () => {
    act(() => {
      root.render(<Confirm acts={[{ key: 'close', label: 'Close the till', ask: ASK, yes: 'Close it' }]} keep="Keep" busy="Closing" onConfirm={() => Promise.resolve({ close: { tone: 'info', line: 'Closed.' } })} />);
    });
    act(() => {
      host.querySelector('button')?.click();
    });
    const confirm = host.querySelector('[role="group"]');
    expect(document.activeElement).toBe(confirm);
    expect(confirm?.getAttribute('aria-label')).toBe(ASK);
    expect([...host.querySelectorAll('[role="status"], [role="alert"], [aria-live]')].filter((live) => live.textContent.includes(ASK))).toEqual([]);
  });

  it('puts focus on the section heading when Keep or Escape closes it and the act\'s button is gone (the list read again)', () => {
    for (const close of ['keep', 'escape'] as const) {
      const shown = (acts: readonly ConfirmAct<'close'>[]) => (
        <section aria-labelledby="till">
          <h2 id="till">Till</h2>
          <Confirm acts={acts} keep="Keep" busy="Closing" onConfirm={() => Promise.resolve({ close: { tone: 'info', line: 'Closed.' } })} />
        </section>
      );
      act(() => {
        root.render(shown([CLOSE]));
      });
      act(() => {
        button('Close the till')?.click();
      });
      act(() => {
        root.render(shown([]));
      });
      act(() => {
        if (close === 'keep') button('Keep')?.click();
        else document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      expect(host.querySelector('[role="group"]')).toBeNull();
      expect(document.activeElement).toBe(host.querySelector('h2'));
    }
  });

  it('keeps focus on the yes while it waits, a first try and a retry alike, and a second tap sends nothing', async () => {
    const answers: ((answer: Confirmed) => void)[] = [];
    const onConfirm = vi.fn(() => new Promise<Confirmed>((answer) => answers.push(answer)));
    act(() => {
      root.render(<Confirm acts={[CLOSE]} keep="Keep" busy="Closing" onConfirm={onConfirm} />);
    });
    act(() => {
      button('Close the till')?.click();
    });
    for (const answer of [{ stay: 'No answer. Try again.' }, { close: { tone: 'info', line: 'Closed.' } }] as const) {
      const yes = host.querySelector<HTMLButtonElement>('[data-confirm="yes"]');
      act(() => {
        yes?.focus();
        yes?.click();
      });
      act(() => {
        yes?.click();
      });
      expect(document.activeElement).toBe(yes);
      expect(yes?.getAttribute('aria-disabled')).toBe('true');
      await act(async () => {
        answers.shift()?.(answer);
        await Promise.resolve();
      });
    }
    expect(onConfirm).toHaveBeenCalledTimes(2);
  });

  it('says a closing error once: focus on the line, and no live region says it again', async () => {
    act(() => {
      root.render(<Confirm acts={[CLOSE]} keep="Keep" busy="Closing" onConfirm={() => Promise.resolve({ close: { tone: 'error', line: 'The till was closed by someone else.' } })} />);
    });
    act(() => {
      button('Close the till')?.click();
    });
    await act(async () => {
      button('Close it')?.click();
      await Promise.resolve();
    });
    expect(document.activeElement?.textContent).toBe('The till was closed by someone else.');
    expect([...host.querySelectorAll('[role="status"], [role="alert"], [aria-live]')].filter((live) => live.textContent.includes('The till was closed'))).toEqual([]);
  });
});
