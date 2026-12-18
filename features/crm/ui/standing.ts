/**
 * What this phone last drew of the member card, per group: the tier's name
 * and the pictures (the badge, the cashback and info icons), so a repeat
 * visit draws them at once while the page reads them again. Never the
 * cashback amount (money is never shown stale) and never a label (the page
 * takes every label from the language in use). Null on a first visit, where
 * storage is blocked, or for anything not in this shape; the page is correct
 * without it.
 */
export interface Remembered {
  readonly tierName: string;
  readonly badgeUrl: string | null;
  readonly cashbackIconUrl: string | null;
  readonly infoIconUrl: string | null;
  /** Whether the card showed the cashback's info button: a group with no cashback terms shows none. Kept before it was, it was shown. */
  readonly infoShown: boolean;
}

const key = (groupId: string) => `makan.member-standing.${groupId}`;

const isPicture = (value: unknown): value is string | null => value === null || typeof value === 'string';

function rememberedOf(value: unknown): Remembered | null {
  if (typeof value !== 'object' || value === null) return null;
  const { tierName, badgeUrl, cashbackIconUrl, infoIconUrl, infoShown } = value as Partial<Record<keyof Remembered, unknown>>;
  if (typeof tierName !== 'string' || !isPicture(badgeUrl) || !isPicture(cashbackIconUrl) || !isPicture(infoIconUrl)) return null;
  return { tierName, badgeUrl, cashbackIconUrl, infoIconUrl, infoShown: infoShown !== false };
}

export function rememberedStanding(groupId: string): Remembered | null {
  try {
    const kept = localStorage.getItem(key(groupId));
    return kept === null ? null : rememberedOf(JSON.parse(kept));
  } catch {
    return null;
  }
}

export function rememberStanding(groupId: string, remembered: Remembered): void {
  try {
    localStorage.setItem(key(groupId), JSON.stringify(remembered));
  } catch {
    return;
  }
}

/** Sign out forgets it with the pass: the next person on this phone never sees it. */
export function forgetStanding(groupId: string): void {
  try {
    localStorage.removeItem(key(groupId));
  } catch {
    return;
  }
}
