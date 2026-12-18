import { Unanswered } from './api.ts';
import { reportNoWords, reportPageError } from './client-errors.ts';
import { sayNoAnswer, strings } from './strings.ts';

/**
 * The one fallback for a tap that ended in something a page has no words
 * of its own for, so none ends in silence:
 *
 * - a call that got no answer (kit/api.ts `Unanswered`) is said by its
 *   cause, and not reported: the cloud's own log has a 5xx, and a phone
 *   with no connection has nothing to tell;
 * - an answer the page does not know (a refusal a newer cloud added while
 *   this tab stayed open, an outcome no page expects) is reported by its
 *   kind;
 * - anything else is an error thrown while the page handled an answer, and
 *   is reported as one.
 *
 * Both of the last two say `strings.common.unexpected`. A report is the
 * kind of answer and the page's route pattern (kit/client-errors.ts),
 * never a value: no body, no id, nothing typed.
 */
export function sayFailure(failure: unknown): string {
  if (failure instanceof Unanswered) return sayNoAnswer(failure);
  noteFailure(failure);
  return strings.common.unexpected;
}

/** Reports what `sayFailure` would, for a page that says the failure in its own words. */
export function noteFailure(failure: unknown): void {
  if (failure instanceof Unanswered) return;
  if (isAnswer(failure)) reportNoWords(kindOf(failure));
  else reportPageError(failure, 'handler');
}

interface Answer {
  readonly outcome: string;
  readonly refusal?: unknown;
}

function isAnswer(failure: unknown): failure is Answer {
  return typeof failure === 'object' && failure !== null && 'outcome' in failure && typeof failure.outcome === 'string';
}

/** A kind as the cloud spells one: lowercase words. Anything else is not a kind and is not sent. */
const KIND = /^[a-z][a-z' -]{0,63}$/;
const kind = (value: unknown): string => (typeof value === 'string' && KIND.test(value) ? value : '(other)');

function kindOf(answer: Answer): string {
  return answer.outcome === 'refused' ? `refused: ${kind(answer.refusal)}` : kind(answer.outcome);
}
