import { Instant, maskPhone, type GroupId } from '@makan/contracts';
import type { Store } from '@makan/cloud';
import { memberRemoval, type RemovalPlan, type RemovalRule } from '../../../features/crm/domain/index.ts';

/**
 * The one-off removal of members before launch (Joel, 2026-10-29: members who
 * joined before 22 Oct, Malaysia time; the chief added the crowd-test
 * sign-ups the scale baseline left). `list` reads; `remove` deletes only when
 * the plan it makes under the group's lock has the checksum of the list Joel
 * approved, so it removes exactly what he saw. What goes is crm's to say
 * (features/crm/domain/removal.ts); how it goes is the store's `purge`.
 */
export const DEFAULT_RULE: RemovalRule = { joinedBefore: Instant.parse('2026-10-22T00:00:00+08:00'), sources: ['crowd-test'], memberIds: [] };

export interface GroupList {
  readonly groupId: GroupId;
  readonly plan: RemovalPlan;
  /** Per member id, the last digits of the phone as the product masks it; null after an erasure. */
  readonly phones: ReadonlyMap<string, string | null>;
}

export type { RemovalRule };

export async function listGroup(store: Store, groupId: GroupId, rule: RemovalRule): Promise<GroupList> {
  const events = [];
  for (let after = '' as Parameters<Store['readGroup']>[1]; ; ) {
    const page = await store.readGroup(groupId, after, 1_000);
    if (page.events.length === 0) break;
    events.push(...page.events);
    after = page.next;
  }
  const plan = memberRemoval.plan(events, rule);
  const phones = new Map<string, string | null>();
  for (const member of plan.members) {
    const record = await store.records.get(memberRemoval.identity, groupId, member.memberId);
    phones.set(member.memberId, record === null ? null : maskPhone(record.phone).slice(-3));
  }
  return { groupId, plan, phones };
}

export class ChecksumMismatch extends Error {
  override readonly name = 'ChecksumMismatch';
}

/** Remove what the approved list named, or nothing: a plan with another checksum throws and the transaction rolls back. */
export function removeGroup(store: Store, groupId: GroupId, rule: RemovalRule, checksum: string): Promise<RemovalPlan> {
  return store.purge(groupId, (events) => {
    const plan = memberRemoval.plan(events, rule);
    if (plan.checksum !== checksum) throw new ChecksumMismatch(`group ${groupId}: the plan's checksum is ${plan.checksum}, not the approved ${checksum}; list again and get it approved`);
    return plan;
  });
}

export function listMarkdown(lists: readonly GroupList[], rule: RemovalRule): string {
  const lines = [
    `Rule: ${[
      ...(rule.memberIds.length > 0 ? [`the members ${rule.memberIds.join(', ')}`] : []),
      ...(rule.joinedBefore !== null ? [`joined before ${rule.joinedBefore}`] : []),
      ...(rule.sources.length > 0 ? [`source ${rule.sources.map((source) => `\`${source}\``).join(', ')}`] : []),
    ].join(', or ') || 'none'}.`,
    '',
  ];
  for (const { groupId, plan, phones } of lists) {
    lines.push(`## Group ${groupId}`, '', `Members to remove: ${String(plan.members.length)}. Events to delete: ${String(plan.eventIds.length)}. Checksum: \`${plan.checksum}\``, '');
    if (plan.members.length > 0) {
      lines.push('| Member number | Member id | Joined | Source | Picked by | Phone ends | Vouchers | Card claims | Draw claims | Kept friends unlinked | Events |', '|---|---|---|---|---|---|---|---|---|---|---|');
      for (const member of plan.members) {
        const events = Object.entries(member.events).map(([kind, n]) => `${kind} ${String(n)}`).join(', ');
        const phone = phones.get(member.memberId) ?? null;
        lines.push(`| ${member.memberNumber === null ? '-' : String(member.memberNumber)} | ${member.memberId} | ${member.joinedAt} | ${member.source} | ${member.picked} | ${phone === null ? '(erased)' : `...${phone}`} | ${String(member.vouchers)} | ${String(member.cardClaims)} | ${String(member.drawClaims)} | ${member.friendsKept.join(', ') || '-'} | ${events} |`);
      }
      lines.push('');
    }
    if (plan.notFound.length > 0) lines.push(`Named but not a member of this group: ${plan.notFound.join(', ')}.`, '');
    if (plan.stillNaming.length > 0) {
      lines.push('Kept events that still name a removed member (they stay; the id then names nobody):', '');
      for (const kept of plan.stillNaming) lines.push(`- ${kept.kind} ${kept.eventId} names ${kept.names}`);
      lines.push('');
    }
    const { highestRemoved, highestKept } = plan.numbers;
    if (highestRemoved !== null && (highestKept === null || highestRemoved > highestKept)) {
      lines.push(`Member numbers: the highest removed (${String(highestRemoved)}) is above the highest kept (${highestKept === null ? 'none' : String(highestKept)}); the next sign-ups get those numbers again.`, '');
    }
  }
  return `${lines.join('\n')}\n`;
}
