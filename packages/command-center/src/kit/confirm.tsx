import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, Notice } from './controls.tsx';
import { sayFailure } from './failure.ts';
import { Row, Stack } from './screen.tsx';

/** One act that asks first: its button's words, the question in plain words, and the yes that does it. */
export interface ConfirmAct<K extends string> {
  readonly key: K;
  readonly label: string;
  readonly ask: string;
  readonly yes: string;
}

/** A line said after an act, where focus lands. */
export interface Said {
  readonly tone: 'info' | 'error';
  readonly line: string;
}

/** What a confirmed act came to: the confirm closes and says a line, stays open and says why it did not go (the yes tries again), or waits as it is, saying nothing, while the page leaves (to sign in). */
export type Confirmed = { readonly close: Said } | { readonly stay: string } | { readonly leaving: true };

type Step<K extends string> = { readonly kind: 'shut'; readonly said: Said | null } | { readonly kind: 'open'; readonly act: ConfirmAct<K>; readonly busy: boolean; readonly failure: string | null };

type FocusAfterRender<K extends string> = 'confirm' | 'yes' | 'said' | { readonly act: K };

/**
 * Act, confirm or keep: a button for each act that applies now; a tap asks
 * first in place of the buttons, focus moving into the question. Keep (or
 * Escape) closes it and puts focus back on the act's button, or on the
 * heading of the section around it when that button is gone (the page read
 * its rows again). The yes runs `onConfirm`: both buttons wait while it does,
 * focus staying on the yes, a second tap sends nothing, and its answer is
 * said once, where focus lands. An act that no longer applies once it is
 * done (the page passes it no more) leaves its line said.
 */
export function Confirm<K extends string>({ acts, keep, busy, onConfirm }: { readonly acts: readonly ConfirmAct<K>[]; readonly keep: string; readonly busy: string; readonly onConfirm: (key: K) => Promise<Confirmed> }) {
  const [step, setStep] = useState<Step<K>>({ kind: 'shut', said: null });
  const sending = useRef(false);
  const focus = useRef<FocusAfterRender<K> | null>(null);
  const staysOpenOrShut = useRef<HTMLDivElement>(null);
  const confirm = useRef<HTMLDivElement>(null);
  const said = useRef<HTMLDivElement>(null);

  const open = (act: ConfirmAct<K>) => {
    focus.current = 'confirm';
    setStep({ kind: 'open', act, busy: false, failure: null });
  };
  const shut = (key: K) => {
    focus.current = { act: key };
    setStep({ kind: 'shut', said: null });
  };
  const go = async (act: ConfirmAct<K>) => {
    if (sending.current) return;
    sending.current = true;
    setStep({ kind: 'open', act, busy: true, failure: null });
    let answer: Confirmed;
    try {
      answer = await onConfirm(act.key);
    } catch (error) {
      answer = { stay: sayFailure(error) };
    } finally {
      sending.current = false;
    }
    if ('leaving' in answer) return;
    if ('close' in answer) {
      focus.current = 'said';
      setStep({ kind: 'shut', said: answer.close });
    } else {
      focus.current = 'yes';
      setStep({ kind: 'open', act, busy: false, failure: answer.stay });
    }
  };

  useLayoutEffect(() => {
    const target = focus.current;
    focus.current = null;
    if (target === null) return;
    if (target === 'confirm') confirm.current?.focus();
    else if (target === 'said') said.current?.focus();
    else if (target === 'yes') confirm.current?.querySelector<HTMLButtonElement>('[data-confirm="yes"]')?.focus();
    else (staysOpenOrShut.current?.querySelector<HTMLButtonElement>(`[data-act="${CSS.escape(target.act)}"]`) ?? focusableHeadingAround(staysOpenOrShut.current))?.focus();
  });

  const asking = step.kind === 'open' ? step : null;
  useEffect(() => {
    if (asking === null) return;
    const escapeIsKeepAndGoesNoFurther = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !(confirm.current?.contains(document.activeElement) ?? false)) return;
      event.preventDefault();
      event.stopPropagation();
      if (!asking.busy) shut(asking.act.key);
    };
    window.addEventListener('keydown', escapeIsKeepAndGoesNoFurther, BEFORE_A_SHEETS_OWN_ESCAPE);
    return () => {
      window.removeEventListener('keydown', escapeIsKeepAndGoesNoFurther, BEFORE_A_SHEETS_OWN_ESCAPE);
    };
  }, [asking]);

  const line = step.kind === 'shut' ? step.said : null;
  return (
    <div ref={staysOpenOrShut} className="contents">
      {asking !== null ? (
        <div ref={confirm} role="group" aria-label={asking.act.ask} tabIndex={-1} className={`flex flex-col gap-s2 rounded-control ${BUTTONS_FOCUS_RING}`}>
          <Notice
            tone="warning"
            announce={false}
            action={
              <Row>
                <Button variant="danger" data-confirm="yes" busy={asking.busy} holdFocus busyLabel={busy} onClick={() => void go(asking.act)}>
                  {asking.act.yes}
                </Button>
                <Button
                  variant="secondary"
                  disabled={asking.busy}
                  onClick={() => {
                    shut(asking.act.key);
                  }}
                >
                  {keep}
                </Button>
              </Row>
            }
          >
            {asking.act.ask}
          </Notice>
          {asking.failure !== null && <Notice tone="error">{asking.failure}</Notice>}
        </div>
      ) : (
        (line !== null || acts.length > 0) && (
          <Stack gap="tight">
            {line !== null && (
              <Notice ref={said} tone={line.tone}>
                {line.line}
              </Notice>
            )}
            {acts.length > 0 && (
              <Row>
                {acts.map((act) => (
                  <Button
                    key={act.key}
                    variant="secondary"
                    data-act={act.key}
                    onClick={() => {
                      open(act);
                    }}
                  >
                    {act.label}
                  </Button>
                ))}
              </Row>
            )}
          </Stack>
        )
      )}
    </div>
  );
}

const BUTTONS_FOCUS_RING = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand';

const BEFORE_A_SHEETS_OWN_ESCAPE = { capture: true } as const;

function focusableHeadingAround(place: HTMLElement | null): HTMLElement | null {
  const id = place?.closest('section[aria-labelledby], [role="dialog"][aria-labelledby], dialog[aria-labelledby]')?.getAttribute('aria-labelledby');
  const heading = (id == null ? null : document.getElementById(id)) ?? document.querySelector<HTMLElement>('h1');
  if (heading !== null && !heading.hasAttribute('tabindex')) heading.tabIndex = -1;
  return heading;
}
