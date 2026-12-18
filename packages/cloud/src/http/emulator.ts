import type { Hono } from 'hono';
import { cliName, type AnySeam, type EmulatorControls } from '@makan/contracts';
import type { Emulators } from '@makan/emulators';

/**
 * Test-only routes, for the seams that run on their emulator adapter (the
 * CLI's emulator target, `pnpm dev`, a `makan-cloud` with MAKAN_ENV local or
 * test, the Playwright run). Staging and production never mount them:
 * `buildCloud` refuses an emulator there.
 *
 *   POST /__emulator/:seam/arm   { scenario }   arm a seam scenario (`pos <feature> drill`)
 *   GET  /__emulator/:seam/:key                 the last thing the adapter observed for `key`,
 *                                               e.g. /__emulator/one-time-code/+60123456789 -> { to, channel, idempotencyKey, code }
 *   GET  /__emulator/online-payment/checkout/:railRef   the emulated gateway's hosted checkout page the
 *                                               ordering site sends a payer to: Pay, Pay by e-wallet, Decline or
 *                                               Cancel while it waits, then back to the page the payer came from
 *   POST /__emulator/online-payment/checkout/:railRef   { choice, back }  the payer's tap on that page
 */
export function mountEmulatorRoutes(app: Hono, set: Emulators, seams: readonly AnySeam[]): void {
  const byName = set as Readonly<Record<string, EmulatorControls<string, object>>>;
  const bySeam = new Map<string, EmulatorControls<string, object>>();
  for (const seam of seams) {
    const emulator = byName[seam.name];
    if (emulator !== undefined) bySeam.set(cliName(seam.name), emulator);
  }

  app.post('/__emulator/:seam/arm', async (c) => {
    const emulator = bySeam.get(c.req.param('seam'));
    if (!emulator) return c.json({ refused: `no emulator for the seam '${c.req.param('seam')}'` }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { scenario?: unknown };
    try {
      emulator.arm(String(body.scenario));
      return c.json({ armed: body.scenario });
    } catch (error) {
      return c.json({ refused: error instanceof Error ? error.message : String(error) }, 400);
    }
  });

  if (bySeam.has('online-payment')) mountEmulatedCheckout(app, set['online payment']);

  app.get('/__emulator/:seam/:key', (c) => {
    const emulator = bySeam.get(c.req.param('seam'));
    if (!emulator) return c.json({ refused: `no emulator for the seam '${c.req.param('seam')}'` }, 404);
    const observed = lastObserved(emulator, c.req.param('key'));
    return observed === undefined ? c.json({ refused: 'nothing observed for that key' }, 404) : c.json(observed);
  });
}

/** The last observation holding `key` as one of its values: a phone for the one-time code emulator. */
export function lastObserved(emulator: EmulatorControls<string, object>, key: string): object | undefined {
  return emulator.observed().findLast((entry) => Object.values(entry).includes(key));
}

const CHOICES = [
  { choice: 'card', label: 'Pay by card' },
  { choice: 'e-wallet', label: 'Pay by e-wallet' },
  { choice: 'declined', label: 'Decline' },
  { choice: 'cancelled', label: 'Cancel' },
] as const satisfies readonly { readonly choice: EmulatedChoice; readonly label: string }[];

type EmulatedChoice = Parameters<Emulators['online payment']['checkout']>[1];

const RAIL_REF = /^emu-order-\d{1,9}$/;

const LOCAL_PATH = /^\/(?![/\\])[^\p{Cc}\s\\]*$/u;

function backPathOf(asked: string | undefined, referer: string | undefined, here: string): string {
  if (asked !== undefined) return LOCAL_PATH.test(asked) ? asked : '/';
  if (referer === undefined) return '/';
  try {
    const from = new URL(referer);
    return from.host === new URL(here).host && from.pathname.startsWith('/') && !from.pathname.startsWith('//') ? `${from.pathname}${from.search}` : '/';
  } catch {
    return '/';
  }
}

const escaped = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${String(char.codePointAt(0))};`);

function mountEmulatedCheckout(app: Hono, payments: Emulators['online payment']): void {
  const find = (railRef: string) => (RAIL_REF.test(railRef) ? payments.state().payments.find((payment) => payment.railRef === railRef) : undefined);

  app.get('/__emulator/online-payment/checkout/:railRef', (c) => {
    const payment = find(c.req.param('railRef'));
    if (payment === undefined) return c.text('No such emulated checkout.', 404);
    const back = escaped(backPathOf(c.req.query('back'), c.req.header('referer'), c.req.url));
    const waiting = payment.stage.is === 'opened' || payment.stage.is === 'started' || payment.stage.is === 'failed';
    const amount = `RM${(payment.amount / 100).toFixed(2)}`;
    const body = waiting
      ? CHOICES.map(({ choice, label }) => `<form method="post"><input type="hidden" name="choice" value="${choice}"><input type="hidden" name="back" value="${back}"><button type="submit">${label}</button></form>`).join('')
      : `<p>The emulated payer already finished this checkout: ${escaped(payment.stage.is)}.</p><p><a href="${back}">Back to the order</a></p>`;
    return c.html(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Emulated checkout</title></head><body><h1>Emulated checkout</h1><p>${amount}, checkout ${escaped(payment.railRef)}. No money moves: this is the online payment emulator.</p>${body}</body></html>`);
  });

  app.post('/__emulator/online-payment/checkout/:railRef', async (c) => {
    const railRef = c.req.param('railRef');
    if (find(railRef) === undefined) return c.text('No such emulated checkout.', 404);
    const form = await c.req.parseBody();
    const picked = CHOICES.find(({ choice }) => choice === form['choice']);
    if (picked === undefined) return c.text('Pick Pay by card, Pay by e-wallet, Decline or Cancel.', 400);
    try {
      payments.checkout(railRef, picked.choice);
    } catch (error) {
      return c.text(error instanceof Error ? error.message : String(error), 409);
    }
    const back = typeof form['back'] === 'string' ? form['back'] : '/';
    return c.redirect(LOCAL_PATH.test(back) ? back : '/', 303);
  });
}
