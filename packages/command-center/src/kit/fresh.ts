import { useMemo } from 'react';
import { command, newCommandId, type Shown, type WireOutcome } from './api.ts';

/** What a page makes of the rows it read just now: the command's body, or why it does not send (its own words or value). */
export type FromFresh<Body, Stop> = { readonly send: Body } | { readonly stop: Stop };

/** A fresh send's answer: the command's, the read's when it gave no rows (signed out, not allowed), or the page's stop. */
export type FreshAnswer<Stop> = Exclude<WireOutcome, { readonly outcome: 'rows' }> | { readonly outcome: 'stopped'; readonly stop: Stop };

/**
 * Sends one command that overwrites one object: `read` gets the rows as they
 * are now and `build` makes the body from them, or stops. Every call reads,
 * builds and sends under a new command id, so nothing it sends is older than
 * that read, and a tap after a lost answer is a new write, never answered as
 * the lost one. Not covered: a save by someone else that lands between this
 * read and this send, and a send that timed out and lands late; only a
 * version the cloud checks on the command closes those.
 */
export type FreshSend = <Row, Body, Stop>(read: () => Promise<Shown<Row>>, build: (rows: readonly Row[]) => FromFresh<Body, Stop>) => Promise<FreshAnswer<Stop>>;

/**
 * The one way a page sends a command whose body is a whole object built from
 * a row it shows (a menu item, the CRM settings): it reads the row again just
 * before sending, so a change made since the page loaded (another tab, the
 * CLI) is sent back as it stands, never undone.
 */
export function freshSend(groupId: string, feature: string, name: string): FreshSend {
  return async (read, build) => {
    const shown = await read();
    if (shown.outcome !== 'rows') return shown;
    const built = build(shown.rows);
    if ('stop' in built) return { outcome: 'stopped', stop: built.stop };
    const answer = await command(groupId, feature, name, built.send, newCommandId());
    if (answer.outcome === 'rows') throw new Error(`${feature} ${name} answered rows, not a command's outcome`);
    return answer;
  };
}

/** A page's `freshSend` for one command, kept across its renders. */
export function useFreshSend(groupId: string, feature: string, name: string): FreshSend {
  return useMemo(() => freshSend(groupId, feature, name), [groupId, feature, name]);
}
