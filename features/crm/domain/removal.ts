import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { minutesBetween, type EventId, type Instant, type RecordId, type StoredEvent } from '@makan/contracts';
import { memberRecord } from './records.ts';

/**
 * Removing members completely, before launch (one-off, Joel 2026-10-29): the
 * members a rule picks, every event that is theirs and every row naming them
 * go, not the erasure path (no identity key is kept; the phone may join again
 * fresh). This file decides what goes from the group's events; the store's
 * `purge` deletes it and rebuilds the projections (tools/removal runs both).
 *
 * An event is a removed member's when its payload's `memberId` is theirs, when
 * a member pass of theirs issued it, when it is the sign-up challenge they
 * joined by, or when it links them to a friend (`member referred`,
 * `referral qualified`, either side). A kept member who joined through a
 * removed member's invite stays a member with every voucher they hold, and is
 * no longer linked to anyone. A kept event that names a removed member some
 * other way (a voucher's `why`, a campaign run's page cursor) stays and is
 * listed in `stillNaming`, so the list shows it.
 */
export interface RemovalRule {
  /** Members who joined before this instant; null for none. */
  readonly joinedBefore: Instant | null;
  /** And members who joined through one of these source tags, whenever they joined. */
  readonly sources: readonly string[];
  /** And these members, by id. */
  readonly memberIds: readonly string[];
}

export interface MemberToRemove {
  readonly memberId: RecordId;
  readonly memberNumber: number | null;
  readonly joinedAt: Instant;
  readonly source: string;
  /** Which rule picked them. */
  readonly picked: 'named' | 'joined before' | 'source';
  /** The member's events, counted by kind. */
  readonly events: Readonly<Record<string, number>>;
  readonly vouchers: number;
  readonly cardClaims: number;
  readonly drawClaims: number;
  /** Kept members who joined through this member's invite: they stay, unlinked. */
  readonly friendsKept: readonly RecordId[];
}

export interface RemovalPlan {
  readonly members: readonly MemberToRemove[];
  /** Member ids the rule names that no member of the group holds. */
  readonly notFound: readonly string[];
  /** Every event that goes, in log order. */
  readonly eventIds: readonly EventId[];
  /** The member ids and the challenge ids they joined by: records with these ids, and any row naming one, go. */
  readonly ids: readonly string[];
  readonly stillNaming: readonly { readonly eventId: EventId; readonly kind: string; readonly names: RecordId }[];
  /** The highest member number of a removed member and of a kept one: when the first is higher, numbers above the second are given again. */
  readonly numbers: { readonly highestRemoved: number | null; readonly highestKept: number | null };
  /** sha256 of the member ids, event ids and ids: `remove` deletes only when the plan it makes under the lock has this checksum. */
  readonly checksum: string;
}

type Loose = Readonly<Record<string, unknown>>;
const field = (event: StoredEvent, name: string): string | undefined => {
  const value = (event.payload as Loose)[name];
  return typeof value === 'string' ? value : undefined;
};
const LINKS = new Set(['member referred', 'referral qualified']);
/** Every string anywhere inside a payload or an actor. */
const stringsOf = (value: unknown, into = new Set<string>()): Set<string> => {
  if (typeof value === 'string') into.add(value);
  else if (Array.isArray(value)) for (const item of value) stringsOf(item, into);
  else if (typeof value === 'object' && value !== null) for (const item of Object.values(value)) stringsOf(item, into);
  return into;
};

