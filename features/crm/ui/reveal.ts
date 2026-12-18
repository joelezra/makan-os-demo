import { useCallback, useEffect, useRef, useState } from 'react';
import { command, newCommandId, toSignIn, type WireOutcome } from '@makan/command-center/kit';
import { MAX_REVEAL } from '../domain/values.ts';

/**
 * Members' gender, year of birth and birthday month, for a manager
 * only: the cloud answers them on `reveal member details`, whose event is the
 * PDPA trail of who saw whose (the log holds the ids, never a value). A
 * cashier's reveal is not allowed; the page never asks for one.
 */
export interface Details {
  readonly gender: string | null;
  readonly yearOfBirth: number | null;
  readonly birthMonth: number | null;
}

type Revealed = ReadonlyMap<string, Details>;

/** The members' details on an accepted reveal's answer, by member id; anything else of the answer is an error the caller shows. */
function revealedOf(outcome: WireOutcome): { readonly details: Revealed } {
  if (outcome.outcome !== 'accepted') throw new Error(`reveal member details answered '${outcome.outcome}'`);
  const rows = (outcome.revealed ?? []) as readonly (Details & { readonly memberId: string })[];
  return { details: new Map(rows.map(({ memberId, ...details }) => [memberId, details])) };
}

/**
 * The details of the members on screen, revealed once per page view: an id
 * is asked for the first time it is shown, never again while the page stays
 * open (the 5 s re-read, a re-render, a filter or a search reveal nothing
 * new). An id whose reveal failed is in `failed` and asked again on the next
 * re-read (a new `memberIds`). Off (`enabled` false) for staff who may not
 * reveal: nothing is asked.
 */
export function useShownDetails(groupId: string, enabled: boolean, memberIds: readonly string[]): { readonly details: Revealed; readonly failed: ReadonlySet<string> } {
  const asked = useRef(new Set<string>());
  const [details, setDetails] = useState<Revealed>(new Map());
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!enabled) return;
    const fresh = memberIds.filter((id) => !asked.current.has(id));
    if (fresh.length === 0) return;
    for (const id of fresh) asked.current.add(id);
    setFailed((before) => new Set([...before].filter((id) => !fresh.includes(id))));
    void (async () => {
      for (let at = 0; at < fresh.length; at += MAX_REVEAL) {
        const ids = fresh.slice(at, at + MAX_REVEAL);
        try {
          const outcome = await command(groupId, 'crm', 'reveal-member-details', { purpose: 'page', memberIds: ids }, newCommandId());
          if (outcome.outcome === 'unauthenticated') {
            toSignIn();
            return;
          }
          const { details: page } = revealedOf(outcome);
          setDetails((before) => new Map([...before, ...page]));
        } catch {
          for (const id of ids) asked.current.delete(id);
          setFailed((before) => new Set([...before, ...ids]));
        }
      }
    })();
  }, [groupId, enabled, memberIds]);
  return { details, failed };
}

/** What an export's file holds of a member beyond the list's row: the details, the full phone and the birthday's day. */
export interface Exported extends Details {
  readonly phone: string | null;
  readonly birthDay: number | null;
}

/**
 * What the members an export lists gave, for the file: `export members`
 * under one export id, a page of ids at a time (one `members exported` per
 * page; the last says so). `filter` narrows them on the server, so only
 * the members it lets through leave the cloud. A manager only: the cloud
 * refuses anyone else, and the page shows them no Export.
 */
export async function exportMembers(groupId: string, memberIds: readonly string[], filter: object): Promise<ReadonlyMap<string, Exported>> {
  const exportId = newCommandId();
  const all = new Map<string, Exported>();
  for (let at = 0; at < memberIds.length; at += MAX_REVEAL) {
    const ids = memberIds.slice(at, at + MAX_REVEAL);
    const last = at + MAX_REVEAL >= memberIds.length;
    const outcome = await command(groupId, 'crm', 'export-members', { memberIds: ids, filter, exportId, last }, newCommandId());
    if (outcome.outcome !== 'accepted') throw new Error(`export members answered '${outcome.outcome}'`);
    for (const { memberId, ...exported } of (outcome.revealed ?? []) as readonly (Exported & { readonly memberId: string })[]) all.set(memberId, exported);
  }
  return all;
}

/** Where one member's phone stands on the page: masked, being asked, shown (the full phone), failed, or found erased on the ask. */
export type PhoneState = { readonly kind: 'masked' } | { readonly kind: 'asking' } | { readonly kind: 'shown'; readonly phone: string } | { readonly kind: 'failed' } | { readonly kind: 'erased' };

const MASKED: PhoneState = { kind: 'masked' };

/**
 * One member's full phone, on a manager's ask: each `show` is one
 * `reveal member phone` (a new command id), whose event records who saw
 * whose; the cloud puts the phone on its accepted answer only. `hide` drops
 * the phone from page memory and records nothing, so showing it again asks
 * again. A member erased since the list loaded is refused, and reads erased.
 */
export function useShownPhones(groupId: string): { readonly phoneOf: (memberId: string) => PhoneState; readonly show: (memberId: string) => void; readonly hide: (memberId: string) => void } {
  const [phones, setPhones] = useState<ReadonlyMap<string, PhoneState>>(new Map());
  const put = useCallback((memberId: string, state: PhoneState) => {
    setPhones((before) => new Map(before).set(memberId, state));
  }, []);
  const show = useCallback(
    (memberId: string) => {
      put(memberId, { kind: 'asking' });
      void (async () => {
        try {
          const outcome = await command(groupId, 'crm', 'reveal-member-phone', { memberId }, newCommandId());
          if (outcome.outcome === 'unauthenticated') {
            toSignIn();
            return;
          }
          if (outcome.outcome === 'refused' && outcome.refusal === 'member erased') {
            put(memberId, { kind: 'erased' });
            return;
          }
          if (outcome.outcome !== 'accepted') throw new Error(`reveal member phone answered '${outcome.outcome}'`);
          const row = ((outcome.revealed ?? []) as readonly { readonly memberId: string; readonly phone: unknown }[]).find((revealed) => revealed.memberId === memberId);
          if (typeof row?.phone !== 'string') throw new Error('reveal member phone answered no phone');
          put(memberId, { kind: 'shown', phone: row.phone });
        } catch {
          put(memberId, { kind: 'failed' });
        }
      })();
    },
    [groupId, put],
  );
  const hide = useCallback(
    (memberId: string) => {
      put(memberId, MASKED);
    },
    [put],
  );
  return { phoneOf: (memberId) => phones.get(memberId) ?? MASKED, show, hide };
}
