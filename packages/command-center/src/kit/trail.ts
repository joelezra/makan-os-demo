/**
 * The last steps this tab took, for a page error report (client-errors.ts):
 * pages by their route pattern, taps as client-errors.ts `noteTap` reads
 * them (a choice by its kind only), API calls by method, route pattern
 * and status. Never a path, a query, a body or typed text. `at` is
 * milliseconds since the page loaded.
 */
export type TrailStep =
  | { readonly kind: 'page'; readonly route: string; readonly at: number }
  | { readonly kind: 'tap'; readonly target: string; readonly at: number }
  | { readonly kind: 'api'; readonly method: string; readonly route: string; readonly status: number; readonly at: number };

type Unstamped<T> = T extends unknown ? Omit<T, 'at'> : never;

const KEPT = 20;
/** The cloud's bound on `at` (cloud http/client-errors.ts): ten days. */
const AT_MOST = 864_000_000;
const steps: TrailStep[] = [];

export function noteStep(step: Unstamped<TrailStep>): void {
  steps.push({ ...step, at: Math.min(AT_MOST, Math.max(0, Math.round(performance.now()))) });
  if (steps.length > KEPT) steps.splice(0, steps.length - KEPT);
}

export const trail = (): readonly TrailStep[] => [...steps];
