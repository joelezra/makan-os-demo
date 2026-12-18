import { useCallback, useEffect, useState } from 'react';
import { SignedOut, Unanswered, command, currentStaff, marketFormat, newCommandId, reader, rowsOf, sayNoAnswer, toSignIn, type MarketFormat, type ProjectionName, type ShownRow, type SignedIn } from '@makan/command-center/kit';
import { marketOf } from '@makan/contracts/client';
import type { feature as organisationFeature } from '../../organisation/domain/index.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import type { feature } from '../domain/index.ts';
import { MOST_CHARS, SOURCE_SYSTEMS, typedText } from '../domain/values.ts';
import { t, type Detail, type Refusal, type SourceSystem } from './strings.ts';

/**
 * What the WMS pages share: reading the lists, issuing a set-up command with
 * what its answer means for the page, and the group's market for dates and
 * counts.
 */
export const FEATURE = 'wms';

export const wms = reader<typeof feature>(FEATURE);
export const organisation = reader<typeof organisationFeature>(ORGANISATION.feature);

/** A WMS projection's row, as the manifest declares it. */
export type WmsRow<P extends ProjectionName<typeof feature>> = ShownRow<typeof feature, P>;

/** Rows a page reads at a time; a list is read page by page until a page comes back short. */
const PAGE = 500;

/** Every row of a list keyed by an id field of its row (stock items, suppliers, stock locations), read page by page. */
export async function everyRow<P extends 'stock-items' | 'suppliers' | 'stock-locations'>(groupId: string, projection: P, keyOf: (row: WmsRow<P>) => string): Promise<readonly WmsRow<P>[]> {
  const all: WmsRow<P>[] = [];
  for (;;) {
    const last = all.at(-1);
    const page = rowsOf(await wms.show(groupId, projection, { limit: PAGE, after: last === undefined ? undefined : keyOf(last) }));
    all.push(...page);
    if (page.length < PAGE) return all;
  }
}

/** What a command came to, as a page shows it: done, refused (its words, and the refusal and detail so a page can put them by a field), or failed. */
export type Issued = { readonly kind: 'done' } | { readonly kind: 'refused'; readonly refusal: Refusal; readonly detail: Detail; readonly words: string } | { readonly kind: 'failed'; readonly words: string };

const isRefusal = (refusal: string): refusal is Refusal => refusal in t.refused;

const unansweredCommandIds = new Map<string, string>();

/**
 * Issues one of WMS's commands (its route name, `add-stock-item`); a signed-out answer goes to sign-in. A command sent
 * again with the same body after it got no answer goes under the same command id, so a press that the cloud recorded
 * but whose answer was lost (the kit stops resending after a minute) is answered as the same command, not recorded twice.
 */
export async function issue(groupId: string, name: string, body: unknown): Promise<Issued> {
  const sent = JSON.stringify([groupId, name, body]);
  const commandId = unansweredCommandIds.get(sent) ?? newCommandId();
  try {
    const outcome = await command(groupId, FEATURE, name, body, commandId);
    unansweredCommandIds.delete(sent);
    if (outcome.outcome === 'unauthenticated' || outcome.outcome === 'not allowed') {
      toSignIn();
      return { kind: 'failed', words: t.common.failed };
    }
    if (outcome.outcome === 'accepted') return { kind: 'done' };
    if (outcome.outcome === 'refused' && isRefusal(outcome.refusal)) {
      const detail = outcome.detail ?? {};
      return { kind: 'refused', refusal: outcome.refusal, detail, words: t.refused[outcome.refusal](detail) };
    }
    return { kind: 'failed', words: t.common.failed };
  } catch (error) {
    if (!(error instanceof Unanswered)) return { kind: 'failed', words: t.common.failed };
    unansweredCommandIds.set(sent, commandId);
    return { kind: 'failed', words: sayNoAnswer(error) };
  }
}

/** Who is signed in and the group's market, as every WMS page needs them. */
export interface Group {
  readonly staff: SignedIn;
  readonly format: MarketFormat;
}

/**
 * Loads what a page shows (`read`, a function made once, outside the page)
 * with who is signed in and the group's market: `loaded` is undefined while it loads and null when it failed (`failure`
 * says why); `reload` reads it again after a change.
 */
export function useLoaded<T>(groupId: string, read: (groupId: string) => Promise<T>): { readonly group: Group | null; readonly loaded: T | null | undefined; readonly failure: string | undefined; readonly reload: () => Promise<void> } {
  const [group, setGroup] = useState<Group | null>(null);
  const [loaded, setLoaded] = useState<T | null>();
  const [failure, setFailure] = useState<string>();

  const reload = useCallback(async () => {
    try {
      const [staff, market, data] = await Promise.all([currentStaff(), organisation.show(groupId, ORGANISATION.market).then(rowsOf), read(groupId)]);
      if (staff === null) throw new SignedOut();
      setGroup({ staff, format: marketFormat(marketOf(market[0]?.market)) });
      setLoaded(data);
      setFailure(undefined);
    } catch (error) {
      if (error instanceof SignedOut) {
        toSignIn();
        return;
      }
      setLoaded(null);
      setFailure(error instanceof Unanswered ? sayNoAnswer(error) : t.common.loadFailed);
    }
  }, [groupId, read]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { group, loaded, failure, reload };
}

/** A code as `add stock item` and `add supplier` take it (ItemCode and SupplierCode in the domain): letters and digits, with dots, dashes and underscores after the first, up to MOST_CHARS.code. */
export const isCode = (code: string): boolean => code.length <= MOST_CHARS.code && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(code);

/** The longest each field takes (the domain's MOST_CHARS): a page stops the typing there. */
export const LONGEST = MOST_CHARS;

/** The codes typed in each other system's box, as they start: what the item or supplier holds, or empty. */
export const sourceIdsTyped = (held: Readonly<Partial<Record<SourceSystem, string>>> | undefined): Record<SourceSystem, string> =>
  Object.fromEntries(SOURCE_SYSTEMS.map((system) => [system, held?.[system] ?? ''])) as Record<SourceSystem, string>;

/** The source ids as the commands take them, from the codes typed: a system whose box is empty has none. */
export const sourceIdsOf = (typed: Readonly<Record<SourceSystem, string>>): Partial<Record<SourceSystem, string>> =>
  Object.fromEntries(SOURCE_SYSTEMS.flatMap((system) => (typedText(typed[system]) === '' ? [] : [[system, typedText(typed[system])]])));

/**
 * The source ids as a change takes them (decision D-050): only the systems
 * whose box the owner changed from what the form opened with, an emptied box
 * as null to clear it. A system the owner did not touch is left out, so an id
 * an import set after the form opened is kept.
 */
export const sourceIdChanges = (held: Readonly<Partial<Record<SourceSystem, string>>>, typed: Readonly<Record<SourceSystem, string>>): Partial<Record<SourceSystem, string | null>> =>
  Object.fromEntries(SOURCE_SYSTEMS.flatMap((system) => {
    const given = typedText(typed[system]);
    if (given === (held[system] ?? '')) return [];
    return [[system, given === '' ? null : given]];
  }));

/** The list with the ones still in use first, then the ended ones, each part by name. */
export function inUseFirst<R extends { readonly name: string; readonly endedAt: string | null }>(rows: readonly R[]): readonly R[] {
  return [...rows].sort((a, b) => Number(a.endedAt !== null) - Number(b.endedAt !== null) || a.name.localeCompare(b.name));
}
