import type { InputOf } from '@makan/contracts';
import type { DinerViewRow, feature } from '../domain/index.ts';
import type { HeldDraft, PayFamily } from './session.ts';
import type { When } from './slots.ts';
import type { DinerLinesInput, TrayDraft } from './tray.ts';

type Commands = (typeof feature)['commands'];

/** The commands the order page issues, all of them the diner's (by the diner key but `start online draft`, which mints it). */
export type OrderCommand = 'start online draft' | 'set diner lines' | 'end online draft' | 'tap sold-out menu item' | 'start share payment' | 'return from checkout';
type OrderInput<K extends OrderCommand> = InputOf<Commands[K]['command']>;
type OrderRefusal<K extends OrderCommand> = Commands[K]['refuses'][number];

/** What the cloud answered a command, as the page needs it: the events and minted codes of an accepted one, the refusal of a refused one, or no answer. */
export type OrderAnswer<K extends OrderCommand> =
  | { readonly outcome: 'accepted'; readonly events: readonly { readonly kind: string; readonly payload: unknown }[]; readonly minted?: readonly string[] }
  | { readonly outcome: 'refused'; readonly refusal: OrderRefusal<K> | (string & {}); readonly detail?: unknown }
  | { readonly outcome: 'rate limited' }
  | { readonly outcome: 'no answer' }
  | { readonly outcome: 'other' };

/**
 * The cloud as the order page reaches it: a command (with the diner key,
 * sent as the `dinerKey` field the cloud swaps for the diner it names), and
 * the diner's own `diner-view` row (null when it cannot be read).
 */
export interface OrderCloud {
  issue<K extends OrderCommand>(name: K, body: OrderInput<K>, commandId: string, dinerKey: string | null): Promise<OrderAnswer<K>>;
  dinerView(held: Pick<HeldDraft, 'dinerId' | 'dinerKey'>): Promise<DinerViewRow | null>;
}

/** What the page says when a step did not go: each a line of the page's strings (`problem`). */
export type Problem = 'closed' | 'slotFull' | 'slotGone' | 'soldOut' | 'underMinimum' | 'totalChanged' | 'declined' | 'ended' | 'busy' | 'noAnswer' | 'other';

const PROBLEM_OF: Readonly<Record<string, Problem>> = {
  'ordering closed': 'closed',
  'outlet not taking pickup': 'closed',
  'unknown outlet': 'closed',
  'pickup slot full': 'slotFull',
  'pickup slot not offered': 'slotGone',
  'sold out': 'soldOut',
  'not on the ordering site': 'soldOut',
  'bowl under minimum weight': 'underMinimum',
  'total changed': 'totalChanged',
  'online draft ended': 'ended',
  'unknown diner': 'ended',
};

function problemOf<K extends OrderCommand>(answer: Exclude<OrderAnswer<K>, { readonly outcome: 'accepted' }>): Problem {
  switch (answer.outcome) {
    case 'refused':
      return PROBLEM_OF[answer.refusal] ?? 'other';
    case 'rate limited':
      return 'busy';
    case 'no answer':
      return 'noAnswer';
    case 'other':
      return 'other';
  }
}

/** A step's answer: its value, or the problem the page says; a `total changed` refusal also carries the total the cloud priced, for the diner to see and pay. */
export type Step<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly problem: Problem; readonly total?: number };

const failed = (problem: Problem): { readonly ok: false; readonly problem: Problem } => ({ ok: false, problem });

function totalOf(detail: unknown): number | undefined {
  const total = typeof detail === 'object' && detail !== null ? (detail as { readonly total?: unknown }).total : undefined;
  return typeof total === 'number' && Number.isSafeInteger(total) && total >= 0 ? total : undefined;
}

function payloadOf(answer: { readonly events: readonly { readonly kind: string; readonly payload: unknown }[] }, kind: string): Readonly<Record<string, unknown>> | undefined {
  const payload = answer.events.find((event) => event.kind === kind)?.payload;
  return typeof payload === 'object' && payload !== null ? (payload as Readonly<Record<string, unknown>>) : undefined;
}

