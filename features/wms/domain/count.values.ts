/**
 * The group's count scopes until the owner sets them (wms.md 4.5): a setting
 * (J02), so each is a key the records keep and a name the owner may change.
 * Until then every count covers every item on the list.
 */
export const STARTING_COUNT_SCOPES = [{ countScopeId: 'every-item', name: 'Every item', covers: { kind: 'every stock item' } }] as const;

/** The most count scopes the group keeps. */
export const MOST_COUNT_SCOPES = 30;

/** The longest count scope name, and the longest reason a count is withdrawn for. */
export const MOST_COUNT_CHARS = { scopeName: 40, reason: 200 } as const;

/** Where a count stands: started and open for keying, finished into stock on hand, or withdrawn with nothing changed. */
export const COUNT_STATES = ['started', 'finished', 'withdrawn'] as const;
