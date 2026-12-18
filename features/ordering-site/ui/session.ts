import type { When } from './slots.ts';
import type { TrayDraft } from './tray.ts';

/** How the diner pays: the two the page offers. No pay at pickup. */
export const PAY_FAMILIES = ['card', 'qr'] as const;
export type PayFamily = (typeof PAY_FAMILIES)[number];

/**
 * The draft this phone holds, kept in its own storage so a reload (or the
 * way back from the checkout) finds it: the diner key the cloud minted once,
 * the draft and diner it names, and the tray as last sent at its revision.
 * The key is a bearer code: it never leaves this storage but for the
 * cloud's own command routes.
 */
export interface HeldDraft {
  readonly groupId: string;
  readonly outletId: string;
  readonly dinerKey: string;
  readonly draftId: string;
  readonly dinerId: string;
  readonly displayName: string;
  readonly when: When;
  readonly revision: number;
  readonly tray: TrayDraft;
  readonly family: PayFamily | null;
  readonly paymentId: string | null;
}

const KEY_PREFIX = 'makan.ordering-site.order.';

const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

function isWhen(value: unknown): value is When {
  if (typeof value !== 'object' || value === null) return false;
  const when = value as { readonly kind?: unknown; readonly slotStart?: unknown };
  return when.kind === 'asap' || (when.kind === 'slot' && isText(when.slotStart));
}

function isTray(value: unknown): value is TrayDraft {
  if (typeof value !== 'object' || value === null) return false;
  const tray = value as { readonly bowls?: unknown; readonly counted?: unknown };
  return Array.isArray(tray.bowls) && typeof tray.counted === 'object' && tray.counted !== null;
}

/** The draft held for `groupId`, or null when none is, or what is held is not one (an older page's, or edited by hand). */
export function readHeld(storage: Pick<Storage, 'getItem'>, groupId: string): HeldDraft | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(storage.getItem(KEY_PREFIX + groupId) ?? 'null');
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const held = parsed as Partial<Record<keyof HeldDraft, unknown>>;
  const ok =
    held.groupId === groupId &&
    isText(held.outletId) &&
    isText(held.dinerKey) &&
    isText(held.draftId) &&
    isText(held.dinerId) &&
    isText(held.displayName) &&
    isWhen(held.when) &&
    typeof held.revision === 'number' &&
    isTray(held.tray) &&
    (held.family === null || PAY_FAMILIES.some((family) => family === held.family)) &&
    (held.paymentId === null || isText(held.paymentId));
  return ok ? (parsed as HeldDraft) : null;
}

export function keepHeld(storage: Pick<Storage, 'setItem'>, held: HeldDraft): void {
  storage.setItem(KEY_PREFIX + held.groupId, JSON.stringify(held));
}

/** Forgets the draft once it is paid and shown, ended, or the diner starts another. */
export function forgetHeld(storage: Pick<Storage, 'removeItem'>, groupId: string): void {
  storage.removeItem(KEY_PREFIX + groupId);
}
