import { APP_VERSION, locale, type SignedIn } from '@makan/command-center/kit';
import type { Market } from '@makan/contracts/client';
import { FEEDBACK_LIMITS, STEP_ROLES, cleanPath, scrub } from '../domain/values.ts';

/**
 * What the toolkit records while a tester uses the app, from the moment it
 * loads: the last steps (navigations, clicks on a button or a link by its
 * accessible name, commands sent by name) and the problems of the last five
 * minutes (console errors, uncaught errors, failed requests). It never reads
 * a field's value; every text goes through `scrub`, and a click inside a
 * table row or a list item keeps its role and drops its words, since those
 * name people (a member's row, "Open Aina Rahman").
 */
type StepRole = (typeof STEP_ROLES)[number];

interface Step {
  readonly at: string;
  readonly kind: 'navigate' | 'click' | 'command';
  readonly label: string;
  readonly role: StepRole | null;
}

interface Problem {
  readonly at: string;
  readonly kind: 'console' | 'exception' | 'rejection' | 'request';
  readonly text: string;
  readonly status: number | null;
}

const PROBLEM_WINDOW_MS = 5 * 60_000;
const TOOLKIT = '[data-feedback-toolkit]';

const steps: Step[] = [];
const problems: { readonly ms: number; readonly problem: Problem }[] = [];
let started = false;

/** The browser's clock as an instant with its offset (`2026-10-19T10:00:00+08:00`), as the schema reads it. */
function instant(date: Date = new Date()): string {
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? '+' : '-';
  const pad = (n: number) => String(Math.floor(Math.abs(n))).padStart(2, '0');
  const local = new Date(date.getTime() + offset * 60_000).toISOString().slice(0, 19);
  return `${local}${sign}${pad(offset / 60)}:${pad(offset % 60)}`;
}

function step(kind: Step['kind'], label: string, role: StepRole | null): void {
  const words = scrub(label, FEEDBACK_LIMITS.label);
  if (words === '') return;
  const last = steps.at(-1);
  if (last !== undefined && last.kind === kind && last.label === words && last.role === role) return;
  steps.push({ at: instant(), kind, label: words, role });
  if (steps.length > FEEDBACK_LIMITS.steps) steps.splice(0, steps.length - FEEDBACK_LIMITS.steps);
}

function problem(kind: Problem['kind'], text: string, status: number | null = null): void {
  const words = scrub(text);
  if (words === '') return;
  problems.push({ ms: Date.now(), problem: { at: instant(), kind, text: words, status } });
  if (problems.length > FEEDBACK_LIMITS.problems * 2) problems.splice(0, problems.length - FEEDBACK_LIMITS.problems * 2);
}

const ROLE_OF: Readonly<Record<string, StepRole>> = { BUTTON: 'button', A: 'link', SUMMARY: 'button' };
const CLICKABLE = 'button, a[href], summary, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="option"], [role="checkbox"], [role="radio"], [role="switch"], input[type="checkbox"], input[type="radio"]';

function roleOf(element: Element): StepRole | null {
  const explicit = element.getAttribute('role');
  if (explicit !== null) return (STEP_ROLES as readonly string[]).includes(explicit) ? (explicit as StepRole) : null;
  if (element instanceof HTMLInputElement) return element.type === 'checkbox' ? 'checkbox' : 'radio';
  return ROLE_OF[element.tagName] ?? null;
}

/** An element's accessible name, roughly as a screen reader reads it: aria-label, aria-labelledby, a label, then its text. Never an input's value. */
function nameOf(element: Element): string {
  const label = element.getAttribute('aria-label');
  if (label !== null && label.trim() !== '') return label;
  const by = element.getAttribute('aria-labelledby');
  if (by !== null) return by.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
  if (element instanceof HTMLInputElement) return element.labels?.[0]?.textContent ?? '';
  return element.textContent;
}

function onClick(event: MouseEvent): void {
  const target = event.target instanceof Element ? event.target.closest(CLICKABLE) : null;
  if (target === null || target.closest(TOOLKIT) !== null) return;
  const role = roleOf(target);
  if (role === null) return;
  const inRecord = target.closest('tr, [role="row"], [role="dialog"] dl') !== null;
  step('click', inRecord ? `(${role} in a list)` : nameOf(target), role);
}