export interface Start {
  readonly groupId: string;
  readonly outletId: string;
  readonly when: When;
  readonly displayName: string;
  readonly tray: TrayDraft;
}

/** Starts the personal pickup draft: the answer's minted code is the diner key, its `online draft started` the draft and its host diner. */
export async function startDraft(cloud: OrderCloud, start: Start, commandId: string): Promise<Step<HeldDraft>> {
  const answer = await cloud.issue('start online draft', { outletId: start.outletId, fulfilment: 'pickup', when: start.when, displayName: start.displayName, entry: { kind: 'direct', campaignId: null } }, commandId, null);
  if (answer.outcome !== 'accepted') return failed(problemOf(answer));
  const started = payloadOf(answer, 'online draft started');
  const dinerKey = answer.minted?.[0];
  const draftId = started?.['draftId'];
  const dinerId = started?.['hostDinerId'];
  if (dinerKey === undefined || typeof draftId !== 'string' || typeof dinerId !== 'string') return failed('other');
  return { ok: true, value: { groupId: start.groupId, outletId: start.outletId, dinerKey, draftId, dinerId, displayName: start.displayName, when: start.when, revision: 0, tray: start.tray, family: null, paymentId: null } };
}

/** What the cloud would take for the saved lines now, automatic offers taken off: the total and the offers' sum, in sen. */
export interface Quote {
  readonly total: number;
  readonly offers: number;
}

/** What a locked draft asks of this diner when the page comes back to it (a reload, the return from the checkout): their share as locked, offers already taken off; null before the lock. */
export function lockedQuoteOf(view: DinerViewRow | null): Quote | null {
  return view?.share == null ? null : { total: view.share.amount, offers: 0 };
}

function quoteOf(saved: Readonly<Record<string, unknown>> | undefined): Quote | null {
  const quote = saved?.['quote'] as { readonly totals?: { readonly collected?: unknown }; readonly discounts?: readonly { readonly amount?: unknown }[] } | null | undefined;
  const total = quote?.totals?.collected;
  if (typeof total !== 'number' || !Number.isSafeInteger(total) || total < 0) return null;
  const offers = (quote?.discounts ?? []).reduce((sum, discount) => sum + (typeof discount.amount === 'number' ? discount.amount : 0), 0);
  return { total, offers };
}

/**
 * Sends the tray as the diner's whole lines at the next revision, and hands
 * back the cloud's quote for them (null while a line still wants a choice).
 * A `stale lines` refusal (another tab of the same draft wrote since) reads
 * the diner's row for its revision and sends once more past it.
 */
export async function saveLines(cloud: OrderCloud, held: HeldDraft, tray: TrayDraft, lines: DinerLinesInput, newCommandId: () => string): Promise<Step<{ readonly held: HeldDraft; readonly quote: Quote | null }>> {
  const send = (revision: number) => cloud.issue('set diner lines', { revision, lines }, newCommandId(), held.dinerKey);
  let revision = held.revision + 1;
  let answer = await send(revision);
  if (answer.outcome === 'refused' && answer.refusal === 'stale lines') {
    const view = await cloud.dinerView(held);
    if (view === null) return failed('other');
    revision = view.revision + 1;
    answer = await send(revision);
  }
  if (answer.outcome !== 'accepted') return failed(problemOf(answer));
  return { ok: true, value: { held: { ...held, revision, tray }, quote: quoteOf(payloadOf(answer, 'diner lines set')) } };
}

/** Records that the diner tapped an item marked sold out: the demand the stock-out hid. Nothing on the page waits on it. */
export async function tapSoldOut(cloud: OrderCloud, held: HeldDraft, itemId: string, commandId: string): Promise<void> {
  await cloud.issue('tap sold-out menu item', { itemId }, commandId, held.dinerKey);
}

/** Prices the draft at the total the diner saw and starts its one share's payment; the answer's `share payment started` names the payment. */
export async function startPayment(cloud: OrderCloud, held: HeldDraft, family: PayFamily, seenTotal: number, commandId: string): Promise<Step<HeldDraft>> {
  const answer = await cloud.issue('start share payment', { family, seenTotal }, commandId, held.dinerKey);
  if (answer.outcome === 'refused' && answer.refusal === 'total changed') {
    const total = totalOf(answer.detail);
    return total === undefined ? failed('totalChanged') : { ok: false, problem: 'totalChanged', total };
  }
  if (answer.outcome !== 'accepted') return failed(problemOf(answer));
  const paymentId = payloadOf(answer, 'share payment started')?.['paymentId'];
  if (typeof paymentId !== 'string') return failed('other');
  return { ok: true, value: { ...held, family, paymentId } };
}

