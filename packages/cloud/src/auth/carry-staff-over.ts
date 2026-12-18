import type { GroupId, IdMinter, Instant, Registry } from '@makan/contracts';
import type { GroupRuntime } from '../runtime/group-runtime.ts';
import type { Store } from '../store/store.ts';

/** The system actor the staff-roles migration acts as, named on every event it writes (staff-roles section 4). */
export const MIGRATION_PROCESS = 'migration';

/**
 * The second half of migration 16 (store/0016-owners-and-outlet-managers.sql),
 * run at every start: each account the migration marked is carried over by
 * the system actor `migration`, a manager (an owner since the SQL ran) as
 * `staff added` owner, a cashier as `staff added` cashier and `staff ended`
 * (fnb-pos docs/spec/staff-roles.md section 4, R12). The transaction that
 * appends its events clears its mark (Store.keepStaffAccounts), and the
 * command id is derived from the account, so two instances starting at once,
 * or a start that stops halfway and runs again, add nobody twice. An account
 * added since the migration is never marked, so one whose `add staff` has not
 * committed yet is left alone.
 */
export async function carryStaffOver(deps: { readonly store: Store; readonly runtime: Pick<GroupRuntime, 'execute'>; readonly registry: Registry; readonly ids: IdMinter; readonly clock: () => Instant }): Promise<void> {
  const staffList = deps.registry.staffAccounts();
  if (staffList === undefined) return;
  const opened = new Set<GroupId>();
  for (const account of await deps.store.staff.toCarryOver()) {
    if (account.role !== 'owner' && account.role !== 'cashier') throw new Error(`staff account ${account.staffId} is marked to carry over as a ${account.role}: the migration marks only its owners and cashiers`);
    if (!opened.has(account.groupId)) {
      await deps.store.groups.open(account.groupId, deps.clock());
      opened.add(account.groupId);
    }
    const carryOver = staffList.commands.carryOver.kind;
    const outcome = await deps.runtime.execute(account.groupId, { kind: 'system', process: MIGRATION_PROCESS }, {
      kind: carryOver,
      body: { staffId: account.staffId, roleBefore: account.role === 'owner' ? 'manager' : 'cashier' },
      commandId: deps.ids.derivedCommandId(carryOver, account.staffId),
    });
    if (outcome.outcome !== 'accepted') throw new Error(`carrying staff account ${account.staffId} over was answered ${outcome.outcome}${outcome.outcome === 'refused' ? `: ${outcome.refusal}` : ''}`);
  }
}