const API_PATH = /^\/api\/g\/[^/]+\/([^/]+)\/([^/]+)$/;

function onResource(entry: PerformanceResourceTiming): void {
  let url: URL;
  try {
    url = new URL(entry.name);
  } catch {
    return;
  }
  if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return;
  const command = API_PATH.exec(url.pathname);
  if (command !== null && command[2] !== 'show') step('command', `${command[1] ?? ''} ${command[2] ?? ''}`, null);
  // responseStatus is 0 for a request that got no answer; browsers without it report nothing here.
  if (!('responseStatus' in entry)) return;
  const status = entry.responseStatus;
  if (status >= 400 || status === 0) problem('request', url.pathname, status);
}

/** Starts recording, once per page: the toolkit calls it when it loads. */
export function startRecording(): void {
  if (started) return;
  started = true;
  step('navigate', cleanPath(location.pathname + location.search), null);
  for (const method of ['pushState', 'replaceState'] as const) {
    const original = history[method].bind(history);
    history[method] = (data: unknown, unused: string, url?: string | URL | null) => {
      original(data, unused, url);
      step('navigate', cleanPath(location.pathname + location.search), null);
    };
  }
  addEventListener('popstate', () => {
    step('navigate', cleanPath(location.pathname + location.search), null);
  });
  document.addEventListener('click', onClick, { capture: true });
  addEventListener('error', (event) => {
    problem('exception', event.message);
  });
  addEventListener('unhandledrejection', (event) => {
    const reason: unknown = event.reason;
    problem('rejection', reason instanceof Error ? `${reason.name}: ${reason.message}` : typeof reason === 'string' ? reason : 'a promise was rejected');
  });
  const original = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    original(...args);
    problem('console', args.map((arg) => (arg instanceof Error ? `${arg.name}: ${arg.message}` : typeof arg === 'string' ? arg : '')).join(' '));
  };
  if (typeof PerformanceObserver !== 'undefined') {
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) onResource(entry as PerformanceResourceTiming);
      }).observe({ type: 'resource', buffered: true });
    } catch {
      // A browser without resource timing records no requests.
    }
  }
}

/** The browser and system in a few words, from what the browser says of itself: for a person reading a bug. */
function browserName(): string {
  const agent = navigator.userAgent;
  const browser = /Edg\/(\d+)/.exec(agent)?.[1] !== undefined ? `Edge ${/Edg\/(\d+)/.exec(agent)?.[1] ?? ''}` : /Chrome\/(\d+)/.test(agent) ? `Chrome ${/Chrome\/(\d+)/.exec(agent)?.[1] ?? ''}` : /Firefox\/(\d+)/.test(agent) ? `Firefox ${/Firefox\/(\d+)/.exec(agent)?.[1] ?? ''}` : /Version\/(\d+).*Safari/.test(agent) ? `Safari ${/Version\/(\d+)/.exec(agent)?.[1] ?? ''}` : 'Browser';
  const system = /iPhone|iPad/.test(agent) ? 'iOS' : /Android/.test(agent) ? 'Android' : /Mac OS X/.test(agent) ? 'macOS' : /Windows/.test(agent) ? 'Windows' : /Linux/.test(agent) ? 'Linux' : 'unknown system';
  return `${browser} on ${system}`.replace(/[^0-9A-Za-z .()/_-]/g, '').slice(0, 60);
}

/** Everything an item carries besides the words and the media, read now. */
export function contextNow(staff: SignedIn, market: Market | null) {
  const since = Date.now() - PROBLEM_WINDOW_MS;
  return {
    path: cleanPath(location.pathname + location.search),
    at: instant(),
    language: locale(),
    market,
    appVersion: APP_VERSION.replace(/[^0-9A-Za-z.+_-]/g, '').slice(0, 40) || 'dev',
    environment: staff.environment,
    device: {
      browser: browserName(),
      touch: matchMedia('(pointer: coarse)').matches,
      width: Math.round(innerWidth),
      height: Math.round(innerHeight),
      pixelRatio: Math.min(8, Math.max(0.25, Math.round(devicePixelRatio * 100) / 100)),
    },
    steps: [...steps],
    problems: problems.filter((entry) => entry.ms >= since).slice(-FEEDBACK_LIMITS.problems).map((entry) => entry.problem),
  } as const;
}
