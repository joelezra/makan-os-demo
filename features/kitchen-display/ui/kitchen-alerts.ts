import type { AttentionLine, ShownRow, SlotProps } from '@makan/command-center/kit';
import { MENU } from '../../menu-catalogue/domain/values.ts';
import { ORDERING_SITE } from '../../ordering-site/domain/values.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import type { feature } from '../domain/index.ts';
import type { routes } from '../domain/values.ts';
import { kitchen, menu, orderingSite, organisation } from './reads.ts';
import { t } from './strings.ts';

type AlertRow = ShownRow<typeof feature, 'kitchen-alerts'>;

/** An item the kitchen can't make that no manager has closed: a `kitchen-alerts` row the cook raised and nobody settled. */
export type OpenAlert = AlertRow & { readonly raised: NonNullable<AlertRow['raised']>; readonly closed: null; readonly online: boolean };

const PAGE = 500;

const keyOf = (row: AlertRow) => `${row.outletId} ${row.ticketId} ${row.unit.part} ${String(row.unit.position)}`;

/**
 * The open kitchen alerts, of one outlet or of every outlet the staff member
 * reads, the longest waiting first: every row, page by page, since closed
 * ones stay. A read that holds no rows throws, so a page or Home says it
 * could not read them rather than that nothing is open.
 */
export async function openAlerts(groupId: string, outletId?: string): Promise<readonly OpenAlert[]> {
  const all: AlertRow[] = [];
  for (;;) {
    const last = all.at(-1);
    const answer = await kitchen.show(groupId, 'kitchen-alerts', { outletId, limit: PAGE, after: last === undefined ? undefined : keyOf(last) });
    if (answer.outcome !== 'rows') throw new Error(`kitchen-alerts answered '${answer.outcome}'`);
    all.push(...answer.rows);
    if (answer.rows.length < PAGE) break;
  }
  const open = all.flatMap((row) => (row.raised !== null && row.closed === null ? [{ ...row, raised: row.raised, closed: null }] : []));
  const online = await onlineTickets(groupId, open.map((row) => row.ticketId));
  return open.map((row) => ({ ...row, online: online.has(row.ticketId) })).sort((a, b) => a.raised.at.localeCompare(b.raised.at));
}

async function onlineTickets(groupId: string, ticketIds: readonly string[]): Promise<ReadonlySet<string>> {
  const found = await Promise.all(
    [...new Set(ticketIds)].map(async (draftId) => {
      const answer = await orderingSite.show(groupId, ORDERING_SITE.onlineOrders, { draftId }).catch(() => null);
      return answer?.outcome === 'rows' && answer.rows.length > 0 ? [draftId] : [];
    }),
  );
  return new Set(found.flat());
}

/** The menu's item names by id; none when the menu answers no rows, and an item is then "An item". */
export async function itemNames(groupId: string): Promise<ReadonlyMap<string, string>> {
  const answer = await menu.show(groupId, MENU.menuItems);
  return answer.outcome === 'rows' ? new Map(answer.rows.map((item) => [item.itemId, item.name])) : new Map();
}

/** Why the cook can't make it, with the note when Other carried one. */
export const whyOf = (why: OpenAlert['raised']['why']): string => (why.note === null ? t.alerts.why[why.reason] : t.alerts.whyNoted(t.alerts.why[why.reason], why.note));

/**
 * Home's Kitchen lines: each open kitchen alert, the longest waiting first,
 * as the item, the buzzer and the cook's reason (the outlet first when the
 * group has more than one), linking to Kitchen alerts, where a manager closes
 * it. The close is the fact the line reads: once recorded, the line goes.
 */
export async function attentionLines({ groupId }: SlotProps<'needs attention'>): Promise<readonly AttentionLine<typeof routes>[]> {
  const [alerts, names, outlets] = await Promise.all([openAlerts(groupId), itemNames(groupId), organisation.show(groupId, ORGANISATION.outlets, { limit: 500 })]);
  const outletNames = outlets.outcome === 'rows' && outlets.rows.length > 1 ? new Map(outlets.rows.map((row) => [row.outletId, row.name])) : new Map<string, string>();
  const words = t.home;
  return alerts.map((alert) => {
    const line = words.line(names.get(alert.raised.item) ?? t.alerts.anItem, alert.raised.callNumber, alert.online, whyOf(alert.raised.why));
    const outlet = outletNames.get(alert.outletId);
    return {
      kind: 'cannot make',
      subject: keyOf(alert),
      title: words.title,
      line: outlet === undefined ? line : words.atOutlet(outlet, line),
      action: { label: words.open, route: 'alerts' },
    };
  });
}
