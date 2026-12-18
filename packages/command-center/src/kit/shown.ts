import { useId } from 'react';
import { QueryClient, notifyManager, useQuery } from '@tanstack/react-query';
import type { AnyFeature } from '@makan/contracts';
import { SignedOut, rowsOf, watchStaffSession, type CallerAs, type ProjectionName, type Reader, type ShowQuery, type ShownRow, type StaffSession } from './api.ts';

/** What a read shows: `reading` before its first answer and while a failed one is read again, `rows`, `signed out` (unauthenticated or not allowed), or `failed`. */
export type ShownState = 'reading' | 'rows' | 'signed out' | 'failed';

export interface ShownRead<Row> {
  readonly state: ShownState;
  /** The rows of the last answer that had rows: kept while read again and when a read again fails; none while signed out. */
  readonly rows: readonly Row[];
  /** Read again now; nothing while signed out. */
  readonly reread: () => void;
}

export interface ShownOptions {
  /** Read again every this many milliseconds while the page is in view. */
  readonly every?: number;
  /** Who reads when it is not the page's staff session: a member's pass, a crew pass, a bound station, or a supplier contact's pass. Part of the read's key. */
  readonly as?: CallerAs;
}

/**
 * The kit's one query client: every page's reads, so the issuer finds the
 * ones an accepted issue rereads. Mounted here, as a provider would mount it,
 * so it hears focus and the network come back. A read gone is dropped at
 * once (`gcTime: 0`): each read is its page's own. A staff session that
 * ends, or turns into another person's, empties every read (cancelled, then
 * reset to no rows and read again), so no row one person read is held for
 * the next, whether or not its page is still mounted.
 */
export const shownClient = new QueryClient({
  defaultOptions: { queries: { retry: false, networkMode: 'always', gcTime: 0 } },
});
shownClient.mount();

const whose = (session: StaffSession): string | null => (session.state === 'signed in' ? `${session.staff.groupId} ${session.staff.staffId}` : null);
let signedInAs: string | null = null;

watchStaffSession((now) => {
  const next = whose(now);
  if (signedInAs !== null && next !== signedInAs) {
    void shownClient.cancelQueries();
    void shownClient.resetQueries({ predicate: (query) => !signedOut(query) });
  }
  signedInAs = next;
});

notifyManager.setScheduler(queueMicrotask);

/** The start of every read's key of one projection in one group: what an issue rereads (issuer.ts). */
export const projectionKey = (feature: string, groupId: string, projection: string): readonly unknown[] => ['show', feature, groupId, projection];

const NONE: readonly never[] = [];

export const signedOut = (query: { readonly state: { readonly error: unknown } }): boolean => query.state.error instanceof SignedOut;

/**
 * How a page reads a projection: `useShown(reads, groupId, projection, query?, { every? })`
 * gives `{ state, rows, reread }`, with TanStack Query inside the kit (D-083);
 * pages never import it, and need no provider around them.
 *
 * A read is one mounted useShown: its key is the feature, the group, the
 * projection, the query and the read itself, so a new key starts again at
 * `reading`, and an answer to an older key never shows (members.tsx:809 drew
 * member A's late vouchers on member B). A read sets nothing once its page
 * has gone. It is read again on `reread`, every `every` ms while the page is
 * in view (none while hidden, one on showing), on focus, and after an
 * accepted issue that rereads its projection (issuer.ts). A read again keeps
 * the rows it had: one that fails shows `failed` with them (revoke.tsx read
 * again after an accepted withdraw and said the withdraw failed). A failed
 * read is read again the same ways. A signed-out read is never read again:
 * it leaves only by a new key.
 *
 * Each call retries itself (api.ts `retrying`, RETRY_FOR_MS), so the query
 * retries nothing (`retry: false`) and runs whatever the browser says of the
 * network (`networkMode: 'always'`).
 */
export function useShown<F extends AnyFeature, P extends ProjectionName<F>>(reads: Reader<F>, groupId: string, projection: P, query?: ShowQuery, options: ShownOptions = {}): ShownRead<ShownRow<F, P>> {
  const read = useId();
  const { every, as } = options;
  const shown = useQuery(
    {
      queryKey: [...projectionKey(reads.feature, groupId, projection), read, query ?? {}, as ?? {}],
      queryFn: async () => rowsOf(await reads.show(groupId, projection, query, as)),
      refetchInterval: (held) => (signedOut(held) ? false : (every ?? false)),
      refetchOnWindowFocus: (held) => !signedOut(held),
      refetchOnReconnect: (held) => !signedOut(held),
    },
    shownClient,
  );
  const out = shown.error instanceof SignedOut;
  const state: ShownState = shown.status === 'success' ? 'rows' : shown.status === 'pending' ? 'reading' : out ? 'signed out' : shown.fetchStatus === 'fetching' ? 'reading' : 'failed';
  return {
    state,
    rows: out ? NONE : (shown.data ?? NONE),
    reread: () => {
      if (!out) void shown.refetch();
    },
  };
}
