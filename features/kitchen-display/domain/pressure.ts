import { minutesBetween, type Instant } from '@makan/contracts';
import type { z } from 'zod';
import { DepartmentKey, type PressureWhy } from './commands.ts';
import { viewQueue, type QueueState } from './folds.ts';
import { DEFAULT_KITCHEN_DEPARTMENTS, type PRESSURE_LEVELS } from './values.ts';

type Level = (typeof PRESSURE_LEVELS)[number];
const RANK: Readonly<Record<Level, number>> = { normal: 0, 'under pressure': 1, critical: 2 };

/**
 * The kitchen's pressure level (kds.md K28, Joel 18 Nov), pure: the queue as
 * of `now`, aged from its last event (nothing was done since, so every lane
 * starts at `now`). Under pressure (warn) and critical need at least the
 * minimum open orders and the predicted late share (past the grace) at their
 * setting; each eases below its own eased setting, and fewer open orders than
 * the minimum is normal. A level holds the hold time before it changes, so
 * it never flaps. Null when the level stays.
 */
export function pressureDue(state: QueueState, now: Instant): { readonly level: Level; readonly why: z.output<typeof PressureWhy> } | null {
  const asOf = minutesBetween(state.asOf, now) > 0 ? now : state.asOf;
  const view = viewQueue({ ...state, asOf });
  const { rule, pressure } = state;
  const held = pressure === null || minutesBetween(pressure.since, asOf) >= rule.pressureHoldMinutes;
  if (!held) return null;
  const current = pressure?.level ?? 'normal';
  const share = view.missPercent;
  const rising: Level = share >= rule.criticalPercent ? 'critical' : share >= rule.pressurePercent ? 'under pressure' : 'normal';
  const staying: Level = current === 'critical' ? (share >= rule.criticalEasedPercent ? 'critical' : share >= rule.easedPercent ? 'under pressure' : 'normal') : current === 'under pressure' ? (share >= rule.easedPercent ? 'under pressure' : 'normal') : 'normal';
  const level: Level = view.orders.length < rule.pressureMinOpenOrders ? 'normal' : RANK[rising] > RANK[staying] ? rising : staying;
  if (level === current) return null;
  const fallback = DEFAULT_KITCHEN_DEPARTMENTS[0];
  const bottleneck = view.departments.reduce<(typeof view.departments)[number] | undefined>((most, d) => (most === undefined || d.waitingCookSeconds > most.waitingCookSeconds ? d : most), undefined);
  const cooks = view.departments.reduce((sum, d) => sum + d.cooks, 0);
  return {
    level,
    why: {
      missPercent: view.missPercent,
      bottleneck: bottleneck === undefined ? { department: DepartmentKey.parse(fallback.department), waitingCookSeconds: 0, cooks: fallback.cooks } : { department: bottleneck.department, waitingCookSeconds: bottleneck.waitingCookSeconds, cooks: bottleneck.cooks },
      overall: { waitingCookSeconds: view.waitingCookSeconds, cooks: Math.max(cooks, 1) },
      ordersPerMinute: view.ordersPerMinute,
      bumpsPerMinute: view.bumpsPerMinute,
    },
  };
}
