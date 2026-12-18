import type { ReactNode } from 'react';

/**
 * A value shown as one unbreakable run (a phone, a code, a version): it
 * never wraps across lines at 360 px. `data-token` marks it for the tests.
 */
export function Token({ testId, children }: { readonly testId?: string; readonly children: ReactNode }) {
  return (
    <span className="whitespace-nowrap" data-token="" data-testid={testId}>
      {children}
    </span>
  );
}

/** `text` with `keep` as a Token, wherever the language puts it in the sentence. */
export function WithToken({ text, keep }: { readonly text: string; readonly keep: string }) {
  const at = text.indexOf(keep);
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <Token>{keep}</Token>
      {text.slice(at + keep.length)}
    </>
  );
}
