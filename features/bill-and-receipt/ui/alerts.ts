import { marketFormat, reader, type AttentionLine, type ShownRow, type SlotProps } from '@makan/command-center/kit';
import type { feature as organisationFeature } from '../../organisation/domain/index.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import type { feature } from '../domain/index.ts';
import { managerAlerts, type PaymentAlert, type routes } from '../domain/values.ts';
import { t } from './strings.ts';

const reads = reader<typeof feature>('bill-and-receipt');
const organisation = reader<typeof organisationFeature>(ORGANISATION.feature);
const PAGE = 500;

/** Every uploaded attempt, page by page (an alert can sit on the newest); null when the cloud answers no rows. */
export async function allAttempts(groupId: string): Promise<readonly ShownRow<typeof feature, 'tender-attempts'>[] | null> {
  const all: ShownRow<typeof feature, 'tender-attempts'>[] = [];
  for (;;) {
    const answer = await reads.show(groupId, 'tender-attempts', { limit: PAGE, after: all.at(-1)?.attemptId });
    if (answer.outcome !== 'rows') return null;
    all.push(...answer.rows);
    if (answer.rows.length < PAGE) return all;
  }
}

/** The payments that need a manager now, as the kiosk's own alert list reads them, by this browser's clock. */
export const alertsOf = (attempts: readonly ShownRow<typeof feature, 'tender-attempts'>[]): readonly PaymentAlert[] =>
  managerAlerts(new Map(attempts.map((row) => [row.attemptId, row])), { ago: (instant) => Date.now() - Date.parse(instant) });

/** A kiosk as a page names it. */
export interface Kiosk {
  readonly name: string;
}

/** The group's stations by id; null when the cloud answers no rows. */
export async function kiosksOf(groupId: string): Promise<ReadonlyMap<string, Kiosk> | null> {
  const stations = await organisation.show(groupId, ORGANISATION.stations, { limit: 500 });
  return stations.outcome === 'rows' ? new Map(stations.rows.map((row) => [row.stationId, { name: row.name }])) : null;
}

/** A kiosk's name, or the start of its id when the group no longer lists it. */
export const kioskName = (kiosks: ReadonlyMap<string, Kiosk>, stationId: string): string => kiosks.get(stationId)?.name ?? stationId.slice(0, 8);

/**
 * Home's Payments lines: each payment alert, newest first, as what happened
 * and where (kiosk, buzzer, amount), linking to Payment alerts, where a
 * manager closes it. A line goes when its alert does: the kiosk recorded the
 * check, or an ended order's 15 minutes passed. A read that holds no rows
 * throws, so Home says it could not read Payments rather than all clear.
 */
export async function attentionLines({ groupId }: SlotProps<'needs attention'>): Promise<readonly AttentionLine<typeof routes>[]> {
  const [attempts, kiosks] = await Promise.all([allAttempts(groupId), kiosksOf(groupId)]);
  if (attempts === null) throw new Error('the payment attempts could not be read');
  const format = marketFormat();
  const words = t.home;
  return alertsOf(attempts).map((alert) => {
    const line = words.line(kioskName(kiosks ?? new Map(), alert.stationId), alert.buzzer, format.balance(alert.amount));
    return {
      kind: alert.what,
      subject: alert.attemptId,
      title: words.title[alert.what],
      line: alert.tries === null ? line : words.tries(line, alert.tries),
      action: { label: words.open, route: 'paymentAlerts' },
    };
  });
}