/** The page came back from the checkout: asks the cloud to ask the payment rail where the payment stands. */
export async function returnFromCheckout(cloud: OrderCloud, held: HeldDraft, commandId: string): Promise<void> {
  if (held.paymentId === null) return;
  await cloud.issue('return from checkout', { paymentId: held.paymentId }, commandId, held.dinerKey);
}

/** The host ends the draft unpaid, to start another. */
export async function endDraft(cloud: OrderCloud, held: HeldDraft, commandId: string): Promise<void> {
  await cloud.issue('end online draft', {}, commandId, held.dinerKey);
}

/**
 * Where the diner's row says the order stands, for the page: still being
 * built, its payment waiting for the checkout to open, the checkout to go
 * to, a checkout script the page cannot open, declined, refused because the
 * cloud takes no online payment yet, paid (with its call number and ready
 * time), or ended.
 */
export type Stage =
  | { readonly kind: 'building' }
  | { readonly kind: 'opening' }
  | { readonly kind: 'checkout'; readonly url: string }
  | { readonly kind: 'script' }
  | { readonly kind: 'waiting' }
  | { readonly kind: 'declined' }
  | { readonly kind: 'online payment off' }
  | { readonly kind: 'paid'; readonly callNumber: number | null; readonly readyAt: string | null }
  | { readonly kind: 'ended' };

export function stageOf(view: DinerViewRow, paymentId: string | null): Stage {
  if (view.state === 'paid' || view.state === 'collected') return { kind: 'paid', callNumber: view.callNumber?.number ?? null, readyAt: view.due?.at ?? null };
  if (view.state === 'ended') return { kind: 'ended' };
  if (view.state === 'open') return { kind: 'building' };
  const payment = paymentId === null ? view.payments.at(-1) : view.payments.find((one) => one.paymentId === paymentId);
  if (payment === undefined) return { kind: 'building' };
  switch (payment.state) {
    case 'started':
      return { kind: 'opening' };
    case 'opened':
      if (payment.checkout === null) return { kind: 'opening' };
      return payment.checkout.kind === 'hosted' ? { kind: 'checkout', url: payment.checkout.url } : { kind: 'script' };
    case 'declined':
      return payment.declinedBecause === 'online payment off' ? { kind: 'online payment off' } : { kind: 'declined' };
    case 'released':
      return { kind: 'declined' };
    case 'held':
    case 'captured':
      return { kind: 'waiting' };
  }
}

/** Reads the diner's row until `done` says its stage is settled, at most `tries` times `pause` apart; the last stage read, or null when no read answered. */
export async function waitForStage(cloud: OrderCloud, held: HeldDraft, done: (stage: Stage) => boolean, pause: () => Promise<void>, tries: number): Promise<Stage | null> {
  let last: Stage | null = null;
  for (let attempt = 0; attempt < tries; attempt += 1) {
    const view = await cloud.dinerView(held);
    if (view !== null) {
      last = stageOf(view, held.paymentId);
      if (done(last)) return last;
    }
    await pause();
  }
  return last;
}

/** Where the page is, as the checkout link needs it to come back. */
export interface Here {
  readonly href: string;
  readonly origin: string;
  readonly pathname: string;
  readonly search: string;
}

/**
 * The checkout link the diner is sent to. Our own emulated checkout gets a
 * `back` part naming this page, so it can return the diner here; a payment
 * provider's link on another origin is left exactly as it came, since it may
 * be signed.
 */
export function checkoutLinkOf(checkout: string, here: Here): string {
  if (new URL(checkout, here.href).origin !== here.origin) return checkout;
  return `${checkout}${checkout.includes('?') ? '&' : '?'}back=${encodeURIComponent(`${here.pathname}${here.search}`)}`;
}
