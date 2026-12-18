import type { ClientErrorWhere } from '@makan/cloud';
import { sendClientError } from './api.ts';
import { currentPlace, subscribe } from './router.ts';
import { noteStep, trail, type TrailStep } from './trail.ts';
import { APP_VERSION } from './version.ts';

/**
 * Nothing personal has a place in it: the route is its pattern, never the
 * path or query; a tap on a choice (radio, checkbox, select, option, switch:
 * a gender chip is one) is its kind only, never its label, test id
 * or value; any other tap is its test id, or on a public page its label (a
 * staff page's buttons may be a member's name, so there only the kind of
 * control); typed text, bodies, cookies and the member pass are never read.
 * The cloud masks digit runs, emails and quoted text in what is left.
 */
export interface RouteOfPath {
  /** The route pattern a path matches (`/m/:groupId`), or `(unmatched)`; and whether it is a staff page. */
  (path: string): { readonly pattern: string; readonly staff: boolean };
}

/** The places the cloud knows (cloud http/client-errors.ts `KNOWN_WHERE`): a new one is added there, where a test holds it to the line's label pattern. */
type Where = ClientErrorWhere;

const REPORTS_PER_PAGE = 10;
const LABEL_CHARS = 40;
/** Copies of the cloud's caps (cloud http/client-errors.ts `CLIENT_ERROR_BYTES`, `stack`): change both together. */
const REPORT_BYTES = 16 * 1024 - 256;
const STACK_CHARS = 12_000;
const FRAME = /:\d+:\d+\)?\s*$/;
const bytes = new TextEncoder();
/** Controls whose tap is a person's answer (a gender chip, a consent box): the trail keeps their kind only, never a label, test id or value. */
const CHOICE = 'input[type="radio"], input[type="checkbox"], select, [role="radio"], [role="checkbox"], [role="option"], [role="switch"], [role="menuitemradio"], [role="menuitemcheckbox"]';
const CONTROL = 'button, a[href], [role="button"], [role="tab"], [role="menuitem"], [role="option"], [role="checkbox"], [role="radio"], [role="switch"], summary, input[type="checkbox"], input[type="radio"], input[type="submit"], select';

let routeOf: RouteOfPath = () => ({ pattern: '(unmatched)', staff: false });
let sent = 0;
const seen = new Set<string>();

/** Starts catching: called once, before the first render (main.tsx). */
export function catchPageErrors(options: { readonly routeOf: RouteOfPath }): void {
  routeOf = options.routeOf;
  let shown = '';
  const notePage = () => {
    const { pattern } = routeOf(currentPlace().path);
    if (pattern === shown) return;
    shown = pattern;
    noteStep({ kind: 'page', route: pattern });
  };
  notePage();
  subscribe(notePage);
  document.addEventListener(
    'click',
    (event) => {
      noteTap(event.target);
    },
    { capture: true, passive: true },
  );
  window.addEventListener('error', (event) => {
    // A resource that failed to load (an image) has no error; a cross-origin script's says only "Script error.".
    if (event.error === undefined || event.error === null) return;
    reportPageError(event.error, 'error');
  });
  window.addEventListener('unhandledrejection', (event) => {
    reportPageError(event.reason, 'unhandledrejection');
  });
}

export function reportPageError(error: unknown, where: Where): void {
  try {
    report(where, partsOf(error));
  } catch {
  }
}

export function reportNoWords(kind: string): void {
  try {
    report('no words', { name: 'NoWords', message: kind, stack: '' });
  } catch {
  }
}

function report(where: Where, { name, message, stack }: { readonly name: string; readonly message: string; readonly stack: string }): void {
  const key = `${where} ${name} ${message} ${stack.split('\n', 3).join(' ')}`;
  if (sent >= REPORTS_PER_PAGE || seen.has(key)) return;
  seen.add(key);
  sent += 1;
  sendClientError(fitted({ where, name, message, frames: framesOf(stack), route: routeOf(currentPlace().path).pattern, release: APP_VERSION.replace(/[^\w.-]/g, '-').slice(0, 64) || 'dev', trail: trail() }));
}

function framesOf(stack: string): string[] {
  return stack.split('\n').filter((line) => FRAME.test(line));
}

function fitted(report: { readonly where: Where; readonly name: string; readonly message: string; readonly frames: readonly string[]; readonly route: string; readonly release: string; readonly trail: readonly TrailStep[] }): unknown {
  const { frames, ...rest } = report;
  let message = rest.message;
  let kept = frames.length;
  const body = () => ({ ...rest, message, stack: frames.slice(0, kept).join('\n') });
  const fits = () => bytes.encode(JSON.stringify(body())).length <= REPORT_BYTES;
  while (kept > 0 && (body().stack.length > STACK_CHARS || !fits())) kept -= 1;
  while (!fits() && message !== '') message = message.slice(0, Math.floor(message.length / 2));
  return body();
}

/** An Error's own parts; a thrown value that is not one is named by its type only, never printed: it may be anything the page held. */
function partsOf(error: unknown): { readonly name: string; readonly message: string; readonly stack: string } {
  if (error instanceof Error) return { name: (error.name || 'Error').slice(0, 100), message: error.message.slice(0, 2_000), stack: error.stack ?? '' };
  return { name: 'NonError', message: `a ${error === null ? 'null' : typeof error} was thrown`, stack: new Error().stack ?? '' };
}

function noteTap(target: EventTarget | null): void {
  try {
    if (!(target instanceof Element)) return;
    const choice = target.closest(CHOICE);
    if (choice !== null) {
      noteStep({ kind: 'tap', target: choiceKind(choice) });
      return;
    }
    // A tap on a choice's label: the browser taps the choice itself next, which is noted above.
    const label = target.closest('label');
    if (label !== null && (label.control?.matches(CHOICE) === true || label.querySelector(CHOICE) !== null)) return;
    const tested = target.closest('[data-testid]')?.getAttribute('data-testid');
    const control = target.closest(CONTROL);
    if (tested !== null && tested !== undefined && tested !== '') {
      noteStep({ kind: 'tap', target: tested.slice(0, 64) });
      return;
    }
    if (control === null) return;
    const kind = control.getAttribute('role') ?? control.tagName.toLowerCase();
    if (routeOf(currentPlace().path).staff || control instanceof HTMLInputElement || control instanceof HTMLSelectElement) {
      noteStep({ kind: 'tap', target: kind });
      return;
    }
    const words = (control.getAttribute('aria-label') ?? control.textContent).replace(/\s+/g, ' ').trim().slice(0, LABEL_CHARS);
    noteStep({ kind: 'tap', target: words === '' ? kind : `${kind}: ${words}` });
  } catch {
  }
}

function choiceKind(choice: Element): string {
  if (choice instanceof HTMLInputElement) return choice.type;
  return choice.getAttribute('role') ?? choice.tagName.toLowerCase();
}
