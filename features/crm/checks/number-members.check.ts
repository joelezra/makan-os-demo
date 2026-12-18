import { defineChecks, payloadOf, type CheckContext } from '@makan/cli/kit';
import { feature as crm } from '../domain/index.ts';

const PAGE = 500;

type Target = Pick<CheckContext<typeof crm>, 'run' | 'show'>;

/** Every member row, oldest first: the list is newest first, and `after` a member id pages to the members who joined before it. */
async function everyMember(t: Target): Promise<readonly Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  for (;;) {
    const after = rows.at(-1)?.['memberId'];
    const page = await t.show('members', { limit: PAGE, ...(typeof after === 'string' && { after }) });
    rows.push(...page);
    if (page.length < PAGE) return rows.reverse();
  }
}

/**
 * The one-time member number backfill (chief ruling, 2026-10-29): `number
 * member` for every member who joined before member numbers were given,
 * oldest first, so they take the numbers after the highest given, in the
 * order they joined. A numbered member is left alone, and one numbered by a
 * run alongside is refused `already numbered` and skipped, so a second run
 * numbers nobody. Answers the members it numbered, in order. Run against a
 * cloud through its check:
 *
 *   POS_SESSION=<staff session> POS_GROUP=<group> pnpm pos crm verify --cloud <url> --check 'number members'
 */
export async function numberMembers(t: Target): Promise<readonly { readonly memberId: string; readonly memberNumber: number }[]> {
  const numbered: { memberId: string; memberNumber: number }[] = [];
  for (const row of await everyMember(t)) {
    if (row['memberNumber'] !== null) continue;
    const memberId = String(row['memberId']);
    const answer = await t.run('number member', { memberId });
    if (answer.outcome === 'refused' && answer.refusal === 'already numbered') continue;
    numbered.push({ memberId, memberNumber: Number(payloadOf(answer, 'member numbered')['memberNumber']) });
  }
  return numbered;
}

export const numberMemberChecks = defineChecks(crm, (check) => [
  check('number members: every member who joined before member numbers has one after the backfill, and a second run numbers nobody', { writes: true }, async (t) => {
    await numberMembers(t);
    t.expect(await numberMembers(t)).toEqual([]);
    t.expect((await everyMember(t)).filter((row) => row['memberNumber'] === null)).toEqual([]);
  }),
]);