function planMemberRemoval(events: readonly StoredEvent[], rule: RemovalRule): RemovalPlan {
  const joins = events.filter((event) => event.kind === 'member joined');
  const numbers = new Map<string, number>();
  for (const event of events) {
    const number = (event.payload as Loose)['memberNumber'];
    const memberId = field(event, 'memberId');
    if ((event.kind === 'member joined' || event.kind === 'member numbered') && memberId !== undefined && typeof number === 'number') numbers.set(memberId, number);
  }
  const picked = new Map<string, { join: StoredEvent; picked: MemberToRemove['picked'] }>();
  for (const join of joins) {
    const source = field(join, 'source') ?? '';
    const memberId = field(join, 'memberId') ?? '';
    const rulePicked = rule.memberIds.includes(memberId)
      ? 'named'
      : rule.joinedBefore !== null && minutesBetween(join.eventTime, rule.joinedBefore) > 0
        ? 'joined before'
        : rule.sources.includes(source)
          ? 'source'
          : null;
    if (rulePicked !== null) picked.set(memberId, { join, picked: rulePicked });
  }
  const challenges = new Set([...picked.values()].map(({ join }) => field(join, 'challengeId')));
  const removed = (id: string | undefined) => id !== undefined && picked.has(id);

  const ownerOf = (event: StoredEvent): string | undefined => {
    const actor = event.actor as Loose;
    if (actor['kind'] === 'member' && removed(actor['memberId'] as string)) return actor['memberId'] as string;
    if (LINKS.has(event.kind)) return [field(event, 'inviterId'), field(event, 'memberId'), field(event, 'friendId')].find(removed);
    const memberId = field(event, 'memberId');
    if (removed(memberId)) return memberId;
    const challengeId = field(event, 'challengeId');
    if (challengeId !== undefined && challenges.has(challengeId)) return [...picked.entries()].find(([, { join }]) => field(join, 'challengeId') === challengeId)?.[0];
    return undefined;
  };

  const eventsOf = new Map<string, StoredEvent[]>([...picked.keys()].map((id) => [id, []]));
  const friendsKept = new Map<string, RecordId[]>();
  const eventIds: EventId[] = [];
  const stillNaming: { eventId: EventId; kind: string; names: RecordId }[] = [];
  for (const event of events) {
    const owner = ownerOf(event);
    if (owner !== undefined) {
      eventsOf.get(owner)?.push(event);
      eventIds.push(event.eventId);
      const friend = field(event, 'memberId');
      if (event.kind === 'member referred' && owner === field(event, 'inviterId') && friend !== undefined && !removed(friend)) friendsKept.set(owner, [...(friendsKept.get(owner) ?? []), friend as RecordId]);
      continue;
    }
    const held = stringsOf([event.payload, event.actor]);
    const names = [...picked.keys()].find((id) => held.has(id));
    if (names !== undefined) stillNaming.push({ eventId: event.eventId, kind: event.kind, names: names as RecordId });
  }

  const members = [...picked.entries()].map(([memberId, { join, picked: rulePicked }]): MemberToRemove => {
    const own = eventsOf.get(memberId) ?? [];
    const count = (kind: string) => own.filter((event) => event.kind === kind).length;
    return {
      memberId: memberId as RecordId,
      memberNumber: numbers.get(memberId) ?? null,
      joinedAt: join.eventTime,
      source: field(join, 'source') ?? '',
      picked: rulePicked,
      events: Object.fromEntries([...new Set(own.map((event) => event.kind))].sort().map((kind) => [kind, count(kind)])),
      vouchers: count('voucher issued'),
      cardClaims: count('card claimed'),
      drawClaims: count('draw claimed'),
      friendsKept: friendsKept.get(memberId) ?? [],
    };
  });
  const ids = [...picked.keys(), ...[...challenges].filter((id): id is string => id !== undefined)].sort();
  const highest = (keep: boolean) => {
    const held = [...numbers.entries()].filter(([id]) => picked.has(id) !== keep).map(([, number]) => number);
    return held.length === 0 ? null : Math.max(...held);
  };
  const checksum = bytesToHex(sha256(utf8ToBytes([members.map((member) => member.memberId).sort(), [...eventIds].sort(), ids].map((part) => part.join(',')).join('|'))));
  const notFound = rule.memberIds.filter((id) => !picked.has(id));
  return { members, notFound, eventIds, ids, stillNaming, numbers: { highestRemoved: highest(false), highestKept: highest(true) }, checksum };
}

/** What tools/removal needs of crm: the plan, and the record whose phone the list shows masked. */
export const memberRemoval = { plan: planMemberRemoval, identity: memberRecord } as const;
